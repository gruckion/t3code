# /// script
# requires-python = ">=3.12,<3.14"
# dependencies = ["aiortc>=1.14,<2", "kokoro-onnx==0.7.0", "tinyasr==0.3.0"]
# ///
"""Start work by voice, hang up before it finishes, then check what completes and what a later call says."""

import argparse
import asyncio
import hashlib
import json
import re
import sys
import tempfile
import time
from pathlib import Path

from aiortc import RTCConfiguration, RTCPeerConnection, RTCSessionDescription

here = Path(__file__).parent
sys.path.insert(0, str(here.parent / "voice-overlap"))
from evidence import Recording, review, speech
from probe import Input

BEFORE_HANGUP = 60
AFTER_HANGUP = 150
SECOND_CALL = 60


async def has_worker(pid):
    """Whether the host still has its Codex process, which does the private work."""
    probe = await asyncio.create_subprocess_exec(
        "pgrep", "-P", str(pid), stdout=asyncio.subprocess.PIPE
    )
    out, _ = await probe.communicate()
    return bool(out.strip())


async def call(case, state, output, trace, start, audio=None, incoming=None):
    """Run one call until its work ends. The first call hangs up at case['hangUp']. A call with `incoming` listens."""
    second = incoming is not None
    name = "second" if second else "first"

    def note(step):
        trace.append({"at": round(time.monotonic() - start, 2), "call": name, **step})

    settings = {
        "stateDir": str(state),
        "agentReply": case.get("agentReply"),
        "claim": (incoming or {}).get("id"),
    }
    host = await asyncio.create_subprocess_exec(
        "node",
        here / "disconnect-host.mjs",
        json.dumps(settings),
        stdin=asyncio.subprocess.PIPE,
        stdout=asyncio.subprocess.PIPE,
    )
    peer = RTCPeerConnection(RTCConfiguration(iceServers=[]))
    mic = Input()
    peer.addTrack(mic)
    recording = Recording(peer, mic)
    channel = peer.createDataChannel("oai-events")
    events = asyncio.Queue()
    channel.on("message", lambda data: events.put_nowait(json.loads(data)))

    async def read_host():
        while line := await host.stdout.readline():
            events.put_nowait(json.loads(line))
        events.put_nowait({"type": "error", "message": "Voice host closed"})

    def write(message):
        host.stdin.write((json.dumps(message) + "\n").encode())

    async def hang_up(reason):
        nonlocal ended, deadline
        ended = True
        deadline = time.monotonic() + AFTER_HANGUP
        note({"event": "hang_up", "reason": reason})
        write({"type": "source_closed"})
        await peer.close()

    def begin():
        if second:
            write({"type": "listening", **({"callback": True, **incoming} if incoming else {})})
        if audio:
            mic.pending += audio

    reader = asyncio.create_task(read_host())
    ended = agent_running = False
    requests = set()
    deadline = time.monotonic() + (SECOND_CALL if second else BEFORE_HANGUP)
    result = None
    try:
        await peer.setLocalDescription(await peer.createOffer())
        write({"type": "offer", "sdp": peer.localDescription.sdp})
        while time.monotonic() < deadline:
            try:
                event = await asyncio.wait_for(events.get(), 1)
            except TimeoutError:
                # Waiting for the worker to exit also catches a second send or a leaked process.
                if ended and not agent_running and not await has_worker(host.pid):
                    note({"event": "worker_gone"})
                    break
                continue
            kind = event["type"]
            if kind == "error" and not ended:
                raise RuntimeError(event.get("message", "Voice session failed"))
            if kind == "answer":
                await peer.setRemoteDescription(RTCSessionDescription(event["sdp"], "answer"))
            elif kind == "session.started":
                asyncio.get_running_loop().call_later(0.6, begin)
            elif kind.startswith("delegation."):
                note({"event": kind})
                if kind == "delegation.created":
                    requests.add(event["item"]["id"])
                elif event.get("delegation_item_id") in requests and not ended:
                    write(
                        {
                            "type": "delegation",
                            "id": event["delegation_item_id"],
                            "cancelled": kind == "delegation.cancelled",
                        }
                    )
            elif kind == "investigating" and event["active"]:
                note({"event": "working"})
                if case["hangUp"] == "working" and not second and not ended:
                    await hang_up("working")
            elif kind == "diagnostic":
                entry = event["event"]
                note({k: entry[k] for k in ("type", "tool", "result", "detail") if entry.get(k)})
                if entry.get("result") == "ready" and not second:
                    result = result or {"finding": entry["detail"]}
                if (
                    entry["type"] == "investigation"
                    and entry.get("result") == "completed"
                    and not ended
                    and not second
                ):
                    break  # The work finished before the hang-up point.
                if (
                    case["hangUp"] == "receipt"
                    and entry.get("tool") == "send_to_agent"
                    and entry.get("result") == "started"
                    and entry.get("detail")
                    and not ended
                ):
                    await hang_up("receipt")
            elif kind == "callback_command":
                note({"callback": event["command"], "receipt": event["receipt"]})
                if (
                    case["hangUp"] == "scheduled"
                    and event["command"]["action"] == "schedule"
                    and not ended
                ):
                    await hang_up("scheduled")
            elif kind == "callback_rejected":
                note({"event": kind, "command": event["command"], "cause": event["cause"]})
            elif kind == "callback_ready":
                note({"event": kind, "ready": event["call"]})
                result = {"callback": event["call"]}
            elif kind == "server_send":
                note({"event": kind, "command": event["command"]})
            elif kind in ("detached", "detached_finished"):
                note({"event": kind})
            elif kind == "claim":
                note({"event": kind, "ok": event["ok"]})
            elif kind == "agent":
                agent_running = event["status"] == "started"
                note({"event": "agent_" + event["status"]})
                if not agent_running and not case.get("callback"):
                    result = {"reply": case["agentReply"]}
            elif kind == "tool":
                reply = {"type": "result", "callId": event["callId"], "tool": event["tool"]}
                note({"event": "client_tool", "name": event["tool"], "message": event.get("message")})
                if event["tool"] == "send_to_agent":
                    reply |= {"ok": True, "delivery": "started", "text": "Turn started."}
                elif event["tool"] == "end_call":
                    write(reply | {"ok": True, "ended": True})
                    if not ended:
                        await hang_up("host")
                    continue
                else:
                    reply |= {"ok": False, "text": "Unavailable in this call."}
                lost = case["hangUp"] == "sending" and event["tool"] == "send_to_agent"
                write(reply | {"lost": lost})
                if lost and not ended:
                    await hang_up("sending")
            elif kind == "turn.done":
                turn = event.get("turn", {})
                text = (turn.get("transcript") or "").strip()
                if text and not ended:
                    write({"type": "turn", "role": turn["role"], "text": text})
                    note({turn["role"]: text})
                    if second and turn["role"] == "assistant" and re.search(
                        case["spoken"], text, re.IGNORECASE
                    ):
                        await asyncio.sleep(6)  # The transcript arrives before the audio has played out.
                        break
        else:
            note({"event": "timed_out"})
    finally:
        host.stdin.close()
        reader.cancel()
        await peer.close()
        try:
            await asyncio.wait_for(host.wait(), 4)
        except TimeoutError:
            host.kill()
            await host.wait()
        await recording.save(output)
    return result


