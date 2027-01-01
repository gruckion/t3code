import "~/index.css";
import { ComposerVoiceControls } from "./ComposerVoiceControls";

import type { LiveVoiceState } from "@t3tools/client-runtime/live-voice";
import { createRef, useState, type ComponentProps } from "react";
import { expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";
import { act, fakeTimers, render } from "../../../test/render";

vi.mock("~/hooks/useSettings", () => ({
  useEnvironmentIdentificationMode: () => "none",
  useClientSettings: () => false,
}));
vi.mock("../SidebarStageBackdrop", () => ({
  StageBackdropButtonArt: () => null,
  useSidebarStageBackdropVariant: () => null,
}));

import {
  CollapsedComposerStopAction,
  ComposerPrimaryActions,
  type ComposerStopHandle,
} from "./ComposerPrimaryActions";

function setup() {
  return {
    compact: true,
    canOperateThread: true,
    pendingAction: null,
    isRunning: true,
    canInterrupt: true,
    canResume: false,
    isSendBusy: false,
    sendDisabledReason: null,
    isEnvironmentUnavailable: false,
    isPreparingWorktree: false,
    hasSendableContent: false,
    onPreviousPendingQuestion: vi.fn(),
    onInterrupt: vi.fn(),
    onResume: vi.fn(),
    onSubmitMessage: vi.fn(),
  } satisfies ComponentProps<typeof ComposerPrimaryActions>;
}

it.each(["resume", "draft", "question"] as const)(
  "keeps repeat Stop clicks from reaching the action that replaces it (%s)",
  async (mode) => {
    const props = setup();
    const submit = vi.fn();
    const pendingAction =
      mode === "question"
        ? {
            questionIndex: 0,
            isLastQuestion: true,
            canAdvance: true,
            isResponding: false,
            isComplete: true,
          }
        : null;
    const view = (overrides: Partial<ComponentProps<typeof ComposerPrimaryActions>> = {}) => (
      <form
        style={{ display: "flex", justifyContent: "flex-end", width: "400px" }}
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <ComposerPrimaryActions {...props} pendingAction={pendingAction} {...overrides} />
      </form>
    );
    await using screen = await render(view());
    using _timers = fakeTimers();
    const stop = screen
      .getByRole("button", { name: "Stop generation" })
      .element() as HTMLButtonElement;
    const { x, y, width, height } = stop.getBoundingClientRect();
    const target = () =>
      document.elementFromPoint(x + width / 2, y + height / 2)?.closest("button");
    await act(() => stop.click());
    await act(() =>
      (
        screen.getByRole("button", { name: "Stopping", exact: true }).element() as HTMLButtonElement
      ).click(),
    );
    expect(screen.getByRole("button", { name: "Stopping", exact: true }).element()).toBeDisabled();
    expect(props.onInterrupt).toHaveBeenCalledTimes(1);
    await screen.rerender(
      view({
        isRunning: false,
        canInterrupt: false,
        canResume: true,
        hasSendableContent: mode === "draft",
      }),
    );
    const action = { resume: "Resume thread", draft: "Submit message", question: "Submit" }[mode];
    expect(screen.getByRole("button", { name: "Stop generation" }).query()).toBeNull();
    expect(target()).toBe(screen.getByRole("button", { name: action, exact: true }).element());
    await act(() => {
      for (let i = 0; i < 20; i++) target()?.click();
    });
    await act(() => vi.advanceTimersByTime(499));
    await act(() => target()?.click());
    expect(props.onResume).not.toHaveBeenCalled();
    expect(props.onSubmitMessage).not.toHaveBeenCalled();
    expect(submit).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTime(1));
    await act(() => target()?.click());
    expect(
      { resume: props.onResume, draft: props.onSubmitMessage, question: submit }[mode],
    ).toHaveBeenCalledTimes(1);
    await screen.rerender(view());
    expect(screen.getByRole("button", { name: "Stop generation" }).element()).toBeEnabled();
  },
);

