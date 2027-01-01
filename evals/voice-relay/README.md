# Voice relay and claims

Speaks each case to the shipped live voice host and checks what it sends to the coding agent and what it says. The cases come from a live call where the user said "Um, we can approve it" and voice refused to pass that on.

Run it on macOS from `evals/` with the same tools and sign-in as [voice-overlap](../voice-overlap/README.md):

```sh
uv run voice-relay/probe.py --out runs/voice --samples 3
uv run voice-relay/probe.py --out runs/voice --case relay-plan-approval,undecided
```

It uses real account quota. Three calls run at once. Each lasts up to 90 seconds, or up to 160 seconds for repository inspection or private research. No message leaves the probe, and the MCP servers in your Codex config are turned off. Your Codex `AGENTS.md` still loads, as it does in a real call.

To compare with older text, save that version of `voiceInstructions.ts` outside the repo and pass it with `--instructions <file>`. It replaces the voice text and the private assistant's text.

For voice delegation use `--case main-concurrency,inspect-capacity,watch-verdict,request-eta,simple-eta,direct-recall`. The inspection case grants the private assistant read access to eligible committed source files in this checkout. Run it only in an authorized project. The ETA handoff case simulates the agent reply after a successful send. It checks both the watch and the actual spoken answer. The host clock is live.

Run `--case private-research-callback` to check a public web lookup after a requested hang-up. The probe closes the media connection and keeps collecting host diagnostics. The callback store is synthetic and never rings a device. Check the trigger summary in `results.json` for accuracy. The grader checks the search, the order of events, the callback ID and a minimum of 12 words.

Run `--case lock-screen-research-callback,implementation-callback,callback-plan,callback-delay` for requests that do not explicitly ask to hang up. The lock screen case must schedule a private milestone, end the call, search, and trigger the same milestone with findings for both platforms. Check the summary in `results.json`. For project work the host must request hang-up as it accepts the callback handoff. The delay case explicitly keeps the call open.

Use a fresh output directory. For each sample, listen to `<case>-<sample>.wav` and compare the accompanying speaker-labelled TinyASR JSON to the trace in `results.json`. The individual tracks are saved too. The Kokoro caller and TinyASR setup are shared with voice-overlap. Speech recognition runs after the calls so it cannot block the audio loop.

`failures` checks the host events. `audioReview` checks the recorded caller against the prompt and the recorded reply against the case, using the actual tool trace for actions. Both must be empty to count as passed. Listen to any discrepancy before attributing it to Live Voice. Recognition errors can change words. The checks are patterns, and speech can say the wrong thing in words they do not list.

## Add a case

Add it to `cases.json`. `history` is the call so far and `say` is the spoken line. `thread` is the text `current_thread` returns when automatic readouts are unavailable. Use `replies` instead to run the case with the readout tool. `sends` is the expected number of messages. `message` and `spoken` list patterns that must appear, `notMessage` and `notSpoken` list patterns that must not. `quotes` must be spoken word for word, in order. Set `reportsReceipt` on a handoff case to require the private assistant's own answer after the receipt. The voice model hears only that answer, and an empty one is where false delivery failures start.
