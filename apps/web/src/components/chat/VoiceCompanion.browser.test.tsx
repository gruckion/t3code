import "~/index.css";

import {
  createRealtimeSession,
  type LiveVoiceSnapshot,
  type VoiceActivity,
  type VoiceEvents,
} from "@t3tools/client-runtime/live-voice";
import { createRef, useState, type Ref, useSyncExternalStore } from "react";
import { expect, it, onTestFinished, vi } from "vite-plus/test";

import { act, render } from "../../../test/render";
import { VoiceCompanion, type VoiceCompanionHandle } from "./VoiceCompanion";

/** A real voice session over a peer that carries no audio and a host that never answers. */
function startCall(threadKey: string) {
  let events: VoiceEvents | undefined;
  const session = createRealtimeSession({
    threadKey,
    connect: async (handlers) => {
      events = handlers;
      return {
        offer: "offer",
        answer: async () => {},
        mute: () => {},
        silenceOutput: () => {},
        playReadyCue: () => {},
        playThinkingCue: () => {},
        stopThinkingCue: () => {},
        close: () => {},
      };
    },
    url: () => new Promise<string>(() => {}),
    send: async () => "failed",
  });
  void session.start({ running: false, replies: [] });
  return {
    session,
    connected: () => events?.connected(),
    receive: (event: object) => events?.data(JSON.stringify(event)),
    [Symbol.dispose]: () => session.stop(),
  };
}

function Companion({
  threadKey,
  session,
  handle,
  speakerMuted = false,
}: { threadKey: string; handle?: Ref<VoiceCompanionHandle>; speakerMuted?: boolean } & ReturnType<
  typeof startCall
>) {
  const snapshot = useSyncExternalStore(session.subscribe, session.getSnapshot);
  const [open, setOpen] = useState(true);
  return (
    // Room above the card, which it needs to grow into.
    <div style={{ paddingTop: 300, width: 600 }}>
      {open && (
        <VoiceCompanion
          {...(handle && { ref: handle })}
          threadKey={threadKey}
          snapshot={snapshot}
          speakerMuted={speakerMuted}
          onDismiss={snapshot.state === "off" ? () => setOpen(false) : undefined}
        />
      )}
    </div>
  );
}

it("announces thinking to screen readers and keeps the ended call until dismissed", async () => {
  const threadKey = "env:voice-companion";
  using call = startCall(threadKey);
  await using screen = await render(<Companion threadKey={threadKey} {...call} />);
  const card = screen.getByRole("complementary", { name: "Live voice" });
  const status = screen.getByRole("status");
  const dismiss = screen.getByRole("button", { name: "Dismiss" });
  const question = screen.getByText("What broke the build?");
  const answer = screen.getByText("A missing import.");

  call.receive({
    type: "turn.done",
    turn: { id: "question", role: "user", transcript: "What broke the build?" },
  });
  await expect.element(question).toBeVisible();
  const separator = screen.getByRole("separator", { name: "Live voice" });
  const grip = separator.element().getBoundingClientRect();
  const minimize = screen
    .getByRole("button", { name: "Show less" })
    .element()
    .getBoundingClientRect();
  const expand = screen
    .getByRole("button", { name: "Show more" })
    .element()
    .getBoundingClientRect();
  expect(minimize.right).toBeLessThanOrEqual(expand.left);
  expect(expand.right).toBeLessThan(grip.left);
  expect(Math.abs(minimize.top + minimize.height / 2 - grip.top - grip.height / 2)).toBeLessThan(1);
  expect(card.element().textContent).not.toMatch(/live voice|astra/i);
  await expect.element(status).toBeEmptyDOMElement();
  await expect.element(dismiss).not.toBeInTheDocument();
  call.receive({ type: "delegation.created" });
  await expect.element(status).toHaveTextContent("Thinking…");
  await expect.element(status).toHaveClass("sr-only");
  const panel = card.element().getBoundingClientRect();
  const handle = separator.element().getBoundingClientRect();
  expect(Math.abs(handle.left + handle.width / 2 - panel.left - panel.width / 2)).toBeLessThan(1);
  call.receive({ type: "delegation.cancelled" });
  await expect.element(status).toBeEmptyDOMElement();
  call.receive({
    type: "turn.done",
    turn: { id: "answer", role: "assistant", transcript: "A missing import." },
  });
  await expect.element(answer).toBeVisible();

  call.session.stop();
  await expect.element(dismiss).toBeVisible();
  await expect.element(question).toBeVisible();
  await expect.element(answer).toBeVisible();
  await expect.element(status).toBeEmptyDOMElement();
  expect(card.element().textContent).not.toMatch(/astra/i);
  const asked = question.element().getBoundingClientRect();
  const replied = answer.element().getBoundingClientRect();
  expect(asked.left).toBeGreaterThan(replied.left);
  expect(asked.bottom).toBeLessThanOrEqual(replied.top);

  // Minimize keeps the card without its words. Show more restores them, then fills the space above.
  const showMore = screen.getByRole("button", { name: "Show more" });
  await screen.getByRole("button", { name: "Show less" }).click();
  await expect.element(question).not.toBeInTheDocument();
  await expect.element(answer).not.toBeInTheDocument();
  await expect.element(card).toBeVisible();
  await showMore.click();
  await expect.element(question).toBeVisible();
  await expect.element(answer).toBeVisible();
  const normalHeight = card.element().getBoundingClientRect().height;
  await showMore.click();
  await vi.waitFor(() =>
    expect(card.element().getBoundingClientRect().height).toBeGreaterThan(normalHeight + 100),
  );

  await dismiss.click();
  await expect.element(card).not.toBeInTheDocument();
});

