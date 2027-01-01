import "~/index.css";

import { expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

import { render } from "../../../test/render";
import { VoiceCallbackDialog } from "./VoiceCallbackDialog";

it("does not answer a call from keys typed as it appears", async () => {
  const prompt = { id: "1", reason: "The build finished", answer: vi.fn(), decline: vi.fn() };
  await using screen = await render(<VoiceCallbackDialog prompt={prompt} />);
  await expect.element(screen.getByText("The build finished")).toBeVisible();
  await expect.element(screen.getByRole("alertdialog", { name: "Live voice" })).toHaveFocus();
  await userEvent.keyboard(" {Enter}");
  expect(prompt.answer).not.toHaveBeenCalled();
  expect(prompt.decline).not.toHaveBeenCalled();
  await screen.getByRole("button", { name: "Answer" }).click();
  expect(prompt.answer).toHaveBeenCalledOnce();
  await screen.getByRole("button", { name: "Decline" }).click();
  expect(prompt.decline).toHaveBeenCalledOnce();
});
