import { expect, it, onTestFinished, vi } from "vite-plus/test";
import { createHangUp, createVoiceCuePlayer } from "./livePlayer";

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

it("tears a call down in order once its hang-up cue played, or at once without one", () => {
  vi.useFakeTimers();
  onTestFinished(() => void vi.useRealTimers());
  const steps: string[] = [];
  const quiet = createHangUp();
  quiet.after(() => steps.push("quiet"));
  expect(steps).toEqual(["quiet"]);

  const hangUp = createHangUp();
  hangUp.hold();
  hangUp.after(() => steps.push("media"));
  hangUp.after(() => steps.push("system call"));
  vi.advanceTimersByTime(240);
  expect(steps).toEqual(["quiet"]);
  hangUp.finish();
  vi.runAllTimers();
  expect(steps).toEqual(["quiet", "media", "system call"]);
});
