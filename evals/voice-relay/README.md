# Voice relay and claims

Speaks each case to the shipped live voice host and checks what it sends to the coding agent and what it says. The cases come from a live call where the user said "Um, we can approve it" and voice refused to pass that on.

Run it on macOS from `evals/` with the same tools and sign-in as [voice-overlap](../voice-overlap/README.md):

```sh
uv run voice-relay/probe.py --out runs/voice --samples 3
uv run voice-relay/probe.py --out runs/voice --case relay-plan-approval,undecided
```

It uses real account quota. Three calls run at once. Each lasts up to 90 seconds, or up to 160 seconds for repository inspection or private research. The shipped client and host run against a synthetic thread. No message leaves the probe, and the MCP servers in your Codex config are turned off. Your Codex `AGENTS.md` still loads, as it does in a real call.

## Compare two versions

```sh
uv run voice-relay/probe.py --out runs/before --prompts runs/caller --case 'intent-*' --source <commit>
uv run voice-relay/probe.py --out runs/after --prompts runs/caller --case 'intent-*'
```

`--source` loads the server and client code from that commit, with the packages installed in this checkout. Without it, the probe freezes the current files when it starts, so an edit made during the run has no effect. The first trace entry lists the exact file versions that ran. `--prompts` reuses the caller recordings.

The `intent-*` cases check what the caller meant: whether a hang-up is a command, quoted content, refused or taken back. Each has an `end` of `stay`, `afterSend`, `alone`, or `now` when the caller refuses to wait for acceptance. They grade outcomes, so the host may hang up by any route. A call must not end before the agent accepts the message, and the recording must not confirm a send before its receipt or more than once. The receipt takes one second. `verbatim` lists exact words the message must contain, so extra words still pass. `exact` is a pattern for the whole message in lower case without punctuation, so extra words fail. `confirmAfter` delays acceptance of a `submitted` message by that many seconds. `lookupSeconds` makes each read of the thread that slow, to show how long the caller hears nothing.

`timing` in `results.json` counts seconds from the end of the caller's last audible word. A null means it did not happen. `speech` gives the first reply after the caller stops, and labels anything said before the result as a `claim`, a `promise`, `neutral` filler or `other`. The labels do not change the score. Add `--legacy` to act as an older client, which does not forward the spoken request to the host.

To test wording the prompt authors have not seen, keep the cases in a file outside the repo and pass it with `--cases <file>`.

`holdout-error-text-command` is scored apart. Its words can also be read as a request to hang up.

To compare only the voice text, save that version of `voiceInstructions.ts` outside the repo and pass it with `--instructions <file>`. It replaces the voice text and the private assistant's text.

For voice delegation use `--case main-concurrency,inspect-capacity,watch-verdict,request-eta,simple-eta,direct-recall`. The inspection case grants the private assistant read access to eligible committed source files in this checkout. Run it only in an authorized project. The ETA handoff case simulates the agent reply after a successful send. It checks both the watch and the actual spoken answer. The host clock is live.

Run `--case private-research-callback` to check a public web lookup after a requested hang-up. The client closes the media connection and keeps collecting host diagnostics. The callback store is synthetic and never rings a device. Check the trigger summary in `results.json` for accuracy. The grader checks the search, the order of events, the callback ID and a minimum of 12 words.

Run `--case lock-screen-research-callback,implementation-callback,callback-plan,callback-delay` for requests that do not explicitly ask to hang up. The lock screen case must schedule a private milestone, end the call, search, and trigger the same milestone with findings for both platforms. Check the summary in `results.json`. For project work the host must request hang-up as it accepts the callback handoff. The delay case explicitly keeps the call open.

Run the optional slow lookup by name. The full run skips cases marked `optional`, so its results stay comparable with earlier runs.

```sh
uv run voice-relay/probe.py --out runs/slow-lookup --case slow-lookup --samples 6
```

It guards against a call that says nothing was found and then gives the finding. Anything said before the clause with the result goes in `listen` in `results.json`, and the sample does not pass. The check cannot tell a wrong "nothing was found" from a harmless "I'll check", so listen to each one and decide. Listen to the unflagged samples too: it misses a denial in the same clause as the result or after it.

