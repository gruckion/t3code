// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-date -- Shared with the standalone Node voice host.
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

export const QUESTION_CALLBACK = "T3 Code has a question";
const questionDelay = 60_000;

export type CallbackCommand = {
  action: "schedule" | "update" | "cancel" | "list" | "trigger" | "hangup";
  id?: string;
  when?:
    | "delay"
    | "after_hangup"
    | "at"
    | "done"
    | "blocked"
    | "done_or_blocked"
    | "milestone"
    | "still_running";
  seconds?: number;
  at?: string;
  reason?: string;
  summary?: string;
  runId?: string;
  requestId?: string;
};

const delivery = ["claimed", "ringing", "answered", "connected"] as const;
const outcomes = ["missed", "failed", "declined", "blocked", "spoken"] as const;
const stages = [...delivery, ...outcomes];
type Status =
  | "scheduled"
  | "ready"
  | "cancelled"
  | "expired"
  | (typeof delivery)[number]
  | (typeof outcomes)[number];
type Callback = {
  id: string;
  threadId: string;
  runId: string | null;
  when: NonNullable<CallbackCommand["when"]>;
  seconds: number | null;
  dueAt: number | null;
  reason: string;
  summary: string;
  status: Status;
  updatedAt: number;
  /** Host clock only. Client audio milestones use their own device clock. */
  timing?: Record<string, number>;
  requests: { key: string; action: CallbackCommand["action"] }[];
  deviceId: string | null;
  transferTo?: string;
  /** Only the reactor can release an unanswered question after checking its current card. */
  questionId?: string;
  /** Scheduled by voice on this Mac, so the Mac is offered the call before any phone. */
  prefers?: "mac";
  /** The Mac could not present the call. */
  macDeclined?: true;
  /** `summary` is an outcome, not a reminder or a question. Older records lack it and stay quiet. */
  result?: true;
  /** A later call offered this undelivered result, so no other call repeats it. */
  offered?: true;
  /** Why the call never connected: one of our own codes, never provider text. */
  cause?: string;
};

/** Owner of calls claimed for the Mac. Phone keys are JSON arrays, so they never match it. */
const MAC = "mac";
const macHold = 15_000;

const day = 86_400_000;
const deliveryWindow = 10 * 60_000;
// Declined is absent: the user saw that call and chose not to take it.
const undelivered: readonly Status[] = ["missed", "failed", "blocked", "expired"];
const offerWindow = day;
const stores = new Map<string, ReturnType<typeof openStore>>();

export function callbackStore(dir: string) {
  const path = NodePath.resolve(dir, "callbacks.json");
  let store = stores.get(path);
  if (!store) {
    store = openStore(path);
    stores.set(path, store);
  }
  return store;
}

function receipt(call: Callback) {
  const { id, threadId, runId, when, seconds, dueAt, reason, summary, status, cause } = call;
  return {
    id,
    threadId,
    runId,
    when,
    seconds,
    dueAt: dueAt === null ? null : new Date(dueAt).toISOString(),
    reason,
    summary,
    status,
    ...(cause && { cause }),
  };
}

function text(value: string, limit = 512) {
  if (typeof value !== "string" || !value.trim() || value.length > limit)
    throw new Error("Invalid callback text or identifier");
  return value;
}

function context({ id, threadId, reason, summary }: Callback) {
  return { id, threadId, reason, summary };
}

function runCondition(when: Callback["when"]) {
  return (
    when === "done" || when === "blocked" || when === "done_or_blocked" || when === "still_running"
  );
}

