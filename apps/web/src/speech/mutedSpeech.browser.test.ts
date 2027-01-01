import { expect, it, vi } from "vite-plus/test";
import { fakeTimers } from "../../test/render";
import { watchMutedSpeech } from "./mutedSpeech";

it("hears speech on a local copy, ignores the speaker, and keeps the muted track disabled", async () => {
  await using resources = new AsyncDisposableStack();
  const context = new AudioContext();
  resources.defer(() => context.close());
  const remote = context.createMediaStreamDestination().stream;
  const track = context.createMediaStreamDestination().stream.getAudioTracks()[0]!;
  track.enabled = false;
  using clone = vi.spyOn(track, "clone");
  // Each tick reads the speaker before the microphone.
  const loudness = { microphone: 0.1, speaker: 0.1 };
  let speaker: AnalyserNode | undefined;
  using createSource = vi.spyOn(AudioContext.prototype, "createMediaStreamSource");
  using _samples = vi
    .spyOn(AnalyserNode.prototype, "getFloatTimeDomainData")
    .mockImplementation(function (this: AnalyserNode, samples) {
      speaker ??= this;
      samples.fill(this === speaker ? loudness.speaker : loudness.microphone);
    });
  resources.use(fakeTimers());
  const onSpeech = vi.fn();
  const stop = watchMutedSpeech({
    track,
    speaker: () => remote,
    cuePlaying: () => false,
    onSpeech,
  });

  vi.advanceTimersByTime(2_000);
  expect(onSpeech).not.toHaveBeenCalled();
  loudness.speaker = 0;
  vi.advanceTimersByTime(1_000);
  expect(onSpeech).toHaveBeenCalledOnce();

  const local: MediaStreamTrack = clone.mock.results[0]!.value;
  expect(createSource.mock.calls[0]![0].getAudioTracks()).toEqual([local]);
  expect(local.enabled).toBe(true);
  expect(track.enabled).toBe(false);
  stop();
  expect(local.readyState).toBe("ended");
  expect(track.readyState).toBe("live");
});
