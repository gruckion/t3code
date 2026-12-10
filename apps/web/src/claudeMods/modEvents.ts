import type { ThreadStructure, ThreadStructureTurnItem } from "@t3tools/client-runtime/state/shell";
import type { ThreadId } from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";

import type { AgentStatus, TurnCompleteReason } from "./claudeCodeElements";
import { isRecord } from "./modRuntime";

/**
 * The engine events a Claude Code session raised, read back from what T3 recorded of it: the
 * main loop's runs and tool calls, and each subagent with the tool calls of its child thread.
 * Each event has its time and a key, so a feeder dispatches it once however often the thread
 * is read again.
 */
export type ModEvent =
  | { readonly kind: "turn.start"; readonly key: string; readonly at: number }
  | {
      readonly kind: "turn.complete";
      readonly key: string;
      readonly at: number;
      readonly reason: TurnCompleteReason;
    }
  | {
      readonly kind: "agent.spawn";
      readonly key: string;
      readonly at: number;
      readonly agentId: string;
      readonly description: string;
      readonly model: string;
      readonly effort: string | undefined;
    }
  | {
      readonly kind: "agent.end";
      readonly key: string;
      readonly at: number;
      readonly agentId: string;
      readonly reason: TurnCompleteReason;
      readonly status: AgentStatus;
    }
  | {
      readonly kind: "tool.start";
      readonly key: string;
      readonly at: number;
      readonly toolUseId: string;
      readonly tool: string;
      readonly input: Readonly<Record<string, unknown>>;
      readonly agentId: string | undefined;
    }
  | {
      readonly kind: "tool.end";
      readonly key: string;
      readonly at: number;
      readonly toolUseId: string;
      /** The tool's answer as text; undefined while it was withheld from this client. */
      readonly output: string | undefined;
      readonly isError: boolean;
    };

// At one moment: a turn opens before what it holds, and closes after it.
const ORDER: Record<ModEvent["kind"], number> = {
  "turn.start": 0,
  "agent.spawn": 1,
  "tool.start": 2,
  "tool.end": 3,
  "agent.end": 4,
  "turn.complete": 5,
};

const millis = (value: DateTime.Utc | null) =>
  value === null ? undefined : DateTime.toEpochMillis(value);

const isEnded = (status: string) =>
  status === "completed" || status === "failed" || status === "cancelled" || status === "interrupted";

const reasonOf = (status: string): TurnCompleteReason =>
  status === "completed" ? "answer" : status === "failed" ? "error" : "aborted";

const agentStatusOf = (status: string): AgentStatus =>
  status === "completed" ? "completed" : status === "failed" ? "failed" : "killed";

/** The tool name Claude Code calls an item by; undefined for an item that is no tool call. */
function toolOf(item: ThreadStructureTurnItem): string | undefined {
  switch (item.type) {
    case "dynamic_tool":
      return item.toolName ?? undefined;
    case "command_execution":
      return "Bash";
    case "file_change":
      return "Edit";
    case "file_search":
      return "Glob";
    case "web_search":
      return "WebSearch";
    case "user_input_request":
      return "AskUserQuestion";
    default:
      return undefined;
  }
}

const textOf = (value: unknown): string | undefined => {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) {
    const parts = value.flatMap((part) => (isRecord(part) && typeof part.text === "string" ? [part.text] : []));
    return parts.length === 0 ? undefined : parts.join("");
  }
  if (isRecord(value)) return textOf(value.content ?? value.text);
  return undefined;
};

function toolEvents(
  items: ReadonlyArray<ThreadStructureTurnItem>,
  agentId: string | undefined,
): Array<ModEvent> {
  const events: Array<ModEvent> = [];
  for (const item of items) {
    const tool = toolOf(item);
    const startedAt = millis(item.startedAt);
    // T3's own rows (workspace preparation) carry no native item: no tool of the session's.
    const toolUseId = item.nativeItemRef?.nativeId;
    if (tool === undefined || startedAt === undefined || toolUseId === undefined || toolUseId === null) continue;
    const input = item.type === "dynamic_tool" && isRecord(item.input) ? item.input : {};
    events.push({ kind: "tool.start", key: `tool.start:${item.id}`, at: startedAt, toolUseId, tool, input, agentId });
    const completedAt = millis(item.completedAt);
    if (completedAt === undefined || !isEnded(item.status)) continue;
    events.push({
      kind: "tool.end",
      key: `tool.end:${item.id}`,
      at: Math.max(startedAt, completedAt),
      toolUseId,
      output: item.type === "dynamic_tool" ? textOf(item.output) : undefined,
      isError: item.status !== "completed",
    });
  }
  return events;
}

const effortOf = (options: ReadonlyArray<{ readonly id: string; readonly value: unknown }> | undefined) => {
  const effort = options?.find((option) => option.id === "effort")?.value;
  return typeof effort === "string" ? effort : undefined;
};

/** The thread's events in the order the session raised them. */
export function deriveModEvents(
  thread: ThreadStructure,
  childItems: ReadonlyMap<ThreadId, ReadonlyArray<ThreadStructureTurnItem>>,
): ReadonlyArray<ModEvent> {
  const events: Array<ModEvent> = [];
  for (const run of thread.runs) {
    const startedAt = millis(run.startedAt);
    if (startedAt === undefined) continue;
    events.push({ kind: "turn.start", key: `turn.start:${run.id}`, at: startedAt });
    const completedAt = millis(run.completedAt);
    if (completedAt !== undefined && isEnded(run.status)) {
      events.push({
        kind: "turn.complete",
        key: `turn.complete:${run.id}`,
        at: completedAt,
        reason: reasonOf(run.status),
      });
    }
  }
  events.push(...toolEvents(thread.turnItems, undefined));
  for (const subagent of thread.subagents) {
    const startedAt = millis(subagent.startedAt);
    if (startedAt === undefined) continue;
    const agentId = subagent.id;
    events.push({
      kind: "agent.spawn",
      key: `agent.spawn:${agentId}`,
      at: startedAt,
      agentId,
      description: subagent.title ?? "",
      model: subagent.executedModel ?? subagent.model ?? "",
      effort: effortOf(subagent.modelSelection?.options),
    });
    if (subagent.childThreadId !== null) {
      events.push(...toolEvents(childItems.get(subagent.childThreadId) ?? [], agentId));
    }
    const completedAt = millis(subagent.completedAt);
    if (completedAt !== undefined && isEnded(subagent.status)) {
      events.push({
        kind: "agent.end",
        key: `agent.end:${agentId}`,
        at: Math.max(startedAt, completedAt),
        agentId,
        reason: reasonOf(subagent.status),
        status: agentStatusOf(subagent.status),
      });
    }
  }
  return events.sort((a, b) => a.at - b.at || ORDER[a.kind] - ORDER[b.kind]);
}
