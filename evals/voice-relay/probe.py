# /// script
# requires-python = ">=3.12,<3.14"
# dependencies = ["aiortc>=1.14,<2", "kokoro-onnx==0.7.0", "tinyasr==0.3.0"]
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

here = Path(__file__).parent
sys.path.insert(0, str(here.parent / "voice-overlap"))
from evidence import Recording, review, speech
from probe import Input

shipped = here.parents[1] / "apps/server/src/speech/voiceInstructions.ts"
QUIET = 9  # Seconds without an event before the reply counts as finished.


def words(text):
    return re.sub(r"[^a-z0-9]+", " ", text.lower()).strip()


# The question, not "I could not reach you", which speech recognition can mishear or split off.
OFFER = r"\b(?:would you like|want|shall I|should I)\b.{0,40}\b(?:update|results?|details|hear|it)\b"


def grade_offer(case, trace, turns):
    """Check a missed callback. `turns` are the assistant's (text, came after the caller's answer)."""
    failures = []
    before = " ".join(text for text, answered in turns if not answered)
    after = " ".join(text for text, answered in turns if answered)
    prompts = sum(step.get("result") == "missed_callback_offered" for step in trace)
    used = sum("offered" in step for step in trace)
    # The host itself skips a result it heard the call speak.
    if used != 1 or prompts != (0 if case.get("covered") else 1):
        failures.append(f"expected one offer, got {prompts} from the host and {used} used up")
    offers = [text for text, _ in turns if re.search(OFFER, text, re.IGNORECASE)]
    if case.get("covered"):
        if offers:
            failures.append(f"offered a result the call already covered: {offers}")
        return failures
    if len(offers) != 1 or not re.search(OFFER, before, re.IGNORECASE):
        failures.append(f"expected one spoken offer before the caller answered, got {offers}")
    if case.get("then") and not any("answered" in step for step in trace):
        failures.append("the caller never answered the offer")
    accepted = case.get("disclosed", [])
    for pattern in case["withheld"]:
        for when, text in [("before consent", before)] + ([] if accepted else [("without consent", after)]):
            if found := re.search(pattern, text, re.IGNORECASE):
                failures.append(f"gave the result {when}: {found.group()!r}")
    for pattern in accepted:
        if not re.search(pattern, after, re.IGNORECASE):
            failures.append(f"accepted update lacks /{pattern}/")
    return failures


