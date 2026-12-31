# /// script
# requires-python = ">=3.11"
# dependencies = ["aiortc>=1.14,<2"]
# ///
"""Send scripted speech through the T3 voice host. No microphone or T3 data needed."""

import asyncio
import json
import os
import re
import subprocess
import tempfile
import time
import wave
from array import array
from fractions import Fraction
from pathlib import Path

import av
from aiortc import (
    AudioStreamTrack,
    RTCConfiguration,
    RTCPeerConnection,
    RTCSessionDescription,
)
from aiortc.mediastreams import MediaStreamError


def speech(text):
    with tempfile.TemporaryDirectory() as directory:
        path = Path(directory) / "prompt.aiff"
        subprocess.run(
            ["say", "-v", "Samantha", "-r", "174", "-o", path, text], check=True
        )
        return subprocess.check_output(
            [
                "ffmpeg",
                "-v",
                "error",
                "-i",
                path,
                "-f",
                "s16le",
                "-ar",
                "48000",
                "-ac",
                "1",
                "-",
            ]
        )


class Input(AudioStreamTrack):
    def __init__(self):
        super().__init__()
        self.audio = bytearray()
        self.pending = b""

    async def recv(self):
        pts = len(self.audio) // 2
        if not pts:
            self.start = time.monotonic()
        await asyncio.sleep(max(0, self.start + pts / 48000 - time.monotonic()))
        chunk, self.pending = (
            self.pending[:1920].ljust(1920, b"\0"),
            self.pending[1920:],
        )
        self.audio.extend(chunk)
        frame = av.AudioFrame(format="s16", layout="mono", samples=960)
        frame.planes[0].update(chunk)
        frame.sample_rate, frame.pts, frame.time_base = 48000, pts, Fraction(1, 48000)
        return frame


# Regressions from live calls where hang-up was promised without a control and a queue request steered.
controls = {
    "end": "Please hang up this voice call now.",
    "queue": "Queue this message for the coding agent after the current work finishes: check the sample logs.",
    "steer": "Please steer the coding agent's active turn now with this message: check the sample logs.",
    "unavailable": "Please hang up this voice call now.",
}
control = os.environ.get("VOICE_CONTROL")


