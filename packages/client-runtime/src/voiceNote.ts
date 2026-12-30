import * as Schema from "effect/Schema";

export const voiceNoteBars = Array.from({ length: 60 }, (_, i) => `bar-${i}`);

const decode = Schema.decodeUnknownSync(
  Schema.Struct({
    phrases: Schema.Array(Schema.Struct({ start: Schema.Finite, text: Schema.String })),
    peaks: Schema.Array(Schema.Finite),
  }),
);
export type VoiceNote = ReturnType<typeof decode>;

export function activeVoicePhrase(note: VoiceNote, position: number) {
  return Math.max(
    0,
    note.phrases.findLastIndex((phrase) => phrase.start <= position),
  );
}

export function nextVoiceSpeed(rate: number) {
  return rate === 1 ? 1.25 : rate === 1.25 ? 1.5 : rate === 1.5 ? 2 : 1;
}

export async function fetchVoiceNote(
  source: string,
  signal: AbortSignal,
  attempt = 0,
): Promise<VoiceNote> {
  const url = new URL(source);
  url.searchParams.set("voice-transcript", "1");
  if (attempt) url.searchParams.set("retry", String(attempt));
  // oxlint-disable-next-line effecttsgo/global-fetch -- visible web and native players own this abortable asset request outside Effect.
  const response = await fetch(url.href, { signal });
  // Older hosts ignore the query and stream the original audio.
  if (!response.ok || !response.headers.get("content-type")?.startsWith("application/json")) {
    await response.body?.cancel();
    throw new Error("Transcript unavailable");
  }
  const note = decode(await response.json());
  if (!note.phrases.length) throw new Error("No speech detected");
  return note;
}
