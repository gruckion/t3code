// oxlint-disable effecttsgo/global-date -- Date groups and the heatmap use calendar days in the viewer's zone.
import { resolveThreadActivityTimestamp } from "./state/threadSort.ts";

/** Weekday index as `Date.getDay()` counts it: 0 is Sunday. */
export type WeekdayIndex = 0 | 1 | 2 | 3 | 4 | 5 | 6;

export type ThreadDateBucket =
  | { readonly kind: "today" }
  | { readonly kind: "yesterday" }
  | { readonly kind: "weekday"; readonly weekday: number }
  | { readonly kind: "lastWeek" }
  | { readonly kind: "month"; readonly month: number }
  | { readonly kind: "year"; readonly year: number };

export function startOfLocalDay(ms: number): number {
  const date = new Date(ms);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

// Rounded, so a day that DST makes 23 or 25 hours long still counts as one.
function calendarDaysBefore(ms: number, nowMs: number): number {
  return Math.round((startOfLocalDay(nowMs) - startOfLocalDay(ms)) / 86_400_000);
}

function addLocalDays(dayStartMs: number, days: number): number {
  const date = new Date(dayStartMs);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days).getTime();
}

export function threadDateBucket(
  timestampMs: number,
  nowMs: number,
  weekStartsOn: WeekdayIndex,
): ThreadDateBucket {
  const days = calendarDaysBefore(timestampMs, nowMs);
  if (days <= 0) return { kind: "today" };
  if (days === 1) return { kind: "yesterday" };
  const date = new Date(timestampMs);
  const daysIntoWeek = (new Date(nowMs).getDay() - weekStartsOn + 7) % 7;
  if (days <= daysIntoWeek) return { kind: "weekday", weekday: date.getDay() };
  if (days <= daysIntoWeek + 7) return { kind: "lastWeek" };
  if (date.getFullYear() === new Date(nowMs).getFullYear()) {
    return { kind: "month", month: date.getMonth() };
  }
  return { kind: "year", year: date.getFullYear() };
}

function threadDateBucketKey(bucket: ThreadDateBucket): string {
  switch (bucket.kind) {
    case "weekday":
      return `weekday:${bucket.weekday}`;
    case "month":
      return `month:${bucket.month}`;
    case "year":
      return `year:${bucket.year}`;
    default:
      return bucket.kind;
  }
}

/** How a row's time reads under a date header: the header already names the day. */
export function groupedRowTimeStyle(bucket: ThreadDateBucket): "clock" | "weekday" | "date" {
  if (bucket.kind === "today" || bucket.kind === "yesterday") return "clock";
  if (bucket.kind === "weekday" || bucket.kind === "lastWeek") return "weekday";
  return "date";
}

export interface ThreadDateGroup<T> {
  readonly key: string;
  readonly bucket: ThreadDateBucket;
  readonly items: ReadonlyArray<T>;
}

/**
 * Splits a newest-first list into runs of the same date bucket. Pass the timestamp the list is
 * sorted by, so each bucket forms one run. An item without a timestamp joins the run before it.
 */
export function groupThreadsByDate<T>(
  items: ReadonlyArray<T>,
  timestampOf: (item: T) => number | null,
  nowMs: number,
  weekStartsOn: WeekdayIndex,
): ReadonlyArray<ThreadDateGroup<T>> {
  const groups: Array<{ key: string; bucket: ThreadDateBucket; items: T[] }> = [];
  for (const item of items) {
    const timestamp = timestampOf(item);
    const last = groups.at(-1);
    if (timestamp === null && last) {
      last.items.push(item);
      continue;
    }
    const bucket = threadDateBucket(timestamp ?? nowMs, nowMs, weekStartsOn);
    const key = threadDateBucketKey(bucket);
    if (last?.key === key) last.items.push(item);
    else groups.push({ key, bucket, items: [item] });
  }
  return groups;
}

export interface ActivityHeatmapCell {
  readonly dayStartMs: number;
  readonly count: number;
}

export interface ActivityHeatmap {
  /** One column per week, oldest first; each holds seven days from `weekStartsOn`. Days after today are null. */
  readonly columns: ReadonlyArray<ReadonlyArray<ActivityHeatmapCell | null>>;
  readonly maxCount: number;
}

