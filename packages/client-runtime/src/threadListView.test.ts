// oxlint-disable effecttsgo/global-date -- Fixed local instants keep the day and week boundary assertions deterministic.
import { describe, expect, it } from "vite-plus/test";
import {
  activityDaysByMonth,
  buildActivityHeatmap,
  groupThreadsByDate,
  shortIssueKey,
  threadDateBucket,
  titleWithoutLinkedIssueKey,
} from "./threadListView.ts";

// Wednesday 9 December 2026, 10:32 local time.
const NOW = new Date(2026, 11, 9, 10, 32).getTime();
const at = (month: number, day: number, hour = 12, year = 2026) =>
  new Date(year, month, day, hour).getTime();

describe("threadDateBucket", () => {
  it("names days this week, then last week, months this year, and older years", () => {
    const monday = 1;
    expect(threadDateBucket(at(11, 9, 0), NOW, monday)).toEqual({ kind: "today" });
    expect(threadDateBucket(at(11, 8, 23), NOW, monday)).toEqual({ kind: "yesterday" });
    expect(threadDateBucket(at(11, 7), NOW, monday)).toEqual({ kind: "weekday", weekday: 1 });
    expect(threadDateBucket(at(11, 6), NOW, monday)).toEqual({ kind: "lastWeek" });
    expect(threadDateBucket(at(10, 30), NOW, monday)).toEqual({ kind: "lastWeek" });
    expect(threadDateBucket(at(10, 29), NOW, monday)).toEqual({ kind: "month", month: 10 });
    expect(threadDateBucket(at(0, 1), NOW, monday)).toEqual({ kind: "month", month: 0 });
    expect(threadDateBucket(at(11, 31, 12, 2025), NOW, monday)).toEqual({
      kind: "year",
      year: 2025,
    });
  });

  it("starts the week on the locale's first day", () => {
    const sunday = 0;
    expect(threadDateBucket(at(11, 6), NOW, sunday)).toEqual({ kind: "weekday", weekday: 0 });
    expect(threadDateBucket(at(11, 5), NOW, sunday)).toEqual({ kind: "lastWeek" });
  });
});

describe("groupThreadsByDate", () => {
  it("splits a newest-first list into runs with their members, and keeps untimed items in place", () => {
    const items = [at(11, 9), at(11, 9, 8), null, at(11, 8), at(10, 2), at(10, 1)];
    const groups = groupThreadsByDate(items, (item) => item, NOW, 1);
    expect(groups.map((group) => [group.key, group.items.length])).toEqual([
      ["today", 3],
      ["yesterday", 1],
      ["month:10", 2],
    ]);
  });
});

describe("buildActivityHeatmap", () => {
  it("offers only days with activity, newest first within each month", () => {
    const heatmap = buildActivityHeatmap([at(11, 3), at(11, 9), at(11, 9), at(10, 30)], NOW, 1);
    expect(activityDaysByMonth(heatmap)).toEqual([
      {
        monthStartMs: at(11, 1, 0),
        days: [
          { dayStartMs: at(11, 9, 0), count: 2 },
          { dayStartMs: at(11, 3, 0), count: 1 },
        ],
      },
      { monthStartMs: at(10, 1, 0), days: [{ dayStartMs: at(10, 30, 0), count: 1 }] },
    ]);
  });

  it("counts threads per local day in whole weeks ending with today", () => {
    const heatmap = buildActivityHeatmap(
      [at(11, 9, 1), at(11, 9, 23), at(11, 7), at(8, 1), null],
      NOW,
      1,
      2,
    );
    expect(heatmap.columns).toHaveLength(2);
    const lastWeek = heatmap.columns[1]!;
    expect(lastWeek.map((cell) => (cell === null ? null : cell.count))).toEqual([
      1,
      0,
      2,
      null,
      null,
      null,
      null,
    ]);
    expect(new Date(heatmap.columns[0]![0]!.dayStartMs).getDate()).toBe(30);
    expect(heatmap.maxCount).toBe(2);
  });
});

describe("issue keys in titles", () => {
  it("hides only a linked leading key and keeps the child prefix", () => {
    expect(titleWithoutLinkedIssueKey("SOL-5107: Stripe fee", ["SOL-5107"])).toBe("Stripe fee");
    expect(titleWithoutLinkedIssueKey("child: SOL-5870 Pay invoices", ["SOL-5870"])).toBe(
      "child: Pay invoices",
    );
    expect(titleWithoutLinkedIssueKey("SOL-5107: Stripe fee", ["SOL-1"])).toBe(
      "SOL-5107: Stripe fee",
    );
    expect(titleWithoutLinkedIssueKey("SOL-5107", ["SOL-5107"])).toBe("SOL-5107");
    expect(titleWithoutLinkedIssueKey("SOL-5107x fee", ["SOL-5107"])).toBe("SOL-5107x fee");
  });

  it("shortens tracker keys to their number", () => {
    expect(shortIssueKey("SOL-5890")).toBe("#5890");
    expect(shortIssueKey("#42")).toBe("#42");
  });
});