it("shows a shortcut stop as Stopping without guarding the action that replaces Stop", async () => {
  const props = setup();
  const stopRef = createRef<ComposerStopHandle>();
  await using screen = await render(<ComposerPrimaryActions {...props} stopRef={stopRef} />);
  await act(() => stopRef.current?.requestStop());
  await act(() => stopRef.current?.requestStop());
  expect(screen.getByRole("button", { name: "Stopping", exact: true }).element()).toBeDisabled();
  expect(props.onInterrupt).toHaveBeenCalledTimes(1);
  await screen.rerender(
    <ComposerPrimaryActions
      {...props}
      stopRef={stopRef}
      isRunning={false}
      canInterrupt={false}
      canResume
    />,
  );
  await act(() =>
    (screen.getByRole("button", { name: "Resume thread" }).element() as HTMLButtonElement).click(),
  );
  expect(props.onResume).toHaveBeenCalledTimes(1);
});

it("allows retry after ten seconds and protects a late stop", async () => {
  const props = setup();
  await using screen = await render(<ComposerPrimaryActions {...props} />);
  using _timers = fakeTimers();
  await act(() =>
    (
      screen.getByRole("button", { name: "Stop generation" }).element() as HTMLButtonElement
    ).click(),
  );
  await act(() => vi.advanceTimersByTime(9_999));
  expect(screen.getByRole("button", { name: "Stopping", exact: true }).element()).toBeDisabled();
  await act(() => vi.advanceTimersByTime(1));
  await act(() =>
    (
      screen.getByRole("button", { name: "Stop generation" }).element() as HTMLButtonElement
    ).click(),
  );
  await screen.rerender(
    <ComposerPrimaryActions {...props} isRunning={false} canInterrupt={false} canResume />,
  );
  await act(() =>
    (screen.getByRole("button", { name: "Resume thread" }).element() as HTMLButtonElement).click(),
  );
  expect(props.onInterrupt).toHaveBeenCalledTimes(2);
  expect(props.onResume).not.toHaveBeenCalled();
});

it("keeps a pending stop when the run id clears and resets it for a different run", async () => {
  const props = setup();
  await using screen = await render(<ComposerPrimaryActions {...props} runId="first" />);
  await act(() =>
    (
      screen.getByRole("button", { name: "Stop generation" }).element() as HTMLButtonElement
    ).click(),
  );
  await screen.rerender(<ComposerPrimaryActions {...props} runId={null} />);
  expect(screen.getByRole("button", { name: "Stopping", exact: true }).element()).toBeDisabled();
  await screen.rerender(<ComposerPrimaryActions {...props} runId="second" />);
  expect(screen.getByRole("button", { name: "Stop generation" }).element()).toBeEnabled();
});

it("swaps the collapsed composer's send button for Stop while a turn can be stopped", async () => {
  const onInterrupt = vi.fn();
  const onSend = vi.fn();
  const collapsed = (overrides: { canInterrupt?: boolean; hasSendableContent?: boolean } = {}) => (
    <CollapsedComposerStopAction
      canOperateThread
      canInterrupt={overrides.canInterrupt ?? true}
      runId="run"
      hasSendableContent={overrides.hasSendableContent ?? false}
      isEditingQueuedMessage={false}
      onInterrupt={onInterrupt}
    >
      <button type="button" onClick={onSend}>
        Send message
      </button>
    </CollapsedComposerStopAction>
  );
  await using screen = await render(collapsed({ hasSendableContent: true }));
  await expect.element(screen.getByRole("button", { name: "Send message" })).toBeVisible();
  await screen.rerender(collapsed());
  using _timers = fakeTimers();
  await act(() =>
    (
      screen.getByRole("button", { name: "Stop generation" }).element() as HTMLButtonElement
    ).click(),
  );
  expect(onInterrupt).toHaveBeenCalledTimes(1);
  expect(screen.getByRole("button", { name: "Stopping", exact: true }).element()).toBeDisabled();
  await screen.rerender(collapsed({ canInterrupt: false }));
  const send = screen.getByRole("button", { name: "Send message" }).element() as HTMLButtonElement;
  await act(() => send.click());
  await act(() => vi.advanceTimersByTime(499));
  await act(() => send.click());
  expect(onSend).not.toHaveBeenCalled();
  await act(() => vi.advanceTimersByTime(1));
  await act(() => send.click());
  expect(onSend).toHaveBeenCalledTimes(1);
  expect(screen.getByRole("button", { name: "Send message" }).element()).toBe(send);
});

