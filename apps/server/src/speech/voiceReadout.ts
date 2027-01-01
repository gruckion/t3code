import { number } from "./cleanup/itn.ts";

export type VoiceReply = {
  readonly id: string;
  readonly text: string;
  readonly streaming?: boolean;
};
type Chunk = Pick<VoiceReply, "id" | "text">;

// Bound each spoken turn without throwing away the rest of the source or rewriting its words.
function chunkLength(text: string) {
  if (text.length <= 1200) return text.length;
  const head = text.slice(0, 1200);
  const boundary = Math.max(head.lastIndexOf("\n"), head.lastIndexOf(". "));
  if (boundary >= 600) return boundary + 1;
  const space = head.lastIndexOf(" ");
  if (space >= 0) return space + 1;
  return /[\uD800-\uDBFF]$/.test(head) ? 1199 : 1200;
}

// Keep a written number whole, so "5" never confirms "5.6".
const WORDS =
  /(?<![\p{L}\p{M}\p{N}])\d+(?:,\d{3})*(?:\.\d+)*(?:%|(?:st|nd|rd|th)?(?![\p{L}\p{M}\p{N}]))|[\p{L}\p{M}\p{N}]+/giu;
const wordsOf = (text: string) => Array.from(text.matchAll(WORDS));
const plainNumber = (text: string) =>
  text.toLowerCase().replace(/,|(?:st|nd|rd|th)$|^0+(?=\d)/g, "");

/** "five point six" is 5.6 and "twenty twenty seven" is 2027. Anything else is undefined. */
function spokenNumber(words: readonly string[]) {
  const percent = words.at(-1) === "percent";
  const parts: string[][] = [[]];
  for (const word of percent ? words.slice(0, -1) : words) {
    if (word === "point" || word === "dot") parts.push([]);
    else parts.at(-1)?.push(word);
  }
  const digits: string[] = [];
  for (const part of parts) {
    let value = number(part);
    for (let at = 1; !value && at < part.length; at++) {
      const [head, tail] = [number(part.slice(0, at)), number(part.slice(at))];
      if (head && tail && /^\d+$/.test(head) && /^\d\d$/.test(tail)) value = head + tail;
    }
    if (!value) return;
    digits.push(value);
  }
  return plainNumber(digits.join(".")) + (percent ? "%" : "");
}

/** How many heard words say this number, or 0. */
function numberWords(written: string, heard: readonly string[], numberFollows: boolean) {
  for (let count = Math.min(heard.length, 12); count > 0; count--) {
    const value = spokenNumber(heard.slice(0, count));
    if (value === plainNumber(written)) return count;
    // "twenty one" does not confirm 20, unless the original has another number next.
    if (value && !numberFollows) return 0;
  }
  return 0;
}

// Generated transcripts can change punctuation, casing and how a number is written. A paraphrase,
// skipped word or acknowledgement must never advance the cursor past the first unverified source word.
export function confirmedPrefix(original: string, spoken: string) {
  if (spoken === original) return original.length;
  const source = wordsOf(original);
  const heard = wordsOf(spoken);
  const said = heard.map((word) => word[0].toLowerCase());
  const first = source[0];
  if (!first) return 0;
  const endsSentence = (at: number) => {
    const word = heard[at];
    const next = heard[at + 1];
    return !word || !next || /[.!?:\n]/.test(spoken.slice(word.index + word[0].length, next.index));
  };
  // Each lead-in retries the original, so keep a long list of numbers from being parsed again.
  const counts = new Map<string, number>();
  function countAt(text: string, at: number, follows = "") {
    const key = `${at} ${text} ${follows}`;
    const count =
      counts.get(key) ??
      numberWords(text, said.slice(at, at + 12), !!follows && !!spokenNumber([follows]));
    counts.set(key, count);
    return count;
  }
  function match(start: number) {
    let at = start;
    for (const [index, word] of source.entries()) {
      const text = word[0].toLowerCase();
      const follows = source[index + 1]?.[0].toLowerCase();
      const count = /^\d/.test(text) ? countAt(text, at, follows) : 0;
      if (!count && said[at] !== text) return { offset: index ? word.index : 0, at };
      at += count || 1;
    }
    return { offset: original.length, at };
  }
  const prefix = match(0).offset;
  if (prefix === original.length) return prefix;
  // Speech can say "Got it." first. Only the whole original, as its own sentences, counts after that.
  for (let start = 1; start < heard.length; start++) {
    if (!endsSentence(start - 1)) continue;
    const { offset, at } = match(start);
    if (offset === original.length && endsSentence(at - 1)) return offset;
  }
  return prefix;
}

