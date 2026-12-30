import type { ModUiThreadView } from "@t3tools/client-runtime/state/mod-ui";
import {
  besidePromptShape,
  clearModPromptSuggestion,
  MOD_SURFACE_PROPS,
  modNoticeWaitMs,
  modPromptSuggestionOf,
  modToastTimeout,
  subscribeModPromptSuggestions,
  suggestModPrompt,
} from "@t3tools/client-runtime/state/mod-ui-tree";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { ModUiAsk, ModUiAskAnswer, ModUiNode } from "@t3tools/contracts/modUi";
import * as Clipboard from "expo-clipboard";
import * as Notifications from "expo-notifications";
import { useEffect, useEffectEvent, useRef, useState, useSyncExternalStore } from "react";
import { AppState, Platform, ScrollView, View } from "react-native";
import Animated, { FadeInDown, FadeOut } from "react-native-reanimated";

import { Toast } from "../../components/ui/Toast";
import { useBarInset } from "../../components/ui/useBarInset";
import { modUiEnvironment } from "../../state/modUi";
import { useAtomCommand } from "../../state/use-atom-command";
import {
  captureComposerDraftInsertion,
  getComposerDraftSnapshot,
  setComposerDraftText,
} from "../../state/use-composer-drafts";
import { pressedRecently } from "./modActivation";
import { MOD_ROW } from "./modStyles";
import { ModSurface } from "./ModSurface";
import { useInstanceInvalidation, useModUiThread } from "./ModUiThread";

const BAND_MAX_HEIGHT = 11 * 20 + 40;

function answerAsk(
  threadRef: ScopedThreadRef,
  draftKey: string | null,
  ask: ModUiAsk,
  isWorking: boolean,
): Promise<ModUiAskAnswer> {
  const prompt = draftKey === null ? "" : getComposerDraftSnapshot(draftKey).text;
  switch (ask.kind) {
    case "ui_copy":
      // Desktop copies only right after the person pressed one of the mod's controls.
      if (!pressedRecently()) return Promise.resolve({ kind: "ui_copy", copied: false });
      return Clipboard.setStringAsync(ask.text).then(
        (copied) => ({ kind: "ui_copy", copied }),
        () => ({ kind: "ui_copy", copied: false }),
      );
    case "ui_prompt_read": {
      const cursor =
        draftKey === null ? prompt.length : captureComposerDraftInsertion(draftKey).end;
      return Promise.resolve({ kind: "ui_prompt_read", text: prompt, cursor });
    }
    case "ui_prompt_fill":
      if (draftKey === null) return Promise.resolve({ kind: "ui_prompt_fill", filled: false });
      setComposerDraftText(draftKey, ask.mode === "replace" ? ask.text : prompt + ask.text);
      return Promise.resolve({ kind: "ui_prompt_fill", filled: true });
    case "ui_prompt_suggest": {
      // Desktop shows it only in an empty composer while no turn runs.
      const shown = prompt === "" && !isWorking && ask.text.trim() !== "";
      if (shown) suggestModPrompt(threadRef, ask.text);
      return Promise.resolve({ kind: "ui_prompt_suggest", shown });
    }
    case "ui_read_selection": {
      // The composer's selection is the one a native screen can read; message text is not.
      if (draftKey === null) return Promise.resolve({ kind: "ui_read_selection" });
      const { text, start, end } = captureComposerDraftInsertion(draftKey);
      const selected = text.slice(Math.min(start, end), Math.max(start, end));
      return Promise.resolve(
        selected === ""
          ? { kind: "ui_read_selection" }
          : { kind: "ui_read_selection", text: selected },
      );
    }
  }
}

/** The prompt a mod suggested for this thread, for the empty composer. */
export function useModPromptSuggestion(threadRef: ScopedThreadRef | null): string | null {
  return useSyncExternalStore(subscribeModPromptSuggestions, () =>
    modPromptSuggestionOf(threadRef),
  );
}

/**
 * What a Claude thread's mods ask of the screen while it is open: their questions about the
 * prompt and clipboard, their notifications, and the end of a suggested prompt when a turn
 * starts.
 */
