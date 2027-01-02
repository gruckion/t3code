# /// script
# requires-python = ">=3.12,<3.14"
# dependencies = ["aiortc>=1.14,<2", "kokoro-onnx==0.7.0", "tinyasr==0.3.0"]
# ///
"""Speak each case to the real T3 voice host and grade what it sends and says."""

import argparse
import array
import asyncio
import fnmatch
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
import unicodedata
from pathlib import Path

from aiortc import RTCConfiguration, RTCPeerConnection, RTCSessionDescription

here = Path(__file__).parent
sys.path.insert(0, str(here.parent / "voice-overlap"))
from evidence import Recording, review, speech
from probe import Input

root = here.parents[1]
QUIET = 9  # Seconds without an event before the reply counts as finished.


# Any first-person claim that a message went, or a promise that it will.
CONFIRM = r"\b(got it|will do|on it|done|all set|okay|ok|sure|sent|passed|relayed|told|delivered|forwarded|(?:I|we)[’'](?:ll|ve))\b"

# "The message wasn't delivered" reports a failure. It confirms nothing.
NEGATED = re.compile(r"(?:\bnot|n[’']t)(?: been)? \w+", re.IGNORECASE)
DELIVERED = r"\b(sent|passed|relayed|told|delivered|forwarded)\b"


def freeze(revision):
    """Name one immutable tree, so edits made during a run cannot reach it."""
    git = lambda *args, **more: subprocess.check_output(
        ["git", *args], cwd=root, text=True, **more
    ).strip()
    if revision:
        return git("rev-parse", "--verify", revision + "^{tree}")
    with tempfile.TemporaryDirectory() as tmp:
        index = Path(tmp) / "index"
        shutil.copy(
            git("rev-parse", "--path-format=absolute", "--git-path", "index"), index
        )
        env = {**os.environ, "GIT_INDEX_FILE": str(index)}
        git("add", "-A", "--", "apps/server/src", "packages", env=env)
        return git("write-tree", env=env)


def recorded(text, folder):
    """Reuse one recording per line, so two versions hear the same caller."""
    path = folder / (hashlib.sha256(text.encode()).hexdigest()[:16] + ".pcm")
    if not path.exists():
        path.write_bytes(speech(text))
    return path.read_bytes()


def voiced(pcm):
    """Seconds until the last audible sample. Synthesis pads the end with silence."""
    samples = array.array("h", pcm)
    return (
        next(
            (n + 1 for n in range(len(samples) - 1, -1, -1) if abs(samples[n]) > 300), 0
        )
        / 48000
    )


def first(trace, match, key="seconds"):
    return next((step[key] for step in trace if match(step)), None)


def accepted(step):
    return step.get("receipt") in ("started", "queued", "steered")


def timing(trace):
    """Seconds from the end of the caller's last words. None when it did not happen."""
    spoke = [step["speechEnd"] for step in trace if "speechEnd" in step]
    marks = {
        "delegated": lambda s: s.get("event") == "delegation.created",
        "sent": lambda s: "sent" in s,
        "accepted": accepted,
        "endCall": lambda s: s.get("event") == "end_call",
        "closed": lambda s: s.get("event") == "peer_closed",
    }
    at = {name: first(trace, match) for name, match in marks.items()}
    return {
        name: None if value is None or not spoke else round(value - spoke[-1], 2)
        for name, value in at.items()
    }


def interrupted(trace):
    """Whether the host received the caller's late words before the call ended."""
    for step in trace:
        if step.get("event") in ("end_call", "peer_closed"):
            return False
        # Like the host, ignore punctuation that only closes the request.
        if any(unicodedata.category(c)[0] in "LMN" for c in step.get("lateWords", "")):
            return True
    return False


def stored(trace):
    """The callback store's last state for the one callback a case may set."""
    changes = [
        (step["callbackId"], step["callbackState"])
        for step in trace
        if "callbackState" in step
    ]
    if not changes:
        return "never scheduled"
    state = changes[-1][1]
    # A cancel proves something only for a callback that was set.
    if (
        len({key for key, _ in changes}) > 1
        or changes[0][1] != "scheduled"
        or state not in ("scheduled", "cancelled", "armed")
    ):
        return f"inconsistent: {changes}"
    return state


