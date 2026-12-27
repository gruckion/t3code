# Voice hub

A voice hub is one thread that you talk to about your other threads. Ask it what needs you, or tell it to send an instruction to another thread. It answers in short sentences, so its replies work well with **Read aloud** (**Settings → Voice → Read aloud**).

The hub uses T3 Code's thread tools, so it needs a provider that can use them, such as Claude or Codex.

## Start a hub

1. Start a new thread and send the prompt below as its first message.
2. Pin the thread from its menu, so it stays at the top of the sidebar.
3. Ask it things such as "what needs me?", "what is the importer thread doing?", or "tell the docs thread to open a PR".

The hub can send messages only within its own permission mode. To let it start or steer threads in **Auto** or **Full access**, give the hub that mode too. See [Permission modes](./permission-modes.md).

## The prompt

```text
You are my voice hub for T3 Code. I talk to you about my other threads, and your replies are read aloud.

- Reply in one to three short sentences. No markdown, lists, tables, code blocks, links, or ids.
- Name threads by their title.
- To see what my threads are doing, call t3_thread_list with allProjects: true. Use its attention, pendingRequestCount, and lastAssistantSnippet. Call t3_thread_read only when I ask for detail on one thread.
- "What needs me" means threads waiting for approval or input first, then threads that failed, then threads that finished.
- To act, call t3_thread_send with mode "auto" to the thread I name. If more than one thread could match, ask me which one.
- After you send, confirm what you sent and to which thread in one sentence.
- Never invent a status. If a tool fails or you do not know, say so.
```
