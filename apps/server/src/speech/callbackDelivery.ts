// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-date -- Matches the local callback store.
import * as NodeFS from "node:fs";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import type { AuthSessionId } from "@t3tools/contracts/baseSchemas";
import type { VoiceCallbackRequest } from "@t3tools/contracts/environmentHttp";
import type { EnvironmentAuth } from "../auth/EnvironmentAuth.ts";
import { callbackStore } from "./callbackStore.ts";
import { sendVoicePush, voicePushConfigured } from "./callbackPush.ts";

type Destination = { session: AuthSessionId; key: string; token: string };
type Auth = Pick<EnvironmentAuth["Service"], "listClientSessions">;

export function callbackDelivery(
  dir: string,
  send = sendVoicePush,
  pushEnabled = voicePushConfigured(),
) {
  const file = dir + "/phone.json";
  let lastPoll = 0;
  let destination: Destination | undefined;
  if (pushEnabled && NodeFS.existsSync(file)) {
    try {
      destination = JSON.parse(NodeFS.readFileSync(file, "utf8"));
    } catch {
      /* A connected phone can re-register. */
    }
  }
  return {
    pushEnabled,
    handle(session: AuthSessionId, request: typeof VoiceCallbackRequest.Type) {
      const { action, deviceId, id, token, status, push } = request;
      const store = callbackStore(dir);
      const key = JSON.stringify([session, deviceId]);
      if (action === "register") {
        if (!token || !pushEnabled) return { ok: false };
        const next = { session, key, token };
        if (destination?.key !== key || destination.token !== token) {
          NodeFS.mkdirSync(dir, { recursive: true, mode: 0o700 });
          NodeFS.writeFileSync(file + ".tmp", JSON.stringify(next), { mode: 0o600 });
          NodeFS.renameSync(file + ".tmp", file);
          destination = next;
        }
        return { ok: true };
      }
      if (action === "request") {
        if (!request.threadId || destination?.key !== key) return { ok: false };
        const ok = store.requestPhoneCall(request.threadId, key);
        // A lock-screen Shortcut cannot rely on the foreground polling loop.
        if (ok) lastPoll = 0;
        return { ok };
      }
      if (action === "due") {
        if (!destination || destination.key === key) {
          lastPoll = Date.now();
          store.notePhone(session, key);
        }
        return { ok: true, callbacks: store.due(key) };
      }
      if (!id) throw new Error("Missing callback id");
      if (action === "claim") {
        const claimed = push ? destination?.key === key : store.claim(id, key);
        const callback = claimed && store.claimed(id, key);
        return callback ? { ok: true, claimed: true, callback } : { ok: true, claimed: false };
      }
      if (!status || !store.claimed(id, key)) return { ok: false };
      store.report(id, key, status);
      return { ok: true };
    },
    wait: Effect.gen(function* () {
      const store = callbackStore(dir);
      const delay = store.dispatchDelay(yield* Clock.currentTimeMillis);
      yield* Effect.callback<void>((resume) => {
        const unsubscribe = store.onNextChange(() => resume(Effect.void));
        return Effect.sync(unsubscribe);
      }).pipe(Effect.timeoutOption(delay));
    }),
    dispatch: Effect.fn("VoiceCallbacks.dispatch")(function* (auth: Auth) {
      // Give a connected client first refusal. Only the winner is allowed to present a call.
      const phone = destination;
      if (!phone || (yield* Clock.currentTimeMillis) - lastPoll < 8000) return;
      const store = callbackStore(dir);
      const call = store.due(phone.key)[0];
      if (!call) return;
      const sessions = yield* auth.listClientSessions(phone.session);
      if (
        !sessions.some(
          (s) =>
            s.sessionId === phone.session &&
            (s.permissions ?? s.scopes).includes(AuthOrchestrationOperateScope),
        )
      ) {
        if (destination === phone) {
          destination = undefined;
          NodeFS.rmSync(file, { force: true });
        }
        return;
      }
      if (
        phone !== destination ||
        (yield* Clock.currentTimeMillis) - lastPoll < 8000 ||
        !store.claim(call.id, phone.key, true)
      )
        return;
      yield* Effect.tryPromise({
        try: () => send(phone.token, call.id),
        // Only Apple's status code is kept. The rest of the response can hold provider details.
        catch: (error) => {
          const code = /APNs rejected VoIP push \((\d{3})\)/.exec(String(error))?.[1];
          return code ? `push_rejected_${code}` : "push_failed";
        },
      }).pipe(
        Effect.tap(() =>
          Effect.logInfo("Live Voice push accepted by APNs", { callbackId: call.id }),
        ),
        Effect.catch((cause) =>
          Effect.sync(() => store.report(call.id, phone.key, "failed", cause)),
        ),
      );
    }),
  };
}
