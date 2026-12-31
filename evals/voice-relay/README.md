# Voice relay and claims

Speaks each case to the shipped live voice host and checks what it sends to the coding agent and what it says. The cases come from a live call where the user said "Um, we can approve it" and voice refused to pass that on.

Run it on macOS from `evals/` with the same tools and sign-in as [voice-overlap](../voice-overlap/README.md):

```sh
uv run voice-relay/probe.py --out runs/voice --samples 3
uv run voice-relay/probe.py --out runs/voice --case relay-plan-approval,undecided
```

It uses real account quota. Three calls run at once. Each lasts 20 to 90 seconds. No message leaves the probe, and the MCP servers in your Codex config are turned off. Your Codex `AGENTS.md` still loads, as it does in a real call.

To compare with older text, save that version of `voiceInstructions.ts` outside the repo and pass it with `--instructions <file>`.

Read the traces in `results.json` as well as the score. The checks are patterns, and speech can say the wrong thing in words they do not list.

## Add a case

Add it to `cases.json`. `history` is the call so far and `say` is the spoken line. `thread` is the text `current_thread` returns when automatic readouts are unavailable. Use `replies` instead to run the case with the readout tool. `sends` is the expected number of messages. `message` and `spoken` list patterns that must appear, `notMessage` and `notSpoken` list patterns that must not. `quotes` must be spoken word for word, in order.