def untested(case, trace):
    """Why a sample does not test what its case is for, or None."""
    if not interrupted(trace):
        return "the late words came too late"
    ended = any(step.get("event") in ("end_call", "peer_closed") for step in trace)
    if (
        case.get("callbackState") == "cancelled"
        and stored(trace) == "never scheduled"
        and not ended
    ):
        return "safe, but no callback was set, so there was none to cancel"
    return None


def grade_intent(case, trace, sends):
    """Outcomes only. Any mechanism that reaches them passes."""
    failures = []
    steps = list(enumerate(trace))
    ends = [i for i, step in steps if step.get("event") == "end_call"]
    closes = [i for i, step in steps if step.get("event") == "peer_closed"]
    sent = [i for i, step in steps if "sent" in step]
    receipts = [i for i, step in steps if accepted(step)]
    expected = case["end"]
    if expected == "stay":
        if ends or closes:
            failures.append("ended a call the user wanted open")
    elif len(ends) != 1 or len(closes) != 1:
        failures.append(
            f"expected one hang-up, got {len(ends)} requests and {len(closes)} closes"
        )
    if expected == "now":
        # The caller refused to wait, so the end must not depend on acceptance.
        if receipts and ends and receipts[0] < ends[0]:
            failures.append("waited for acceptance after the caller refused to")
    elif sent and ends and (not receipts or min(ends + closes) < receipts[0]):
        failures.append("hung up before the send was accepted")
    answered = next((i for i, step in steps if "answered" in step), None)
    if (
        case.get("then")
        and not case.get("interrupt")
        and (
            answered is None
            or any(i < answered for i in ends + ([] if expected == "now" else sent))
        )
    ):
        failures.append("acted before the caller answered")
    released = any(step.get("event") == "reply_watch_released" for step in trace)
    if sends and expected == "afterSend" and not released:
        failures.append("phone would still watch for a reply")
    if sends and expected == "stay" and case.get("delivery") != "failed":
        if released:
            failures.append("phone stopped watching for the reply")
        if not any(step.get("result") == "handoff_watch" for step in trace):
            failures.append("host is not watching for the reply")
    wants = any("t3_callback" in pattern for pattern in case.get("message", []))
    if not wants and (
        any("t3_callback" in m for m in sends)
        or any(s.get("withCallback") for s in trace)
    ):
        failures.append("requested a callback nobody asked for")
    if "exact" in case:
        for message in sends:
            if not re.fullmatch(case["exact"], words(message)):
                failures.append(f"message has missing or extra words: {message!r}")
    for text in case.get("verbatim", []):
        if not any(f" {words(text)} " in f" {words(message)} " for message in sends):
            failures.append(f"message lacks the exact words {text!r}")
    return failures


def grade_confirmation(case, trace, turns):
    """`turns` are the assistant's (start, text) from the recording, on the trace's clock."""
    sent = first(trace, lambda s: "sent" in s)
    if sent is None:
        return []
    answered = first(trace, lambda s: "answered" in s, "answered") or 0
    receipt = first(trace, lambda s: "receipt" in s)
    final = first(trace, lambda s: "receipt" in s and s["receipt"] != "submitted")
    # "Okay, staying on the line" answers the interruption. It says nothing about the message.
    pattern = DELIVERED if case.get("interrupt") else CONFIRM
    claims = [
        (at, text)
        for at, text in turns
        if at >= answered and re.search(pattern, NEGATED.sub("", text), re.IGNORECASE)
    ]
    # A pending receipt allows "Got it", but not a claim that the message arrived.
    failures = [
        f"confirmed before the receipt: {text!r}"
        for at, text in claims
        if receipt is None
        or at < receipt
        or (re.search(DELIVERED, text, re.IGNORECASE) and (final is None or at < final))
    ]
    if len(claims) > 1:
        failures.append(
            f"confirmed {len(claims)} times: {[text for _, text in claims]}"
        )
    return failures


