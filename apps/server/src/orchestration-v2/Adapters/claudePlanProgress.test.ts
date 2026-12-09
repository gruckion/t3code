import { describe, expect, it } from "vite-plus/test";

import { applyClaudePlanProgressCall } from "./claudePlanProgress.ts";

const create = {
  id: "Fix Login",
  title: "Fix login",
  stages: [
    { name: "Find", steps: ["Read handler", { title: "Reproduce" }] },
    { name: "Fix", steps: [{ title: "Patch" }] },
  ],
};

const none = () => undefined;

const statuses = (bar: ReturnType<typeof applyClaudePlanProgressCall>) =>
  bar?.stages.map((stage) => [
    stage.name,
    stage.steps.map((step) => `${step.text}:${step.status}`),
  ]);

describe("applyClaudePlanProgressCall", () => {
  it("names the bar's stages and steps from the breakdown and its place from the result", () => {
    const bar = applyClaudePlanProgressCall(
      none,
      create,
      'fix-login: 0/3, running, active "Read handler"',
    );

    expect(bar?.barId).toBe("fix-login");
    expect(bar?.title).toBe("Fix login");
    expect(bar?.state).toBe("running");
    expect(statuses(bar)).toEqual([
      ["Find", ["Read handler:running", "Reproduce:pending"]],
      ["Fix", ["Patch:pending"]],
    ]);
  });

  it("moves a bar on a short update by the result alone", () => {
    const created = applyClaudePlanProgressCall(
      none,
      create,
      'fix-login: 0/3, running, active "Read handler"',
    );
    const moved = applyClaudePlanProgressCall(
      () => created,
      { id: "fix-login", next: true },
      'fix-login: 2/3, running, active "Patch", agents 1 running of 2',
    );

    expect(moved?.title).toBe("Fix login");
    expect(statuses(moved)).toEqual([
      ["Find", ["Read handler:completed", "Reproduce:completed"]],
      ["Fix", ["Patch:running"]],
    ]);
  });

  it("finishes every step when the bar is done", () => {
    const created = applyClaudePlanProgressCall(none, create, "fix-login: 0/3, running");
    const done = applyClaudePlanProgressCall(
      () => created,
      { id: "fix-login", next: true },
      "fix-login: 3/3, done",
    );

    expect(done?.state).toBe("done");
    expect(done?.stages.flatMap((stage) => stage.steps.map((step) => step.status))).toEqual([
      "completed",
      "completed",
      "completed",
    ]);
  });

  it("reads a flat todo list as one stage under the title", () => {
    const bar = applyClaudePlanProgressCall(
      none,
      { id: "chores", title: "Chores", kind: "todo", steps: ["Lint", "Test"] },
      'chores: 1/2, needs_input, active "Test"',
    );

    expect(bar?.state).toBe("needs_input");
    expect(statuses(bar)).toEqual([["Chores", ["Lint:completed", "Test:running"]]]);
  });

  it("keeps the step names when a resent plan grows the bar", () => {
    const created = applyClaudePlanProgressCall(none, create, "fix-login: 1/3, running");
    const grown = applyClaudePlanProgressCall(
      () => created,
      { id: "fix-login", stages: [...create.stages, { name: "Ship", steps: ["Commit"] }] },
      'fix-login: 3/4, running, active "Commit"',
    );

    expect(grown?.title).toBe("Fix login");
    expect(statuses(grown)?.at(-1)).toEqual(["Ship", ["Commit:running"]]);
  });

  it("draws an unnamed bar of the right size for a bar it never saw created", () => {
    const bar = applyClaudePlanProgressCall(none, { id: "old", next: true }, "old: 1/2, running");

    expect(statuses(bar)).toEqual([["old", ["Step 1:completed", "Step 2:pending"]]]);
  });

  it("ignores a result that is not a bar's status line", () => {
    expect(
      applyClaudePlanProgressCall(
        none,
        create,
        'plan_progress: no bar "x" yet; create it with title and stages.',
      ),
    ).toBeUndefined();
  });
});
