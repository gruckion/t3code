import {
  READ_ALOUD_DEFAULT_MODEL_ID,
  READ_ALOUD_DEFAULT_VOICE_ID,
  ReadAloudError,
  type ReadAloudBlockKind,
  type ReadAloudEnvironmentKeys,
  type ReadAloudPrepareInput,
  type ReadAloudPrepareResult,
  type ReadAloudSegment,
  type ReadAloudSynthesizeInput,
  type ReadAloudSynthesizeResult,
} from "@t3tools/contracts";
import { plainSpeech, splitAtSentenceEnds, splitSpeechBlocks } from "@t3tools/shared/speechBlocks";
import * as Config from "effect/Config";
import * as Context from "effect/Context";
import * as Crypto from "effect/Crypto";
import * as DateTime from "effect/DateTime";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Hex from "effect/encoding/Hex";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import { HttpClient } from "effect/http";

import { issueReadAloudAudioUrl } from "../assets/AssetAccess.ts";
import * as ServerSecretStore from "../auth/ServerSecretStore.ts";
import * as ServerConfig from "../config.ts";
import { ServerSettingsService } from "../serverSettings.ts";
import { JEV_DEFAULT_API_URL, JEV_DEFAULT_MODEL } from "./cleaner/ai/ClassifierSettings.ts";
import type { ProviderSettings } from "./cleaner/ai/Provider.ts";
import * as SpeechCleaner from "./cleaner/engine/SpeechCleaner.ts";
import * as SpeechCleanerLive from "./cleaner/SpeechCleanerLive.ts";
import * as ElevenLabsClient from "./ElevenLabsClient.ts";
import {
  readAloudAudioPath,
  readAloudCacheDirectory,
  readAloudCacheKeyParts,
} from "./readAloudCachePaths.ts";
import { buildSpeechSegments } from "./speechSegments.ts";

const DEFAULT_LLM_BASE_URL = "https://api.openai.com/v1";
/** Block 0 starts playback, so it gets a short clean and falls back to the plain text. */
const FIRST_BLOCK_CLEAN_DEADLINE = "1500 millis";
const LATER_BLOCK_CLEAN_DEADLINE = "20 seconds";
const CLEAN_CONCURRENCY = 4;
const SYNTHESIZE_CONCURRENCY = 3;
const PREPARED_DOCUMENT_CAPACITY = 24;
const CONTEXT_CHARS = 600;
/**
 * Generation time grows with text length (about 3.5 ms per character), so long blocks are spoken
 * in chunks: the first plays while the next is generated.
 */
const CHUNK_CHARS = 400;
// multilingual_v2 accepts 10k characters per request.
const MAX_SPOKEN_CHARS = 9_500;
const CACHE_VERSION = 1;

const CachedSpeech = Schema.Struct({
  spokenText: Schema.String,
  durationSeconds: Schema.Finite,
  words: Schema.Array(
    Schema.Struct({
      spokenStart: Schema.Int,
      spokenEnd: Schema.Int,
      startSeconds: Schema.Finite,
      endSeconds: Schema.Finite,
    }),
  ),
});
const CachedSpeechJson = Schema.fromJsonString(CachedSpeech);
const decodeCachedSpeech = Schema.decodeUnknownOption(CachedSpeechJson);
const encodeCachedSpeech = Schema.encodeSync(CachedSpeechJson);

interface ResolvedSettings {
  readonly elevenLabsApiKey: Redacted.Redacted<string>;
  readonly voiceId: string;
  readonly modelId: string;
  readonly cleaner: ProviderSettings;
  /** Identifies the cleaner configuration; never leaves this process. */
  readonly cleanerFingerprint: string;
}

interface PreparedBlock {
  readonly kind: ReadAloudBlockKind;
  readonly sourceStart: number;
  readonly sourceEnd: number;
  readonly source: string;
  /** Uncleaned speech: the fallback and the context for neighbouring blocks. */
  readonly plain: string;
  readonly spoken: Deferred.Deferred<{
    readonly text: string;
    readonly segments: ReadonlyArray<ReadAloudSegment>;
  }>;
}

const nonEmpty = (value: Option.Option<string>) =>
  Option.filter(
    Option.map(value, (text) => text.trim()),
    (text) => text !== "",
  );

