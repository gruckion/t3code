"""Generate the caller locally and independently transcribe the two WebRTC tracks."""

import asyncio
import json
import os
import subprocess
import tempfile
import wave
from functools import cache
from pathlib import Path

import av
import numpy as np
from aiortc.mediastreams import MediaStreamError
from kokoro_onnx import Kokoro
from tinyasr import Commit, Model


@cache
def caller():
    assets = Path(
        os.environ.get(
            "KOKORO_MODELS",
            Path.home() / "gruckion-workdir/kokoro-reader/assets/models",
        )
    )
    # Kokoro Reader stores each voice as raw float32 style vectors.
    styles = np.fromfile(assets / "af_heart.bin", dtype="<f4").reshape(-1, 1, 256)
    with tempfile.TemporaryDirectory() as tmp:
        voices = Path(tmp) / "voices.npz"
        np.savez(voices, af_heart=styles)
        return Kokoro(str(assets / "model_quantized.onnx"), str(voices))


def speech(text):
    samples, rate = caller().create(text, voice="af_heart")
    return subprocess.check_output(
        [
            "ffmpeg",
            "-v",
            "error",
            "-f",
            "f32le",
            "-ar",
            str(rate),
            "-i",
            "-",
            "-f",
            "s16le",
            "-ar",
            "48000",
            "-ac",
            "1",
            "-",
        ],
        input=samples.astype("<f4").tobytes(),
    )


class Recording:
    def __init__(self, peer, mic):
        self.mic = mic
        self.reply = bytearray()
        self.sink = None

        @peer.on("track")
        def track_started(track):
            if track.kind == "audio":
                self.sink = asyncio.create_task(self.listen(track))

    async def listen(self, track):
        converter = av.AudioResampler(format="s16", layout="mono", rate=48000)
        while True:
            try:
                frame = await track.recv()
            except MediaStreamError:
                return
            for chunk in converter.resample(frame):
                if not self.reply:
                    self.reply.extend(bytes(len(self.mic.audio)))
                self.reply.extend(chunk.to_ndarray().tobytes())

    async def save(self, output):
        if self.sink:
            await self.sink
        for role, data in [("user", self.mic.audio), ("assistant", self.reply)]:
            with wave.open(str(output.with_suffix(f".{role}.wav")), "wb") as wav:
                wav.setparams((1, 2, 48000, 0, "NONE", "NONE"))
                wav.writeframes(data)


@cache
def recognizer():
    return Model("en-es-it-pt", threads=3)


def stream_words(path):
    # File VAD can discard short replies such as "Twelve". Take only final commits.
    pcm = subprocess.check_output(
        ["ffmpeg", "-v", "error", "-i", path, "-ar", "16000", "-f", "s16le", "-"]
    )
    stream = recognizer().stream(language="en")
    try:
        for offset in range(0, len(pcm) + 32000, 32000):
            events = (
                stream.push(pcm[offset : offset + 32000])
                if offset < len(pcm)
                else stream.finish()
            )
            for event in events:
                if isinstance(event, Commit):
                    yield from event.words
    finally:
        stream.close()


def transcribe(path):
    # Keep the full-context decode, supplementing only stretches it skipped.
    words = list(recognizer().transcribe(path, language="en").words)
    for word in stream_words(path):
        if not any(
            w.start < word.end + 0.45 and w.end > word.start - 0.45 for w in words
        ):
            yield word
    yield from words


def review(output, inspections=None):
    """Run after calls finish so inference never stalls the WebRTC event loop."""
    inputs, turns = [], []
    for role in ("user", "assistant"):
        path = output.with_suffix(f".{role}.wav")
        inputs += ["-i", path]
        with wave.open(str(path), "rb") as wav:
            if not wav.getnframes():
                continue
        current = None
        for word in sorted(transcribe(path), key=lambda word: word.start):
            if current is None or word.start - current["end"] > 0.8:
                current = {"role": role, "start": round(word.start, 3), "text": ""}
                turns.append(current)
            if current["text"] and not word.join:
                current["text"] += " "
            current["text"] += word.text
            current["end"] = round(word.end, 3)
    turns.sort(key=lambda turn: turn["start"])
    output.with_suffix(".json").write_text(
        json.dumps(
            {
                "caller": "Kokoro af_heart",
                "asr": "TinyASR en-es-it-pt",
                "inspections": inspections or {},
                "turns": turns,
            },
            indent=2,
            ensure_ascii=False,
        )
        + "\n"
    )
    subprocess.run(
        [
            "ffmpeg",
            "-y",
            "-v",
            "error",
            *inputs,
            "-filter_complex",
            "amix=inputs=2:normalize=0,alimiter=limit=0.95",
            "-ar",
            "24000",
            output,
        ],
        check=True,
    )
    return turns