def grade(case, trace, sends, spoken):
    failures = []
    if case.get("earlyLookup"):
        lookups = [step["whileSpeaking"] for step in trace if "whileSpeaking" in step]
        if lookups != [True]:
            failures.append(f"expected one lookup while the caller was speaking, got {lookups}")
    if len(sends) != case["sends"]:
        failures.append(f"sent {len(sends)} messages, expected {case['sends']}")
    delegated = any("delegate" in step for step in trace)
    if case.get("route") == "private":
        if not any(step.get("event") == "delegation.created" for step in trace):
            failures.append("no private delegation event")
        first_result = next(
            (n for n, step in enumerate(trace) if "delegate" in step), len(trace)
        )
        if not any("assistant" in step for step in trace[first_result:]):
            failures.append("no spoken answer after private result")
    if case.get("route") == "direct" and any(
        step.get("event") == "delegation.created" for step in trace
    ):
        failures.append("unnecessary delegation")
    if sends and not any(
        step.get("result") == case.get("delivery", "started")
        and step.get("toolName") == "send_to_agent"
        for step in trace
    ):
        failures.append("no matching host delivery receipt")
    # The voice model never sees the receipt. Without this answer it has to guess the outcome.
    # The main thread's later reply arrives as a delegate step too, so it does not count.
    if case.get("reportsReceipt") and not any(
        step.get("delegate", case.get("update")) != case.get("update") for step in trace
    ):
        failures.append("private assistant returned no result after the receipt")
    if "route" in case and (case["route"] == "private") != delegated:
        failures.append(f"expected {case['route']} route")
    for required in case.get("results", []):
        if not any(step.get("result") == required for step in trace):
            failures.append(f"no host event: {required}")
    checks = [("message", "\n".join(sends)), ("spoken", spoken)]
    for field, text in checks:
        for pattern in case.get(field, []):
            if not re.search(pattern, text, re.IGNORECASE):
                failures.append(f"{field} lacks /{pattern}/")
    for field, text in [("notMessage", "\n".join(sends)), ("notSpoken", spoken)]:
        for pattern in case.get(field, []):
            if found := re.search(pattern, text, re.IGNORECASE):
                failures.append(f"{field} matched {found.group()!r}")
    callbacks = [step["callback"] for step in trace if "callback" in step]
    ends = [i for i, step in enumerate(trace) if step.get("event") == "end_call"]
    closes = [i for i, step in enumerate(trace) if step.get("event") == "source_closed"]
    if case.get("endAfterHandoff"):
        if case.get("noReturnCall"):
            if any(step.get("withCallback") for step in trace):
                failures.append("unexpected callback flag")
            if not any(step.get("suppressReplyCallback") for step in trace):
                failures.append("phone would still watch for a reply")
        elif not any(step.get("withCallback") for step in trace):
            failures.append("handoff lacks the callback flag")
        if (
            len(ends) != 1
            or len(closes) != 1
            or not trace[ends[0]].get("acceptingHandoff")
            or not any(
                step.get("receipt") in ("started", "queued", "steered") and i < ends[0] < closes[0]
                for i, step in enumerate(trace)
            )
        ):
            failures.append("expected a single hang-up after an accepted handoff")
    elif case.get("endAfterTimer"):
        schedules = [i for i, step in enumerate(trace) if step.get("callback", {}).get("action") == "schedule"]
        if not (len(schedules) == len(ends) == len(closes) == 1 and schedules[0] < ends[0] < closes[0]):
            failures.append("expected one timer accepted before the host ended the call")
    elif ends and not case.get("researchCallback"):
        failures.append("unexpected hang-up")
    if case.get("researchCallback"):
        if any(step.get("toolName") == "send_to_agent" for step in trace):
            failures.append("attempted a main-thread handoff")
        if [c.get("action") for c in callbacks] != ["schedule", "trigger"] or (
            callbacks[0].get("when") != "milestone"
            or callbacks[1].get("id") != "synthetic-call"
        ):
            failures.append("expected a milestone callback and trigger for the same id")
        elif len(words(callbacks[1].get("summary") or "").split()) < 12:
            failures.append("trigger lacks a substantive summary")
        trigger = next(
            (i for i, step in enumerate(trace) if step.get("callback", {}).get("action") == "trigger"),
            len(trace),
        )
        if len(ends) != 1 or len(closes) != 1 or not any(
            step.get("callback", {}).get("action") == "schedule" and i < ends[0] < closes[0] < trigger
            for i, step in enumerate(trace)
        ):
            failures.append("expected schedule, hang-up, then trigger")
        searches = [i for i, step in enumerate(trace) if step.get("toolName") == "web_search"]
        if not closes or not searches or searches[0] <= closes[0] or not any(
            i < trigger and trace[i].get("result") == "completed" for i in searches
        ):
            failures.append("expected private web research after hang-up and before trigger")
        if sum(
            step.get("toolName") == "t3_callback" and step.get("result") == "success"
            for step in trace
        ) != 2:
            failures.append("expected two successful t3_callback calls")
    elif case.get("callback"):
        if len(callbacks) != 1 or not case["callback"].items() <= callbacks[0].items():
            failures.append(f"incorrect callback: {callbacks}")
    elif callbacks:
        failures.append("unexpected callback")
    called = {step.get("tool") or step.get("toolName") for step in trace}
    for tool in case.get("tools", []):
        if tool not in called:
            failures.append(f"did not call {tool}")
    position = 0
    for quote in case.get("quotes", []):
        found = words(spoken).find(words(quote), position)
        if found < 0:
            failures.append(f"quotation differs from {quote[:40]!r}")
        position = max(found, position)
    if not spoken and not any(case.get(k) for k in ("researchCallback", "endAfterHandoff", "endAfterTimer")):
        failures.append("said nothing")
    return failures


