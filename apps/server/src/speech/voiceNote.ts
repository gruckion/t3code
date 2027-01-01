// oxlint-disable effecttsgo/node-builtin-import -- run local MLX in a killable process with a bounded stdout buffer.
import * as NodeChildProcess from "node:child_process";
import * as NodeOS from "node:os";
import * as NodeUtil from "node:util";
// The personal build's offline MLX environment lives outside the signed app. Feed ffmpeg
// just the signed attachment over stdin. Never interpret an uploaded playlist or URL.
const transcribe = String.raw`
import sys, json, subprocess, os
import numpy as np
path, fmt, model = sys.argv[1:]
with open(os.open(path, os.O_RDONLY | os.O_NOFOLLOW), "rb") as audio:
    pcm = subprocess.run(["/opt/homebrew/bin/ffmpeg", "-nostdin", "-v", "error",
        "-protocol_whitelist", "fd", "-f", fmt, "-i", "fd:", "-t", "601", "-vn",
        "-ac", "1", "-ar", "16000", "-f", "s16le", "pipe:1"],
        stdin=audio, capture_output=True, check=True, timeout=20).stdout
samples = np.frombuffer(pcm, dtype="<i2").astype(np.float32) / 32768
if not 120 <= len(samples) <= 16000 * 600:
    sys.exit(1)
peaks = [float(np.max(np.abs(part))) for part in np.array_split(samples, 120)]
scale = max(0.001, max(peaks))
import mlx_whisper
result = mlx_whisper.transcribe(samples, path_or_hf_repo=model, word_timestamps=True,
    verbose=None, condition_on_previous_text=False, temperature=0.0)
phrases = []
for segment in result["segments"]:
    words = segment.get("words") or []
    if not words and segment["text"].strip():
        phrases.append({"start": segment["start"], "text": segment["text"].strip()})
    phrase = ""
    for word in words:
        if not phrase:
            start = word["start"]
        phrase += word["word"]
        if phrase.rstrip().endswith((".", "!", "?", "。", "！", "？")) or len(phrase) >= 140:
            if phrase.strip():
                phrases.append({"start": start, "text": phrase.strip()})
            phrase = ""
    if phrase.strip():
        phrases.append({"start": start, "text": phrase.strip()})
print(json.dumps({"phrases": phrases, "peaks": [round((p/scale)**0.65, 3) for p in peaks[::2]]}))
`;

const run = NodeUtil.promisify(NodeChildProcess.execFile);
const runtime = `${NodeOS.homedir()}/.t3-daily/voice-note-runtime`;
const pending = new Map<string, Promise<string>>();
const completed = new Map<string, string>();
let queue = Promise.resolve();

// A scrolling thread can mount several players at once. Load only one model at a time
// and bound both the queue and the in-memory cache. No transcripts are written to disk.
export function voiceNoteTranscript(path: string, revision: string, format: "wav" | "mov") {
  const key = JSON.stringify([path, revision, format]);
  const cached = completed.get(key);
  if (cached) return Promise.resolve(cached);
  const current = pending.get(key);
  if (current) return current;
  if (pending.size >= 12) return Promise.reject(new Error("Voice note queue full"));
  const work = queue
    .then(async () => {
      const { stdout } = await run(
        `${runtime}/bin/python`,
        ["-I", "-c", transcribe, path, format, `${runtime}/model`],
        {
          timeout: 150000,
          maxBuffer: 1024 * 1024,
          env: {
            HOME: NodeOS.homedir(),
            HF_HUB_OFFLINE: "1",
            PATH: "/opt/homebrew/bin:/usr/bin:/bin",
          },
        },
      );
      JSON.parse(stdout);
      if (completed.size >= 128) completed.delete(completed.keys().next().value!);
      completed.set(key, stdout);
      return stdout;
    })
    .finally(() => pending.delete(key));
  pending.set(key, work);
  queue = work.then(
    () => {},
    () => {},
  );
  return work;
}
