import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";

import { useThreadShell, useThreadVisibleTurnItems } from "~/state/entities";

import type { ModUiThread } from "../ModUiThread";
import {
  holdAmbience,
  hushCues,
  isSoundBlocked,
  loadCues,
  onSoundBlocked,
  playCue,
  playMoment,
  resumeSound,
  SOUND_VOLUMES,
  setSoundVolume,
  soundSettings,
  type ThemeSound,
} from "./desktopSound.js";

/** Desktop pauses the ambience after ten minutes with no pointer, key or wheel. */
const IDLE_MS = 600_000;
const ACTIVITY = ["pointermove", "pointerdown", "keydown", "wheel"];
/** Turn items that are not a tool at work. */
const NOT_TOOLS: ReadonlySet<string> = new Set([
  "notification",
  "user_message",
  "assistant_message",
  "reasoning",
  "proposed_plan",
  "todo_list",
  "user_input_request",
  "approval_request",
]);
const PRESSABLE = "button, a[href], [role=button], [role=menuitem], [role=tab], summary";

const isHere = () => document.hasFocus() && document.visibilityState === "visible";

/** Desktop's `$t`: the window has focus, shows, and the person did something in ten minutes. */
function useIsAttended(): boolean {
  const [isAttended, setAttended] = useState(isHere);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Listens to window focus, visibility and activity, and times the ten-minute idle.
  useEffect(() => {
    const controller = new AbortController();
    const options = { capture: true, passive: true, signal: controller.signal };
    let lastActiveAt = performance.now();
    let isIdle = false;
    let timer = 0;
    const check = () => {
      const left = IDLE_MS - (performance.now() - lastActiveAt);
      isIdle = left <= 0;
      setAttended(!isIdle && isHere());
      window.clearTimeout(timer);
      timer = isIdle ? 0 : window.setTimeout(check, left);
    };
    const active = () => {
      lastActiveAt = performance.now();
      if (isIdle) check();
    };
    for (const name of ACTIVITY) window.addEventListener(name, active, options);
    window.addEventListener("focus", () => active(), { signal: controller.signal });
    window.addEventListener("blur", check, { signal: controller.signal });
    document.addEventListener("visibilitychange", check, options);
    check();
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, []);
  return isAttended;
}

/**
 * Desktop's `ThemeSound` player for the open thread (`on` in ce9e6e377): cues for send, tool,
 * done, error, ask and click, and the ambience while the person is here. It plays only once
 * the person turned the theme's sound on in the header.
 */
export function ModThemeSound(props: { readonly thread: ModUiThread; readonly sound: ThemeSound }) {
  const settings = useSyncExternalStore(soundSettings.subscribe, soundSettings.getState);
  return settings.isOn ? <SoundPlayer {...props} /> : null;
}

function SoundPlayer(props: { readonly thread: ModUiThread; readonly sound: ThemeSound }) {
  const { sound } = props;
  const settings = useSyncExternalStore(soundSettings.subscribe, soundSettings.getState);
  const isBlocked = useSyncExternalStore(onSoundBlocked, isSoundBlocked);
  const isAttended = useIsAttended();
  const [threadRef] = useState(() =>
    scopeThreadRef(props.thread.environmentId, props.thread.threadId),
  );
  const shell = useThreadShell(threadRef);
  const items = useThreadVisibleTurnItems(threadRef);
  const toolCount = items.filter((entry) => !NOT_TOOLS.has(entry.item.type)).length;
  const isAsking = shell !== null && (shell.hasPendingApprovals || shell.hasPendingUserInput);
  const playsAmbience = settings.playsAmbience || Object.keys(sound.cues).length === 0;
  const ambience = isAttended && !isAsking && playsAmbience ? sound.ambience : null;
  const run = shell?.latestRun ?? null;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Sets the player's volume (the module's AudioContext gain).
  useEffect(() => setSoundVolume(SOUND_VOLUMES[settings.volume]), [settings.volume]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Has the synth worker render this theme's cues ahead of their first play.
  useEffect(() => loadCues(sound), [sound]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Holds the ambience in the player while the person is here and nothing waits on them.
  useEffect(() => (ambience === null ? undefined : holdAmbience(ambience)), [ambience]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Cuts playing cues when a prompt starts waiting on the person.
  useEffect(() => {
    if (isAsking) hushCues();
  }, [isAsking]);

  const seen = useRef<{
    readonly runId: string | null;
    readonly status: string | null;
    readonly toolCount: number;
    readonly isAsking: boolean;
  } | null>(null);
  const runId = run === null ? null : run.runId;
  const status = run === null ? null : run.status;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Plays the cue for what just changed in the thread (the module's audio player).
  useEffect(() => {
    const before = seen.current;
    seen.current = { runId, status, toolCount, isAsking };
    if (before === null) return;
    if (isAsking && !before.isAsking) {
      if (isHere()) playMoment(sound, "ask");
      return;
    }
    if (isAsking) return;
    if (runId !== null && runId !== before.runId && isHere()) playCue(sound, "send");
    if (toolCount > before.toolCount && runId === before.runId && isHere()) playCue(sound, "tool");
    if (status !== before.status && runId === before.runId) {
      if (status === "completed") playMoment(sound, "done");
      if (status === "failed") playMoment(sound, "error");
    }
  }, [runId, status, toolCount, isAsking, sound]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Listens for presses on the app to play the click cue, panned to where the press lands.
  useEffect(() => {
    if (sound.cues.click === undefined) return undefined;
    const controller = new AbortController();
    window.addEventListener(
      "click",
      (event) => {
        if (!(event.target instanceof Element) || event.target.closest(PRESSABLE) === null) return;
        if (!isAsking) playCue(sound, "click", event.clientX / Math.max(1, window.innerWidth));
      },
      { capture: true, passive: true, signal: controller.signal },
    );
    return () => controller.abort();
  }, [sound, isAsking]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- The browser blocks audio until a press or key; the next one resumes the player.
  useEffect(() => {
    if (!isBlocked) return undefined;
    const controller = new AbortController();
    window.addEventListener("click", resumeSound, { signal: controller.signal });
    window.addEventListener("keyup", resumeSound, { signal: controller.signal });
    return () => controller.abort();
  }, [isBlocked]);

  return null;
}
