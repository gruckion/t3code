/**
 * Links the issue a thread's title starts with, such as `ENG-123 Fix login`, through the
 * project's issue tracker, the way `link_issue` does for a key. It only adds links.
 *
 * @module orchestration-v2/ThreadTitleIssueLinkReactor
 */
import { CommandId, type ThreadId } from "@t3tools/contracts/baseSchemas";
import type {
  OrchestrationV2AppThread,
  OrchestrationV2DomainEvent,
} from "@t3tools/contracts/orchestrationV2";
import * as Cause from "effect/Cause";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import type * as Scope from "effect/Scope";
import * as Stream from "effect/Stream";

import * as KeyedLock from "@t3tools/shared/KeyedLock";

import * as IssueService from "../issue/IssueService.ts";
import { forkParked } from "../serverActivation.ts";
import * as Orchestrator from "./Orchestrator.ts";
import * as ThreadIssueService from "./ThreadIssueService.ts";

const LEADING_ISSUE_KEY = /^(?:child: )?([A-Z][A-Z0-9]+-\d+)\b/u;

function leadingIssueKey(title: string): string | undefined {
  return LEADING_ISSUE_KEY.exec(title)?.[1];
}

export class ThreadTitleIssueLinkReactor extends Context.Service<
  ThreadTitleIssueLinkReactor,
  {
    readonly start: () => Effect.Effect<void, never, Scope.Scope>;
    readonly handle: (event: OrchestrationV2DomainEvent) => Effect.Effect<void>;
  }
>()("t3/orchestration-v2/ThreadTitleIssueLinkReactor") {}

export function makeHandler(
  issues: Pick<IssueService.IssueService["Service"], "projectScope" | "linkMetadata">,
  threadIssues: Pick<ThreadIssueService.ThreadIssueService["Service"], "link">,
) {
  // Metadata events are frequent, so each thread reads the tracker once per title key.
  const handledKeys = new Map<ThreadId, string>();

  const linkTitleKey = Effect.fn("ThreadTitleIssueLinkReactor.linkTitleKey")(
    function* (thread: OrchestrationV2AppThread, key: string) {
      const scope = yield* issues.projectScope(thread.projectId, { key });
      const ref = { ...scope, key };
      const issue = yield* issues.linkMetadata(ref);
      yield* threadIssues.link({
        threadId: thread.id,
        ref,
        url: issue.url,
        displayKey: issue.displayKey,
        title: issue.title,
        source: "agent",
        // Stable per key, so a restart cannot relink an issue the user unlinked.
        commandId: CommandId.make(
          `server:title-issue-link:${thread.id}:${scope.tracker}:${scope.host}:${scope.scope}:${key}`,
        ),
      });
    },
    (effect, thread, key) =>
      effect.pipe(
        Effect.catchTags({
          IssueUnavailableError: () =>
            Effect.logDebug("title issue key has no tracker", { threadId: thread.id, key }),
          IssueOperationError: () =>
            Effect.logDebug("title issue key did not resolve", { threadId: thread.id, key }),
        }),
        Effect.catchCause((cause) =>
          Cause.hasInterruptsOnly(cause)
            ? Effect.interrupt
            : Effect.logWarning("linking a thread's title issue failed", {
                threadId: thread.id,
                cause,
              }),
        ),
      ),
  );

  const handle: ThreadTitleIssueLinkReactor["Service"]["handle"] = Effect.fnUntraced(
    function* (event) {
      if (event.type !== "thread.created" && event.type !== "thread.metadata-updated") return;
      const thread = event.payload;
      const key = leadingIssueKey(thread.title);
      if (key === undefined) {
        handledKeys.delete(thread.id);
        return;
      }
      if (thread.deletedAt !== null || handledKeys.get(thread.id) === key) return;
      handledKeys.set(thread.id, key);
      if (thread.issues?.some((link) => link.key === key || link.displayKey === key)) return;
      yield* linkTitleKey(thread, key);
    },
  );

  return handle;
}

const make = Effect.gen(function* () {
  const engine = yield* Orchestrator.OrchestratorV2;
  const issues = yield* IssueService.IssueService;
  const threadIssues = yield* ThreadIssueService.ThreadIssueService;
  const handle = makeHandler(issues, threadIssues);

  const start: ThreadTitleIssueLinkReactor["Service"]["start"] = Effect.fn(
    "ThreadTitleIssueLinkReactor.start",
  )(function* () {
    // Tracker reads run per thread, so a slow tracker holds neither the stream nor other threads.
    const threadReactions = yield* KeyedLock.makeRunner<ThreadId>();
    yield* forkParked(
      Stream.runForEach(engine.streamDomainEvents, (event) =>
        event.type === "thread.created" || event.type === "thread.metadata-updated"
          ? threadReactions.run(event.threadId, handle(event))
          : Effect.void,
      ).pipe(
        Effect.catchCause((cause) =>
          Effect.logWarning("thread title issue link event stream failed", { cause }),
        ),
      ),
    );
  });

  return { start, handle } satisfies ThreadTitleIssueLinkReactor["Service"];
});

export const layer = Layer.effect(ThreadTitleIssueLinkReactor, make);