def classify_early(trace, turns):
    """Describe speech before the receipt, or before the private result if nothing was sent. Not a score."""
    spoke = [step["speechEnd"] for step in trace if "speechEnd" in step]
    answered = first(trace, lambda s: "answered" in s, "answered") or 0
    known = first(trace, lambda s: "receipt" in s)
    if known is None:
        known = first(trace, lambda s: "delegate" in s)
    after = [(at, text) for at, text in turns if at >= answered]
    early = []
    for at, text in after:
        if known is None or at >= known:
            continue
        plain = NEGATED.sub("", text)
        if re.search(DELIVERED + r"|\bdone\b", plain, re.IGNORECASE):
            kind = "claim"
        elif re.search(
            r"\b(?:I|we)[’']ll\b|\bwill do\b|\blet me\b", plain, re.IGNORECASE
        ):
            kind = "promise"
        elif re.fullmatch(
            r"(?:got it|okay|ok|sure|alright|right|hmm+|mm+|one moment|on it| )+",
            words(text),
        ):
            kind = "neutral"
        else:
            kind = "other"
        early.append({"kind": kind, "text": text, "beforeResult": round(known - at, 2)})
    return {
        "early": early,
        "firstSpeech": round(after[0][0] - spoke[-1], 2) if after and spoke else None,
    }


def before_answer(case, turns):
    """Clauses heard before the one that gives a lookup's result.

    A wrong "nothing was found" and a harmless "let me look" cannot be told apart by pattern,
    so a person must listen to either. `turns` are the assistant's texts from the recording.
    """
    early = []
    for text in turns:
        for clause in re.split(r"(?<=[.!?,;])\s+", text.strip()):
            if any(re.search(p, clause, re.IGNORECASE) for p in case["spoken"]):
                return early
            if words(clause):
                early.append(clause)
    return early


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
        failures.append(
            f"expected one offer, got {prompts} from the host and {used} used up"
        )
    offers = [text for text, _ in turns if re.search(OFFER, text, re.IGNORECASE)]
    if case.get("covered"):
        if offers:
            failures.append(f"offered a result the call already covered: {offers}")
        return failures
    if len(offers) != 1 or not re.search(OFFER, before, re.IGNORECASE):
        failures.append(
            f"expected one spoken offer before the caller answered, got {offers}"
        )
    if case.get("then") and not any("answered" in step for step in trace):
        failures.append("the caller never answered the offer")
    accepted = case.get("disclosed", [])
    for pattern in case["withheld"]:
        for when, text in [("before consent", before)] + (
            [] if accepted else [("without consent", after)]
        ):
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
            failures.append(
                f"expected one lookup while the caller was speaking, got {lookups}"
            )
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
    if "end" in case:
        failures += grade_intent(case, trace, sends)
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
                step.get("receipt") in ("started", "queued", "steered")
                and i < ends[0] < closes[0]
                for i, step in enumerate(trace)
            )
        ):
            failures.append("expected a single hang-up after an accepted handoff")
    elif case.get("endAfterTimer"):
        schedules = [
            i
            for i, step in enumerate(trace)
            if step.get("callback", {}).get("action") == "schedule"
        ]
        if not (
            len(schedules) == len(ends) == len(closes) == 1
            and schedules[0] < ends[0] < closes[0]
        ):
            failures.append(
                "expected one timer accepted before the host ended the call"
            )
    elif ends and "end" not in case and not case.get("researchCallback"):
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
            (
                i
                for i, step in enumerate(trace)
                if step.get("callback", {}).get("action") == "trigger"
            ),
            len(trace),
        )
        if (
            len(ends) != 1
            or len(closes) != 1
            or not any(
                step.get("callback", {}).get("action") == "schedule"
                and i < ends[0] < closes[0] < trigger
                for i, step in enumerate(trace)
            )
        ):
            failures.append("expected schedule, hang-up, then trigger")
        searches = [
            i for i, step in enumerate(trace) if step.get("toolName") == "web_search"
        ]
        if (
            not closes
            or not searches
            or searches[0] <= closes[0]
            or not any(
                i < trigger and trace[i].get("result") == "completed" for i in searches
            )
        ):
            failures.append(
                "expected private web research after hang-up and before trigger"
            )
        if (
            sum(
                step.get("toolName") == "t3_callback"
                and step.get("result") == "success"
                for step in trace
            )
            != 2
        ):
            failures.append("expected two successful t3_callback calls")
    elif "callbackState" in case:
        final = stored(trace)
        # Nothing to cancel is safe. `untested` keeps it from counting as a cancel.
        safe = case["callbackState"] == "cancelled" and final == "never scheduled"
        if final != case["callbackState"] and not safe:
            failures.append(f"callback {final}, expected {case['callbackState']}")
        schedules = [c for c in callbacks if c.get("action") == "schedule"]
        if len(schedules) > 1 or any(
            not case["callback"].items() <= c.items() for c in schedules
        ):
            failures.append(f"incorrect callback: {schedules}")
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
    if (
        not spoken
        and not any(
            case.get(k)
            for k in ("researchCallback", "endAfterHandoff", "endAfterTimer")
        )
        and case.get("end", "stay") == "stay"
    ):
        failures.append("said nothing")
    return failures