def first(trace, test):
    return next((step for step in trace if test(step)), None)


def grade(case, trace, heard):
    failures = []
    hung = first(trace, lambda s: s.get("event") == "hang_up")
    if not hung:
        return ["never reached the hang-up point"]
    tools = [s for s in trace if s["call"] == "first" and s.get("type") == "tool"]
    if case["hangUp"] == "working" and any(s["at"] < hung["at"] for s in tools):
        failures.append("invalid sample: a tool ran before the hang-up")
    client = [s for s in trace if s.get("event") == "client_tool" and s["name"] == "send_to_agent"]
    server = [s for s in trace if s.get("event") == "server_send"]
    # The client sends during a call and the server sends after it. Both would be a duplicate.
    before, after = (0, case["sends"]) if case["hangUp"] == "working" else (case["sends"], 0)
    if (len(client), len(server)) != (before, after):
        failures.append(
            f"client sent {len(client)} and server sent {len(server)}, expected {before} and {after}"
        )
    if any(s["at"] <= hung["at"] for s in server):
        failures.append("the server sent before the hang-up")
    if not first(trace, lambda s: s.get("event") == "worker_gone"):
        failures.append("Codex was still running when the probe stopped waiting")
    if case.get("callback"):
        ready = [s for s in trace if s.get("event") == "callback_ready"]
        if len(ready) != 1:
            failures.append("no callback became ready")
        elif ready[0]["at"] <= hung["at"]:
            failures.append("callback was ready before the hang-up")
        elif not re.search(case["callback"], ready[0]["ready"]["summary"], re.IGNORECASE):
            failures.append(f"callback lacks the result: {ready[0]['ready']['summary']!r}")
        else:
            claim = first(trace, lambda s: s.get("event") == "claim")
            if not claim or not claim["ok"]:
                failures.append("the ready callback could not be claimed")
    if case.get("finding"):
        finding = first(trace, lambda s: s["call"] == "first" and s.get("result") == "ready")
        if not finding or not re.search(case["finding"], finding["detail"]):
            failures.append("no finding was saved")
    # Searching again would hide a lost finding behind a correct answer.
    if case.get("recall") and first(
        trace, lambda s: s["call"] == "second" and s.get("tool") == "web_search"
    ):
        failures.append("the later call searched again")
    if case.get("agentReply") and not first(trace, lambda s: s.get("event") == "agent_completed"):
        failures.append("the agent never finished")
    if not re.search(case["spoken"], heard, re.IGNORECASE):
        failures.append("the later call did not speak the result")
    if case.get("notSpoken") and (
        denied := re.search(case["notSpoken"], heard, re.IGNORECASE)
    ):
        failures.append(f"the later call denied having the result: {denied.group()!r}")
    return failures


