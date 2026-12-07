import { describe, expect, it } from "vitest";
import { dayKey, formatMinutes, heatmapWeeks, level } from "../src/lib/activity/days";

describe("activity calendar", () => {
  it("uses the local calendar day", () => {
    expect(dayKey(new Date(2026, 11, 7, 0, 30))).toBe("2026-12-07");
    expect(dayKey(new Date(2026, 0, 3, 23, 59))).toBe("2026-01-03");
  });

  it("builds Monday-first weeks ending this week, with no future days", () => {
    const today = new Date(2026, 11, 9); // Wednesday
    const w = heatmapWeeks(today, 3);
    expect(w).toHaveLength(3);
    expect(w[2][0]).toBe("2026-12-07"); // this Monday
    expect(w[2][2]).toBe("2026-12-09"); // today
    expect(w[2][3]).toBeNull(); // tomorrow
    expect(w[0][0]).toBe("2026-11-23");
  });

  it("crosses month and year boundaries", () => {
    const w = heatmapWeeks(new Date(2027, 0, 1), 2);
    expect(w.flat().filter(Boolean)).toContain("2026-12-31");
    expect(w.flat().filter(Boolean)).toContain("2027-01-01");
  });

  it("shades by minutes, with writing-only days faint", () => {
    expect(level(0)).toBe(0);
    expect(level(0, 2)).toBe(1);
    expect(level(10)).toBe(1);
    expect(level(20)).toBe(2);
    expect(level(45)).toBe(3);
    expect(level(90)).toBe(4);
  });

  it("formats durations", () => {
    expect(formatMinutes(0.4)).toBe("under a minute");
    expect(formatMinutes(42)).toBe("42 min");
    expect(formatMinutes(120)).toBe("2 h");
    expect(formatMinutes(135)).toBe("2 h 15 min");
  });
});