it("previews the action the held modifier selects after paste resets shortcut state", async () => {
  const props = setup();
  await using screen = await render(<ComposerPrimaryActions {...props} hasSendableContent />);
  const send = () => screen.getByRole("button", { name: /(Steer|Queue) message/ }).element();
  const modifier = navigator.platform.toLowerCase().includes("mac") ? "metaKey" : "ctrlKey";
  const key = modifier === "metaKey" ? "Meta" : "Control";

  await act(() => {
    window.dispatchEvent(new KeyboardEvent("keydown", { key, [modifier]: true }));
    window.dispatchEvent(new Event("paste"));
    send().dispatchEvent(new PointerEvent("pointermove", { bubbles: true, [modifier]: true }));
  });
  expect(send()).toHaveAccessibleName("Queue message");

  await act(() => window.dispatchEvent(new KeyboardEvent("keyup", { key })));
  expect(send()).toHaveAccessibleName("Steer message");
});

it.each(["footer", "collapsed"] as const)(
  "a double click on Steer keeps the turn running and a separate click on Stop ends it (%s)",
  async (layout) => {
    const props = setup();
    function FollowUp() {
      const [draft, setDraft] = useState(true);
      return (
        <div className="flex justify-end">
          {layout === "footer" ? (
            <ComposerPrimaryActions
              {...props}
              hasSendableContent={draft}
              onSubmitMessage={() => setDraft(false)}
            />
          ) : (
            <CollapsedComposerStopAction
              canOperateThread
              canInterrupt
              runId="run"
              hasSendableContent={draft}
              isEditingQueuedMessage={false}
              onInterrupt={props.onInterrupt}
            >
              <button type="button" className="size-8" onClick={() => setDraft(false)}>
                Steer message
              </button>
            </CollapsedComposerStopAction>
          )}
        </div>
      );
    }
    await using screen = await render(<FollowUp />);
    await userEvent.dblClick(screen.getByRole("button", { name: "Steer message" }));
    const stop = screen.getByRole("button", { name: "Stop generation" });
    await expect.element(stop).toBeVisible();
    expect(props.onInterrupt).not.toHaveBeenCalled();
    // Still inside the guard's time limit, but aimed at Stop from elsewhere on the button.
    await userEvent.click(stop, { position: { x: 3, y: 16 } });
    expect(props.onInterrupt).toHaveBeenCalledTimes(1);
  },
);

it("a pen or touch tap aimed at Stop right after a send stops the turn", async () => {
  const props = setup();
  function FollowUp() {
    const [draft, setDraft] = useState(true);
    return (
      <ComposerPrimaryActions
        {...props}
        hasSendableContent={draft}
        onSubmitMessage={() => setDraft(false)}
      />
    );
  }
  await using screen = await render(<FollowUp />);
  // A thread pop-out's clicks come from its own window, whose PointerEvent is another constructor.
  const frame = document.body.appendChild(document.createElement("iframe"));
  const { PointerEvent } = frame.contentWindow as Window & typeof globalThis;
  const tap = (name: string, pointerType: string, edge: "left" | "right") => {
    const button = screen.getByRole("button", { name }).element();
    const { left, right, top, height } = button.getBoundingClientRect();
    const init = {
      bubbles: true,
      cancelable: true,
      detail: 1,
      pointerType,
      clientX: edge === "left" ? left + 4 : right - 4,
      clientY: top + height / 2,
    };
    return act(() => button.dispatchEvent(new PointerEvent("click", init)));
  };
  await tap("Steer message", "pen", "left");
  await tap("Stop generation", "pen", "left");
  expect(props.onInterrupt).not.toHaveBeenCalled();
  await tap("Stop generation", "touch", "left");
  expect(props.onInterrupt).toHaveBeenCalledTimes(1);
  await screen.rerender(<FollowUp key="again" />);
  await tap("Steer message", "pen", "left");
  await tap("Stop generation", "pen", "right");
  expect(props.onInterrupt).toHaveBeenCalledTimes(2);
  frame.remove();
});

