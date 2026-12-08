/** Pure helpers for the reading plan (unit-tested). */
import { addDays, dayKey, parseDay } from "../activity/days";

export interface PlanLike {
  day: string;
  done_at: string | null;
  deleted_at: string | null;
  position: number;
  created_at: string;
}

/** Items for one day: unfinished first (in the order they were planned), then finished. */
export function sortDay<T extends PlanLike>(items: T[]): T[] {
  return [...items].sort(
    (a, b) =>
      Number(!!a.done_at) - Number(!!b.done_at) ||
      a.position - b.position ||
      a.created_at.localeCompare(b.created_at),
  );
}

/** Unfinished items from days before `today`, oldest day first (looks back `maxDays`). */
export function carriedOver<T extends PlanLike>(
  items: T[],
  today: string,
  maxDays = 30,
): T[] {
  const from = dayKey(addDays(parseDay(today), -maxDays));
  return items
    .filter(
      (i) => !i.deleted_at && !i.done_at && i.day < today && i.day >= from,
    )
    .sort((a, b) => a.day.localeCompare(b.day) || a.position - b.position);
}

/** `count` consecutive day keys starting at `start`. */
export function dayRange(start: string, count: number): string[] {
  const d = parseDay(start);
  return Array.from({ length: count }, (_, i) => dayKey(addDays(d, i)));
}

/** "Today", "Tomorrow", "Yesterday", else e.g. "Thu 10 Dec". */
export function dayLabel(day: string, today: string): string {
  const diff = Math.round(
    (parseDay(day).getTime() - parseDay(today).getTime()) / 86_400_000,
  );
  if (diff === 0) return "Today";
  if (diff === 1) return "Tomorrow";
  if (diff === -1) return "Yesterday";
  return parseDay(day).toLocaleDateString(undefined, {
    weekday: "short",
    day: "numeric",
    month: "short",
  });
}