function clampSpokenText(text: string): string {
  if (text.length <= MAX_SPOKEN_CHARS) return text;
  const cut = text.slice(0, MAX_SPOKEN_CHARS);
  const boundary = cut.lastIndexOf(" ");
  return boundary > 0 ? cut.slice(0, boundary) : cut;
}

const isProse = (kind: ReadAloudBlockKind) =>
  kind === "paragraph" || kind === "heading" || kind === "listItem" || kind === "blockquote";

export class ReadAloud extends Context.Service<
  ReadAloud,
  {
    readonly prepare: (
      input: ReadAloudPrepareInput,
    ) => Effect.Effect<ReadAloudPrepareResult, ReadAloudError>;
    readonly synthesize: (
      input: ReadAloudSynthesizeInput,
    ) => Effect.Effect<ReadAloudSynthesizeResult, ReadAloudError>;
    readonly environmentKeys: ReadAloudEnvironmentKeys;
  }
>()("t3/speech/ReadAloud") {}

const make = Effect.gen(function* () {
  const serverSettings = yield* ServerSettingsService;
  const elevenLabs = yield* ElevenLabsClient.ElevenLabsClient;
  const httpClient = yield* HttpClient.HttpClient;
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const config = yield* ServerConfig.ServerConfig;
  const secretStore = yield* ServerSecretStore.ServerSecretStore;
  const crypto = yield* Crypto.Crypto;
  const sha256 = (parts: ReadonlyArray<string | number>) =>
    crypto
      .digest("SHA-256", new TextEncoder().encode(parts.join("\u0000")))
      .pipe(Effect.map(Hex.encode), Effect.orDie);
  const scope = yield* Effect.scope;
  const env = yield* Config.all({
    elevenLabsApiKey: Config.String("ELEVENLABS_API_KEY").pipe(Config.option),
    voiceId: Config.String("ELEVENLABS_VOICE_ID").pipe(Config.option),
    modelId: Config.String("ELEVENLABS_MODEL_ID").pipe(Config.option),
    jevApiKey: Config.String("TYPESAFE_API_KEY").pipe(Config.option),
    llmApiKey: Config.String("OPENAI_API_KEY").pipe(Config.option),
  }).pipe(Effect.orDie);
  const cacheDirectory = readAloudCacheDirectory(path, config.stateDir);
  const cleanerLock = yield* Semaphore.make(1);
  const synthesizeLimit = yield* Semaphore.make(SYNTHESIZE_CONCURRENCY);
  let cleaner: {
    readonly fingerprint: string;
    readonly service: SpeechCleaner.SpeechCleaner["Service"];
  } | null = null;
  // Insertion order is recency order: a hit moves its entry to the end.
  const documents = new Map<string, ReadonlyArray<PreparedBlock>>();

  const resolveSettings = Effect.fn("ReadAloud.resolveSettings")(function* () {
    const settings = (yield* serverSettings.getSettings.pipe(Effect.orDie)).readAloud;
    const setting = (value: string, fallback: Option.Option<string>) =>
      Option.orElse(nonEmpty(Option.some(value)), () => nonEmpty(fallback));
    const elevenLabsApiKey = setting(settings.elevenLabsApiKey, env.elevenLabsApiKey);
    const jevApiKey = setting(settings.jevApiKey, env.jevApiKey);
    if (Option.isNone(elevenLabsApiKey) || Option.isNone(jevApiKey)) {
      return yield* new ReadAloudError({ reason: "not-configured" });
    }
    const llmApiKey = setting(settings.llmApiKey, env.llmApiKey);
    const llmModel = settings.llmModel;
    const llmBaseUrl = settings.llmBaseUrl || DEFAULT_LLM_BASE_URL;
    const narration = Option.isSome(llmApiKey) && llmModel !== "";
    const cleanerSettings: ProviderSettings = {
      enabled: narration,
      codeEnabled: narration,
      hashEnabled: true,
      apiKey: Redacted.make(Option.isSome(llmApiKey) ? llmApiKey.value : ""),
      apiUrl: llmBaseUrl,
      model: llmModel,
      classifier: {
        apiKey: Redacted.make(jevApiKey.value),
        model: JEV_DEFAULT_MODEL,
        apiUrl: JEV_DEFAULT_API_URL,
      },
    };
    return {
      elevenLabsApiKey: Redacted.make(elevenLabsApiKey.value),
      voiceId: Option.getOrElse(
        setting(settings.voiceId, env.voiceId),
        () => READ_ALOUD_DEFAULT_VOICE_ID,
      ),
      modelId: Option.getOrElse(
        setting(settings.modelId, env.modelId),
        () => READ_ALOUD_DEFAULT_MODEL_ID,
      ),
      cleaner: cleanerSettings,
      cleanerFingerprint: yield* sha256([
        narration ? Redacted.value(cleanerSettings.apiKey) : "",
        llmBaseUrl,
        llmModel,
        jevApiKey.value,
      ]),
    } satisfies ResolvedSettings;
  });

  // Built once per configuration; old instances hold no resources beyond memory.
  const cleanerFor = (resolved: ResolvedSettings) =>
    cleanerLock.withPermits(1)(
      Effect.gen(function* () {
        if (cleaner?.fingerprint === resolved.cleanerFingerprint) return cleaner.service;
        const context = yield* Layer.buildWithScope(
          SpeechCleanerLive.layer(resolved.cleaner).pipe(
            Layer.provide(Layer.succeed(HttpClient.HttpClient, httpClient)),
          ),
          scope,
        ).pipe(
          Effect.tapError((error) =>
            Effect.logWarning("read aloud could not build the speech cleaner", {
              problem: error.problem,
            }),
          ),
          Effect.mapError(() => new ReadAloudError({ reason: "cleaner-failed" })),
        );
        const service = Context.get(context, SpeechCleaner.SpeechCleaner);
        cleaner = { fingerprint: resolved.cleanerFingerprint, service };
        return service;
      }),
    );

  const cleanBlock = (
    service: SpeechCleaner.SpeechCleaner["Service"],
    markdown: string,
    plain: string,
    first: boolean,
  ) =>
    service.replace(markdown).pipe(
      Effect.map((result) => ({ text: plainSpeech(result.text), narrated: result.narrated })),
      Effect.timeout(first ? FIRST_BLOCK_CLEAN_DEADLINE : LATER_BLOCK_CLEAN_DEADLINE),
      Effect.catchTags({ TimeoutError: () => Effect.succeed({ text: "", narrated: [] }) }),
      Effect.map((cleaned) => (cleaned.text === "" ? { text: plain, narrated: [] } : cleaned)),
    );

  const documentFor = Effect.fn("ReadAloud.documentFor")(function* (
    markdown: string,
    resolved: ResolvedSettings,
  ) {
    const key = yield* sha256([resolved.cleanerFingerprint, markdown]);
    const touch = () => {
      const existing = documents.get(key);
      if (existing === undefined) return null;
      documents.delete(key);
      documents.set(key, existing);
      return existing;
    };
    const cached = touch();
    if (cached !== null) return cached;
    const service = yield* cleanerFor(resolved);
    // Another request may have prepared it while the cleaner was built.
    const raced = touch();
    if (raced !== null) return raced;
    const blocks = splitSpeechBlocks(markdown).map((block): PreparedBlock => {
      const source = markdown.slice(block.sourceStart, block.sourceEnd);
      return { ...block, source, plain: plainSpeech(source), spoken: Deferred.makeUnsafe() };
    });
    documents.set(key, blocks);
    for (const stale of documents.keys()) {
      if (documents.size <= PREPARED_DOCUMENT_CAPACITY) break;
      documents.delete(stale);
    }
    // Block 0 starts first; the rest clean in parallel while it plays.
    yield* Effect.forEach(
      blocks,
      (block, index) =>
        cleanBlock(service, block.source, block.plain, index === 0).pipe(
          Effect.exit,
          Effect.flatMap((exit) => {
            const cleaned =
              exit._tag === "Success" ? exit.value : { text: block.plain, narrated: [] };
            return Deferred.succeed(block.spoken, {
              text: cleaned.text,
              segments: buildSpeechSegments({
                source: block.source,
                sourceStart: block.sourceStart,
                spokenText: cleaned.text,
                narrated: cleaned.narrated,
              }),
            });
          }),
        ),
      { concurrency: CLEAN_CONCURRENCY, discard: true },
    ).pipe(Effect.forkIn(scope));
    return blocks;
  });

  const readCached = Effect.fn("ReadAloud.readCached")(function* (cacheKey: string) {
    const audioPath = readAloudAudioPath(path, config.stateDir, cacheKey);
    if (audioPath === null) return Option.none();
    const metadataPath = path.join(cacheDirectory, `${cacheKey}.json`);
    // Touching marks the entry in use, so storage cleanup keeps it while its URL is live.
    const now = DateTime.toDateUtc(yield* DateTime.now);
    const present = yield* Effect.all([
      fileSystem.utimes(audioPath, now, now),
      fileSystem.utimes(metadataPath, now, now),
    ]).pipe(
      Effect.as(true),
      Effect.orElseSucceed(() => false),
    );
    if (!present) return Option.none();
    const raw = yield* fileSystem.readFileString(metadataPath).pipe(Effect.orElseSucceed(() => ""));
    return decodeCachedSpeech(raw);
  });

  const writeCached = Effect.fn("ReadAloud.writeCached")(function* (
    cacheKey: string,
    audio: Uint8Array,
    speech: typeof CachedSpeech.Type,
  ) {
    const audioPath = readAloudAudioPath(path, config.stateDir, cacheKey);
    if (audioPath === null) return;
    yield* fileSystem.makeDirectory(cacheDirectory, { recursive: true });
    const writeAtomically = Effect.fnUntraced(function* (target: string, bytes: Uint8Array) {
      const temporary = `${target}.${yield* crypto.randomUUIDv4()}.tmp`;
      yield* fileSystem.writeFile(temporary, bytes);
      yield* fileSystem.rename(temporary, target);
    });
    yield* writeAtomically(audioPath, audio);
    // Written last: a cache hit needs both files, so a crash in between reads as a miss.
    yield* writeAtomically(
      path.join(cacheDirectory, `${cacheKey}.json`),
      new TextEncoder().encode(encodeCachedSpeech(speech)),
    );
  });

  // Written when a reply's last chunk is spoken, so every chunk before it is cached too.
  const replyMarkerPath = (markdown: string, resolved: ResolvedSettings) =>
    sha256([
      CACHE_VERSION,
      resolved.voiceId,
      resolved.modelId,
      resolved.cleanerFingerprint,
      markdown,
    ]).pipe(Effect.map((key) => path.join(cacheDirectory, `${key}.reply`)));

  const prepare: ReadAloud["Service"]["prepare"] = Effect.fn("ReadAloud.prepare")(
    function* (input) {
      const resolved = yield* resolveSettings();
      const blocks = yield* documentFor(input.markdown, resolved);
      const cached = yield* fileSystem
        .exists(yield* replyMarkerPath(input.markdown, resolved))
        .pipe(Effect.orElseSucceed(() => false));
      return {
        blocks: blocks.map(({ kind, sourceStart, sourceEnd }) => ({
          kind,
          sourceStart,
          sourceEnd,
        })),
        spokenChars: blocks.reduce((total, block) => total + block.plain.length, 0),
        cached,
      };
    },
  );

  const speak = (
    resolved: ResolvedSettings,
    text: string,
    previousText: string,
    nextText: string,
  ) =>
    elevenLabs
      .synthesize({
        apiKey: resolved.elevenLabsApiKey,
        voiceId: resolved.voiceId,
        modelId: resolved.modelId,
        text,
        ...(previousText ? { previousText } : {}),
        ...(nextText ? { nextText } : {}),
      })
      .pipe(
        // The provider error holds the request, API key header included; only the status
        // crosses to clients and logs.
        Effect.catchTags({
          ElevenLabsRateLimitedError: () =>
            Effect.fail(new ReadAloudError({ reason: "rate-limited", status: 429 })),
          ElevenLabsRequestError: (error) =>
            Effect.logWarning("read aloud speech request failed", { status: error.status }).pipe(
              Effect.andThen(
                Effect.fail(
                  new ReadAloudError({
                    reason: "provider-failed",
                    ...(error.status === undefined ? {} : { status: error.status }),
                  }),
                ),
              ),
            ),
        }),
      );

  const synthesize: ReadAloud["Service"]["synthesize"] = Effect.fn("ReadAloud.synthesize")(
    function* (input) {
      const chunkIndex = input.chunkIndex ?? 0;
      yield* Effect.annotateCurrentSpan({
        "readAloud.blockIndex": input.blockIndex,
        "readAloud.chunkIndex": chunkIndex,
        "readAloud.regenerate": input.regenerate === true,
      });
      const resolved = yield* resolveSettings();
      const blocks = yield* documentFor(input.markdown, resolved);
      const block = blocks[input.blockIndex];
      if (block === undefined) {
        return yield* Effect.die(new RangeError("read aloud block index is out of range"));
      }
      const { text: spokenText, segments } = yield* Deferred.await(block.spoken);
      const chunks = splitAtSentenceEnds(spokenText, CHUNK_CHARS);
      const chunk = chunks[chunkIndex];
      if (chunk === undefined) {
        return yield* Effect.die(new RangeError("read aloud chunk index is out of range"));
      }
      const chunkStart = chunk[0];
      const chunkText = clampSpokenText(spokenText.slice(chunkStart, chunk[1]));
      const chunkTextAt = (index: number) => {
        const range = chunks[index];
        return range === undefined ? "" : spokenText.slice(range[0], range[1]);
      };
      const blockContext = (index: number) => {
        const neighbour = blocks[index];
        return neighbour !== undefined && isProse(neighbour.kind) ? neighbour.plain : "";
      };
      const lastChunk = chunkIndex === chunks.length - 1;
      const previousText = (
        chunkIndex > 0 ? chunkTextAt(chunkIndex - 1) : blockContext(input.blockIndex - 1)
      ).slice(-CONTEXT_CHARS);
      const nextText = (
        lastChunk ? blockContext(input.blockIndex + 1) : chunkTextAt(chunkIndex + 1)
      ).slice(0, CONTEXT_CHARS);
      const cacheKey = yield* sha256([
        CACHE_VERSION,
        ...readAloudCacheKeyParts({
          voiceId: resolved.voiceId,
          modelId: resolved.modelId,
          outputFormat: ElevenLabsClient.ELEVENLABS_OUTPUT_FORMAT,
          text: chunkText,
          previousText,
          nextText,
        }),
      ]);
      const cached = input.regenerate === true ? Option.none() : yield* readCached(cacheKey);
      const speech = Option.isSome(cached)
        ? cached.value
        : yield* synthesizeLimit.withPermits(1)(
            Effect.gen(function* () {
              const generated = yield* speak(resolved, chunkText, previousText, nextText);
              const entry = {
                spokenText: chunkText,
                ...ElevenLabsClient.alignmentWords(chunkText, generated),
              };
              yield* writeCached(cacheKey, generated.audio, entry).pipe(
                Effect.catch((cause) =>
                  Effect.logWarning("read aloud could not cache speech audio", { cause }),
                ),
              );
              return entry;
            }),
          );
      if (lastChunk && input.blockIndex === blocks.length - 1) {
        yield* Effect.gen(function* () {
          yield* fileSystem.makeDirectory(cacheDirectory, { recursive: true });
          yield* fileSystem.writeFileString(yield* replyMarkerPath(input.markdown, resolved), "");
        }).pipe(
          Effect.catch((cause) =>
            Effect.logWarning("read aloud could not mark the reply cached", { cause }),
          ),
        );
      }
      const audioUrl = yield* issueReadAloudAudioUrl(cacheKey).pipe(
        Effect.provideService(ServerSecretStore.ServerSecretStore, secretStore),
        Effect.orDie,
      );
      return {
        spokenText,
        chunkIndex,
        chunkCount: chunks.length,
        chunkStart,
        chunkEnd: chunkStart + chunkText.length,
        audioUrl: audioUrl.relativeUrl,
        durationSeconds: speech.durationSeconds,
        words: speech.words.map((word) => ({
          ...word,
          spokenStart: word.spokenStart + chunkStart,
          spokenEnd: word.spokenEnd + chunkStart,
        })),
        segments,
      };
    },
  );

  const environmentKeys = {
    elevenLabsApiKey: Option.isSome(nonEmpty(env.elevenLabsApiKey)),
    jevApiKey: Option.isSome(nonEmpty(env.jevApiKey)),
    llmApiKey: Option.isSome(nonEmpty(env.llmApiKey)),
  };

  return ReadAloud.of({ prepare, synthesize, environmentKeys });
});

export const layer = Layer.effect(ReadAloud, make).pipe(Layer.provide(ElevenLabsClient.layer));