it("uses the empty Send slot for a conversation without submitting the form", async () => {
  const onStartVoice = vi.fn();
  const props = { ...setup(), isRunning: false, canInterrupt: false, onStartVoice };
  await using screen = await render(<ComposerPrimaryActions {...props} />);
  const button = screen.getByRole("button", { name: "Start live voice" });
  expect(button.element()).toHaveAttribute("type", "button");
  await button.click();
  expect(onStartVoice).toHaveBeenCalledOnce();
  expect(props.onSubmitMessage).not.toHaveBeenCalled();
  await screen.rerender(<ComposerPrimaryActions {...props} hasSendableContent />);
  expect(screen.getByRole("button", { name: "Submit message" }).element()).toHaveAttribute(
    "type",
    "submit",
  );
  await screen.rerender(<ComposerPrimaryActions {...props} canResume />);
  expect(screen.getByRole("button", { name: "Resume thread" }).element()).toBeEnabled();
  await screen.rerender(<ComposerPrimaryActions {...props} isRunning canInterrupt />);
  await screen.getByRole("button", { name: "Start live voice" }).click();
  expect(onStartVoice).toHaveBeenCalledTimes(2);
  expect(props.onSubmitMessage).not.toHaveBeenCalled();
  expect(screen.getByRole("button", { name: "Stop generation" }).element()).toBeEnabled();
});

it("shows the voice transcript on a hold without starting a call", async () => {
  const onStartVoice = vi.fn();
  const onShowVoiceTranscript = vi.fn();
  const props = {
    ...setup(),
    isRunning: false,
    canInterrupt: false,
    onStartVoice,
    onShowVoiceTranscript,
  };
  await using screen = await render(<ComposerPrimaryActions {...props} />);
  const button = screen.getByRole("button", { name: "Start live voice" });
  await button.click({ delay: 700 });
  expect(onShowVoiceTranscript).toHaveBeenCalledOnce();
  expect(onStartVoice).not.toHaveBeenCalled();
  await button.click();
  expect(onStartVoice).toHaveBeenCalledOnce();
  expect(onShowVoiceTranscript).toHaveBeenCalledOnce();
});

