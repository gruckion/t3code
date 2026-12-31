# Live voice during an investigation

Run `uv run evals/voice-overlap/probe.py` on macOS with ffmpeg, Node 24, and a Codex CLI signed in to a ChatGPT account with realtime and Astra access. Tested with Codex 0.180.0. This uses real account quota. It uses macOS speech synthesis for the caller and real WebRTC audio for replies. It never opens the microphone or reads T3 user data.

The first connection delegates to GPT-6.3 Astra with a single read-only MCP tool. The tool holds a synthetic build result for 16 seconds. The caller asks a second question three seconds into the lookup. The probe checks for “twelve” while the tool is running, then “peach” after it completes.

A new host receives the completed turns via V3 initialItems. The caller interrupts a count and asks for the previous word. A new lookup fails the test. This exercises conversation recall across connections, without resuming an in-flight job.

Listen to both WAV files in the printed temporary directory to confirm the audible timing. Model phrasing and service latency can vary. The normal T3 app does not enable this configuration.

Set `VOICE_CONTROL` to `end`, `unavailable`, `queue` or `steer` to exercise one spoken request. The probe closes its own peer for hang-up and checks the selected mode without dispatching work. The unavailable case must direct the caller to the End button. The host tests cover missing and late confirmations.
