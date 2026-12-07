/** Pure calendar helpers for the reading-activity heatmap (unit-tested). */

/** Local calendar day as YYYY-MM-DD (not UTC: reading at 1am counts for that night's date). */
export function dayKey(d: Date = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function parseDay(key: string): Date {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y, m - 1, d);
}

export function addDays(d: Date, n: number): Date {
  const r = new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
  return r;
}

/** Monday-first weekday index: Mon = 0 … Sun = 6. */
export function weekdayMon(d: Date): number {
  return (d.getDay() + 6) % 7;
}

/**
 * Columns of 7 days (Mon→Sun) ending with the week that contains `today`.
 * Days after today are null so the grid stops where time does.
 */
export function heatmapWeeks(today: Date, weeks: number): (string | null)[][] {
  const thisMonday = addDays(today, -weekdayMon(today));
  const first = addDays(thisMonday, -7 * (weeks - 1));
  const todayKey = dayKey(today);
  const cols: (string | null)[][] = [];
  for (let w = 0; w < weeks; w++) {
    const col: (string | null)[] = [];
    for (let i = 0; i < 7; i++) {
      const k = dayKey(addDays(first, w * 7 + i));
      col.push(k > todayKey ? null : k);
    }
    cols.push(col);
  }
  return cols;
}

/** Shade 0–4. Minutes decide; a day with only writing (no tracked reading) still shows as level 1. */
export function level(minutes: number, wrote = 0): 0 | 1 | 2 | 3 | 4 {
  if (minutes >= 60) return 4;
  if (minutes >= 30) return 3;
  if (minutes >= 15) return 2;
  if (minutes >= 1 || wrote > 0) return 1;
  return 0;
}

export function formatMinutes(min: number): string {
  const m = Math.round(min);
  if (m < 1) return "under a minute";
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const r = m % 60;
  return r ? `${h} h ${r} min` : `${h} h`;
}
