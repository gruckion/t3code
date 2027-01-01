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

// Generated transcripts can change punctuation and casing. A paraphrase, skipped word or
// acknowledgement must never advance the cursor past the first unverified source word.
export function confirmedPrefix(original: string, spoken: string) {
  if (spoken === original) return original.length;
  const words = /[\p{L}\p{M}\p{N}]+/gu;
  const heard = spoken.matchAll(words);
  let matched = false;
  for (const word of original.matchAll(words)) {
    const next = heard.next();
    if (next.done || next.value[0].toLowerCase() !== word[0].toLowerCase())
      return matched ? word.index : 0;
    matched = true;
  }
  return matched ? original.length : 0;
}

/** One reader per live call, supplied with chronological assistant replies from its bound thread. */
export function voiceReadout() {
  const seen = new Set<string>();
  const streaming = new Set<string>();
  const turns = new Set<string>();
  const pending: Chunk[] = [];
  let watch: "next" | "each" | undefined;
  let current: Chunk | undefined;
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
    const offset = confirmedPrefix(current.text, text);
    // A user transcript can arrive before the readout it overlapped. Only a full,
    // uninterrupted match can clear that provisional pause without a resume request.
    if (!interrupted && (!offset || (paused && offset < current.text.length))) return;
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
