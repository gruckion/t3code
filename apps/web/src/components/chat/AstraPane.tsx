import { T, useGT } from "gt-react";
import { WrenchIcon } from "lucide-react";
import { ASTRA_PANEL_TITLE } from "../../rightPanelStore";
import { useLiveVoiceSnapshot } from "../../speech/liveVoice";

export function AstraPane({ threadKey }: { threadKey: string }) {
  const gt = useGT();
  const { delegateActivity } = useLiveVoiceSnapshot(threadKey);
  if (!delegateActivity?.length) {
    return (
      <div className="grid size-full place-items-center text-sm text-muted-foreground">
        <T>No activity yet.</T>
      </div>
    );
  }
  return (
    <div className="flex min-h-0 flex-1 flex-col-reverse overflow-y-auto overscroll-contain">
      <div
        role="log"
        aria-label={ASTRA_PANEL_TITLE}
        className="flex shrink-0 flex-col gap-4 px-4 py-5 text-sm leading-relaxed wrap-anywhere whitespace-pre-wrap select-text"
      >
        {delegateActivity.map((item) =>
          item.kind === "tool" ? (
            <div
              key={item.kind + ":" + item.id}
              className="flex items-start gap-2 text-xs text-muted-foreground"
            >
              <WrenchIcon className="mt-0.5 size-3.5 shrink-0" />
              <span>{item.text}</span>
              {item.status && (
                <span className="ml-auto shrink-0">
                  {item.status === "running"
                    ? gt`Running`
                    : item.status === "completed"
                      ? gt`Completed`
                      : item.status === "failed"
                        ? gt`Failed`
                        : item.status}
                </span>
              )}
            </div>
          ) : (
            <div
              key={item.kind + ":" + item.id}
              className={
                item.kind === "request"
                  ? "max-w-[90%] self-end rounded-2xl bg-muted px-3 py-2"
                  : "self-start"
              }
            >
              <div className="mb-1 text-xs font-medium text-muted-foreground">
                {item.kind === "request" ? gt`Live voice` : ASTRA_PANEL_TITLE}
              </div>
              {item.text}
            </div>
          ),
        )}
      </div>
    </div>
  );
}