function timing(input: CallbackCommand, now: number, runId: string | null, old?: Callback) {
  const when = input.when ?? old?.when;
  if (when === undefined) throw new Error("Missing callback condition");
  const timed = when === "delay" || when === "after_hangup" || when === "still_running";
  if ((!timed && input.seconds !== undefined) || (when !== "at" && input.at !== undefined)) {
    throw new Error("Unexpected time for callback condition");
  }
  if (runCondition(when) && !runId) {
    throw new Error("Callback needs an active run");
  }
  if (old && old.when === when && input.seconds === undefined && input.at === undefined) {
    return { when, seconds: old.seconds, dueAt: old.dueAt };
  }
  if (timed) {
    const seconds = input.seconds;
    if (
      typeof seconds !== "number" ||
      !Number.isSafeInteger(seconds) ||
      seconds <= 0 ||
      seconds > 8_640_000_000
    ) {
      throw new Error("Expected a positive delay in seconds");
    }
    return {
      when,
      seconds,
      dueAt:
        when === "after_hangup" && (old?.when !== "after_hangup" || old.dueAt === null)
          ? null
          : now + seconds * 1000,
    };
  }
  if (when === "at") {
    const at = input.at ?? "";
    const dueAt = Date.parse(at);
    if (
      !/^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d+)?)?(Z|[+-]\d\d:\d\d)$/i.test(at) ||
      !(dueAt > now) ||
      new Date(at.slice(0, 10)).toISOString().slice(0, 10) !== at.slice(0, 10)
    ) {
      throw new Error("Expected a future ISO timestamp with a time zone");
    }
    return { when, seconds: null, dueAt };
  }
  if (!["done", "blocked", "done_or_blocked", "milestone"].includes(when))
    throw new Error("Invalid callback condition");
  return { when, seconds: null, dueAt: null };
}

function pending(call: Callback) {
  return call.status === "scheduled" || call.status === "ready";
}

function advance(call: Callback, now: number): Callback | null {
  if (pending(call)) {
    // Anchor offline expiry to the original due time, never to the first poll after restart.
    const expires =
      call.dueAt === null
        ? call.updatedAt + (call.when === "after_hangup" ? day : 30 * day)
        : call.dueAt + (call.transferTo ? 30_000 : deliveryWindow);
    if (now >= expires)
      return {
        ...call,
        status: "expired",
        updatedAt: now,
        ...(call.status === "ready" && { cause: "no_device" }),
      };
    if (
      !call.questionId &&
      call.status === "scheduled" &&
      call.dueAt !== null &&
      call.dueAt <= now
    ) {
      return { ...call, status: "ready", updatedAt: now };
    }
  } else if (call.status !== "connected" && delivery.some((status) => status === call.status)) {
    if (now - call.updatedAt >= deliveryWindow) {
      const answered = call.status === "answered";
      return {
        ...call,
        status: answered ? "failed" : "missed",
        updatedAt: now,
        cause: answered ? "not_connected" : "no_report",
      };
    }
  } else if (now - call.updatedAt >= 7 * day) return null;
  return call;
}

function failureCause(from: Status, to: Status) {
  if (to === "blocked") return "focus";
  if (to === "missed" && from === "ringing") return "not_answered";
  if (to === "failed") return from === "answered" ? "not_connected" : "could_not_ring";
}

