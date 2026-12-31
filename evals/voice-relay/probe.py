# /// script
# requires-python = ">=3.11"
# dependencies = ["aiortc>=1.14,<2"]
# ///
"""Speak each case to the real T3 voice host and grade what it sends and says."""

import argparse
import asyncio
import json
import re
import sys
import time
from pathlib import Path

from aiortc import RTCConfiguration, RTCPeerConnection, RTCSessionDescription
from aiortc.contrib.media import MediaBlackhole

here = Path(__file__).parent
sys.path.insert(0, str(here.parent / "voice-overlap"))
from probe import Input, speech  # noqa: E402

shipped = here.parents[1] / "apps/server/src/speech/voiceInstructions.ts"
QUIET = 9  # Seconds without an event before the reply counts as finished.


def words(text):
    return re.sub(r"[^a-z0-9]+", " ", text.lower()).strip()


def grade(case, trace, sends, spoken):
    failures = []
    if len(sends) != case["sends"]:
        failures.append(f"sent {len(sends)} messages, expected {case['sends']}")
    checks = [("message", "\n".join(sends)), ("spoken", spoken)]
    for field, text in checks:
        for pattern in case.get(field, []):
            if not re.search(pattern, text, re.IGNORECASE):
                failures.append(f"{field} lacks /{pattern}/")
    for field, text in [("notMessage", "\n".join(sends)), ("notSpoken", spoken)]:
        for pattern in case.get(field, []):
            if found := re.search(pattern, text, re.IGNORECASE):
                failures.append(f"{field} matched {found.group()!r}")
    called = {step.get("tool") for step in trace}
    for tool in case.get("tools", []):
        if tool not in called:
            failures.append(f"did not call {tool}")
    position = 0
    for quote in case.get("quotes", []):
        found = words(spoken).find(words(quote), position)
        if found < 0:
            failures.append(f"quotation differs from {quote[:40]!r}")
        position = max(found, position)
    if not spoken:
        failures.append("said nothing")
    return failures


async def call(case, instructions):
    settings = {
        "history": case["history"],
        "thread": case.get("thread"),
        "replies": case.get("replies"),
        "awaitingApproval": case.get("awaitingApproval", False),
        "instructions": str(instructions),
    }
    audio = await asyncio.to_thread(speech, case["say"])
    host = await asyncio.create_subprocess_exec(
        "node",
        here / "host.mjs",
        json.dumps(settings),
        stdin=asyncio.subprocess.PIPE,
        stdout=asyncio.subprocess.PIPE,
    )
    peer = RTCPeerConnection(RTCConfiguration(iceServers=[]))
    mic, sink = Input(), MediaBlackhole()
    peer.addTrack(mic)
    peer.on("track", sink.addTrack)
    channel = peer.createDataChannel("oai-events")
    events = asyncio.Queue()
    channel.on("message", lambda data: events.put_nowait(json.loads(data)))

    async def read_host():
        while line := await host.stdout.readline():
            events.put_nowait(json.loads(line))
        events.put_nowait({"type": "error", "message": "Voice host closed"})

    def write(message):
        host.stdin.write((json.dumps(message) + "\n").encode())

    reader = asyncio.create_task(read_host())
    trace, sends, spoken = [], [], []
    busy = heard = False
    deadline = time.monotonic() + 90
    try:
        await peer.setLocalDescription(await peer.createOffer())
        write({"type": "offer", "sdp": peer.localDescription.sdp})
        while time.monotonic() < deadline:
            try:
                event = await asyncio.wait_for(events.get(), QUIET)
            except TimeoutError:
                if heard and spoken and not busy:
                    break
                continue
            kind = event["type"]
            if kind == "error":
                raise RuntimeError(event.get("message", "Voice session failed"))
            if kind == "answer":
                await peer.setRemoteDescription(
                    RTCSessionDescription(event["sdp"], "answer")
                )
                await sink.start()
            elif kind == "session.started":
                asyncio.get_running_loop().call_later(
                    0.6, lambda: setattr(mic, "pending", mic.pending + audio)
                )
            elif kind == "tool":
                if event.get("message"):
                    trace.append({"sent": event["message"]})
                reply = {"type": "result", "callId": event["callId"], "tool": event["tool"]}
                if event["tool"] == "send_to_agent":
                    sends.append(event["message"])
                    reply |= {
                        "ok": True,
                        "delivery": "started",
                        "text": "The coding agent started a new turn with the message.",
                    }
                elif event["tool"] != "current_thread":
                    reply |= {"ok": False, "text": "Unavailable in this call."}
                write(reply)
            elif kind == "delegate" and event["kind"] == "tool":
                busy = event["status"] == "running"
                if event["status"] == "completed":
                    trace.append({"tool": event["text"]})
            elif kind == "delegate":
                trace.append({"delegate": event["text"]})
            elif kind == "turn.done":
                turn = event.get("turn", {})
                text = (turn.get("transcript") or "").strip()
                if text:
                    trace.append({turn["role"]: text})
                    heard = heard or turn["role"] == "user"
                    if turn["role"] == "assistant":
                        spoken.append(text)
        else:
            raise RuntimeError("The call did not finish in 90 seconds")
    finally:
        host.stdin.close()
        reader.cancel()
        await peer.close()
        await sink.stop()
        try:
            await asyncio.wait_for(host.wait(), 4)
        except TimeoutError:
            host.kill()
            await host.wait()
    return trace, sends, " ".join(spoken)


async def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--case", help="Comma-separated case ids")
    parser.add_argument("--samples", type=int, default=3)
    parser.add_argument("--instructions", type=Path, default=shipped)
    args = parser.parse_args()
    cases = json.loads((here / "cases.json").read_text())
    if args.case:
        chosen = set(args.case.split(","))
        if unknown := chosen - {case["id"] for case in cases}:
            parser.error(f"Unknown cases: {', '.join(sorted(unknown))}")
        cases = [case for case in cases if case["id"] in chosen]
    slots = asyncio.Semaphore(3)

    async def sample(case, number):
        row = {"id": case["id"], "sample": number}
        async with slots:
            try:
                trace, sends, spoken = await call(case, args.instructions.resolve())
                row |= {"failures": grade(case, trace, sends, spoken), "trace": trace}
            except Exception as error:
                row |= {"error": str(error) or type(error).__name__}
        print(row["id"], number, row.get("error") or row["failures"] or "passed", flush=True)
        return row

    rows = await asyncio.gather(
        *(sample(case, n + 1) for case in cases for n in range(args.samples))
    )
    args.out.mkdir(parents=True, exist_ok=True)
    (args.out / "results.json").write_text(
        json.dumps(rows, indent=2, ensure_ascii=False) + "\n"
    )
    for case in cases:
        mine = [row for row in rows if row["id"] == case["id"]]
        passed = sum(row.get("failures") == [] for row in mine)
        errors = sum("error" in row for row in mine)
        print(f"{case['id']}: {passed}/{len(mine)} passed, {errors} call errors")


if __name__ == "__main__":
    asyncio.run(main())