export function activityDaysByMonth(heatmap: ActivityHeatmap): ReadonlyArray<{
  readonly monthStartMs: number;
  readonly days: ReadonlyArray<ActivityHeatmapCell>;
}> {
  const months = new Map<number, ActivityHeatmapCell[]>();
  const newestFirst = heatmap.columns.flatMap((week) => week).reverse();
  for (const cell of newestFirst) {
    if (cell === null || cell.count === 0) continue;
    const day = new Date(cell.dayStartMs);
    const monthStartMs = new Date(day.getFullYear(), day.getMonth(), 1).getTime();
    const month = months.get(monthStartMs);
    if (month === undefined) months.set(monthStartMs, [cell]);
    else month.push(cell);
  }
  return [...months].map(([monthStartMs, days]) => ({ monthStartMs, days }));
}

export function threadActivityTimestampMs(
  thread: Parameters<typeof resolveThreadActivityTimestamp>[0] & { readonly createdAt: string },
): number | null {
  const timestamp = Date.parse(resolveThreadActivityTimestamp(thread) ?? thread.createdAt);
  return Number.isFinite(timestamp) ? timestamp : null;
}

export function threadWasActiveOnDay(
  thread: Parameters<typeof threadActivityTimestampMs>[0],
  dayStartMs: number,
): boolean {
  const timestamp = threadActivityTimestampMs(thread);
  return timestamp !== null && startOfLocalDay(timestamp) === dayStartMs;
}

export function activityHeatmapsEqual(left: ActivityHeatmap, right: ActivityHeatmap): boolean {
  if (left === right) return true;
  if (left.maxCount !== right.maxCount || left.columns.length !== right.columns.length) {
    return false;
  }
  return left.columns.every((column, columnIndex) =>
    column.every((cell, dayIndex) => {
      const other = right.columns[columnIndex]?.[dayIndex];
      return cell === null
        ? other === null
        : other != null && other.dayStartMs === cell.dayStartMs && other.count === cell.count;
    }),
  );
}

export function buildActivityHeatmap(
  timestamps: Iterable<number | null>,
  nowMs: number,
  weekStartsOn: WeekdayIndex,
  weeks = 13,
): ActivityHeatmap {
  const today = startOfLocalDay(nowMs);
  const daysIntoWeek = (new Date(today).getDay() - weekStartsOn + 7) % 7;
  const firstDay = addLocalDays(today, -daysIntoWeek - (weeks - 1) * 7);
  const counts = new Map<number, number>();
  for (const timestamp of timestamps) {
    if (timestamp === null || timestamp < firstDay) continue;
    const day = startOfLocalDay(timestamp);
    counts.set(day, (counts.get(day) ?? 0) + 1);
  }
  let maxCount = 0;
  const columns = Array.from({ length: weeks }, (_, week) =>
    Array.from({ length: 7 }, (_, offset) => {
      const dayStartMs = addLocalDays(firstDay, week * 7 + offset);
      if (dayStartMs > today) return null;
      const count = counts.get(dayStartMs) ?? 0;
      maxCount = Math.max(maxCount, count);
      return { dayStartMs, count };
    }),
  );
  return { columns, maxCount };
}

/** Intensity step 0-4 for a heatmap cell, scaled to the busiest day shown. */
export function activityHeatmapLevel(count: number, maxCount: number): 0 | 1 | 2 | 3 | 4 {
  if (count <= 0 || maxCount <= 0) return 0;
  const ratio = count / maxCount;
  if (ratio > 0.75) return 4;
  if (ratio > 0.5) return 3;
  if (ratio > 0.25) return 2;
  return 1;
}

const LEADING_ISSUE_KEY = /^(child: )?([A-Z][A-Z0-9]+-\d+)\b:?\s*/;

/** The title without its leading issue key when that key is linked; `child: ` stays. */
export function titleWithoutLinkedIssueKey(
  title: string,
  linkedKeys: ReadonlyArray<string>,
): string {
  const match = LEADING_ISSUE_KEY.exec(title);
  if (!match?.[2] || !linkedKeys.includes(match[2])) return title;
  const rest = title.slice(match[0].length);
  if (rest.length === 0) return title;
  return match[1] === undefined ? rest : match[1] + rest;
}

/** `SOL-5890` reads as `#5890`; keys of another shape stay as they are. */
export function shortIssueKey(key: string): string {
  const number = /^[A-Z][A-Z0-9]+-(\d+)$/.exec(key)?.[1];
  return number === undefined ? key : `#${number}`;
}
