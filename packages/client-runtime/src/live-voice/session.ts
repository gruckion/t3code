// oxlint-disable effecttsgo/global-timers -- The live loop runs in web and React Native clients, outside an Effect runtime.
import type { SpeechStreamText, SpeechVoiceActivity } from "@t3tools/contracts/speech";

/**
 * `listening`: waiting for, or hearing, the user. `working`: a message was sent and the agent has
 * nothing to say yet. `speaking`: a reply plays. `interrupted`: the user talked over a reply and
 * their next message is not sent yet. `off`: the microphone is released.
 */
export type LiveVoiceState =
  | "off"
  | "preparing"
  | "listening"
  | "working"
  | "speaking"
  | "interrupted";

/**
 * The microphone. `start` opens it with echo cancellation, noise suppression and gain control,
 * so the loop hears the user over its own replies, and then calls `onPcm16k` with 16 kHz mono
 * float PCM in [-1, 1] (the `/ws/voice` wire format) until `stop`. A rejected `start` ends the
 * session with its error.
 */
export type LiveVoiceAudioSource = {
  readonly start: (onPcm16k: (chunk: Float32Array) => void) => Promise<void>;
  readonly stop: () => void;
};

/** Speech for part of a reply: its audio, the text it says, and the playback rate to use. */
export type LiveVoiceClip = { readonly url: string; readonly text: string; readonly rate: number };

/**
 * Plays reply clips back to back, through the same audio session as the microphone so the
 * platform's echo canceller can remove them from what it hears.
 */
export type LiveVoicePlayer = {
  /** Queues a clip after those already queued. */
  readonly enqueue: (clip: LiveVoiceClip) => void;
  /** Stops the clip playing now and drops the queue; no events follow for them. */
  readonly stop: () => void;
  /**
   * Reports each clip, in queue order, as it starts playing and once it has ended or failed;
   * returns the unsubscribe.
   */
  readonly onSpokenText: (
    listener: (event: { readonly text: string; readonly phase: "start" | "end" }) => void,
  ) => () => void;
};

/** One open `/ws/voice` stream, as `openSpeechStream` returns it. */
export type LiveVoiceStream = {
  readonly feed: (pcm: Float32Array) => void;
  readonly finish: () => Promise<string>;
  readonly cancel: () => void;
};

export type LiveVoiceStreamHandlers = {
  readonly signal: AbortSignal;
  /** The model `prepareModel` chose; undefined keeps the environment's chosen model. */
  readonly speechModelId: string | undefined;
  readonly onText: (text: SpeechStreamText) => void;
  readonly onVoiceActivity: (state: SpeechVoiceActivity) => void;
  readonly onError: (error: Error) => void;
};

/** An agent reply in the thread, in thread order. */
export type LiveVoiceReply = {
  readonly id: string;
  readonly markdown: string;
  readonly streaming: boolean;
};

export type LiveVoiceThread = {
  readonly running: boolean;
  readonly replies: ReadonlyArray<LiveVoiceReply>;
};

export type LiveVoiceDependencies = {
  readonly audioSource: LiveVoiceAudioSource;
  readonly player: LiveVoicePlayer;
  /** Readies the streams' speech model before the microphone opens; see `prepareLiveVoiceModel`. */
  readonly prepareModel: () => Promise<string | undefined>;
  /** Opens a `/ws/voice` stream that reports voice activity; see `openLiveVoiceStream`. */
  readonly openStream: (handlers: LiveVoiceStreamHandlers) => Promise<LiveVoiceStream>;
  /** Makes speech for reply markdown, or null when it says nothing; see `createLiveVoiceSynthesizer`. */
  readonly synthesize: (markdown: string, signal: AbortSignal) => Promise<LiveVoiceClip | null>;
  /** Sends a user message to the thread, queued behind a running turn. */
  readonly send: (text: string) => Promise<void>;
};

export type VoiceActivity = {
  readonly id: string;
  readonly kind: "request" | "tool" | "response";
  readonly text: string;
  readonly status?: string;
  readonly detail?: string;
  readonly groupId?: string;
  readonly afterMessageId?: string | null;
  readonly createdAt?: string;
  readonly completedAt?: string;
};

export type LiveVoiceSnapshot = {
  readonly state: LiveVoiceState;
  /** What the user is saying now. */
  readonly transcript: SpeechStreamText;
  readonly muted: boolean;
  readonly mutedSpeechAt?: number | undefined;
  readonly investigating?: boolean;
  /** Remote speech in the output buffer, independent of local microphone activity. */
  readonly assistantPlaying?: boolean;
  readonly delegateActivity?: readonly VoiceActivity[];
  readonly error: string | null;
  /** Replies the user talked over: reply id to the markdown offset where the unspoken rest starts. */
  readonly interrupted: ReadonlyMap<string, number>;
};