/** One reader per live call, supplied with chronological assistant replies from its bound thread. */
export function voiceReadout() {
  const seen = new Set<string>();
  const streaming = new Set<string>();
  const turns = new Set<string>();
  const pending: Chunk[] = [];
  let watch: "next" | "each" | undefined;
  let current: Chunk | undefined;
  // Speech since the readout was requested. One readout can arrive as several turns.
  let heard = "";
  let paused = false;

  function cancel() {
    seen.clear();
    streaming.clear();
    pending.length = 0;
    watch = undefined;
    current = undefined;
    paused = false;
  }

  function next() {
    const item = pending[0];
    if (!item || paused || current) return;
    current = { id: item.id, text: item.text.slice(0, chunkLength(item.text)) };
    heard = "";
    return current;
  }

  function enqueue(replies: readonly VoiceReply[], anchor = -1, explicitWatch = true) {
    for (const [index, reply] of replies.entries()) {
      if (!reply.id || seen.has(reply.id)) continue;
      if (index <= anchor && !streaming.has(reply.id)) continue;
      if (reply.streaming) {
        streaming.add(reply.id);
        continue;
      }
      if (!reply.text.trim()) continue;
      streaming.delete(reply.id);
      seen.add(reply.id);
      pending.push({ id: reply.id, text: reply.text });
      if (explicitWatch && watch === "next") {
        watch = undefined;
        break;
      }
    }
  }

  function spoken(text: string, interrupted = false, turnId?: string) {
    if (turnId && turns.has(turnId)) return;
    if (turnId) turns.add(turnId);
    const item = pending[0];
    if (!current || !item) return;
    heard = `${heard}\n${text}`.slice(-6000);
    const offset = Math.max(
      confirmedPrefix(current.text, text),
      confirmedPrefix(current.text, heard),
    );
    // An earlier turn can finish after we request a readout. A shared opening is
    // only a resume point for interrupted speech, never a reason to replay the tail.
    if (!interrupted && offset < current.text.length) return;
    if (offset === item.text.length) pending.shift();
    else pending[0] = { id: item.id, text: item.text.slice(offset) };
    current = undefined;
    paused = interrupted;
    return next();
  }

  return {
    get isWatching() {
      return watch !== undefined || (!paused && !current && pending.length > 0);
    },
    get current() {
      return current;
    },
    get paused() {
      return paused;
    },
    watch(snapshot: readonly VoiceReply[], mode: "next" | "each") {
      cancel();
      for (const reply of snapshot) {
        if (reply.streaming) streaming.add(reply.id);
        else if (reply.text.trim()) seen.add(reply.id);
      }
      watch = mode;
    },
    update(snapshot: readonly VoiceReply[], ready = true, handoffs: readonly VoiceReply[] = []) {
      if (watch) {
        // Replayed snapshots can include older history above the previous page.
        const anchor = snapshot.findLastIndex((reply) => seen.has(reply.id));
        enqueue(snapshot, anchor);
      }
      // Share the seen IDs and interruption cursor without consuming a final-answer watch.
      enqueue(handoffs, -1, false);
      return ready ? next() : undefined;
    },
    read(replies: readonly VoiceReply[]) {
      cancel();
      enqueue(replies);
      return next();
    },
    spoken,
    /** Moves past a chunk that was never heard word for word, without repeating it. */
    skip() {
      const item = pending[0];
      if (!current || !item) return;
      if (current.text.length === item.text.length) pending.shift();
      else pending[0] = { id: item.id, text: item.text.slice(current.text.length) };
      current = undefined;
      return next();
    },
    interrupt(text = "") {
      if (current && text) spoken(text, true);
      else if (watch || pending.length) paused = true;
    },
    resume() {
      paused = false;
      return current ?? next();
    },
    cancel,
  };
}
