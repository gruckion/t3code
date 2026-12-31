// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-date -- This small, bounded local history is shared by the standalone voice host and the server.
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import * as NodeCrypto from "node:crypto";

import type { VoiceHistoryEntry, VoiceHistoryInput } from "@t3tools/contracts/orchestratorMcp";

export interface VoiceTurn {
  id?: string;
  createdAt?: string;
  interrupted?: boolean;
  role: "assistant" | "user";
  text: string;
}

export function isVoiceTurn(item: unknown): item is VoiceTurn {
  return (
    typeof item === "object" &&
    item !== null &&
    "role" in item &&
    (item.role === "user" || item.role === "assistant") &&
    "text" in item &&
    typeof item.text === "string" &&
    !!item.text.trim() &&
    item.text.length <= 6000 &&
    (!("id" in item) ||
      (typeof item.id === "string" && item.id.length <= 160 && !!item.id.trim())) &&
    (!("interrupted" in item) || typeof item.interrupted === "boolean") &&
    (!("createdAt" in item) ||
      (typeof item.createdAt === "string" &&
        item.createdAt.length <= 40 &&
        /^\d{4}-\d{2}-\d{2}T/.test(item.createdAt) &&
        Number.isFinite(Date.parse(item.createdAt))))
  );
}

// Bound the UTF-8 payload even for languages with a high token count per character.
export function recentTurns(items: readonly VoiceTurn[]) {
  let budget = 16000;
  const result: VoiceTurn[] = [];
  for (const item of items.slice(-60).reverse()) {
    if (!isVoiceTurn(item)) continue;
    budget -= Buffer.byteLength(item.text);
    if (budget < 0) break;
    result.unshift({ role: item.role, text: item.text });
  }
  return result;
}

type VoiceEvent = Omit<VoiceHistoryEntry, "role" | "text" | "entryId" | "sessionId">;