export function ModUiEffects(props: {
  readonly threadRef: ScopedThreadRef;
  readonly composerDraftKey: string | null;
  readonly isWorking: boolean;
}) {
  const { threadRef, isWorking } = props;
  const thread = useModUiThread();
  const view = thread === null ? null : thread.view;
  const answer = useAtomCommand(modUiEnvironment.answer, { reportFailure: false });
  const answeredAsks = useRef(new Set<string>());

  const answerAsks = useEffectEvent((latestAskId: string | null) => {
    if (view === null || latestAskId === null) return;
    for (const { askId, ask } of view.asks) {
      if (answeredAsks.current.has(askId)) continue;
      answeredAsks.current.add(askId);
      void answerAsk(threadRef, props.composerDraftKey, ask, isWorking).then((reply) =>
        answer({
          environmentId: threadRef.environmentId,
          input: { threadId: threadRef.threadId, askId, answer: reply },
        }),
      );
    }
  });
  const latestAsk = view === null ? undefined : view.asks.at(-1);
  const lastAskId = latestAsk === undefined ? null : latestAsk.askId;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Answers the CLI's asks (clipboard, prompt) from this screen once each.
  useEffect(() => answerAsks(lastAskId), [lastAskId]);

  // A mod's suggested prompt lasts until the next turn starts.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Clears the module-level suggestion store when a turn starts.
  useEffect(() => {
    if (isWorking) clearModPromptSuggestion(threadRef);
  }, [isWorking, threadRef]);

  return view === null ? null : <ModNotices view={view} threadRef={threadRef} />;
}

type Notice = ModUiThreadView["notices"][number]["push"];

const cancel = (id: Promise<string>) =>
  void id.then((shown) =>
    shown === "" ? undefined : Notifications.cancelScheduledNotificationAsync(shown),
  );

/** A mod's `$.ui.notify` as a local notification; tapping it opens the thread. */
function ModNotices(props: {
  readonly view: ModUiThreadView;
  readonly threadRef: ScopedThreadRef;
}) {
  const { view, threadRef } = props;
  const handled = useRef(view.seq);
  const waiting = useRef(
    new Map<number, { source: string; key?: string; untilBack: boolean; id: Promise<string> }>(),
  );
  const lastSeq = view.notices.at(-1)?.seq ?? 0;

  const raise = (push: Extract<Notice, { type: "notify" }>, waitMs: number) =>
    Notifications.getPermissionsAsync().then((permission) =>
      permission.granted
        ? Notifications.scheduleNotificationAsync({
            content: {
              title: push.heading === undefined ? push.plugin : push.heading,
              body: push.text,
              data: { environmentId: threadRef.environmentId, threadId: threadRef.threadId },
            },
            trigger:
              waitMs === 0
                ? null
                : {
                    type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL,
                    seconds: Math.max(1, Math.round(waitMs / 1000)),
                  },
          })
        : "",
    );
  const act = useEffectEvent((_lastSeq: number) => {
    for (const { seq, push } of view.notices) {
      if (seq <= handled.current) continue;
      handled.current = seq;
      if (push.type === "notify_cancel") {
        for (const [id, entry] of waiting.current) {
          if (entry.source !== push.source) continue;
          if (push.key !== undefined && entry.key !== push.key) continue;
          cancel(entry.id);
          waiting.current.delete(id);
        }
        continue;
      }
      const waitMs = modNoticeWaitMs(push, Date.now());
      const id = raise(push, waitMs);
      if (waitMs === 0) continue;
      waiting.current.set(seq, {
        source: push.source,
        ...(push.key === undefined ? {} : { key: push.key }),
        untilBack: push.untilBack,
        id,
      });
    }
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Schedules and cancels the mods' local notifications.
  useEffect(() => act(lastSeq), [lastSeq]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- `until_back`: a notice still waiting when the person returns to the app is dropped.
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state !== "active") return;
      for (const [seq, entry] of waiting.current) {
        if (!entry.untilBack) continue;
        cancel(entry.id);
        waiting.current.delete(seq);
      }
    });
    return () => subscription.remove();
  }, []);
  return null;
}

/** The AbovePrompt band: a mod's rows above the composer, in a rounded tint. */
export function ModBand(props: { readonly isWorking: boolean }) {
  const thread = useModUiThread();
  const invalidation = useInstanceInvalidation(thread === null ? null : thread.view, {
    component: "AbovePrompt",
    instanceId: "above-prompt",
  });
  const [isDrawn, setDrawn] = useState(false);
  if (thread === null) return null;
  const { isWorking } = props;
  return (
    <Animated.View
      className="shrink-0 px-3"
      style={isDrawn ? { paddingBottom: 8 } : { height: 0, overflow: "hidden" }}
      entering={FadeInDown.duration(180)}
      exiting={FadeOut.duration(120)}
    >
      <ScrollView
        style={{ maxHeight: BAND_MAX_HEIGHT, borderRadius: 12 }}
        contentContainerStyle={{ paddingVertical: 10, paddingHorizontal: 8 }}
        // The chat scrolls behind the band, so the tint sits on the screen's solid colour.
        className="bg-screen"
        contentContainerClassName="bg-adaptive-black-a2p5-white-a2p5"
        nestedScrollEnabled
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <ModSurface
          environmentId={thread.environmentId}
          threadId={thread.threadId}
          component="AbovePrompt"
          instanceId="above-prompt"
          propsOf={(metrics) => MOD_SURFACE_PROPS.AbovePrompt(metrics, { isWorking })}
          invalidation={invalidation}
          maxHeight={BAND_MAX_HEIGHT}
          onDrawnChange={setDrawn}
        />
      </ScrollView>
    </Animated.View>
  );
}

