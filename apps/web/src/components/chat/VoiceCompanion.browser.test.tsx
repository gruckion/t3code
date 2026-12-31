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
    receive: (event: object) => events?.data(JSON.stringify(event)),
    [Symbol.dispose]: () => session.stop(),
  };
}

function Companion({
  threadKey,
  session,
  handle,
}: { threadKey: string; handle?: Ref<VoiceCompanionHandle> } & ReturnType<typeof startCall>) {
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
          onDismiss={snapshot.state === "off" ? () => setOpen(false) : undefined}
        />
      )}
    </div>
  );
}

it("shows thinking only while investigating, then keeps the ended call until dismissed", async () => {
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
  const grip = screen
    .getByRole("separator", { name: "Live voice" })
    .element()
    .getBoundingClientRect();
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
