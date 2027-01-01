import * as Base64 from "effect/encoding/Base64";
import type { AudioPlayer, createAudioPlayer } from "expo-audio";

type CuePlayer = Pick<AudioPlayer, "play" | "pause" | "release" | "seekTo">;

// WebRTC owns the route and session. Keep each player until the call closes: releasing
// the last Expo session keeper between cues can deactivate the shared iOS session.
export function createVoiceCuePlayer(
  createPlayer: (...args: Parameters<typeof createAudioPlayer>) => CuePlayer,
) {
  let player: CuePlayer | undefined;
  let request = 0;
  let played = false;
  function prepare(wav: Uint8Array<ArrayBuffer>) {
    if (player) return;
    try {
      player = createPlayer(`data:audio/wav;base64,${Base64.encode(wav)}`, {
        keepAudioSessionActive: true,
        allowsExternalPlayback: false,
      });
    } catch {
      // The first play can retry if the audio session was not available yet.
    }
  }
  return {
    prepare,
    async play(wav: Uint8Array<ArrayBuffer>) {
      const current = ++request;
      try {
        prepare(wav);
        if (!player) return;
        if (played) {
          await player.seekTo(0);
          if (current !== request) return;
        }
        player.play();
        played = true;
      } catch {
        // A failed cue must never interrupt the call.
      }
    },
    stop() {
      request++;
      try {
        player?.pause(false);
      } catch {}
    },
    release() {
      request++;
      try {
        player?.release();
      } catch {}
      player = undefined;
      played = false;
    },
  };
}

// The 240 ms cue, plus time for it to start on a Bluetooth route.
const HANG_UP_MS = 300;

/**
 * Holds a call's teardown while its hang-up cue plays. CallKit and WebRTC own the audio session,
 * so ending either one sooner cuts the cue off. The caller must silence the call first.
 */
export function createHangUp() {
  let waiting: Array<() => void> | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  function finish() {
    clearTimeout(timer);
    const steps = waiting;
    waiting = undefined;
    for (const step of steps ?? []) step();
  }
  return {
    hold() {
      waiting = [];
      timer = setTimeout(finish, HANG_UP_MS);
    },
    /** Runs `step` after the cue, or now when none plays. */
    after(step: () => void) {
      if (waiting) waiting.push(step);
      else step();
    },
    /** Ends the hold now, for example because another call starts. */
    finish,
  };
}