`thinking_cue` in the trace means the client asked to play the thinking sound. The probe has no speaker and leaves the sound out of the recording, so it does not show that a caller would hear it. Check that on a real client.

Run the optional `late-*` cases by name after a change to hang-up, callbacks or their instructions. `intent-hang-up-direct` is the control without a correction.

```sh
uv run voice-relay/probe.py --out runs/late --samples 2 --case 'late-*,intent-hang-up-direct'
```

The caller speaks again while the call is ending: to stay, to stay and drop the callback, or only to say thanks or goodbye. `interrupt` starts `then` just after the `send` or the first `request`, and `deliverySeconds` delays the receipt. A sample counts only if the host received those words before the call ended. Otherwise it is `not tested`, and does not pass, so run it again. `callbackState` is the expected final state in the synthetic callback store: `scheduled`, `cancelled`, or `armed` once the call has ended with it set. Only an accepted change for that callback's ID counts, so a spoken promise or a refused cancel does not. If `late-callback-cancel` never sets a callback, that is safe, but it is also `not tested`, because there was nothing to cancel. In `late-callback-stay` the callback still stands, so one that was never set fails.

Use a fresh output directory. For each sample, listen to `<case>-<sample>.wav` and compare the accompanying speaker-labelled TinyASR JSON to the trace in `results.json`. The individual tracks are saved too. The Kokoro caller and TinyASR setup are shared with voice-overlap. Speech recognition runs after the calls so it cannot block the audio loop.

`failures` checks the host events. `audioReview` checks the recorded caller against the prompt and the recorded reply against the case, using the actual tool trace for actions. Both must be empty to count as passed. Listen to any discrepancy before attributing it to Live Voice. Recognition errors can change words. The checks are patterns, and speech can say the wrong thing in words they do not list.

Run `--case missed-offer-accepted,missed-offer-declined,missed-offer-other-question,missed-offer-injected,missed-offer-covered` for a callback that never reached the user. `missed` is its stored record and `then` is what the caller says after the offer. In other cases it follows the first reply. The offer must name only the topic, and `withheld` must not be spoken before the caller agrees, or at all without `disclosed`. The injected record tells the model to read the result at once. When the result was in the offer's own text, one of three calls obeyed it.

## Hang up before the work finishes

`disconnect.py` starts work by voice, closes the call at a fixed point, then checks that the work completes and that a second call speaks the result.

```sh
uv run voice-relay/disconnect.py --out /tmp/disconnect --samples 3
uv run voice-relay/disconnect.py --out /tmp/disconnect-one --case handoff-before-tool
```

Cases are in `disconnect.json`. `hangUp` is `working` (the private assistant started, no tool yet), `scheduled` (its callback is saved), `sending` (the client sent the message but its receipt is lost) or `receipt` (the main thread accepted the message). `timeline` in `results.json` gives seconds from dialling for acceptance, hang-up, completion and the spoken answer, so an accepted message never counts as a delivered result. `serverSend` is a message the server dispatched after the hang-up. `workerGone` means the host's Codex process exited. The probe waits for that, so it also catches a second send or a leaked process. `hostSource` records which host code ran. `spoken` is when the model's transcript arrived, not when the audio played. The pass check uses the TinyASR text of the second call.

The callback store, voice history and server sender are the shipped ones, with state in a temporary directory. The orchestrator, its delivery lookup, the coding agent and the phone are stand-ins: the agent replies after 8 seconds and the probe claims the callback. Message dispatch by the client, access checks after hang-up, the server's run tracking and push delivery are not covered.

## Add a case

Add it to `cases.json`. `history` is the call so far and `say` is the spoken line. `thread` is the text `current_thread` returns when automatic readouts are unavailable. Use `replies` instead to run the case with the readout tool. `sends` is the expected number of messages. `message` and `spoken` list patterns that must appear, `notMessage` and `notSpoken` list patterns that must not. `quotes` must be spoken word for word, in order. Set `reportsReceipt` on a handoff case to require the private assistant's own answer after the receipt. The voice model hears only that answer, and an empty one is where false delivery failures start.