/** Silence after the environment's speech end (itself ~250 ms of quiet) that ends the user's turn. */
export const LIVE_VOICE_END_OF_TURN_MS = 450;
// The environment caps a stream at five minutes of audio; quiet streams are replaced before that.
const STREAM_ROTATE_SAMPLES = 16_000 * 240;
const PENDING_AUDIO_SAMPLES = 16_000 * 10;
const STREAM_RETRIES = 5;

const EMPTY_TEXT: SpeechStreamText = { committed: "", tentative: "" };

// Streaming engines can join segments with no space between them, as in "added?and".
const spaceSentences = (text: string) => text.replace(/([?!])(?=\p{L})|(\.)(?=\p{Lu})/gu, "$1$2 ");

/** Stream text with a space after each sentence and between its committed and tentative parts. */
export function liveVoiceSpacedText(text: SpeechStreamText): SpeechStreamText {
  const committed = spaceSentences(text.committed);
  const tentative = spaceSentences(text.tentative);
  const gap = committed && tentative && !/\s$/.test(committed) && !/^\s/.test(tentative);
  return { committed, tentative: gap ? ` ${tentative}` : tentative };
}

/**
 * Where reply markdown can be cut for speech: after the last finished sentence or paragraph
 * outside a code fence, or its end once `final`. Returns `from` when nothing new is finished.
 */
export function liveVoiceSpeakableEnd(markdown: string, from: number, final: boolean) {
  if (final) return markdown.length;
  let end = from;
  let fenced = false;
  for (let index = 0; index < markdown.length; index++) {
    if (
      (index === 0 || markdown[index - 1] === "\n") &&
      (markdown.startsWith("```", index) || markdown.startsWith("~~~", index))
    ) {
      fenced = !fenced;
      if (!fenced) {
        const lineEnd = markdown.indexOf("\n", index);
        if (lineEnd !== -1 && lineEnd + 1 > end) end = lineEnd + 1;
      }
      continue;
    }
    if (fenced || index + 1 <= end) continue;
    const char = markdown[index];
    const next = markdown[index + 1];
    if (char === "\n" && next === "\n") end = index + 2;
    else if (
      (char === "." || char === "!" || char === "?") &&
      next !== undefined &&
      /\s/.test(next) &&
      !/\d/.test(markdown[index - 1] ?? "")
    )
      end = index + 1;
  }
  return end;
}

const errorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** The last sentence of spoken text, shortened from the front. */
function lastSentence(text: string) {
  const sentences = text
    .trim()
    .split(/(?<=[.!?])\s+/)
    .filter((sentence) => sentence.trim() !== "");
  const last = (sentences.at(-1) ?? "").trim();
  return last.length > 160 ? `…${last.slice(-160)}` : last;
}

/** The message sent for `text` after the user talked over a reply, so the agent knows what they heard. */
function liveVoiceInterruptedMessage(heard: string | null, text: string) {
  return heard
    ? `[You were interrupted after: "${heard}"]\n\n${text}`
    : `[You were interrupted before your reply was read aloud]\n\n${text}`;
}

type QueuedClip = {
  readonly replyId: string;
  readonly start: number;
  readonly end: number;
  readonly text: string;
};

/**
 * A hands-free conversation with a thread: the microphone stays open, each pause after speech
 * sends what the user said, replies are read aloud as they stream, and talking over a reply stops
 * it. Platforms supply the microphone, the player, the stream, synthesis and sending.
 */
