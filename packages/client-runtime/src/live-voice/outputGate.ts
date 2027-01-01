// WebRTC plays incoming audio independently of model instructions. Block even a late
// acknowledgement while the caller is thinking, leaving the microphone available.
export function createOutputGate(change: (silent: boolean) => void) {
  let silent = false;
  let playing = false;
  let resumeAfterPlayback = false;
  let current = "";
  let words = "";
  let partial = "";
  function update(next: boolean) {
    if (silent === next) return;
    silent = next;
    change(silent);
  }
  return {
    get playing() {
      return playing;
    },
    get silent() {
      return silent;
    },
    receive(
      event: {
        type?: string;
        turn_id?: string;
        item?: { text?: string };
        delta?: string;
        turn?: { id?: string; role?: string; transcript?: string };
      } | null,
    ) {
      if (event?.type === "output_audio_buffer.started") playing = true;
      if (
        event?.type === "output_audio_buffer.stopped" ||
        event?.type === "output_audio_buffer.cleared"
      ) {
        playing = false;
        if (resumeAfterPlayback) update(false);
        resumeAfterPlayback = false;
      }
      const turn = event?.turn;
      // Some connections deliver input words before a turn ID is assigned.
      const input =
        event?.type === "input_transcript.added" && typeof event.item?.text === "string";
      if (input) {
        partial = (partial + event.item!.text).slice(-160);
      } else if (
        turn?.role === "user" &&
        (event?.type === "turn.created" || event?.type === "turn.done")
      ) {
        partial = "";
        if (current !== turn.id) words = "";
        current = turn.id ?? "";
        if (typeof turn.transcript === "string" && turn.transcript.trim()) words = turn.transcript;
      } else if (
        current &&
        event?.type === "turn.delta" &&
        current === event.turn_id &&
        typeof event.delta === "string"
      ) {
        words += event.delta;
      } else return;
      const text = (input ? partial : words)
        .toLowerCase()
        .replace(/[^\p{L}\p{N}]+/gu, " ")
        .trim();
      if (!text) return;
      const stop =
        /\b(?:stop (?:speaking|talking|reading|murmuring)|shut (?:the fuck )?up|be quiet|stay (?:quiet|silent)|stop stop)\b/.test(
          text,
        ) || /^(?:(?:please|okay|ok|just|can you|could you|no) )*stop(?: please| now)?$/.test(text);
      if (stop) {
        resumeAfterPlayback = false;
        update(true);
      } else if (
        event?.type === "turn.done" &&
        !/^(?:uh|um|hmm|mm|ah|okay|ok|yeah|no|lip smack|breathing|sniff(?:ing)?|gasp(?:ing)?|inhal(?:e|ing)|exhal(?:e|ing)|silence|noise)$/.test(
          text,
        )
      ) {
        // Never unmute the tail of a reply that was playing when the caller asked us to stop.
        resumeAfterPlayback = silent && playing;
        if (!resumeAfterPlayback) update(false);
      }
      if (event?.type === "turn.done") current = "";
    },
  };
}