it("restores a minimized transcript during a call", async () => {
  const threadKey = "env:voice-companion-expand";
  using call = startCall(threadKey);
  const handle = createRef<VoiceCompanionHandle>();
  await using screen = await render(<Companion threadKey={threadKey} handle={handle} {...call} />);
  const question = screen.getByText("What broke the build?");
  call.receive({
    type: "turn.done",
    turn: { id: "question", role: "user", transcript: "What broke the build?" },
  });
  await screen.getByRole("button", { name: "Show less" }).click();
  await expect.element(question).not.toBeInTheDocument();
  await act(() => handle.current?.expand());
  await expect.element(question).toBeVisible();
});

it("animates the resize grip only during audible assistant playback", async () => {
  const threadKey = "env:voice-companion-playback";
  using call = startCall(threadKey);
  const view = (speakerMuted: boolean) => (
    <Companion threadKey={threadKey} {...call} speakerMuted={speakerMuted} />
  );
  await using screen = await render(view(false));
  const grip = screen.getByRole("separator", { name: "Live voice" }).element();
  const animations = () => grip.getAnimations({ subtree: true });
  const playing = () => animations().some((animation) => animation.playState === "running");

  call.receive({ type: "delegation.created" });
  await expect.element(screen.getByRole("status")).toHaveTextContent("Thinking…");
  expect(animations()).toEqual([]);
  call.receive({ type: "turn.created", turn: { id: "reply", role: "assistant" } });
  call.receive({ type: "output_audio_buffer.started" });
  await expect.poll(playing).toBe(true);
  await screen.rerender(view(true));
  expect(animations()).toEqual([]);
  await screen.rerender(view(false));
  await expect.poll(playing).toBe(true);
  call.receive({ type: "output_audio_buffer.stopped" });
  await expect.poll(animations).toEqual([]);
});

it("animates the resize grip from the transcript when no playback events arrive", async () => {
  const threadKey = "env:voice-companion-transcript-only";
  using call = startCall(threadKey);
  const view = (speakerMuted: boolean) => (
    <Companion threadKey={threadKey} {...call} speakerMuted={speakerMuted} />
  );
  await using screen = await render(view(false));
  const separator = screen.getByRole("separator", { name: "Live voice" });
  const grip = separator.element();
  const animations = () => grip.getAnimations({ subtree: true });
  // Each word holds the speaking state for under a second, so keep talking while polling.
  const speak = () => call.receive({ type: "output_transcript.added" });

  call.connected();
  call.receive({ type: "session.started" });
  expect(animations()).toEqual([]);

  const seen = new Set<number>();
  await expect
    .poll(() => {
      speak();
      const bar = animations()[0]?.effect;
      if (bar instanceof KeyframeEffect && bar.target)
        seen.add(Math.round(bar.target.getBoundingClientRect().height));
      return seen.size;
    })
    .toBeGreaterThan(2);
  expect(call.session.getSnapshot().assistantPlaying).toBeFalsy();

  const height = Number(grip.getAttribute("aria-valuenow"));
  await act(() =>
    grip.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true })),
  );
  await expect.element(separator).toHaveAttribute("aria-valuenow", String(height + 24));

  await act(speak);
  await screen.rerender(view(true));
  expect(animations()).toEqual([]);
  await act(speak);
  await screen.rerender(view(false));
  expect(animations()).not.toEqual([]);
  await act(() => call.receive({ type: "output_audio_buffer.started" }));
  await act(() => call.receive({ type: "output_audio_buffer.stopped" }));
  expect(animations()).toEqual([]);
  await act(() => call.session.stop());
  expect(animations()).toEqual([]);
});

