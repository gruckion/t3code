import { expect, it, vi } from "vite-plus/test";
import { createVoiceCuePlayer } from "./livePlayer";

it("keeps the call audio session active and cancels a cue stopped during rewind", async () => {
  const player = { play: vi.fn(), pause: vi.fn(), release: vi.fn(), seekTo: vi.fn(async () => {}) };
  const create = vi.fn(() => player);
  const cue = createVoiceCuePlayer(create);
  const wav = new Uint8Array([1, 2]);
  cue.prepare(wav);
  expect(player.play).not.toHaveBeenCalled();
  await cue.play(wav);
  expect(player.seekTo).not.toHaveBeenCalled();
  expect(create).toHaveBeenCalledWith("data:audio/wav;base64,AQI=", {
    keepAudioSessionActive: true,
    allowsExternalPlayback: false,
  });
  const replay = cue.play(wav);
  cue.stop();
  await replay;
  expect(player.play).toHaveBeenCalledOnce();
  expect(player.pause).toHaveBeenCalledWith(false);
  await cue.play(wav);
  expect(create).toHaveBeenCalledOnce();
  expect(player.play).toHaveBeenCalledTimes(2);
  cue.release();
  expect(player.release).toHaveBeenCalledOnce();
});