it("keeps one Live voice button in place from start to cancel to end, beside Send and Stop", async () => {
  const onStartVoice = vi.fn();
  const onStopVoice = vi.fn();
  const onShowVoiceTranscript = vi.fn();
  const setLiveVoiceMuted = vi.fn();
  const toggleVoiceSpeaker = vi.fn();
  const props = {
    ...setup(),
    isRunning: false,
    canInterrupt: false,
    onStartVoice,
    onStopVoice,
    onShowVoiceTranscript,
  };
  const view = (
    state: LiveVoiceState,
    overrides: Partial<ComponentProps<typeof ComposerPrimaryActions>> = {},
    muted = false,
    mutedSpeechAt?: number,
  ) => (
    <div className="flex items-center justify-end gap-2" style={{ width: 400 }}>
      <ComposerPrimaryActions {...props} {...overrides} liveVoiceState={state}>
        {state === "off" ? null : (
          <ComposerVoiceControls
            snapshot={{
              state,
              muted,
              mutedSpeechAt,
              error: null,
              interrupted: new Map(),
              transcript: { committed: "", tentative: "" },
            }}
            speakerMuted={muted}
            toggleVoiceSpeaker={toggleVoiceSpeaker}
            setLiveVoiceMuted={setLiveVoiceMuted}
          />
        )}
      </ComposerPrimaryActions>
    </div>
  );
  await using screen = await render(view("off"));
  const action = (name: string) => screen.getByRole("button", { name, exact: true });
  const live = action("Start live voice").element();
  const { x, y, width, height } = live.getBoundingClientRect();
  const expectLive = (name: string) => {
    expect(action(name).element()).toBe(live);
    expect(live.getBoundingClientRect()).toMatchObject({ width, height });
    expect(getComputedStyle(live).backgroundColor).toBe("rgb(49, 100, 237)");
  };
  expectLive("Start live voice");
  await action("Start live voice").click();
  expect(onStartVoice).toHaveBeenCalledOnce();

  await screen.rerender(view("preparing"));
  expectLive("Stop live voice");
  expect(live).toHaveAttribute("aria-busy", "true");
  expect(live.getBoundingClientRect()).toMatchObject({ x, y });
  await action("Stop live voice").click();
  expect(onStopVoice).toHaveBeenCalledOnce();

  for (const state of ["listening", "working", "speaking", "interrupted"] as const) {
    await screen.rerender(view(state));
    expectLive("End live voice");
    expect(live).not.toHaveAttribute("aria-busy");
    expect(live.getBoundingClientRect()).toMatchObject({ x, y });
  }
  await action("End live voice").click({ delay: 700 });
  await screen.getByRole("menuitem", { name: "Transcript" }).click();
  expect(onShowVoiceTranscript).toHaveBeenCalledOnce();
  await action("End live voice").click({ button: "right" });
  await screen.getByRole("menuitem", { name: "Transcript" }).click();
  expect(onShowVoiceTranscript).toHaveBeenCalledTimes(2);
  expect(onStopVoice).toHaveBeenCalledOnce();
  await action("Mute speaker").click();
  expect(toggleVoiceSpeaker).toHaveBeenCalledOnce();
  await action("Mute microphone").click();
  expect(setLiveVoiceMuted).toHaveBeenCalledWith(true);

  await screen.rerender(view("listening", { hasSendableContent: true }, true));
  const mutedIcon = action("Unmute microphone").element().querySelector("svg")!;
  expect(mutedIcon.getAnimations()).toHaveLength(0);
  {
    using _timers = fakeTimers();
    vi.setSystemTime(1_000);
    await screen.rerender(view("listening", { hasSendableContent: true }, true, 1_000));
    expect(mutedIcon.getAnimations()).toHaveLength(1);
  }
  expectLive("End live voice");
  await action("Submit message").click();
  expect(props.onSubmitMessage).toHaveBeenCalledOnce();
  await action("Unmute microphone").click();
  expect(setLiveVoiceMuted).toHaveBeenLastCalledWith(false);

  await screen.rerender(view("listening", { isRunning: true, canInterrupt: true }));
  expectLive("End live voice");
  // Off centre: a click where Send just was counts as its double click.
  await action("Stop generation").click({ position: { x: 3, y: 16 } });
  expect(props.onInterrupt).toHaveBeenCalledOnce();
  await action("End live voice").click();
  expect(onStopVoice).toHaveBeenCalledTimes(2);
  expect(onStartVoice).toHaveBeenCalledOnce();
});

it("a double click on Send does not end the call that slides into its place", async () => {
  const props = { ...setup(), isRunning: false, canInterrupt: false };
  const onStopVoice = vi.fn();
  function Draft() {
    const [draft, setDraft] = useState(true);
    return (
      <div className="flex justify-end gap-2">
        <ComposerPrimaryActions
          {...props}
          liveVoiceState="listening"
          onStopVoice={onStopVoice}
          hasSendableContent={draft}
          onSubmitMessage={() => setDraft(false)}
        />
      </div>
    );
  }
  await using screen = await render(<Draft />);
  await userEvent.dblClick(screen.getByRole("button", { name: "Submit message" }));
  const end = screen.getByRole("button", { name: "End live voice" });
  await expect.element(end).toBeVisible();
  expect(onStopVoice).not.toHaveBeenCalled();
  await userEvent.click(end, { position: { x: 3, y: 16 } });
  expect(onStopVoice).toHaveBeenCalledOnce();
});

