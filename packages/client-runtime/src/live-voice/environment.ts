import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { SPEECH_SYNTHESIS_MAX_TEXT, type ReadAloudSettings } from "@t3tools/contracts/readAloud";
import type { SpeechTranscriptionOptions } from "@t3tools/contracts/speech";
import { readAloudSpeech } from "@t3tools/shared/read-aloud";
import * as Effect from "effect/Effect";
import type { PreparedConnection } from "../connection/model.ts";
import type { createEnvironmentReadAloud } from "../readAloud.ts";
import {
  downloadEnvironmentSpeechModel,
  getEnvironmentSpeechModels,
  getSpeechModelDownloadOutcome,
} from "../voice-input/environment.ts";
import { openSpeechStream } from "../voice-input/stream.ts";

/** Moonshine Streaming Tiny: small and fast, with partial text while the user talks. */
export const LIVE_VOICE_SPEECH_MODEL_ID = "handy-computer/moonshine-streaming-tiny-gguf";

/**
 * Live voice's streaming model on the environment, downloaded first when missing. Undefined keeps
 * the environment's chosen model, when this one is not in its catalog or cannot be downloaded.
 */
export const prepareLiveVoiceModel = Effect.fn("clientRuntime.liveVoice.prepareModel")(
  function* (prepared: PreparedConnection) {
    const { models } = yield* getEnvironmentSpeechModels(prepared);
    const model = models.find(({ id }) => id === LIVE_VOICE_SPEECH_MODEL_ID);
    if (!model) return undefined;
    if (model.state === "installed") return model.id;
    const downloaded = yield* downloadEnvironmentSpeechModel(prepared, model.id);
    return getSpeechModelDownloadOutcome(downloaded, model.id) === "incomplete"
      ? undefined
      : model.id;
  },
  Effect.orElseSucceed(() => undefined),
);
import type { LiveVoiceClip, LiveVoiceStream, LiveVoiceStreamHandlers } from "./session.ts";

/**
 * Opens `/ws/voice` streams with voice activity for a live session. Resolves once the environment
 * accepted the stream, so the session can retry while the previous stream still holds its engine.
 */
export function openLiveVoiceStream(input: {
  /** A fresh `/ws/voice` URL with its one-use ticket. */
  readonly url: () => Promise<string>;
  readonly options: () => SpeechTranscriptionOptions;
  readonly canSend: () => boolean;
}) {
  return async (handlers: LiveVoiceStreamHandlers): Promise<LiveVoiceStream> => {
    const url = await input.url();
    handlers.signal.throwIfAborted();
    const ready = Promise.withResolvers<void>();
    let accepted = false;
    const stream = openSpeechStream({
      url,
      options: {
        ...input.options(),
        ...(handlers.speechModelId ? { speechModelId: handlers.speechModelId } : {}),
      },
      signal: handlers.signal,
      canSend: input.canSend,
      onText: handlers.onText,
      onVoiceActivity: handlers.onVoiceActivity,
      onReady: () => {
        accepted = true;
        ready.resolve();
      },
      onError: (error) => {
        if (accepted) handlers.onError(error);
        else ready.reject(error);
      },
    });
    await ready.promise;
    return stream;
  };
}

/**
 * The read-aloud settings a live session speaks with: the user's environment voice, or the
 * transcription environment's local model when read aloud is off or uses system voices.
 */
export function liveVoiceSpeechSettings(
  settings: ReadAloudSettings,
  fallbackEnvironmentId: EnvironmentId,
): ReadAloudSettings {
  if (settings.provider !== "off" && settings.provider !== "system" && settings.environmentId)
    return settings;
  return {
    ...settings,
    provider: "local",
    environmentId: fallbackEnvironmentId,
    ...(settings.provider === "local" ? {} : { model: "", voice: "" }),
  };
}

/** Speech for reply markdown on the read-aloud environment, cleaned there as read aloud is. */
export function createLiveVoiceSynthesizer(input: {
  readonly readAloud: Pick<ReturnType<typeof createEnvironmentReadAloud>, "start">;
  readonly settings: () => ReadAloudSettings;
}) {
  return async (markdown: string, signal: AbortSignal): Promise<LiveVoiceClip | null> => {
    const settings = input.settings();
    const speech = readAloudSpeech(markdown, settings.skipCodeBlocks);
    if (!speech.text.trim()) return null;
    const blocks = speech.blocks.map((block) => ({
      start: block.spokenStart,
      end: block.spokenEnd,
      markdown: block.markdown.length <= SPEECH_SYNTHESIS_MAX_TEXT ? block.markdown : "",
    }));
    const made = await input.readAloud.start(speech.text, settings, signal, blocks, undefined);
    return { url: made.url, text: speech.text, rate: made.rate(settings.speed) };
  };
}
