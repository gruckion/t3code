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
  return {
    async play(wav: Uint8Array<ArrayBuffer>) {
      const current = ++request;
      try {
        if (!player) {
          player = createPlayer(`data:audio/wav;base64,${Base64.encode(wav)}`, {
            keepAudioSessionActive: true,
            allowsExternalPlayback: false,
          });
        } else {
          await player.seekTo(0);
          if (current !== request) return;
        }
        player.play();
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
    },
  };
}
