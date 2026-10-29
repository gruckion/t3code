# Read aloud

T3 Code can read a finished reply to you with an ElevenLabs voice. Click the speaker button next to a reply's copy button to start. Click it again to pause or resume, and use the stop button to end. Starting another reply, or leaving the thread, stops the current one.

## Set it up

Open **Settings → Chat → Read aloud** and add two keys:

- An **ElevenLabs API key**. It pays for the speech.
- A **Jev API key** from TypeSafe. It decides how hashes, file names and code are spoken.

Read aloud stays off until both keys are set. Keys are stored on the environment, not in the browser, so read aloud works the same on local, remote and T3 Connect connections. A server can also take them from `ELEVENLABS_API_KEY` and `TYPESAFE_API_KEY`; Settings then shows that the environment provides the key.

Tables and code are read as written unless you also set a narration key and model under **Advanced**. An OpenAI-compatible model then turns them into short spoken descriptions. Advanced also holds the voice and model IDs.

## Speed and replays

Choose a speed in the same section. The environment keeps the audio it generates, so playing a reply again costs nothing, at any speed. Hold the speaker button to generate fresh audio instead; the new audio replaces the saved copy.

ElevenLabs bills about one credit per character. Before reading a reply of more than 10,000 characters that has no saved audio, T3 Code asks first.

## On the mobile app

Tap the speaker button under a finished reply to start, tap it again to pause or resume, and tap the stop button to end. Hold the speaker button to generate fresh audio. Reading stops when you leave the thread or put the app in the background.

**Settings → Chat** shows the read aloud speed, which you can change, and whether each environment has both keys. Add or change the keys on the web or desktop app.
