# Voice input

Press the microphone or `mod+shift+d` on web or desktop. **Stop** lets you review the draft. **Send** finishes and submits immediately. Escape discards. Browser recording needs HTTPS or localhost. Use desktop for remote HTTP hosts.

## Choose where audio goes

Open **Settings → Voice → Transcribe with** (**Transcribe on** on mobile).

- **On device**. Mobile defaults to local recognition on iOS 26+ or Android 12+ with compatible Google speech services. Keep Android open. macOS 26+ desktop also offers Apple Speech.
- **Connected environment**. Select the machine and download a model there. The host discards audio after transcription and won't silently switch hosts. M4A needs FFmpeg on the host's `PATH`.
- **Cloud**. Configure a key or [secret](./secrets.md) on the environment. It forwards audio to OpenAI, Grok, OpenRouter or ElevenLabs.

**Clean up transcripts** sends the transcript and surrounding draft to a [text generation model](./text-generation.md), even after local dictation. Leave it off to avoid that extra request.

## Send a recording

Enable **Raw audio** for compatible models. Recordings can upload as soon as attached, skip transcription and remain in sent messages. Other models still dictate. Codex needs a CLI connection for audio. [Antigravity](./providers-antigravity.md#skills-and-attachments) allows 20 MiB per audio file. Audio-capable ACP agents receive up to 10 MiB of WAV per message.

## Live voice

Live voice is a hands-free conversation with a thread (web and desktop). Press the waveform button next to the microphone, `mod+alt+v`, or **Start live voice** in the command palette.

- Speak, then pause. About a second of silence sends what you said; a message said while the agent works is queued, not steered.
- Replies are read aloud as they stream, with your read-aloud voice (or the transcription environment's local model when read aloud is off or uses system voices).
- Talk over a reply to stop it. The unread rest is dimmed, and your next message tells the agent where you cut in.
- Live voice needs a local transcription model; use headphones if the browser's echo cancellation lets replies interrupt themselves. **Esc**, the **X**, or switching threads ends it and releases the microphone.

## Troubleshooting

Under **Settings → Voice → Advanced**, use **Test microphone** for local playback, check microphone priority and choose **Models → Use model** after downloading. Add unusual terms to your dictionary. To hide the microphone turn off both transcription and raw audio, or disable **Enable dictation** on mobile.
