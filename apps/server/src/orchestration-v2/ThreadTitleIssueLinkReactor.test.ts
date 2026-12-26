import { EventId, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { IssueTrackerKind, IssueUnavailableError } from "@t3tools/contracts/issue";
import type {
  OrchestrationV2AppThread,
  OrchestrationV2DomainEvent,
} from "@t3tools/contracts/orchestrationV2";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { assert, describe, it } from "@effect/vitest";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Ref from "effect/Ref";

import * as IssueService from "../issue/IssueService.ts";
import * as Orchestrator from "./Orchestrator.ts";
import * as ThreadIssueService from "./ThreadIssueService.ts";
import * as ThreadTitleIssueLinkReactor from "./ThreadTitleIssueLinkReactor.ts";

const TRACKED = ProjectId.make("project:tracked");
const UNTRACKED = ProjectId.make("project:untracked");
const LINEAR = IssueTrackerKind.make("linear");
const now = DateTime.makeUnsafe("2026-12-01T00:00:00.000Z");
const provider = ProviderInstanceId.make("codex");

const event = (
  type: "thread.created" | "thread.metadata-updated",
  id: string,
  title: string,
  overrides: Partial<OrchestrationV2AppThread> = {},
): OrchestrationV2DomainEvent => ({
  type,
  id: EventId.make(`event:${id}:${title}`),
  threadId: ThreadId.make(id),
  occurredAt: now,
  payload: {
    createdBy: "user",
    creationSource: "web",
    id: ThreadId.make(id),
    projectId: TRACKED,
    title,
    providerInstanceId: provider,
    modelSelection: { instanceId: provider, model: "gpt-5" },
    runtimeMode: "full-access",
    interactionMode: "default",
    branch: null,
    worktreePath: null,
    activeProviderThreadId: null,
    lineage: { rootThreadId: ThreadId.make(id), parentThreadId: null, relationshipToParent: null },
    forkedFrom: null,
    createdAt: now,
    updatedAt: now,
    archivedAt: null,
    settledOverride: null,
    settledAt: null,
    lastVisitedAt: null,
    deletedAt: null,
    ...overrides,
  },
});

describe("ThreadTitleIssueLinkReactor", () => {
  it.effect("links a title's leading issue key once and skips projects without a tracker", () =>
    Effect.gen(function* () {
      const links = yield* Ref.make<ReadonlyArray<ThreadIssueService.LinkThreadIssueInput>>([]);
      const reactor = yield* ThreadTitleIssueLinkReactor.ThreadTitleIssueLinkReactor.pipe(
        Effect.provide(
          ThreadTitleIssueLinkReactor.layer.pipe(
            Layer.provide(
              Layer.mergeAll(
                Layer.mock(Orchestrator.OrchestratorV2)({}),
                Layer.mock(IssueService.IssueService)({
                  projectScope: (projectId) =>
                    projectId === TRACKED
                      ? Effect.succeed({
                          projectId,
                          tracker: LINEAR,
                          host: "linear.app",
                          scope: "ENG",
                        })
                      : Effect.fail(new IssueUnavailableError({ reason: "tracker-unsupported" })),
                  linkMetadata: (ref) =>
                    Effect.succeed({
                      title: `Issue ${ref.key}`,
                      url: `https://linear.app/t3/issue/${ref.key}`,
                      displayKey: ref.key,
                    }),
                }),
                Layer.mock(ThreadIssueService.ThreadIssueService)({
                  link: (input) =>
                    Ref.update(links, (recorded) => [...recorded, input]).pipe(
                      Effect.as({ alreadyLinked: false }),
                    ),
                }),
              ),
            ),
          ),
        ),
      );

      yield* reactor.handle(event("thread.created", "a", "ENG-12 Fix login"));
      yield* reactor.handle(event("thread.metadata-updated", "a", "ENG-12 Fix login flow"));
      yield* reactor.handle(event("thread.created", "b", "child: ENG-34 Follow up"));
      yield* reactor.handle(
        event("thread.metadata-updated", "c", "ENG-56 Already linked", {
          issues: [
            {
              tracker: LINEAR,
              host: "linear.app",
              scope: "ENG",
              key: "ENG-56",
              projectId: TRACKED,
              url: "https://linear.app/t3/issue/ENG-56",
              displayKey: "ENG-56",
              title: "Issue ENG-56",
              source: "manual",
              linkedAt: "2026-12-01T00:00:00.000Z",
            },
          ],
        }),
      );
      yield* reactor.handle(
        event("thread.created", "d", "ENG-78 Untracked", { projectId: UNTRACKED }),
      );
      yield* reactor.handle(event("thread.created", "e", "Fix ENG-90 later"));

      const recorded = yield* Ref.get(links);
      assert.deepStrictEqual(
        recorded.map((input) => [input.threadId, input.ref.key, input.url]),
        [
          [ThreadId.make("a"), "ENG-12", "https://linear.app/t3/issue/ENG-12"],
          [ThreadId.make("b"), "ENG-34", "https://linear.app/t3/issue/ENG-34"],
        ],
      );
    }),
  );
});
