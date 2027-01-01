import "~/index.css";

import type { LiveVoiceSnapshot } from "@t3tools/client-runtime/live-voice";
import { expect, it } from "vite-plus/test";

import { render } from "../../../test/render";
import { AstraTimeline } from "./AstraPane";

type Activity = NonNullable<LiveVoiceSnapshot["delegateActivity"]>;

const view = (delegateActivity: Activity, investigating = false) => (
  <div style={{ height: 400, width: 480 }}>
    <AstraTimeline
      threadKey="env:astra-pane"
      snapshot={{
        state: "listening",
        muted: false,
        transcript: { committed: "", tentative: "" },
        error: null,
        interrupted: new Map(),
        delegateActivity,
        investigating,
      }}
    />
  </div>
);

it("shows the delegate's conversation as a read-only thread and follows new replies", async () => {
  await using screen = await render(view([]));
  await expect.element(screen.getByText("No activity yet.")).toBeVisible();

  const request = { id: "ask", kind: "request", text: "What broke the build?" } as const;
  const tool = { id: "look", kind: "tool", text: "lookup_build" } as const;
  await screen.rerender(view([request, { ...tool, status: "running" }], true));
  await expect.element(screen.getByText("What broke the build?")).toBeVisible();
  await expect.element(screen.getByText(/lookup.build/i).first()).toBeVisible();

  const settled = [
    request,
    { ...tool, status: "completed" },
    { id: "reply", kind: "response", text: "A **missing import**.\n\n- `app.ts`" },
  ] as const;
  await screen.rerender(view([...settled]));
  await expect.element(screen.getByText("missing import")).toHaveProperty("tagName", "STRONG");
  await expect.element(screen.getByRole("listitem")).toHaveTextContent("app.ts");
  expect(screen.container.textContent).not.toMatch(/invalid date|NaN/i);

  const long = Array.from({ length: 40 }, (_, line) => `Paragraph ${line}`).join("\n\n");
  await screen.rerender(
    view([
      ...settled,
      { id: "ask-2", kind: "request", text: "Explain it" },
      { id: "reply-2", kind: "response", text: long },
    ]),
  );
  await expect.element(screen.getByText("Paragraph 39")).toBeInViewport();

  await screen.rerender(view([...settled]));
  // The tool call folds under the finished reply, as in a thread, and opens again.
  await screen.getByRole("button", { name: "Worked" }).click();
  await expect.element(screen.getByText(/lookup.build/i).first()).toBeVisible();
  await expect.element(screen.getByRole("textbox")).not.toBeInTheDocument();
});