export function createLiveVoiceSession(dependencies: LiveVoiceDependencies) {
  let snapshot: LiveVoiceSnapshot = {
    state: "off",
    transcript: EMPTY_TEXT,
    muted: false,
    error: null,
    interrupted: new Map(),
  };
  const listeners = new Set<() => void>();
  let lifetime: AbortController | null = null;
  let stream: LiveVoiceStream | null = null;
  let streamOwner: AbortController | null = null;
  let streamSamples = 0;
  let pending: Float32Array[] = [];
  let pendingSamples = 0;
  let preparing = false;
  let speechModelId: string | undefined;
  let opening = false;
  let finishing = false;
  let userSpeaking = false;
  let endTimer: ReturnType<typeof setTimeout> | undefined;
  let thread: LiveVoiceThread = { running: false, replies: [] };
  const ignored = new Set<string>();
  const queuedUpTo = new Map<string, number>();
  // After the user talks over a reply, nothing more is read until they send again.
  let silenced = false;
  let bargedIn = false;
  let heard: string | null = null;
  let interruptedNote = false;
  let sending = false;
  let speech = new AbortController();
  let synthesizing = 0;
  let synthesis: Promise<void> = Promise.resolve();
  const clips: QueuedClip[] = [];
  let playing: QueuedClip | null = null;
  let unsubscribePlayer: (() => void) | null = null;

  const derive = (transcript: SpeechStreamText): LiveVoiceState => {
    if (!lifetime) return "off";
    if (preparing) return "preparing";
    if (bargedIn) return "interrupted";
    if (userSpeaking || transcript.committed || transcript.tentative) return "listening";
    if (clips.length || synthesizing) return "speaking";
    if (sending || finishing || thread.running) return "working";
    return "listening";
  };
  const publish = (patch: Partial<LiveVoiceSnapshot> = {}) => {
    const merged = { ...snapshot, ...patch };
    const next = { ...merged, state: derive(merged.transcript) };
    // Thread updates arrive on every render; only a real change may re-render listeners.
    if (
      next.state === snapshot.state &&
      next.transcript === snapshot.transcript &&
      next.muted === snapshot.muted &&
      next.error === snapshot.error &&
      next.interrupted === snapshot.interrupted
    )
      return;
    snapshot = next;
    for (const listener of listeners) listener();
  };

  const fail = (error: unknown) => {
    stop();
    publish({ error: errorMessage(error) });
  };

  const openNextStream = async (attempt = 0): Promise<void> => {
    const owner = lifetime;
    if (!owner || preparing || stream || opening) return;
    opening = true;
    const controller = new AbortController();
    streamOwner = controller;
    try {
      const opened = await dependencies.openStream({
        signal: controller.signal,
        speechModelId,
        onText: (text) => {
          if (streamOwner === controller) publish({ transcript: liveVoiceSpacedText(text) });
        },
        onVoiceActivity: (state) => {
          if (streamOwner === controller) voiceActivity(state);
        },
        onError: () => {
          if (streamOwner !== controller || finishing) return;
          replaceStream();
        },
      });
      if (lifetime !== owner || streamOwner !== controller) {
        opened.cancel();
        return;
      }
      stream = opened;
      streamSamples = 0;
      for (const chunk of pending) opened.feed(chunk);
      streamSamples += pendingSamples;
      pending = [];
      pendingSamples = 0;
    } catch (error) {
      if (lifetime !== owner) return;
      // The previous stream can hold the environment's speech engine for a moment after it ends.
      if (attempt + 1 >= STREAM_RETRIES) return fail(error);
      opening = false;
      await new Promise((resolve) => setTimeout(resolve, 300 * (attempt + 1)));
      return openNextStream(attempt + 1);
    } finally {
      opening = false;
    }
  };

  const replaceStream = () => {
    streamOwner?.abort();
    streamOwner = null;
    stream?.cancel();
    stream = null;
    userSpeaking = false;
    bargedIn = false;
    clearTimeout(endTimer);
    publish({ transcript: EMPTY_TEXT });
    void openNextStream();
  };

  const onPcm = (chunk: Float32Array) => {
    if (!lifetime || snapshot.muted) return;
    if (stream) {
      stream.feed(chunk);
      streamSamples += chunk.length;
      if (
        streamSamples > STREAM_ROTATE_SAMPLES &&
        !userSpeaking &&
        !finishing &&
        !snapshot.transcript.committed &&
        !snapshot.transcript.tentative
      )
        replaceStream();
      return;
    }
    pending.push(chunk);
    pendingSamples += chunk.length;
    while (pendingSamples > PENDING_AUDIO_SAMPLES && pending.length > 1)
      pendingSamples -= pending.shift()!.length;
  };

  const voiceActivity = (state: SpeechVoiceActivity) => {
    clearTimeout(endTimer);
    if (state === "speech-start") {
      userSpeaking = true;
      if (!silenced && (clips.length || synthesizing)) bargeIn();
      publish();
      return;
    }
    userSpeaking = false;
    endTimer = setTimeout(endTurn, LIVE_VOICE_END_OF_TURN_MS);
    publish();
  };

  const bargeIn = () => {
    silenced = true;
    bargedIn = true;
    speech.abort();
    speech = new AbortController();
    synthesizing = 0;
    synthesis = Promise.resolve();
    dependencies.player.stop();
    // The rest of this turn's replies stay unread, even once the user sends again.
    for (const reply of thread.replies) ignored.add(reply.id);
    const first = playing ?? clips[0];
    const interrupted = new Map(snapshot.interrupted);
    if (first) interrupted.set(first.replyId, playing ? playing.end : first.start);
    heard = playing ? lastSentence(playing.text) : null;
    interruptedNote = true;
    clips.length = 0;
    playing = null;
    publish({ interrupted });
  };

  const endTurn = () => {
    const current = stream;
    if (!lifetime || !current || userSpeaking) return;
    stream = null;
    streamOwner = null;
    finishing = true;
    publish();
    void current
      .finish()
      .catch(() => "")
      .then((text) => {
        finishing = false;
        if (!lifetime) return;
        const said = spaceSentences(text).trim();
        bargedIn = false;
        if (said) {
          const message = interruptedNote ? liveVoiceInterruptedMessage(heard, said) : said;
          interruptedNote = false;
          heard = null;
          silenced = false;
          sending = true;
          void dependencies
            .send(message)
            .catch((error: unknown) => publish({ error: errorMessage(error) }))
            .finally(() => {
              sending = false;
              publish();
            });
        }
        publish({ transcript: EMPTY_TEXT });
        void openNextStream();
      });
  };

  const speakReply = (reply: LiveVoiceReply) => {
    const from = queuedUpTo.get(reply.id) ?? 0;
    const end = liveVoiceSpeakableEnd(reply.markdown, from, !reply.streaming);
    if (end <= from) return;
    queuedUpTo.set(reply.id, end);
    if (silenced) return;
    const markdown = reply.markdown.slice(from, end);
    if (!markdown.trim()) return;
    const signal = speech.signal;
    synthesizing++;
    const made = dependencies.synthesize(markdown, signal).catch((error: unknown) => {
      if (!signal.aborted) publish({ error: errorMessage(error) });
      return null;
    });
    synthesis = synthesis.then(async () => {
      const clip = await made;
      if (signal.aborted) return;
      synthesizing--;
      if (clip) {
        clips.push({ replyId: reply.id, start: from, end, text: clip.text });
        dependencies.player.enqueue(clip);
      }
      publish();
    });
  };

  const onSpokenText = (event: { readonly text: string; readonly phase: "start" | "end" }) => {
    if (!lifetime) return;
    if (event.phase === "start") {
      playing = clips[0] ?? null;
      return;
    }
    clips.shift();
    playing = null;
    publish();
  };

  const start = async (initial: LiveVoiceThread) => {
    if (lifetime) return;
    const owner = new AbortController();
    lifetime = owner;
    thread = initial;
    ignored.clear();
    queuedUpTo.clear();
    for (const reply of initial.replies) ignored.add(reply.id);
    silenced = false;
    bargedIn = false;
    interruptedNote = false;
    heard = null;
    speech = new AbortController();
    unsubscribePlayer = dependencies.player.onSpokenText(onSpokenText);
    preparing = true;
    publish({ error: null, transcript: EMPTY_TEXT, interrupted: new Map(), muted: false });
    // A failure here only costs live voice its own model; the chosen one still transcribes.
    const model = await dependencies.prepareModel().catch(() => undefined);
    if (lifetime !== owner) return;
    preparing = false;
    speechModelId = model;
    publish();
    try {
      await dependencies.audioSource.start(onPcm);
    } catch (error) {
      if (lifetime === owner) fail(error);
      return;
    }
    if (lifetime !== owner) return;
    await openNextStream();
  };

  const stop = () => {
    if (!lifetime) return;
    lifetime.abort();
    lifetime = null;
    preparing = false;
    clearTimeout(endTimer);
    streamOwner?.abort();
    streamOwner = null;
    stream?.cancel();
    stream = null;
    pending = [];
    pendingSamples = 0;
    userSpeaking = false;
    finishing = false;
    bargedIn = false;
    speech.abort();
    synthesizing = 0;
    synthesis = Promise.resolve();
    clips.length = 0;
    playing = null;
    unsubscribePlayer?.();
    unsubscribePlayer = null;
    dependencies.player.stop();
    dependencies.audioSource.stop();
    publish({ transcript: EMPTY_TEXT, muted: false });
  };

  return {
    getSnapshot: () => snapshot,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    start,
    stop,
    /** While muted the microphone's audio is dropped; what the user was saying is discarded. */
    setMuted: (muted: boolean) => {
      if (!lifetime || muted === snapshot.muted) return;
      publish({ muted });
      if (muted) replaceStream();
    },
    /** The thread's run state and replies, each time they change. */
    updateThread: (next: LiveVoiceThread) => {
      thread = next;
      if (!lifetime) return;
      for (const reply of next.replies) if (!ignored.has(reply.id)) speakReply(reply);
      publish();
    },
  };
}

export type LiveVoiceSession = ReturnType<typeof createLiveVoiceSession>;
