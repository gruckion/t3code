import { describe, expect, it } from "vite-plus/test";

import {
  changedClaudeModValues,
  claudeModDefaultText,
  claudeModOptionProblem,
} from "./ClaudeModsSection.logic";

describe("claudeModOptionProblem", () => {
  it("needs a value in a required field", () => {
    expect(claudeModOptionProblem({ type: "string", required: true }, "  ")).toEqual({
      kind: "required",
    });
    expect(claudeModOptionProblem({ type: "string" }, "")).toBeNull();
    expect(claudeModOptionProblem({ type: "string", required: true, default: "x" }, "")).toBeNull();
  });

  it("keeps a number inside min and max", () => {
    const field = { type: "number", min: 1, max: 10 };
    expect(claudeModOptionProblem(field, "abc")).toEqual({ kind: "number" });
    expect(claudeModOptionProblem(field, "0")).toEqual({ kind: "min", min: 1 });
    expect(claudeModOptionProblem(field, "11")).toEqual({ kind: "max", max: 10 });
    expect(claudeModOptionProblem(field, "10")).toBeNull();
  });
});

describe("changedClaudeModValues", () => {
  const config = {
    schema: {
      speed: { type: "number" },
      token: { type: "string", sensitive: true },
    },
    inputs: { speed: "3" },
    configured: ["speed"],
  };

  it("sends only the values the person changed", () => {
    expect(changedClaudeModValues(config, { speed: "3", token: "" })).toEqual({});
    expect(changedClaudeModValues(config, { speed: "4" })).toEqual({ speed: "4" });
  });

  it("keeps a stored sensitive value unless a new one is typed", () => {
    expect(changedClaudeModValues(config, { token: "secret" })).toEqual({ token: "secret" });
  });

  it("drops keys the plugin does not declare", () => {
    expect(changedClaudeModValues(config, { other: "x" })).toEqual({});
  });
});

describe("claudeModDefaultText", () => {
  it("shows a list default as Claude Code's menu does", () => {
    expect(claudeModDefaultText({ type: "string", multiple: true, default: ["a", "b"] })).toBe(
      "a, b",
    );
    expect(claudeModDefaultText({ type: "number", default: 3 })).toBe("3");
    expect(claudeModDefaultText({ type: "string" })).toBeUndefined();
  });
});
