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

// Same shape as VoiceActivity in client-runtime, which the server does not depend on.
export type VoiceActivity = {
  readonly id: string;
  readonly kind: "request" | "tool" | "response";
  readonly text: string;
  readonly status?: string;
  readonly detail?: string;
  readonly groupId?: string;
  readonly afterMessageId?: string | null;
  readonly createdAt?: string;
  readonly completedAt?: string;
  /** The thread message this row sent, so its reply can join the same job. */
  readonly messageId?: string;
};
export type VoiceActivityUpdate = Pick<VoiceActivity, "id" | "kind"> & Partial<VoiceActivity>;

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
type SavedEntry = VoiceHistoryEntry & { activity?: VoiceActivityUpdate };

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

  function save(entry: SavedEntry) {
    NodeFS.mkdirSync(dir, { recursive: true, mode: 0o700 });
    if ((NodeFS.statSync(file, { throwIfNoEntry: false })?.size ?? 0) >= 2 * 1024 * 1024)
      NodeFS.renameSync(file, previous);
    NodeFS.appendFileSync(file, "\n" + JSON.stringify(entry), { mode: 0o600 });
  }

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
    save(entry);
  }

  function* newest(): Generator<SavedEntry> {
    for (const path of [file, previous]) {
      if (!NodeFS.existsSync(path)) continue;
      const lines = NodeFS.readFileSync(path, "utf8").split("\n");
      for (const line of lines.reverse()) {
        if (!line) continue;
        try {
          const entry: SavedEntry = JSON.parse(line);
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
  function restoreActivity(): VoiceActivity[] {
    const rows = new Map<string, VoiceActivityUpdate>();
    const lastSeen = new Map<string, string>();
    const entries = [...newest()].filter((entry) => entry.type === "activity").reverse();
    for (const { activity: item, createdAt: at } of entries) {
      if (!item || !at) continue;
      const key = item.kind + ":" + item.id;
      const first = rows.get(key);
      const row = {
        ...first,
        ...item,
        ...(first?.groupId !== undefined ? { groupId: first.groupId } : {}),
        ...(first?.afterMessageId !== undefined ? { afterMessageId: first.afterMessageId } : {}),
        createdAt: first?.createdAt ?? item.createdAt ?? at,
      };
      rows.set(key, row);
      lastSeen.set(row.groupId ?? row.id, at);
    }
    const items: VoiceActivity[] = [];
    for (const row of rows.values()) {
      if (!row.text) continue;
      const key = row.groupId ?? row.id;
      const completedAt = row.completedAt ?? lastSeen.get(key);
      // The call that ran this work is gone, so nothing restored can still be running.
      const item: VoiceActivity = {
        ...row,
        text: row.text,
        ...(row.status === "running" ? { status: "interrupted" } : {}),
        ...(completedAt ? { completedAt } : {}),
      };
      items.push(item);
    }
    return recentActivity(items);
  }
  return {
    sessionId,
    restore,
    restoreActivity,
    /** Updates merge by kind and id. The first group, anchor and start time are kept. */
    recordActivity(item: VoiceActivityUpdate) {
      const text = item.text?.trim();
      try {
        save({
          entryId: NodeCrypto.randomUUID(),
          sessionId,
          type: "activity",
          createdAt: new Date().toISOString(),
          activity: {
            id: clean(item.id, 160),
            kind: item.kind,
            ...(text ? { text: clean(text, 6000) } : {}),
            ...(item.status ? { status: clean(item.status, 80) } : {}),
            ...(item.detail ? { detail: clean(item.detail, 1000) } : {}),
            ...(item.groupId ? { groupId: clean(item.groupId, 160) } : {}),
            ...(item.afterMessageId !== undefined
              ? { afterMessageId: item.afterMessageId && clean(item.afterMessageId, 160) }
              : {}),
            ...(item.createdAt ? { createdAt: clean(item.createdAt, 40) } : {}),
            ...(item.completedAt ? { completedAt: clean(item.completedAt, 40) } : {}),
            ...(item.messageId ? { messageId: clean(item.messageId, 160) } : {}),
          },
        });
      } catch {
        // Like diagnostics, work rows must not end a live call on disk failure.
      }
    },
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
        // Work rows are for the transcript. Tool and investigation entries already tell the model.
        if (entry.type === "activity") continue;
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

export function recentActivity(items: VoiceActivity[]) {
  const groups = new Map<string, VoiceActivity[]>();
  for (const item of items) {
    const key = item.groupId ?? item.id;
    const group = groups.get(key);
    if (group) group.push(item);
    else groups.set(key, [item]);
  }
  // Keep the newest jobs. The first row of a job holds its anchor and timing, so it goes in first.
  const kept = new Set<VoiceActivity>();
  let budget = 64000;
  trim: for (const [head, ...rest] of [...groups.values()].reverse()) {
    for (const item of head ? [head, ...rest.reverse()] : []) {
      budget -= Buffer.byteLength(JSON.stringify(item));
      if (budget < 0 || kept.size === 200) break trim;
      kept.add(item);
    }
  }
  return items.filter((item) => kept.has(item));
}