/** Desktop's gutter is 14 rows tall; a phone row above the composer holds as much at most. */
const BESIDE_MAX_HEIGHT = 14 * MOD_ROW;

/** The cells laid along the row's foot, at the height they draw rather than the gutter's. */
const besideRowShape = (tree: ModUiNode): ModUiNode => {
  const shaped = besidePromptShape(tree);
  return typeof shaped === "string" || shaped.type !== "Box"
    ? shaped
    : { ...shaped, props: { flexDirection: "row", alignItems: "flex-end", columnGap: 1 } };
};

/**
 * Desktop's BesidePrompt site: the free gutter right of the message box. A phone has no gutter,
 * so the cells sit at the right end of a row above the composer, taking no width from it.
 */
export function ModBesidePrompt(props: { readonly isWorking: boolean }) {
  const thread = useModUiThread();
  const invalidation = useInstanceInvalidation(thread === null ? null : thread.view, {
    component: "BesidePrompt",
    instanceId: "site:beside-prompt",
  });
  const [isDrawn, setDrawn] = useState(false);
  if (thread === null) return null;
  const { isWorking } = props;
  return (
    <View
      className="shrink-0 items-end px-3"
      style={isDrawn ? { paddingBottom: 8 } : { height: 0, overflow: "hidden" }}
    >
      <ModSurface
        environmentId={thread.environmentId}
        threadId={thread.threadId}
        component="BesidePrompt"
        instanceId="site:beside-prompt"
        propsOf={(metrics) => MOD_SURFACE_PROPS.BesidePrompt(metrics, { isWorking })}
        shapeTree={besideRowShape}
        invalidation={invalidation}
        maxHeight={BESIDE_MAX_HEIGHT}
        style={{ alignSelf: "stretch", alignItems: "flex-end", maxHeight: BESIDE_MAX_HEIGHT }}
        onDrawnChange={setDrawn}
      />
    </View>
  );
}

/** The mods' toasts (`$.ui.toast`), one at a time under the bar, each for Desktop's time. */
export function ModToasts() {
  const thread = useModUiThread();
  const barInset = useBarInset();
  const [shown, setShown] = useState<{ readonly seq: number; readonly text: string } | null>(null);
  const lastShownSeq = useRef(0);
  const toasts = thread === null ? [] : thread.view.toasts;
  const latest = toasts.at(-1);
  const showNext = useEffectEvent((_seq: number) => {
    const next = toasts.find((toast) => toast.seq > lastShownSeq.current);
    if (next === undefined) return;
    lastShownSeq.current = next.seq;
    setShown({ seq: next.seq, text: `${next.plugin}: ${next.text}` });
    const timer = setTimeout(
      () => setShown((current) => (current?.seq === next.seq ? null : current)),
      modToastTimeout(next.timeoutMs),
    );
    return () => clearTimeout(timer);
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Shows each new mod toast once, for the time Desktop gives it.
  useEffect(() => showNext(latest?.seq ?? 0), [latest?.seq]);
  if (shown === null) return null;
  return (
    <View
      pointerEvents="box-none"
      className="absolute z-[100]"
      style={{ top: barInset + 8, left: 12, right: 12 }}
    >
      <Animated.View
        key={shown.seq}
        entering={FadeInDown.duration(200)}
        exiting={FadeOut.duration(150)}
      >
        {/* Mod toasts land over the chat, so iOS's clear glass gets a solid backing, as on Desktop. */}
        <View
          className={Platform.OS === "ios" ? "bg-sheet-solid" : undefined}
          style={{ borderRadius: 28 }}
        >
          <Toast message={shown.text} dismissMode="swipe" onDismiss={() => setShown(null)} />
        </View>
      </Animated.View>
    </View>
  );
}