function openStore(path: string) {
  let calls: Callback[] = NodeFS.existsSync(path)
    ? JSON.parse(NodeFS.readFileSync(path, "utf8"))
    : [];
  if (!Array.isArray(calls)) throw new Error("Invalid callback store");
  // Recheck unclaimed questions against the projection before offering them after a restart.
  for (const call of calls) {
    if (call.questionId && call.status === "ready") call.status = "scheduled";
  }

  const changes = new Set<() => void>();
  function save(next: Callback[]) {
    if (next.length === calls.length && next.every((call, index) => call === calls[index])) return;
    NodeFS.mkdirSync(NodePath.dirname(path), { recursive: true, mode: 0o700 });
    const tmp = path + "." + NodeCrypto.randomUUID() + ".tmp";
    try {
      NodeFS.writeFileSync(tmp, JSON.stringify(next), { flag: "wx", mode: 0o600, flush: true });
      NodeFS.renameSync(tmp, path);
      calls = next;
      for (const wake of changes) queueMicrotask(wake);
      changes.clear();
    } finally {
      NodeFS.rmSync(tmp, { force: true });
    }
  }

  function refresh() {
    const now = Date.now();
    save(calls.map((call) => advance(call, now)).filter((call) => call !== null));
    return now;
  }

  // A poll only demonstrates recent reachability. Never persist presence across restarts.
  let phone: { session: string; key: string; seen: number } | undefined;
  function availablePhone() {
    return phone && Date.now() - phone.seen < 8000 ? phone : undefined;
  }

  // Kept in memory like the phone's, so a stopped receiver holds no call back for long.
  let macSeen = 0;
  function offeredTo(call: Callback, deviceId: string | undefined, now: number) {
    if (call.status !== "ready") return false;
    if (deviceId === MAC) return call.prefers === "mac";
    if (call.transferTo) return call.transferTo === deviceId;
    return (
      call.prefers !== "mac" ||
      call.macDeclined === true ||
      now - macSeen >= 5000 ||
      now - (call.dueAt ?? 0) >= macHold
    );
  }

  function ringPhone(threadId: string, key: string, kind: "transfer" | "siri") {
    const transfer = kind === "transfer";
    const now = refresh();
    save([
      ...calls,
      {
        id: NodeCrypto.randomUUID(),
        threadId,
        runId: null,
        when: "delay",
        seconds: 0,
        dueAt: now,
        reason: transfer
          ? "Live Voice transfer from Mac"
          : "The user asked Siri to start this call.",
        summary: transfer ? "Continue the same conversation on this phone." : "",
        status: "ready",
        updatedAt: now,
        requests: [],
        deviceId: null,
        transferTo: key,
      },
    ]);
  }

  const listening = new Map<string, number>();

  return {
    onNextChange(wake: () => void) {
      changes.add(wake);
      return () => {
        changes.delete(wake);
      };
    },
    // Keep the periodic recovery check for presence and expiry. Wake sooner for timers.
    dispatchDelay(now: number) {
      let delay = 2000;
      for (const call of calls) {
        if (
          call.status === "scheduled" &&
          !call.questionId &&
          call.dueAt !== null &&
          call.dueAt > now
        )
          delay = Math.min(delay, call.dueAt - now);
      }
      return delay;
    },
    voiceOpened(threadId: string) {
      // A manual join takes over any question still waiting for a phone to claim it.
      save(
        calls.map((c) =>
          c.threadId === threadId && c.questionId && c.status === "ready"
            ? { ...c, status: "cancelled", updatedAt: Date.now() }
            : c,
        ),
      );
      listening.set(threadId, (listening.get(threadId) ?? 0) + 1);
      return () => {
        const left = (listening.get(threadId) ?? 1) - 1;
        if (left) listening.set(threadId, left);
        else listening.delete(threadId);
      };
    },
    questionTimers() {
      const now = refresh();
      return calls.flatMap((c) =>
        c.questionId && c.status === "scheduled" && c.dueAt !== null
          ? [{ threadId: c.threadId, requestId: c.questionId, delay: Math.max(0, c.dueAt - now) }]
          : [],
      );
    },
    watchQuestion(threadId: string, requestId: string) {
      const now = refresh();
      if (calls.some((c) => c.threadId === threadId && c.questionId === requestId)) return;
      save([
        ...calls,
        {
          id: NodeCrypto.randomUUID(),
          threadId,
          runId: null,
          questionId: requestId,
          when: "delay",
          seconds: questionDelay / 1000,
          dueAt: now + questionDelay,
          reason: QUESTION_CALLBACK,
          summary: "",
          status: "scheduled",
          updatedAt: now,
          requests: [],
          deviceId: null,
        },
      ]);
      return questionDelay;
    },
    settleQuestion(threadId: string, requestId: string, open: boolean) {
      const now = refresh();
      const ring =
        open &&
        !listening.has(threadId) &&
        !calls.some(
          (c) =>
            c.threadId === threadId &&
            c.questionId !== requestId &&
            (c.status === "ready" ||
              c.status === "claimed" ||
              c.status === "ringing" ||
              c.status === "answered"),
        );
      save(
        calls.map((c) =>
          c.threadId === threadId && c.questionId === requestId && pending(c)
            ? { ...c, status: ring ? "ready" : "cancelled", dueAt: now, updatedAt: now }
            : c,
        ),
      );
    },
    noteMac() {
      macSeen = Date.now();
    },
    /** Returns calls the Mac claimed but nobody answered, so a phone can take them. */
    releaseMac() {
      const now = refresh();
      save(
        calls.map((call) =>
          call.deviceId === MAC && (call.status === "claimed" || call.status === "ringing")
            ? { ...call, status: "ready", deviceId: null, macDeclined: true, updatedAt: now }
            : call,
        ),
      );
    },
    notePhone(session: string, key: string) {
      phone = { session, key, seen: Date.now() };
    },
    isCurrentPhone(session: string) {
      return availablePhone()?.session === session;
    },
    requestPhoneCall(threadId: string, key: string) {
      text(threadId);
      const now = refresh();
      if (listening.has(threadId)) return false;
      // A retried shortcut must not queue a second ring. Like a transfer, this request
      // expires quickly and cannot migrate to a different phone or desktop.
      const recent = calls.find(
        (c) =>
          c.transferTo === key &&
          c.dueAt !== null &&
          now - c.dueAt < 30_000 &&
          (c.status === "ready" ||
            c.status === "claimed" ||
            c.status === "ringing" ||
            c.status === "answered"),
      );
      if (recent) return recent.threadId === threadId;
      ringPhone(threadId, key, "siri");
      return true;
    },
    preparePhoneTransfer(threadId: string) {
      const target = availablePhone();
      if (!target) return;
      let consumed = false;
      return () => {
        if (consumed || availablePhone()?.key !== target.key) return false;
        consumed = true;
        ringPhone(threadId, target.key, "transfer");
        return true;
      };
    },
    command(threadId: string, input: CallbackCommand, runId?: string, prefers?: "mac"): unknown {
      text(threadId);
      const now = refresh();
      const { action, id, requestId } = input;
      const scoped = calls.filter((call) => call.threadId === threadId);
      if (action === "list") return { callbacks: scoped.map(receipt) };
      if (requestId !== undefined) {
        text(requestId);
        const prior = scoped.filter((call) =>
          call.requests.some((request) => request.key === requestId),
        );
        if (prior.length > 0) {
          const first = prior[0]!;
          if (
            (id !== undefined && id !== first.id) ||
            !first.requests.some(
              (request) => request.key === requestId && request.action === action,
            )
          ) {
            throw new Error("Callback request id already used");
          }
          return action === "hangup" ? { callbacks: prior.map(receipt) } : receipt(first);
        }
      }
      function remember(call: Callback): Callback {
        return requestId
          ? { ...call, requests: [...call.requests, { key: requestId, action }] }
          : call;
      }
      const old = scoped.find((call) => call.id === id);
      if (action === "hangup") {
        if (id !== undefined && old?.when !== "after_hangup")
          throw new Error("Invalid hangup callback for this thread");
        const armed: Callback[] = [];
        save(
          calls.map((call) => {
            if (
              call.threadId !== threadId ||
              (id !== undefined && id !== call.id) ||
              call.when !== "after_hangup" ||
              call.dueAt !== null ||
              !pending(call)
            )
              return call;
            const next = remember({ ...call, dueAt: now + call.seconds! * 1000, updatedAt: now });
            armed.push(next);
            return next;
          }),
        );
        return { callbacks: armed.map(receipt) };
      }
      if (action === "schedule" ? id !== undefined : !old)
        throw new Error("Invalid callback id for this thread");
      if (old?.questionId && action !== "cancel") throw new Error("Question timing is automatic");
      if (old && !pending(old)) {
        if (action === "cancel" && old.status === "cancelled") return receipt(old);
        throw new Error("Callback is no longer pending");
      }
      let next: Callback;
      if (action === "schedule" || action === "update") {
        const bound = input.runId ?? old?.runId ?? runId;
        const boundId = bound === undefined ? null : text(bound);
        next = {
          id: old?.id ?? NodeCrypto.randomUUID(),
          threadId,
          runId: boundId,
          ...timing(input, now, boundId, old),
          reason: text(input.reason ?? old?.reason ?? "Requested callback", 1024),
          summary: input.summary === undefined ? (old?.summary ?? "") : text(input.summary, 8000),
          status:
            old?.status === "ready" &&
            (input.when ?? old.when) === old.when &&
            input.seconds === undefined &&
            input.at === undefined
              ? "ready"
              : "scheduled",
          updatedAt: now,
          requests: old?.requests ?? [],
          deviceId: null,
          ...(old?.transferTo && { transferTo: old.transferTo }),
          ...((old ? old.prefers : prefers) && { prefers: "mac" as const }),
        };
        if (old?.result && next.status === "ready") next.result = true;
        const duplicate = scoped.find(
          (call) =>
            pending(call) &&
            call.id !== next.id &&
            call.when === next.when &&
            call.runId === next.runId &&
            call.reason === next.reason &&
            call.summary === next.summary &&
            call.seconds === next.seconds &&
            (call.when !== "at" || call.dueAt === next.dueAt),
        );
        if (duplicate) {
          if (old) throw new Error("Duplicate callback");
          next = duplicate;
        }
      } else if (old && action === "cancel") {
        next = { ...old, status: "cancelled", updatedAt: now };
      } else if (old && action === "trigger" && old.when === "milestone") {
        if (old.status === "ready") return receipt(old);
        next = {
          ...old,
          status: "ready",
          dueAt: now,
          updatedAt: now,
          summary: text(input.summary ?? old.summary, 8000),
          result: true,
        };
      } else throw new Error("Invalid callback action");
      next = remember(next);
      save(
        calls.some((call) => call.id === next.id)
          ? calls.map((call) => (call.id === next.id ? next : call))
          : [...calls, next],
      );
      return receipt(next);
    },
    signal(
      threadId: string,
      runId: string,
      kind: "done" | "blocked" | "failed",
      summary: string,
    ): void {
      const now = refresh();
      save(
        calls.map((call) => {
          if (call.threadId !== threadId || call.runId !== runId || !pending(call)) return call;
          if (call.when === "still_running")
            return { ...call, status: "cancelled", updatedAt: now };
          if (call.status === "ready" || !runCondition(call.when)) return call;
          if (
            call.when === kind ||
            call.when === "done_or_blocked" ||
            (kind === "failed" && call.when === "blocked")
          ) {
            const message = kind === "failed" ? "Run failed. " + summary : summary;
            return {
              ...call,
              status: "ready",
              dueAt: now,
              updatedAt: now,
              summary: message.slice(0, 8000),
              // A blocker can be resolved before the next call, which reads live questions itself.
              ...(kind !== "blocked" && { result: true as const }),
            };
          }
          return kind === "blocked" ? call : { ...call, status: "cancelled", updatedAt: now };
        }),
      );
    },
    bound() {
      refresh();
      return calls.flatMap(({ id, threadId, runId, when, status }) =>
        runId !== null &&
        runCondition(when) &&
        (status === "scheduled" || (when === "still_running" && status === "ready"))
          ? [{ id, threadId, runId }]
          : [],
      );
    },
    claimed(id: string, deviceId: string) {
      refresh();
      const call = calls.find((item) => item.id === id && item.deviceId === deviceId);
      return call && delivery.some((stage) => stage === call.status) ? context(call) : undefined;
    },
    due(deviceId?: string) {
      const now = refresh();
      return calls.filter((call) => offeredTo(call, deviceId, now)).map(context);
    },
    claim(id: string, deviceId: string, push = false): boolean {
      const now = refresh();
      const call = calls.find((item) => item.id === id);
      if (!call || !deviceId.trim() || !offeredTo(call, deviceId, now)) return false;
      save(
        calls.map((item) =>
          item === call
            ? {
                ...item,
                deviceId: text(deviceId),
                status: "claimed",
                updatedAt: now,
                timing: {
                  readyAt: item.updatedAt,
                  claimedAt: now,
                  ...(push && { pushSentAt: now }),
                },
              }
            : item,
        ),
      );
      return true;
    },
    /** Recent results whose call never connected and that no later call has offered. */
    undelivered(threadId: string) {
      const now = refresh();
      return calls.flatMap((call) =>
        call.threadId === threadId &&
        call.result &&
        !call.offered &&
        call.dueAt !== null &&
        now - call.dueAt < offerWindow &&
        undelivered.includes(call.status)
          ? [
              {
                id: call.id,
                reason: call.reason,
                summary: call.summary,
                readyAt: new Date(call.dueAt).toISOString(),
              },
            ]
          : [],
      );
    },
    markOffered(threadId: string, ids: readonly string[]) {
      save(
        calls.map((call) =>
          call.threadId === threadId && ids.includes(call.id) && !call.offered
            ? { ...call, offered: true }
            : call,
        ),
      );
    },
    report(id: string, deviceId: string, status: string, reason?: string): void {
      const now = refresh();
      const target = stages.find((value) => value === status && value !== "claimed");
      if (!target) throw new Error("Invalid callback report");
      save(
        calls.map((call) => {
          if (call.id !== id || call.deviceId !== deviceId) return call;
          // A push that failed on our side can still reach the phone. Its own reports decide then.
          if (reason && call.status !== "claimed") return call;
          const stage = delivery.findIndex((value) => value === call.status);
          if (stage < 0 || stages.indexOf(target) <= stage) return call;
          const cause = reason ?? failureCause(call.status, target);
          return {
            ...call,
            status: target,
            updatedAt: now,
            timing: { ...call.timing, [target + "At"]: now },
            ...(cause && { cause }),
          };
        }),
      );
    },
  };
}