it("folds the agent's work between the spoken turns and keeps the reader's place", async () => {
  const threadKey = "env:voice-companion-work";
  using call = startCall(threadKey);
  const say = (id: string, role: "user" | "assistant", transcript: string) =>
    call.receive({ type: "turn.done", turn: { id, role, transcript } });
  const handle = createRef<VoiceCompanionHandle>();
  const view = (delegateActivity: readonly VoiceActivity[], investigating = false) => {
    const snapshot: LiveVoiceSnapshot = {
      ...call.session.getSnapshot(),
      delegateActivity,
      investigating,
    };
    return (
      // Bottom anchored, as the composer is.
      <div style={{ position: "fixed", bottom: 0, width: 380 }}>
        <VoiceCompanion
          ref={handle}
          threadKey={threadKey}
          snapshot={snapshot}
          speakerMuted={false}
          onDismiss={undefined}
        />
      </div>
    );
  };

  const at = (second: number) => `2026-01-01T00:00:0${second}.000Z`;
  onTestFinished(() => void vi.useRealTimers());
  vi.setSystemTime(at(0));
  say("question", "user", "What broke the build?");
  const createdAt = at(1);
  const shared = { groupId: "job", createdAt };
  const request = { ...shared, id: "ask", kind: "request", text: "what broke the build" } as const;
  const tool = { ...shared, id: "look", kind: "tool", text: "lookup_build" } as const;
  await using screen = await render(view([request, { ...tool, status: "running" }], true));
  const working = screen.getByRole("button", { name: "Working…" });
  await expect.element(working).toHaveAttribute("aria-expanded", "false");
  await working.click();
  await expect.element(screen.getByRole("button", { name: /lookup.build/i })).toBeDisabled();
  expect(screen.container.textContent?.match(/what broke the build/gi)).toHaveLength(1);
  await working.click();

  const completedAt = at(4);
  const detail = Array.from({ length: 30 }, (_, line) => `output ${line}`).join("\n");
  const note = Array.from({ length: 30 }, (_, line) => `Finding ${line}`).join("\n\n");
  const settled: readonly VoiceActivity[] = [
    { ...request, completedAt },
    { ...tool, status: "completed", detail },
    { ...shared, id: "note", kind: "response", text: note },
  ];
  vi.setSystemTime(at(5));
  say("answer", "assistant", "A missing import.");
  await screen.rerender(view(settled));
  const worked = screen.getByRole("button", { name: "Worked for 3s" });
  const answer = screen.getByText("A missing import.");
  await expect.element(answer).toBeInViewport();
  const order = worked.element().compareDocumentPosition(answer.element());
  expect(order & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

  // Opening a long block keeps its header on screen instead of jumping to the end.
  await worked.click();
  await expect.element(screen.getByText("Finding 29")).toBeInTheDocument();
  await expect.element(worked).toBeInViewport();
  await screen.getByRole("button", { name: /lookup.build/i }).click();
  await expect.element(screen.getByText(/output 0/)).toBeInViewport();

  // New speech leaves a reader who scrolled up alone, and follows again from the end.
  const top = () => worked.element().getBoundingClientRect().top;
  const before = top();
  await act(() => say("more", "assistant", "I can fix it."));
  await expect.element(screen.getByText("I can fix it.")).toBeInTheDocument();
  await vi.waitFor(() => expect(Math.abs(top() - before)).toBeLessThan(2));
  await screen.getByRole("button", { name: "Scroll to end" }).click();
  await expect.element(screen.getByText("I can fix it.")).toBeInViewport();
  await act(() => say("last", "user", "Please do."));
  await expect.element(screen.getByText("Please do.")).toBeInViewport();

  // Show work opens every block, even from a minimized transcript.
  await worked.click();
  await screen.getByRole("button", { name: "Show less" }).first().click();
  await act(() => handle.current?.showWork());
  await expect.element(worked).toHaveAttribute("aria-expanded", "true");
  await expect.element(screen.getByText("Finding 29")).toBeVisible();
  await expect
    .element(screen.getByRole("button", { name: "Scroll to end" }))
    .not.toBeInTheDocument();
});