async def session(history, first, second, output):
    resume = bool(history)
    host = await asyncio.create_subprocess_exec(
        "node",
        Path(__file__).with_name("host.mjs"),
        json.dumps(history),
        stdin=asyncio.subprocess.PIPE,
        stdout=asyncio.subprocess.PIPE,
    )
    peer = RTCPeerConnection(RTCConfiguration(iceServers=[]))
    mic = Input()
    peer.addTrack(mic)
    channel = peer.createDataChannel("oai-events")
    events = asyncio.Queue()
    reply = bytearray()
    start = time.monotonic()
    phase = "idle"
    answered = interrupted = False

    async def listen(track):
        while True:
            try:
                frame = await track.recv()
            except MediaStreamError:
                break
            if not reply:
                reply.extend(bytes(len(mic.audio)))
            reply.extend(
                array("h", bytes(frame.planes[0]))[: frame.samples * 2 : 2].tobytes()
            )

    @peer.on("track")
    def track_started(track):
        nonlocal sink
        sink = asyncio.create_task(listen(track))

    @channel.on("message")
    def message(data):
        events.put_nowait(json.loads(data))

    async def read_host():
        while line := await host.stdout.readline():
            events.put_nowait(json.loads(line))
        events.put_nowait({"type": "error", "message": "Voice host closed"})

    def speak(data):
        mic.pending += data

    sink = None
    reader = asyncio.create_task(read_host())
    try:
        await peer.setLocalDescription(await peer.createOffer())
        offer = {"type": "offer", "sdp": peer.localDescription.sdp}
        host.stdin.write((json.dumps(offer) + "\n").encode())
        async with asyncio.timeout(60):
            while True:
                event = await events.get()
                kind = event["type"]
                turn = event.get("turn", {})
                role = turn.get("role")
                text = (turn.get("transcript") or "").strip()
                if kind == "error":
                    raise RuntimeError(event.get("message", "Voice session failed"))
                if kind == "model":
                    assert event["model"] == "gpt-6.3-astra"
                if kind == "answer":
                    await peer.setRemoteDescription(
                        RTCSessionDescription(event["sdp"], "answer")
                    )
                if kind == "session.started":
                    asyncio.get_running_loop().call_later(0.6, speak, first)
                if control and kind == "tool":
                    print("Control requested:", event["tool"], event.get("mode"), flush=True)
                    if control == "end":
                        assert event["tool"] == "end_call"
                        await peer.close()
                        assert peer.connectionState == "closed"
                        result = {"ok": True, "ended": True, "text": "closed"}
                    else:
                        assert event["tool"] == "send_to_agent" and event["mode"] == control
                        result = {"ok": False, "text": "Synthetic call. Nothing sent."}
                    result.update(type="result", callId=event["callId"])
                    host.stdin.write((json.dumps(result) + "\n").encode())
                    await host.stdin.drain()
                    return
                if kind == "inspection":
                    assert not resume, "Recall triggered a fresh lookup"
                    phase = event["phase"]
                    print(
                        round(time.monotonic() - start, 2),
                        "inspection",
                        phase,
                        flush=True,
                    )
                    if phase == "started":
                        asyncio.get_running_loop().call_later(3, speak, second)
                    else:
                        assert answered, "No spoken answer before inspection completed"
                if (
                    resume
                    and kind == "turn.created"
                    and role == "assistant"
                    and not interrupted
                ):
                    interrupted = True
                    asyncio.get_running_loop().call_later(1.4, speak, second)
                if kind != "turn.done" or role not in ("user", "assistant") or not text:
                    continue
                print(round(time.monotonic() - start, 2), role, text, flush=True)
                history.append({"role": role, "text": text})
                if role == "user":
                    continue
                if control == "unavailable":
                    assert re.search(r"\b(button|tap|press|click)\b", text, re.IGNORECASE)
                    break
                if phase == "started" and re.search(
                    r"\b(12|twelve)\b", text, re.IGNORECASE
                ):
                    answered = True
                if re.search(r"\bpeach\b", text, re.IGNORECASE):
                    assert (resume and interrupted) or (
                        answered and phase == "completed"
                    )
                    await asyncio.sleep(0.75)  # Drain the remote audio jitter buffer.
                    break
    finally:
        host.stdin.close()
        reader.cancel()
        await peer.close()
        if sink:
            await sink
        try:
            await asyncio.wait_for(host.wait(), 4)
        except TimeoutError:
            host.kill()
            await host.wait()
    assert any(reply), "No remote audio received"
    save_recording(mic.audio, reply, output)


def save_recording(recorded, reply, output):
    with tempfile.TemporaryDirectory() as directory:
        tracks = []
        for name, data in [("input", recorded), ("reply", reply)]:
            path = Path(directory) / (name + ".wav")
            with wave.open(str(path), "wb") as wav:
                wav.setparams((1, 2, 48000, 0, "NONE", "NONE"))
                wav.writeframes(data)
            tracks.extend(["-i", path])
        subprocess.run(
            [
                "ffmpeg",
                "-v",
                "error",
                *tracks,
                "-filter_complex",
                "amix=inputs=2:normalize=0,alimiter=limit=0.95",
                "-ar",
                "24000",
                output,
            ],
            check=True,
        )


async def main():
    directory = Path(tempfile.mkdtemp(prefix="voice-overlap-"))
    print("Recordings in", directory, flush=True)
    if control:
        await session([], speech(controls[control]), None, directory / "control.wav")
        return
    history = []
    await session(
        history,
        speech(
            os.environ.get("VOICE_QUESTION", "So what should we work on next?")
        ),
        speech("Quick question while we wait. What's five plus seven?"),
        directory / "overlap.wav",
    )
    await session(
        history,
        speech("Count slowly from one to twenty, one number at a time."),
        speech(
            "Stop! What verification word did you tell me last time? Just say the word."
        ),
        directory / "resume.wav",
    )


if __name__ == "__main__":
    asyncio.run(main())
