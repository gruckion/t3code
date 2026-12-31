import { encodeSpeechWav } from "@t3tools/shared/speech";
import { StrictMode } from "react";
import { describe, expect, it, vi } from "vite-plus/test";
import { cdp } from "vite-plus/test/browser";

import { act, render } from "../../../test/render";
import { VoiceGroup, VoiceSpeedButton, VoiceCopyButton } from "./VoiceMessage";
import { AudioPreview } from "./AudioPreview";

describe("AudioPreview", () => {
  it("cancels the metadata request when an audio chip closes", async () => {
    const session = cdp();
    const paused = vi.fn<(event: { networkId?: string }) => void>();
    const failed = vi.fn();
    session.on("Fetch.requestPaused", paused);
    session.on("Network.loadingFailed", failed);
    await session.send("Network.enable");
    try {
      await session.send("Fetch.enable", { patterns: [{ urlPattern: "*/pending-audio.mp3" }] });
      await using screen = await render(
        <StrictMode>
          <AudioPreview src="/pending-audio.mp3" name="pending-audio.mp3" compact />
        </StrictMode>,
      );
      await vi.waitFor(() => expect(paused).toHaveBeenCalledTimes(1), 10_000);
      const requestId = paused.mock.calls[0]![0].networkId;
      expect(requestId).toBeDefined();
      await screen.unmount();
      await vi.waitFor(() =>
        expect(failed).toHaveBeenCalledWith(expect.objectContaining({ requestId, canceled: true })),
      );
    } finally {
      session.off("Fetch.requestPaused", paused);
      session.off("Network.loadingFailed", failed);
      await session.send("Fetch.disable");
      await session.send("Network.disable");
    }
  });

  it("plays a paused compact audio chip from its renewed signed URL", async () => {
    const original =
      "data:audio/wav;base64,UklGRiUAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQEAAACA";
    const renewed = `${original}#renewed`;
    const preview = (src: string) => (
      <AudioPreview compact name="clip.wav" src={src} revision="clip-v1" />
    );
    await using screen = await render(preview(original));
    const audio = screen.container.querySelector("audio")!;
    await act(() => audio.dispatchEvent(new Event("loadedmetadata")));
    await screen.rerender(preview(renewed));
    const play = vi.spyOn(audio, "play").mockResolvedValue();
    await screen.getByRole("button", { name: "Play clip.wav" }).click();
    expect(play).toHaveBeenCalledOnce();
    expect(audio.getAttribute("src")).toBe(renewed);
  });
  it("plays the selected transcript phrase in the original recording and copies the whole note", async () => {
    const note = {
      phrases: [
        { start: 0, text: "Can you find the session where we talked about two-way voice chat?" },
        { start: 3.32, text: "I think it was back in December." },
        {
          start: 5.08,
          text: "Check what actually shipped in my daily build, and send me the link.",
        },
      ],
      peaks: Array.from({ length: 60 }, () => 0.5),
    };
    const source = "https://example.test/api/assets/signed/recording.wav";
    const request = vi.spyOn(window, "fetch").mockImplementation(async () => Response.json(note));
    using write = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue(undefined);
    const audioUrl = URL.createObjectURL(
      new Blob([encodeSpeechWav(new Float32Array(16000 * 9))], { type: "audio/wav" }),
    );
    try {
      await using screen = await render(
        <VoiceGroup ids={["note"]} text="">
          <AudioPreview
            attachmentId="note"
            compact
            variant="bubble"
            name="recording.wav"
            src={audioUrl}
            transcriptUrl={source}
            voice={{ duration: 8.57, peaks: undefined, remove: undefined }}
          />
          <div data-actions="">
            <VoiceSpeedButton />
            <VoiceCopyButton />
          </div>
        </VoiceGroup>,
      );
      const audio = screen.container.querySelector("audio")!;
      await vi.waitFor(() => expect(audio.readyState).toBeGreaterThan(0));
      const line = screen.getByRole("button", { name: note.phrases[1]!.text });
      await line.click();
      await vi.waitFor(() => expect(audio.paused).toBe(false));
      await expect.element(line).toHaveAttribute("aria-current", "true");
      expect(audio.currentTime).toBeGreaterThanOrEqual(3.3);
      expect(audio.currentTime).toBeLessThan(5);
      expect(screen.container.querySelectorAll('button[aria-label="Copy message"]')).toHaveLength(
        1,
      );
      expect(
        screen.container.querySelector('[data-actions] button[aria-label="Copy message"]'),
      ).toBeTruthy();
      expect(
        screen.container.querySelector('[data-actions] button[aria-label="Playback speed."]'),
      ).toBeTruthy();
      expect(screen.container.querySelector(".voice-note")?.textContent).not.toContain(
        "Voice note",
      );
      await screen.getByRole("button", { name: "Playback speed." }).click();
      expect(audio.playbackRate).toBe(1.25);
      await screen.getByRole("button", { name: "Pause recording" }).click();
      await screen.getByRole("button", { name: "Copy message" }).click();
      await vi.waitFor(() =>
        expect(write).toHaveBeenCalledWith(note.phrases.map((p) => p.text).join(" ")),
      );
    } finally {
      URL.revokeObjectURL(audioUrl);
      request.mockRestore();
    }
  });
});
