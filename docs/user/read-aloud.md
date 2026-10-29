# Read aloud

T3 Code can read a finished reply to you with an ElevenLabs voice. Click the speaker button next to a reply's copy button to start. Click it again to pause or resume, and use the stop button to end. Starting another reply, or leaving the thread, stops the current one.

## Follow along

While a reply is read, the block being read is softly highlighted and the spoken word is highlighted more strongly. The view scrolls to keep the word in sight. If you scroll away, it stops following until you scroll the word back into view.

- Click a block of the reply while it plays to jump there.
- Select text in a reply and choose **Read from here** to start at that point.
- Use the command palette, or the shortcuts, for **Read last reply** (`Mod+Alt+R`) and **Stop reading** (`Mod+Alt+.`). You can change them in **Settings → Keybindings**.

Tables and code that are narrated as a description get the block highlight only. Words that the reply shows differently, such as file links, are not highlighted one by one.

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
