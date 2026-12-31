import "~/index.css";

import { createRealtimeSession, type VoiceEvents } from "@t3tools/client-runtime/live-voice";
import { createRef, useState, type Ref, useSyncExternalStore } from "react";
import { expect, it, vi } from "vite-plus/test";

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