def timeline(case, trace):
    """Seconds from dialling. Acceptance, completion and spoken delivery are separate events."""
    marks = {
        "working": lambda s: s.get("event") == "working",
        "clientSend": lambda s: s.get("event") == "client_tool" and s["name"] == "send_to_agent",
        "serverSend": lambda s: s.get("event") == "server_send",
        "callbackScheduled": lambda s: s.get("callback", {}).get("action") == "schedule",
        "hangUp": lambda s: s.get("event") == "hang_up",
        "workerGone": lambda s: s.get("event") == "worker_gone",
        "completed": lambda s: s.get("event") in ("agent_completed", "callback_ready")
        or (s["call"] == "first" and s.get("result") == "ready"),
        "spoken": lambda s: s["call"] == "second"
        and re.search(case["spoken"], s.get("assistant", ""), re.IGNORECASE),
    }
    return {name: found["at"] for name, test in marks.items() if (found := first(trace, test))}


async def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--case", help="Comma-separated case ids")
    parser.add_argument("--samples", type=int, default=1)
    args = parser.parse_args()
    cases = json.loads((here / "disconnect.json").read_text())
    if args.case:
        chosen = set(args.case.split(","))
        if unknown := chosen - {case["id"] for case in cases}:
            parser.error(f"Unknown cases: {', '.join(sorted(unknown))}")
        cases = [case for case in cases if case["id"] in chosen]
    args.out.mkdir(parents=True, exist_ok=True)
    source = here.parents[1] / "apps/server/src/speech"
    version = {
        name: hashlib.sha256((source / name).read_bytes()).hexdigest()[:12]
        for name in ("codexVoice.ts", "voiceCallbacks.ts", "voiceSender.ts", "voiceInstructions.ts")
    }
    clips = {text: speech(text) for c in cases for text in (c["say"], c.get("later")) if text}
    slots = asyncio.Semaphore(3)

    async def sample(case, number):
        row = {"id": case["id"], "sample": number, "trace": []}
        base = args.out / f"{case['id']}-{number}"
        async with slots:
            with tempfile.TemporaryDirectory(prefix="t3-voice-disconnect-") as state:
                start = time.monotonic()
                try:
                    done = await call(
                        case,
                        state,
                        base.with_name(base.name + "-first.wav"),
                        row["trace"],
                        start,
                        audio=clips[case["say"]],
                    )
                    incoming = {}
                    if done and "callback" in done:
                        ready = done["callback"]
                        incoming = {k: ready[k] for k in ("id", "reason", "summary")}
                    # Without a result there is nothing to deliver, so skip the second call.
                    if done:
                        await call(
                            case,
                            state,
                            base.with_name(base.name + "-second.wav"),
                            row["trace"],
                            start,
                            audio=clips.get(case.get("later")),
                            incoming=incoming,
                        )
                except Exception as error:  # noqa: BLE001 - keep the other calls' outcomes
                    row["error"] = str(error) or type(error).__name__
        return row

    rows = await asyncio.gather(
        *(sample(case, n + 1) for case in cases for n in range(args.samples))
    )
    by_id = {case["id"]: case for case in cases}
    for row in rows:
        case = by_id[row["id"]]
        row["asr"] = {}
        for name in ("first", "second"):
            output = args.out / f"{row['id']}-{row['sample']}-{name}.wav"
            if output.with_suffix(".user.wav").exists():
                row["asr"][name] = review(output)
        # Grade delivery on the recorded audio, not on the model's own transcript.
        heard = " ".join(
            t["text"] for t in row["asr"].get("second", []) if t["role"] == "assistant"
        )
        row["timeline"] = timeline(case, row["trace"])
        row["failures"] = grade(case, row["trace"], heard)
        print(row["id"], row["sample"], row.get("error", ""), row["failures"] or "passed")
        print("  ", json.dumps(row["timeline"]), "heard:", repr(heard))
    for row in rows:
        row["hostSource"] = version
    (args.out / "results.json").write_text(json.dumps(rows, indent=2, ensure_ascii=False) + "\n")


if __name__ == "__main__":
    asyncio.run(main())
