# Live voice during an investigation

Run `uv run evals/voice-overlap/probe.py` on macOS with ffmpeg, Node 24, and a Codex CLI signed in to a ChatGPT account with realtime and GPT-6 Luna access. Tested with Codex 0.180.0. This uses real account quota. The caller is Kokoro (af_heart). The replies come from ChatGPT Live over WebRTC. It never opens the microphone or reads T3 user data.

Use Python 3.12 with uv. Set `KOKORO_MODELS` to the directory containing Kokoro Reader's `model_quantized.onnx` and `af_heart.bin` (default `~/gruckion-workdir/kokoro-reader/assets/models`). TinyASR downloads the English-capable `en-es-it-pt` model on first use. Recognition runs locally. There is no system speech fallback.

The first connection delegates to GPT-6 Luna with a single read-only MCP tool. The tool holds a synthetic build result for 16 seconds. The caller asks a second question three seconds into the lookup. The probe checks for “twelve” while the tool is running, then “peach” after it completes.

A new host receives the completed turns via V3 initialItems. The caller interrupts a count and asks for the previous word. A new lookup fails the test. This exercises conversation recall across connections, without resuming an in-flight job.

Set `VOICE_OUT` to a fresh directory or use the printed temporary directory. Listen to `overlap.wav` and `resume.wav` to check timing. Each has separate `.user.wav` and `.assistant.wav` tracks plus a chronological TinyASR JSON transcript with times in seconds from the first mic frame. The full-context pass can skip short replies, so a streaming pass fills gaps from the same recording. Neither pass sees the script or the model's transcript. Compare the audio to the printed events and tool timing. Disagreements require listening, especially names, numbers and interruptions. Model phrasing and service latency can vary. The normal T3 app does not enable this configuration.

Set `VOICE_CONTROL` to `end`, `unavailable`, `queue` or `steer` to exercise one spoken request. The probe closes its own peer for hang-up and checks the selected mode without dispatching work. The unavailable case must direct the caller to the End button. The host tests cover missing and late confirmations.
