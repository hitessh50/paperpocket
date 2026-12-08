import { describe, expect, it } from "vitest";
import { carriedOver, dayLabel, dayRange, sortDay } from "@/lib/plan/days";

const item = (day: string, position: number, done = false, extra: object = {}) => ({
  day,
  position,
  done_at: done ? "2026-12-08T10:00:00Z" : null,
  deleted_at: null as string | null,
  created_at: "2026-12-01T00:00:00Z",
  ...extra,
});

describe("reading plan days", () => {
  it("lists unfinished items first, in planned order", () => {
    const out = sortDay([item("d", 2), item("d", 0, true), item("d", 1)]);
    expect(out.map((i) => [i.position, !!i.done_at])).toEqual([[1, false], [2, false], [0, true]]);
  });
  it("carries over only unfinished, undeleted items from recent past days", () => {
    const out = carriedOver(
      [
        item("2026-12-07", 0),
        item("2026-12-06", 0),
        item("2026-12-07", 1, true),
        item("2026-12-08", 0),
        item("2026-10-01", 0),
        item("2026-12-05", 0, false, { deleted_at: "x" }),
      ],
      "2026-12-08",
    );
    expect(out.map((i) => i.day)).toEqual(["2026-12-06", "2026-12-07"]);
  });
  it("builds day ranges across month ends", () => {
    expect(dayRange("2026-12-30", 4)).toEqual(["2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02"]);
  });
  it("labels nearby days in words", () => {
    expect(dayLabel("2026-12-08", "2026-12-08")).toBe("Today");
    expect(dayLabel("2026-12-09", "2026-12-08")).toBe("Tomorrow");
    expect(dayLabel("2026-12-07", "2026-12-08")).toBe("Yesterday");
  });
});
