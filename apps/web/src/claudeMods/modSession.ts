import type { ClaudeMod } from "@t3tools/contracts";

import type { ModEvent } from "./modEvents";
import { isRecord, ModRuntime, type ModRuntimeOptions } from "./modRuntime";

/** Events older than this are replayed: read back from the thread, not happening now. */
const LIVE_WINDOW_MS = 3000;
/** A tool call's hooks get this long after its result before the next event goes in. */
const SETTLE_MS = 1000;

interface OpenCall {
  readonly finish: (result: Readonly<Record<string, unknown>>) => void;
  readonly done: Promise<unknown>;
  readonly tool: string;
  /** What the hooks here answered for a call they answered themselves (a mod's own tool). */
  answer: string | undefined;
}

const resultText = (value: unknown) =>
  isRecord(value) && typeof value.result === "string" ? value.result : undefined;

/**
 * One mod running beside one thread: boots it as a session start, then feeds it the thread's
 * events once each, in order, as the engine would have raised them.
 */
export class ModSession {
  readonly runtime: ModRuntime;
  private readonly dispatched = new Set<string>();
  private readonly open = new Map<string, OpenCall>();
  private queue: Promise<void>;

  constructor(mod: ClaudeMod, options: Omit<ModRuntimeOptions, "mod">) {
    this.runtime = new ModRuntime({ ...options, mod });
    this.queue = this.runtime.load();
  }

  dispose() {
    this.runtime.dispose();
  }

  /** Feeds the events not fed yet; the first call also starts the session. */
  ingest(events: ReadonlyArray<ModEvent>) {
    this.queue = this.queue.then(() => this.apply(events));
    return this.queue;
  }

  private async apply(events: ReadonlyArray<ModEvent>) {
    if (!this.dispatched.has("session.start")) {
      this.dispatched.add("session.start");
      this.replayAt(events[0]?.at);
      await this.runtime.dispatch("session.start", { source: "startup" }, () => ({}));
    }
    for (const event of events) {
      if (this.dispatched.has(event.key)) continue;
      this.dispatched.add(event.key);
      this.replayAt(event.at);
      await this.feed(event);
    }
    this.runtime.setReplayAt(null);
  }

  private replayAt(at: number | undefined) {
    this.runtime.setReplayAt(at !== undefined && at < Date.now() - LIVE_WINDOW_MS ? at : null);
  }

  private async feed(event: ModEvent) {
    const runtime = this.runtime;
    switch (event.kind) {
      case "turn.start":
        await runtime.dispatch("turn.start", {}, () => ({}));
        return;
      case "turn.complete":
        await runtime.dispatch("turn.complete", { reason: event.reason }, () => ({}));
        return;
      case "agent.spawn": {
        const row = {
          id: event.agentId,
          description: event.description,
          type: "general-purpose",
          status: "running" as const,
        };
        await runtime.dispatch(
          "agent.spawn",
          { description: event.description, subagentType: row.type, prompt: "" },
          () => {
            runtime.setAgent(row);
            return { agentId: event.agentId, model: event.model };
          },
        );
        // The first request of the agent's loop says what it runs on.
        await runtime.dispatchStep({
          agentId: event.agentId,
          model: event.model,
          ...(event.effort === undefined ? {} : { effort: event.effort }),
          turnId: event.agentId,
          index: 0,
          messageCount: 1,
        });
        return;
      }
      case "agent.end":
        runtime.setAgent({
          id: event.agentId,
          description: "",
          type: "general-purpose",
          status: event.status,
        });
        await runtime.dispatch("turn.complete", { agentId: event.agentId, reason: event.reason }, () => ({}));
        return;
      case "tool.start": {
        let finish: OpenCall["finish"] = () => undefined;
        const result = new Promise<Readonly<Record<string, unknown>>>((resolve) => {
          finish = resolve;
        });
        let reachCore: () => void = () => undefined;
        const reachedCore = new Promise<undefined>((resolve) => {
          reachCore = () => resolve(undefined);
        });
        const done = runtime.dispatch(
          "tool.call",
          {
            ...event.input,
            tool: event.tool,
            tool_use_id: event.toolUseId,
            ...(event.agentId === undefined ? {} : { agentId: event.agentId }),
          },
          () => {
            reachCore();
            return result;
          },
        );
        const call: OpenCall = { finish, done, tool: event.tool, answer: undefined };
        this.open.set(event.toolUseId, call);
        // The call stays open in its hooks until its result; a hook that answered it itself is done.
        const answered = await Promise.race([done.then((value) => ({ value })), reachedCore]);
        if (answered !== undefined) call.answer = resultText(answered.value);
        return;
      }
      case "tool.end": {
        const call = this.open.get(event.toolUseId);
        if (call === undefined) return;
        this.open.delete(event.toolUseId);
        call.finish(
          event.isError
            ? { result: event.output ?? "", isError: true }
            : { result: event.output ?? "" },
        );
        await Promise.race([call.done, new Promise((resolve) => setTimeout(resolve, SETTLE_MS))]);
        if (call.answer !== undefined && event.output !== undefined && call.answer !== event.output.trim()) {
          const mismatch = `${call.tool} ${event.toolUseId}: here "${call.answer}", in the CLI "${event.output}"`;
          runtime.mismatches.push(mismatch);
          console.warn(`${runtime.mod.name}: tool answer differs from the CLI's copy: ${mismatch}`);
        }
        return;
      }
    }
  }
}