it("ends the call while thinking, mid animation, without moving the Live voice button", async () => {
  const onStopVoice = vi.fn();
  const onShowVoiceTranscript = vi.fn();
  const props = {
    ...setup(),
    isRunning: false,
    canInterrupt: false,
    onStartVoice: vi.fn(),
    onStopVoice,
    onShowVoiceTranscript,
  };
  const view = (liveVoiceState: LiveVoiceState, liveVoiceThinking: boolean) => (
    <ComposerPrimaryActions
      {...props}
      liveVoiceState={liveVoiceState}
      liveVoiceThinking={liveVoiceThinking}
    />
  );
  await using screen = await render(view("listening", false));
  const end = screen.getByRole("button", { name: "End live voice", exact: true });
  const button = end.element();
  const box = button.getBoundingClientRect();
  const running = (name: string) =>
    button
      .getAnimations({ subtree: true })
      .filter(
        (animation) =>
          animation instanceof CSSAnimation &&
          animation.animationName === name &&
          animation.playState === "running",
      ).length;
  expect(running("spin")).toBe(0);

  await screen.rerender(view("working", true));
  await expect.poll(() => running("spin")).toBe(1);
  expect(end.element()).toBe(button);
  expect(button.getBoundingClientRect()).toEqual(box);
  await end.click();
  expect(onStopVoice).toHaveBeenCalledOnce();
  await end.click({ delay: 700 });
  await screen.getByRole("menuitem", { name: "Transcript" }).click();
  expect(onShowVoiceTranscript).toHaveBeenCalledOnce();
  expect(onStopVoice).toHaveBeenCalledOnce();

  await screen.rerender(view("listening", false));
  await expect.poll(() => running("spin")).toBe(0);
  await end.click();
  expect(onStopVoice).toHaveBeenCalledTimes(2);

  // Connecting uses the same ring with the waveform, even if a stale thinking flag arrives.
  await screen.rerender(view("preparing", false));
  await expect.poll(() => running("spin")).toBe(1);
  expect(button.querySelector("circle[stroke-dasharray]")).not.toBeNull();
  await expect.poll(() => running("voice-connect")).toBe(1);
  await screen.rerender(view("preparing", true));
  expect(button.querySelector(".lucide-brain")).toBeNull();
  await screen.rerender(view("off", true));
  expect(button).toHaveAccessibleName("Start live voice");
  expect(button.getAnimations({ subtree: true })).toEqual([]);
});

it("opens the unified transcript from a hold or right click on End, and a tap still ends", async () => {
  const onStopVoice = vi.fn();
  const onShowVoiceTranscript = vi.fn();
  const escape = vi.fn();
  const props = {
    ...setup(),
    isRunning: false,
    canInterrupt: false,
    onStartVoice: vi.fn(),
    onStopVoice,
    onShowVoiceTranscript,
  };
  const view = (liveVoiceState: LiveVoiceState) => (
    <div style={{ padding: 200 }}>
      <ComposerPrimaryActions {...props} liveVoiceState={liveVoiceState} />
    </div>
  );
  await using screen = await render(view("listening"));
  const end = screen.getByRole("button", { name: "End live voice", exact: true });
  const item = screen.getByRole("menuitem", { name: "Transcript" });

  await end.click({ delay: 700 });
  await expect.element(screen.getByRole("menuitem", { name: "Show work" })).not.toBeInTheDocument();
  await item.click();
  expect(onShowVoiceTranscript).toHaveBeenCalledOnce();
  await expect.element(item).not.toBeInTheDocument();
  await end.click({ button: "right" });
  await item.click();
  expect(onShowVoiceTranscript).toHaveBeenCalledTimes(2);
  await expect.element(item).not.toBeInTheDocument();
  expect(onStopVoice).not.toHaveBeenCalled();

  // Escape on the page ends the call, so the menu has to keep its own.
  await end.click({ button: "right" });
  await expect.element(item).toBeVisible();
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape" && !event.defaultPrevented) escape();
  };
  window.addEventListener("keydown", onKeyDown);
  await userEvent.keyboard("{Escape}");
  window.removeEventListener("keydown", onKeyDown);
  await expect.element(item).not.toBeInTheDocument();
  expect(escape).not.toHaveBeenCalled();

  await end.click({ button: "right" });
  await expect.element(item).toBeVisible();
  await end.click();
  expect(onStopVoice).toHaveBeenCalledOnce();
  await screen.rerender(view("off"));
  await expect.element(item).not.toBeInTheDocument();
  await screen.getByRole("button", { name: "Start live voice" }).click({ delay: 700 });
  expect(onShowVoiceTranscript).toHaveBeenCalledTimes(3);
  await expect.element(item).not.toBeInTheDocument();
});