function clean(value: string, limit: number) {
  return value
    .slice(0, limit)
    .replace(/\bBearer\s+[^\s"',;]+/gi, "Bearer [redacted]")
    .replace(
      /((?:api[_-]?key|token|password|secret|cookie|authorization)["']?\s*[:=]\s*["']?)[^\s"',;]+/gi,
      "$1[redacted]",
    )
    .replace(/\b(?:sk-|gh[pousr]_|github_pat_|xox[baprs]-)[\w-]+/gi, "[redacted]")
    .replace(/(https?:\/\/[^?\s"']+)\?[^\s"']+/gi, "$1?[redacted]")
    .slice(0, limit);
}

export function voiceHistory(stateDir: string, threadId: string) {
  const dir = NodePath.join(stateDir, "voice-companions");
  const base = NodePath.join(dir, NodeCrypto.createHash("sha256").update(threadId).digest("hex"));
  const file = base + ".jsonl";
  const previous = file + ".previous";
  const sessionId: string = NodeCrypto.randomUUID();

  // One write per completed utterance or diagnostic. Never rewrite the conversation on audio ticks.
  function write(event: VoiceEvent, turn?: VoiceTurn) {
    const metrics = Object.fromEntries(
      Object.entries(event.metrics ?? {})
        .slice(0, 32)
        .filter(
          ([key]) =>
            /^[\w.-]{1,64}$/.test(key) &&
            !/token|secret|key|password|cookie|authorization/i.test(key),
        )
        .map(([key, value]) => [
          key,
          typeof value === "string"
            ? clean(value, 128)
            : (typeof value === "number" && Number.isFinite(value)) || typeof value === "boolean"
              ? value
              : null,
        ]),
    );
    const entry: VoiceHistoryEntry = {
      entryId: NodeCrypto.randomUUID(),
      sessionId,
      type: clean(event.type, 80),
      createdAt:
        event.createdAt && Number.isFinite(Date.parse(event.createdAt))
          ? new Date(event.createdAt).toISOString()
          : new Date().toISOString(),
      ...(event.id ? { id: clean(event.id, 160) } : {}),
      ...(turn ? { role: turn.role, text: clean(turn.text, 6000) } : {}),
      ...(event.interrupted !== undefined ? { interrupted: event.interrupted } : {}),
      ...(event.tool ? { tool: clean(event.tool, 100) } : {}),
      ...(event.result ? { result: clean(event.result, 3000) } : {}),
      ...(event.detail ? { detail: clean(event.detail, 1000) } : {}),
      ...(Object.keys(metrics).length ? { metrics } : {}),
    };
    NodeFS.mkdirSync(dir, { recursive: true, mode: 0o700 });
    if ((NodeFS.statSync(file, { throwIfNoEntry: false })?.size ?? 0) >= 2 * 1024 * 1024)
      NodeFS.renameSync(file, previous);
    NodeFS.appendFileSync(file, "\n" + JSON.stringify(entry), { mode: 0o600 });
  }

  function* newest(): Generator<VoiceHistoryEntry> {
    for (const path of [file, previous]) {
      if (!NodeFS.existsSync(path)) continue;
      const lines = NodeFS.readFileSync(path, "utf8").split("\n");
      for (const line of lines.reverse()) {
        if (!line) continue;
        try {
          const entry: VoiceHistoryEntry = JSON.parse(line);
          if (entry && typeof entry.entryId === "string" && typeof entry.type === "string") {
            yield entry;
          }
        } catch {
          /* A crash can leave a partial final record. */
        }
      }
    }
    // Older versions kept only a compact dialogue, without timestamps or session ids.
    const legacy = base + ".json";
    if (!NodeFS.existsSync(legacy) || NodeFS.existsSync(previous)) return;
    const raw = NodeFS.readFileSync(legacy, "utf8");
    let data: unknown;
    try {
      data = JSON.parse(raw);
    } catch {
      return;
    }
    if (Array.isArray(data)) {
      const turns = recentTurns(data);
      for (let index = turns.length - 1; index >= 0; index--) {
        const turn = turns[index]!;
        yield {
          entryId: "legacy-" + index,
          type: "turn",
          role: turn.role,
          text: clean(turn.text, 6000),
        };
      }
    }
  }
  function restore() {
    const turns: VoiceTurn[] = [];
    let budget = 16000;
    for (const entry of newest()) {
      if (!isVoiceTurn(entry)) continue;
      budget -= Buffer.byteLength(entry.text);
      if (budget < 0) break;
      turns.unshift({ ...entry, text: entry.text.trim() });
      if (turns.length === 60) break;
    }
    return turns;
  }
  return {
    sessionId,
    restore,
    pendingFindings() {
      const done = new Set<string>();
      const interrupted = new Set<string>();
      const items: Array<{ id: string; text: string }> = [];
      for (const entry of newest()) {
        if (entry.type !== "investigation" || !entry.id || done.has(entry.id)) continue;
        if (entry.result === "interrupted") interrupted.add(entry.id);
        if (
          (entry.result === "reminded" && !interrupted.has(entry.id)) ||
          entry.result === "transcript_matched" ||
          entry.result === "cancelled" ||
          entry.result === "superseded"
        )
          done.add(entry.id);
        if (entry.result !== "ready" || !entry.detail) continue;
        done.add(entry.id);
        if (!entry.createdAt || Date.now() - Date.parse(entry.createdAt) > 15 * 60 * 1000) break;
        items.unshift({ id: entry.id, text: entry.detail });
        if (items.length === 3) break;
      }
      return items;
    },
    lastHandoff(): { messageId: string; delivery: string } | undefined {
      const failed = new Set<string>();
      for (const entry of newest()) {
        if (entry.type !== "tool" || entry.tool !== "send_to_agent") continue;
        const call = entry.id && entry.sessionId ? entry.sessionId + ":" + entry.id : undefined;
        if (entry.result === "failed" || entry.result === "unavailable") {
          if (call) failed.add(call);
          continue;
        }
        // Skip the opening event of a failed send. An unresolved or legacy attempt
        // must never turn an older handoff into a confident answer.
        if (call && failed.has(call)) continue;
        if (
          !entry.detail ||
          !entry.result ||
          !["queued", "steered", "started", "submitted", "unconfirmed"].includes(entry.result)
        )
          return;
        try {
          const detail: unknown = JSON.parse(entry.detail);
          if (
            typeof detail === "object" &&
            detail !== null &&
            "messageId" in detail &&
            typeof detail.messageId === "string" &&
            /^[A-Za-z0-9_.:-]{1,160}$/.test(detail.messageId) &&
            "delivery" in detail &&
            detail.delivery === entry.result
          ) {
            return { messageId: detail.messageId, delivery: entry.result };
          }
        } catch {
          // Legacy clients stored human-readable confirmations without message IDs.
        }
        return;
      }
    },
    read: () => recentTurns(restore()),
    append(turn: VoiceTurn) {
      if (!isVoiceTurn(turn)) return;
      write(
        {
          type: "turn",
          ...(turn.id ? { id: turn.id } : {}),
          ...(turn.createdAt ? { createdAt: turn.createdAt } : {}),
          ...(turn.interrupted !== undefined ? { interrupted: turn.interrupted } : {}),
        },
        turn,
      );
    },
    record(event: VoiceEvent) {
      try {
        write(event);
      } catch {
        // Diagnostic persistence must not end a live call on disk failure.
      }
    },
    page(input: Pick<VoiceHistoryInput, "limit" | "before">) {
      const entries: VoiceHistoryEntry[] = [];
      let seeking = input.before !== undefined;
      let remaining = 64000;
      for (const entry of newest()) {
        if (seeking) {
          seeking = entry.entryId !== input.before;
          continue;
        }
        remaining -= Buffer.byteLength(JSON.stringify(entry));
        if (entries.length > 0 && (entries.length >= (input.limit ?? 40) || remaining < 0)) {
          return { entries, before: entries[0]!.entryId };
        }
        entries.unshift(entry);
      }
      return { entries, before: null };
    },
  };
}
