"use client";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { addDays, dayKey, formatMinutes, heatmapWeeks, level, parseDay, weekdayMon } from "@/lib/activity/days";
import { useDailyActivity, usePapers } from "@/lib/data/hooks";
import { routes } from "@/lib/nav";
import { cn } from "@/components/ui/cn";

const WEEKS = 53;
const SHADES = [
  "bg-surface-2",
  "bg-[color-mix(in_srgb,var(--accent)_28%,var(--surface-2))]",
  "bg-[color-mix(in_srgb,var(--accent)_50%,var(--surface-2))]",
  "bg-[color-mix(in_srgb,var(--accent)_75%,var(--surface-2))]",
  "bg-accent",
];
const DAY_LABELS = ["Mon", "", "Wed", "", "Fri", "", ""];

/**
 * GitHub-style calendar of your reading: one square per day, darker = more
 * minutes actually spent reading (time only counts while the reader is on
 * screen and you're interacting with it). Days you only wrote notes show faintly.
 */
export function ReadingHeatmap() {
  const activity = useDailyActivity();
  const papers = usePapers();
  const [today] = useState(() => new Date());
  const todayKey = dayKey(today);
  const [picked, setPicked] = useState<string | null>(null);
  const scroller = useRef<HTMLDivElement>(null);

  const weeks = useMemo(() => heatmapWeeks(today, WEEKS), [today]);

  // Newest weeks on the right: start scrolled to the end, like GitHub on a phone.
  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollLeft = el.scrollWidth;
  }, [activity]);

  const stats = useMemo(() => {
    if (!activity) return null;
    const monday = dayKey(addDays(today, -weekdayMon(today)));
    const yearAgo = dayKey(addDays(today, -364));
    let week = 0;
    let days = 0;
    let total = 0;
    for (const [k, v] of activity) {
      if (k >= monday && k <= todayKey) week += v.seconds;
      if (k >= yearAgo && k <= todayKey) {
        total += v.seconds;
        if (level(v.seconds / 60, v.wrote) > 0) days++;
      }
    }
    return { week: week / 60, days, total: total / 60 };
  }, [activity, today, todayKey]);

  const monthLabels = useMemo(
    () =>
      weeks.map((col, i) => {
        const first = col.find(Boolean);
        if (!first) return "";
        const d = parseDay(first);
        const prev = i > 0 ? weeks[i - 1].find(Boolean) : null;
        const changed = !prev || parseDay(prev).getMonth() !== d.getMonth();
        return changed && d.getDate() <= 7 ? d.toLocaleDateString(undefined, { month: "short" }) : "";
      }),
    [weeks],
  );

  const sel = picked ?? todayKey;
  const selAct = activity?.get(sel);
  const titleOf = (id: string) => papers?.find((p) => p.id === id)?.title;

  return (
    <section aria-labelledby="reading-heading" className="animate-fade-up">
      <div className="mb-3 flex items-baseline justify-between gap-3">
        <h2 id="reading-heading" className="font-serif text-[1.3rem] font-medium">
          Your reading
        </h2>
        {stats && (
          <p className="text-[12px] text-ink-3">
            {stats.days} {stats.days === 1 ? "day" : "days"} in the last year
          </p>
        )}
      </div>

      <div className="rounded-[1.5rem] border border-line bg-surface p-4 sm:p-5">
        <div className="flex gap-2">
          <div aria-hidden className="mt-[18px] grid shrink-0 grid-rows-7 gap-[3px] text-[9px] leading-[11px] text-ink-3">
            {DAY_LABELS.map((l, i) => (
              <span key={i} className="h-[11px]">
                {l}
              </span>
            ))}
          </div>
          <div ref={scroller} className="min-w-0 flex-1 overflow-x-auto pb-1 [scrollbar-width:none]">
            <div className="w-max">
              <div aria-hidden className="mb-[5px] flex h-[13px] gap-[3px] text-[9px] text-ink-3">
                {monthLabels.map((m, i) => (
                  <span key={i} className="w-[11px] overflow-visible whitespace-nowrap">
                    {m}
                  </span>
                ))}
              </div>
              <div role="grid" aria-label="Reading activity, one square per day" className="flex gap-[3px]">
                {weeks.map((col, wi) => (
                  <div key={wi} role="row" className="grid grid-rows-7 gap-[3px]">
                    {col.map((k, di) => {
                      if (!k) return <span key={di} className="h-[11px] w-[11px]" />;
                      const a = activity?.get(k);
                      const min = (a?.seconds ?? 0) / 60;
                      const lv = level(min, a?.wrote ?? 0);
                      const label = `${parseDay(k).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })}: ${
                        min >= 1 ? formatMinutes(min) + " reading" : a?.wrote ? "wrote notes" : "no reading"
                      }`;
                      return (
                        <button
                          key={k}
                          type="button"
                          role="gridcell"
                          title={label}
                          aria-label={label}
                          aria-selected={sel === k}
                          data-day={k}
                          data-level={lv}
                          onClick={() => setPicked(k)}
                          className={cn(
                            "h-[11px] w-[11px] rounded-[3px] outline-offset-1",
                            SHADES[lv],
                            sel === k && "outline-2 outline-ink/60",
                          )}
                        />
                      );
                    })}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>

        <div className="mt-3 flex items-center justify-between gap-3 text-[11px] text-ink-3">
          <span>
            {stats ? (
              <>
                This week <span className="font-medium text-ink-2">{stats.week >= 1 ? formatMinutes(stats.week) : "0 min"}</span>
                {stats.total >= 1 && <> · this year {formatMinutes(stats.total)}</>}
              </>
            ) : (
              "…"
            )}
          </span>
          <span aria-hidden className="flex items-center gap-[3px]">
            Less
            {SHADES.map((s, i) => (
              <span key={i} className={cn("h-[9px] w-[9px] rounded-[2px]", s)} />
            ))}
            More
          </span>
        </div>

        <div data-testid="day-detail" className="mt-3 border-t border-line pt-3 text-[13px]">
          <p className="text-ink-2">
            <span className="font-medium text-ink">
              {sel === todayKey ? "Today" : parseDay(sel).toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" })}
            </span>
            {" · "}
            {selAct && selAct.seconds >= 60
              ? `${formatMinutes(selAct.seconds / 60)} reading`
              : sel === todayKey
                ? "nothing yet"
                : "no reading"}
            {selAct?.wrote ? ` · ${selAct.wrote} ${selAct.wrote === 1 ? "thought" : "thoughts"} written` : ""}
          </p>
          {selAct && selAct.papers.length > 0 && (
            <ul className="mt-1.5 space-y-1">
              {selAct.papers
                .filter((id) => titleOf(id))
                .slice(0, 4)
                .map((id) => (
                  <li key={id} className="truncate">
                    <Link href={routes.paper(id)} className="text-ink-3 hover:text-accent">
                      {titleOf(id)}
                    </Link>
                  </li>
                ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}