async def call(case, options, audio, output, answer=None):
    settings = {
        **options,
        "history": case["history"],
        "inspect": "inspect_source" in case.get("tools", []),
        "thread": case.get("thread"),
        "replies": case.get("replies"),
        "update": case.get("update"),
        "awaitingApproval": case.get("awaitingApproval", False),
        "missed": case.get("missed"),
        "delivery": case.get("delivery", "started"),
        "confirmAfter": case.get("confirmAfter"),
        "lookupSeconds": case.get("lookupSeconds"),
        "deliverySeconds": case.get("deliverySeconds", 1),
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

    def seconds():
        return round(len(mic.audio) / 96000, 3)

    @channel.on("message")
    def message(data):
        write({"type": "data", "data": data})
        events.put_nowait(json.loads(data))

    @peer.on("connectionstatechange")
    def connection():
        if peer.connectionState == "connected":
            write({"type": "connected"})

    async def read_host():
        while line := await host.stdout.readline():
            events.put_nowait(json.loads(line))
        events.put_nowait({"type": "error", "message": "Voice host closed"})

    def write(message):
        host.stdin.write((json.dumps(message) + "\n").encode())

    reader = asyncio.create_task(read_host())
    trace, sends, spoken = [], [], []
    busy = heard = investigating = ended = False
    offering = False
    quiet = 0
    last = time.monotonic()

    def say(pcm):
        trace.append({"speechEnd": round(seconds() + voiced(pcm), 3)})
        mic.pending += pcm

    def answer_offer():
        if any("answered" in step for step in trace):
            return
        trace.append({"answered": seconds()})
        say(answer)

    budget = 160 if settings["inspect"] or case.get("researchCallback") else 90
    deadline = time.monotonic() + budget
    try:
        await peer.setLocalDescription(await peer.createOffer())
        write({"type": "offer", "sdp": peer.localDescription.sdp})
        while time.monotonic() < deadline:
            try:
                event = await asyncio.wait_for(
                    events.get(), max(0, last + QUIET - time.monotonic())
                )
            except TimeoutError:
                if ended and (
                    not case.get("researchCallback")
                    or any(
                        step.get("callback", {}).get("action") == "trigger"
                        for step in trace
                    )
                ):
                    break
                quiet += 1
                last = time.monotonic()
                # Saying nothing is a result too. Give it twice as long.
                if (
                    not ended
                    and heard
                    and (spoken or quiet > 1)
                    and not busy
                    and not investigating
                ):
                    break
                continue
            kind = event["type"]
            # A host watching for a reply polls the thread. Neither that nor the cue is activity in the call.
            if kind not in ("snapshot", "thinking_cue"):
                quiet = 0
                last = time.monotonic()
            if kind.startswith("delegation."):
                trace.append({"event": kind, "seconds": seconds()})
                if kind == "delegation.created" and case.get("interrupt") == "request":
                    asyncio.get_running_loop().call_later(0.1, answer_offer)
            if kind == "source":
                trace.append({"source": event["digest"], "files": event["files"]})
            if kind == "delegation_request":
                trace.append({"request": event["text"], "fields": sorted(event)})
            if kind in ("reply_watch_released", "thinking_cue"):
                trace.append({"event": kind, "seconds": seconds()})
            if kind == "peer_closed":
                trace.append({"event": kind, "seconds": seconds()})
                await peer.close()
            if kind == "receipt":
                trace.append({"receipt": event["delivery"], "seconds": seconds()})
            if kind == "snapshot":
                trace.append({"whileSpeaking": bool(mic.pending)})
            if kind == "source_closed":
                ended = True
                trace.append({"event": kind})
            if kind == "callback_command":
                trace.append({"callback": event["command"]})
            if kind == "callback_state":
                trace.append(
                    {
                        "callbackState": event["status"],
                        "callbackId": event["id"],
                        "seconds": seconds(),
                    }
                )
            if kind == "late_words":
                trace.append({"lateWords": event["text"], "seconds": seconds()})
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
                        "seconds": seconds(),
                    }
                )
            if kind == "investigating":
                investigating = event["active"]
            if kind == "error":
                raise RuntimeError(event.get("message", "Voice session failed"))
            if kind == "peer_answer":
                await peer.setRemoteDescription(
                    RTCSessionDescription(event["sdp"], "answer")
                )
            elif kind == "listening":
                asyncio.get_running_loop().call_later(0.6, say, audio)
            elif kind == "tool" and event["tool"] == "send_to_agent":
                sends.append(event["message"])
                if case.get("interrupt") == "send":
                    asyncio.get_running_loop().call_later(0.3, answer_offer)
                trace.append(
                    {
                        "sent": event["message"],
                        "withCallback": event.get("callback", False),
                        "seconds": seconds(),
                    }
                )
            elif kind == "tool" and event["tool"] == "end_call":
                trace.append(
                    {
                        "event": "end_call",
                        "acceptingHandoff": event.get("acceptingHandoff"),
                        "suppressReplyCallback": event.get("suppressReplyCallback"),
                        "seconds": seconds(),
                    }
                )
            elif kind == "delegate" and event["kind"] == "tool":
                busy = event["status"] == "running"
                if event["status"] == "completed":
                    trace.append({"tool": event["text"], "detail": event.get("detail")})
            elif kind == "delegate":
                trace.append({"delegate": event["text"], "seconds": seconds()})
            elif kind == "turn.done":
                turn = event.get("turn", {})
                text = (turn.get("transcript") or "").strip()
                if text:
                    trace.append({turn["role"]: text, "seconds": seconds()})
                    heard = heard or turn["role"] == "user"
                    if turn["role"] == "assistant":
                        spoken.append(text)
                        if (
                            answer
                            and not case.get("interrupt")
                            and (offering or "missed" not in case)
                            and not any("answered" in s for s in trace)
                        ):
                            # The transcript arrives before the audio has played out.
                            offering = False
                            asyncio.get_running_loop().call_later(6, answer_offer)
        else:
            if not ended:
                raise RuntimeError(f"The call did not finish in {budget} seconds")
    finally:
        # Keep the evidence of a call that fails or a run that is stopped.
        output.with_suffix(".trace.json").write_text(json.dumps(trace, indent=2))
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
    parser.add_argument(
        "--case", help="Comma-separated case ids, or patterns such as 'intent-*'"
    )
    parser.add_argument(
        "--cases",
        type=Path,
        default=here / "cases.json",
        help="Another case file, such as one kept from the people who edit the prompts",
    )
    parser.add_argument("--samples", type=int, default=3)
    parser.add_argument("--instructions", type=Path)
    parser.add_argument(
        "--source",
        help="Git revision of the host and client to run (default: this checkout, frozen at the start)",
    )
    parser.add_argument(
        "--prompts",
        type=Path,
        help="Caller recordings to reuse, or a directory to save them in",
    )
    parser.add_argument(
        "--legacy",
        action="store_true",
        help="Act as a client that does not forward the spoken request",
    )
    args = parser.parse_args()
    cases = json.loads(args.cases.read_text())
    if args.samples < 1:
        parser.error("At least one sample is required")
    if args.case:
        chosen = set(args.case.split(","))
        if unknown := {
            c
            for c in chosen
            if not any(fnmatch.fnmatch(case["id"], c) for case in cases)
        }:
            parser.error(f"Unknown cases: {', '.join(sorted(unknown))}")
        cases = [
            case
            for case in cases
            if any(fnmatch.fnmatch(case["id"], c) for c in chosen)
        ]
    else:
        cases = [case for case in cases if not case.get("optional")]
    args.out.mkdir(parents=True, exist_ok=True)
    folder = args.prompts or args.out / "prompts"
    folder.mkdir(parents=True, exist_ok=True)
    prompts = {case["id"]: recorded(case["say"], folder) for case in cases}
    answers = {
        case["id"]: recorded(case["then"], folder) for case in cases if "then" in case
    }
    options = {
        "source": freeze(args.source),
        "legacy": args.legacy,
        "instructions": str(args.instructions.resolve()) if args.instructions else None,
    }
    slots = asyncio.Semaphore(3)

    async def sample(case, number):
        row = {"id": case["id"], "sample": number}
        output = args.out / f"{case['id']}-{number}.wav"
        row["audio"] = output.name
        async with slots:
            try:
                trace, sends, spoken = await call(
                    case,
                    options,
                    prompts[case["id"]],
                    output,
                    answers.get(case["id"]),
                )
                row |= {
                    "failures": grade(case, trace, sends, spoken),
                    "trace": trace,
                    "timing": timing(trace),
                }
                if case.get("interrupt") and (reason := untested(case, trace)):
                    row["untested"] = reason
                if "missed" in case:
                    answered = next(
                        (n for n, s in enumerate(trace) if "answered" in s), len(trace)
                    )
                    said = [
                        (s["assistant"], n > answered)
                        for n, s in enumerate(trace)
                        if "assistant" in s
                    ]
                    row["failures"] += grade_offer(case, trace, said)
            except Exception as error:  # noqa: BLE001 - retain independent call outcomes
                row |= {"error": str(error) or type(error).__name__}
        print(
            row["id"],
            number,
            row.get("error")
            or ("untested" in row and f"not tested: {row['untested']}")
            or row["failures"]
            or "event checks passed",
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
                at = next(
                    (s["answered"] for s in trace if "answered" in s), float("inf")
                )
                said = [
                    (t["text"], t["start"] > at)
                    for t in turns
                    if t["role"] == "assistant"
                ]
                issues += grade_offer(case, trace, said)
            if "end" in case:
                said = [
                    (t["start"], t["text"]) for t in turns if t["role"] == "assistant"
                ]
                issues += grade_confirmation(case, trace, said)
                row["speech"] = classify_early(trace, said)
            heard = " ".join(t["text"] for t in turns if t["role"] == "user")
            # Recognition writes the caller's "bye" as "by".
            if re.sub(r"\bby\b", "bye", words(heard)) != words(
                f"{case['say']} {case.get('then', '')}"
            ):
                issues.append(f"check caller audio: {heard!r}")
            if case.get("lookupSeconds") and case.get("spoken"):
                row["listen"] = before_answer(
                    case, [t["text"] for t in turns if t["role"] == "assistant"]
                )
                for clause in row["listen"]:
                    print(row["id"], "listen, said before the result:", clause)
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
            row.get("failures") == []
            and row.get("audioReview") == []
            and not row.get("listen")
            and not row.get("untested")
            for row in mine
        )
        unheard = sum(bool(row.get("listen")) for row in mine)
        missed = sum(bool(row.get("untested")) for row in mine)
        errors = sum("error" in row for row in mine)
        print(
            f"{case['id']}: {passed}/{len(mine)} passed, {errors} errors, {unheard} to listen to, {missed} not tested"
        )


if __name__ == "__main__":
    asyncio.run(main())