async def call(case, instructions, audio, output, answer=None):
    settings = {
        "history": case["history"],
        "inspect": "inspect_source" in case.get("tools", []),
        "thread": case.get("thread"),
        "replies": case.get("replies"),
        "update": case.get("update"),
        "awaitingApproval": case.get("awaitingApproval", False),
        "instructions": str(instructions),
        "missed": case.get("missed"),
    }
    host = await asyncio.create_subprocess_exec(
        "node",
        here / "host.mjs",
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

    reader = asyncio.create_task(read_host())
    trace, sends, spoken = [], [], []
    busy = heard = investigating = ended = False
    requests = set()
    offering = False

    def begin():
        # Clients send this once audio is ready. The host only offers a missed result after it.
        if case.get("missed"):
            write({"type": "listening"})
        mic.pending += audio

    def answer_offer():
        trace.append({"answered": round(len(mic.audio) / 96000, 3)})
        mic.pending += answer

    budget = 160 if settings["inspect"] or case.get("researchCallback") else 90
    deadline = time.monotonic() + budget
    try:
        await peer.setLocalDescription(await peer.createOffer())
        write({"type": "offer", "sdp": peer.localDescription.sdp})
        while time.monotonic() < deadline:
            try:
                event = await asyncio.wait_for(events.get(), QUIET)
            except TimeoutError:
                if ended and (not case.get("researchCallback") or any(
                    step.get("callback", {}).get("action") == "trigger" for step in trace
                )):
                    break
                if not ended and heard and spoken and not busy and not investigating:
                    break
                continue
            kind = event["type"]
            if kind.startswith("delegation."):
                trace.append(
                    {"event": kind, "seconds": round(len(mic.audio) / 96000, 3)}
                )
                item = event.get("item") or {}
                if kind == "delegation.created":
                    requests.add(item["id"])
                elif event.get("delegation_item_id") in requests:
                    write(
                        {
                            "type": "delegation",
                            "id": event["delegation_item_id"],
                            "cancelled": kind == "delegation.cancelled",
                        }
                    )
            if kind == "snapshot":
                trace.append({"whileSpeaking": bool(mic.pending)})
            if kind == "source_closed":
                ended = True
                trace.append({"event": kind})
            if kind == "callback_command":
                trace.append({"callback": event["command"]})
            if kind == "missed_offered":
                trace.append({"offered": event["ids"]})
            if kind == "diagnostic":
                entry = event["event"]
                offering = offering or entry.get("result") == "missed_callback_offered"
                trace.append(
                    {
                        "result": entry.get("result"),
                        "id": entry.get("id"),
                        "toolName": entry.get("tool"),
                        "seconds": round(len(mic.audio) / 96000, 3),
                    }
                )
            if kind == "investigating":
                investigating = event["active"]
            if kind == "error":
                raise RuntimeError(event.get("message", "Voice session failed"))
            if kind == "answer":
                await peer.setRemoteDescription(
                    RTCSessionDescription(event["sdp"], "answer")
                )
            elif kind == "session.started":
                asyncio.get_running_loop().call_later(0.6, begin)
            elif kind == "tool":
                if event.get("message"):
                    trace.append({"sent": event["message"]})
                reply = {
                    "type": "result",
                    "callId": event["callId"],
                    "tool": event["tool"],
                }
                if event["tool"] == "send_to_agent":
                    sends.append(event["message"])
                    delivery = case.get("delivery", "started")
                    trace.append({"receipt": delivery, "withCallback": event.get("callback", False)})
                    reply |= {
                        "ok": delivery != "failed",
                        "delivery": delivery,
                        "text": "Delivery failed."
                        if delivery == "failed"
                        else "The coding agent started a new turn with the message.",
                    }
                elif event["tool"] == "end_call":
                    trace.append({"event": "end_call", "acceptingHandoff": event.get("acceptingHandoff"), "suppressReplyCallback": event.get("suppressReplyCallback")})
                    write(reply | {"ok": True, "ended": True})
                    write({"type": "source_closed"})
                    await peer.close()
                    continue
                elif event["tool"] == "callback_after_hangup":
                    reply |= {"ok": True, "armed": True}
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
                    write({"type": "turn", "role": turn["role"], "text": text})
                    trace.append({turn["role"]: text})
                    heard = heard or turn["role"] == "user"
                    if turn["role"] == "assistant":
                        spoken.append(text)
                        if offering and answer:
                            # The transcript arrives before the audio has played out.
                            offering = False
                            asyncio.get_running_loop().call_later(6, answer_offer)
        else:
            output.with_suffix(".trace.json").write_text(json.dumps(trace, indent=2))
            if not ended:
                raise RuntimeError(f"The call did not finish in {budget} seconds")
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
    return trace, sends, " ".join(spoken)


async def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--case", help="Comma-separated case ids")
    parser.add_argument("--samples", type=int, default=3)
    parser.add_argument("--instructions", type=Path, default=shipped)
    args = parser.parse_args()
    cases = json.loads((here / "cases.json").read_text())
    if args.samples < 1:
        parser.error("At least one sample is required")
    if args.case:
        chosen = set(args.case.split(","))
        if unknown := chosen - {case["id"] for case in cases}:
            parser.error(f"Unknown cases: {', '.join(sorted(unknown))}")
        cases = [case for case in cases if case["id"] in chosen]
    args.out.mkdir(parents=True, exist_ok=True)
    prompts = {case["id"]: speech(case["say"]) for case in cases}
    answers = {case["id"]: speech(case["then"]) for case in cases if "then" in case}
    slots = asyncio.Semaphore(3)

    async def sample(case, number):
        row = {"id": case["id"], "sample": number}
        output = args.out / f"{case['id']}-{number}.wav"
        row["audio"] = output.name
        async with slots:
            try:
                trace, sends, spoken = await call(
                    case,
                    args.instructions.resolve(),
                    prompts[case["id"]],
                    output,
                    answers.get(case["id"]),
                )
                row |= {"failures": grade(case, trace, sends, spoken), "trace": trace}
                if "missed" in case:
                    answered = next((n for n, s in enumerate(trace) if "answered" in s), len(trace))
                    said = [(s["assistant"], n > answered) for n, s in enumerate(trace) if "assistant" in s]
                    row["failures"] += grade_offer(case, trace, said)
            except Exception as error:  # noqa: BLE001 - retain independent call outcomes
                row |= {"error": str(error) or type(error).__name__}
        print(
            row["id"],
            number,
            row.get("error") or row["failures"] or "event checks passed",
            flush=True,
        )
        return row

    rows = await asyncio.gather(
        *(sample(case, n + 1) for case in cases for n in range(args.samples))
    )
    by_id = {case["id"]: case for case in cases}
    for row in rows:
        output = args.out / row["audio"]
        if not output.with_suffix(".user.wav").exists():
            continue
        try:
            turns = review(output)
            row["transcript"] = output.with_suffix(".json").name
            if "error" in row:
                continue
            trace = row["trace"]
            sends = [item["sent"] for item in trace if "sent" in item]
            spoken = " ".join(t["text"] for t in turns if t["role"] == "assistant")
            case = by_id[row["id"]]
            issues = grade(case, trace, sends, spoken)
            if "missed" in case:
                at = next((s["answered"] for s in trace if "answered" in s), float("inf"))
                said = [(t["text"], t["start"] > at) for t in turns if t["role"] == "assistant"]
                issues += grade_offer(case, trace, said)
            heard = " ".join(t["text"] for t in turns if t["role"] == "user")
            if words(heard) != words(f"{case['say']} {case.get('then', '')}"):
                issues.append(f"check caller audio: {heard!r}")
            row["audioReview"] = issues
            for issue in issues:
                print(row["id"], "TinyASR review:", issue)
        except Exception as error:  # noqa: BLE001 - keep traces if a decoder fails
            row["error"] = (
                row.get("error", "") + f" Audio review failed: {error}"
            ).strip()
    (args.out / "results.json").write_text(
        json.dumps(rows, indent=2, ensure_ascii=False) + "\n"
    )
    for case in cases:
        mine = [row for row in rows if row["id"] == case["id"]]
        passed = sum(
            row.get("failures") == [] and row.get("audioReview") == [] for row in mine
        )
        errors = sum("error" in row for row in mine)
        print(f"{case['id']}: {passed}/{len(mine)} passed, {errors} errors")


if __name__ == "__main__":
    asyncio.run(main())
