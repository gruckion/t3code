import type { ModUiThreadView } from "@t3tools/client-runtime/state/mod-ui";
import { useEffect, useEffectEvent, useRef } from "react";

import { getClientSettings } from "~/hooks/useSettings";
import { hasDesktopNotifications } from "~/threadNotifications";

type Notice = ModUiThreadView["notices"][number]["push"];
type Raise = Extract<Notice, { type: "notify" }>;

/** Desktop's `Kee`: `delay_ms`, else `at` from now, never negative. */
function noticeWaitMs(notice: Raise): number {
  const wait =
    notice.delayMs !== undefined
      ? notice.delayMs
      : notice.at !== undefined
        ? notice.at - Date.now()
        : 0;
  return Number.isFinite(wait) ? Math.max(wait, 0) : 0;
}

const isBack = () => document.visibilityState === "visible" && document.hasFocus();

function raise(notice: Raise, waited: boolean) {
  if (
    !hasDesktopNotifications(getClientSettings().notificationMode) ||
    typeof Notification === "undefined" ||
    Notification.permission !== "granted"
  )
    return;
  // `until_back`: a notice still waiting when the person comes back is not needed.
  if (waited && notice.untilBack && isBack()) return;
  const tag = notice.key === undefined ? undefined : `mod:${notice.source}:${notice.key}`;
  try {
    const shown = new Notification(notice.heading === undefined ? notice.plugin : notice.heading, {
      body: notice.text,
      ...(tag === undefined ? {} : { tag }),
    });
    shown.addEventListener("click", () => {
      shown.close();
      window.focus();
    });
  } catch {
    // Some browsers expose Notification but reject desktop presentation.
  }
}

/** A Claude thread's mod notifications (`$.ui.notify`), raised and cancelled as Desktop does. */
export function ModNotices({ view }: { view: ModUiThreadView }) {
  const handled = useRef(view.seq);
  const waiting = useRef(new Map<number, { source: string; key?: string; timer: number }>());
  const lastSeq = view.notices.at(-1)?.seq ?? 0;

  const act = useEffectEvent((_lastSeq: number) => {
    for (const { seq, push } of view.notices) {
      if (seq <= handled.current) continue;
      handled.current = seq;
      if (push.type === "notify_cancel") {
        for (const [id, entry] of waiting.current) {
          if (entry.source !== push.source) continue;
          if (push.key !== undefined && entry.key !== push.key) continue;
          window.clearTimeout(entry.timer);
          waiting.current.delete(id);
        }
        continue;
      }
      const waitMs = noticeWaitMs(push);
      if (waitMs === 0) {
        raise(push, false);
        continue;
      }
      const timer = window.setTimeout(() => {
        waiting.current.delete(seq);
        raise(push, true);
      }, waitMs);
      waiting.current.set(seq, {
        source: push.source,
        ...(push.key === undefined ? {} : { key: push.key }),
        timer,
      });
    }
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Raises OS notifications and holds their wait timers.
  useEffect(() => act(lastSeq), [lastSeq]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Clears waiting notification timers on unmount.
  useEffect(() => {
    const entries = waiting.current;
    return () => {
      for (const entry of entries.values()) window.clearTimeout(entry.timer);
    };
  }, []);
  return null;
}
