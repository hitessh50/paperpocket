"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import {
  ArrowRight,
  Check,
  CalendarClock,
  MoreHorizontal,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { dayKey, parseDay } from "@/lib/activity/days";
import {
  addToPlan,
  movePlanItem,
  removePlanItem,
  setPlanDone,
  setPlanGoal,
  tomorrowOf,
} from "@/lib/data/plan";
import { usePapers, usePlanRange, useReadingOnDay } from "@/lib/data/hooks";
import { carriedOver, dayLabel, dayRange, sortDay } from "@/lib/plan/days";
import { formatAuthors } from "@/lib/format";
import { routes } from "@/lib/nav";
import type { Paper, PlanItem } from "@/lib/types";
import { Sheet } from "@/components/ui/Sheet";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Menu } from "@/components/ui/Menu";
import { toast } from "@/components/ui/Toast";
import { cn } from "@/components/ui/cn";

const STRIP_DAYS = 14;

export function PlanSheet({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const today = dayKey();
  const [day, setDay] = useState(today);
  const [adding, setAdding] = useState(false);
  const days = useMemo(() => dayRange(today, STRIP_DAYS), [today]);
  const range = usePlanRange("0000-01-01", "9999-12-31");
  const papers = usePapers();
  const byId = useMemo(
    () => new Map((papers ?? []).map((p) => [p.id, p])),
    [papers],
  );
  const minutes = useReadingOnDay(day);

  const forDay = useMemo(
    () => sortDay((range ?? []).filter((i) => i.day === day)),
    [range, day],
  );
  const earlier = useMemo(
    () => (day === today ? carriedOver(range ?? [], today) : []),
    [range, day, today],
  );
  const counts = useMemo(() => {
    const m = new Map<string, number>();
    for (const i of range ?? [])
      if (!i.done_at) m.set(i.day, (m.get(i.day) ?? 0) + 1);
    return m;
  }, [range]);
  const left = forDay.filter((i) => !i.done_at).length;

  const close = () => {
    setAdding(false);
    onClose();
  };

  return (
    <Sheet open={open} onClose={close} title="Reading plan" size="md">
      <div data-testid="plan-sheet">
        {/* Day strip */}
        <div
          className="-mx-5 mb-4 flex gap-1.5 overflow-x-auto px-5 pb-1"
          role="tablist"
          aria-label="Day"
        >
          {days.map((d) => {
            const date = parseDay(d);
            const active = d === day;
            return (
              <button
                key={d}
                role="tab"
                aria-selected={active}
                onClick={() => {
                  setDay(d);
                  setAdding(false);
                }}
                className={cn(
                  "flex w-12 shrink-0 flex-col items-center gap-0.5 rounded-2xl py-2 transition-colors",
                  active
                    ? "bg-accent text-accent-ink"
                    : "bg-surface-2 text-ink-2 hover:bg-surface-3",
                )}
              >
                <span className="text-[10.5px] font-medium uppercase tracking-wide opacity-80">
                  {d === today
                    ? "Today"
                    : date.toLocaleDateString(undefined, { weekday: "short" })}
                </span>
                <span className="text-[17px] font-semibold leading-none">
                  {date.getDate()}
                </span>
                <span
                  className={cn(
                    "mt-0.5 h-1.5 w-1.5 rounded-full",
                    counts.get(d)
                      ? active
                        ? "bg-accent-ink"
                        : "bg-accent"
                      : "bg-transparent",
                  )}
                />
              </button>
            );
          })}
          <label className="relative flex w-12 shrink-0 cursor-pointer flex-col items-center justify-center rounded-2xl bg-surface-2 text-ink-2 hover:bg-surface-3">
            <CalendarClock size={18} />
            <span className="mt-1 text-[10.5px]">Later</span>
            <input
              type="date"
              data-no-autofocus
              aria-label="Pick another day"
              min={today}
              className="absolute inset-0 cursor-pointer opacity-0"
              onChange={(e) => e.target.value && setDay(e.target.value)}
            />
          </label>
        </div>

        <div className="mb-3 flex items-baseline justify-between">
          <h3 className="font-serif text-lg text-ink">
            {dayLabel(day, today)}
          </h3>
          <span className="text-[13px] text-ink-3">
            {forDay.length === 0
              ? "Nothing planned"
              : left === 0
                ? "All done"
                : `${left} to read`}
          </span>
        </div>

        {/* Carried over from earlier days */}
        {earlier.length > 0 && (
          <div
            className="mb-4 rounded-2xl border border-line bg-surface-2/60 p-3"
            data-testid="plan-earlier"
          >
            <div className="mb-2 flex items-center justify-between">
              <span className="text-[13px] font-medium text-ink-2">
                Not finished earlier
              </span>
              <button
                className="text-[13px] font-medium text-accent"
                onClick={async () => {
                  for (const i of earlier) await movePlanItem(i.id, today);
                  toast("Moved to today");
                }}
              >
                Move all to today
              </button>
            </div>
            <ul className="flex flex-col gap-1">
              {earlier.map((i) => (
                <li key={i.id} className="flex items-center gap-2 text-[14px]">
                  <span className="min-w-0 flex-1 truncate text-ink">
                    {itemTitle(i, byId)}
                  </span>
                  <span className="shrink-0 text-[12px] text-ink-3">
                    {dayLabel(i.day, today)}
                  </span>
                  <button
                    className="shrink-0 rounded-lg px-2 py-1 text-[12.5px] font-medium text-accent hover:bg-accent-soft"
                    onClick={() => movePlanItem(i.id, today)}
                  >
                    Today
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* The day's list */}
        {forDay.length > 0 && (
          <ul className="mb-3 flex flex-col gap-2" data-testid="plan-list">
            {forDay.map((i) => (
              <PlanRow
                key={i.id}
                item={i}
                paper={i.paper_id ? byId.get(i.paper_id) : undefined}
                seconds={i.paper_id ? minutes?.get(i.paper_id) : undefined}
                onOpen={close}
              />
            ))}
          </ul>
        )}
        {forDay.length === 0 && !adding && earlier.length === 0 && (
          <p className="mb-4 text-[14px] leading-relaxed text-ink-3">
            Pick the papers you want to get through, and tick them off as you
            go.
          </p>
        )}

        {adding ? (
          <AddToDay
            day={day}
            papers={papers ?? []}
            planned={forDay}
            onDone={() => setAdding(false)}
          />
        ) : (
          <Button
            variant="subtle"
            className="w-full"
            onClick={() => setAdding(true)}
            data-testid="plan-add"
          >
            <Plus size={17} />{" "}
            {day === today ? "Add to today" : `Add to ${dayLabel(day, today)}`}
          </Button>
        )}
      </div>
    </Sheet>
  );
}

function itemTitle(i: PlanItem, byId: Map<string, Paper>) {
  if (!i.paper_id) return i.title ?? "Untitled task";
  return byId.get(i.paper_id)?.title ?? "A paper no longer in your library";
}

function PlanRow({
  item,
  paper,
  seconds,
  onOpen,
}: {
  item: PlanItem;
  paper: Paper | undefined;
  seconds: number | undefined;
  onOpen: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [goal, setGoal] = useState(item.goal ?? "");
  const done = !!item.done_at;
  const title = item.paper_id
    ? (paper?.title ?? "A paper no longer in your library")
    : (item.title ?? "Untitled task");
  const details = [
    paper && paper.page_count && paper.last_read_page > 1
      ? `p. ${paper.last_read_page} of ${paper.page_count}`
      : null,
    seconds && seconds >= 60 ? `${Math.round(seconds / 60)} min read` : null,
  ].filter(Boolean);

  const saveGoal = async () => {
    setEditing(false);
    if ((item.goal ?? "") !== goal.trim()) await setPlanGoal(item.id, goal);
  };

  return (
    <li
      className={cn(
        "flex items-start gap-3 rounded-2xl border border-line bg-surface p-3 transition-opacity",
        done && "opacity-60",
      )}
      data-testid="plan-item"
    >
      <button
        aria-label={done ? "Mark as not done" : "Mark as done"}
        aria-pressed={done}
        onClick={() => setPlanDone(item.id, !done)}
        className={cn(
          "mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full border-2 transition-colors",
          done
            ? "border-accent bg-accent text-accent-ink"
            : "border-line-strong hover:border-accent",
        )}
      >
        {done && <Check size={14} strokeWidth={3} />}
      </button>
      <div className="min-w-0 flex-1">
        {paper ? (
          <Link
            href={routes.read(paper.id)}
            onClick={onOpen}
            className={cn(
              "line-clamp-2 text-[15px] font-medium leading-snug text-ink",
              done && "line-through",
            )}
          >
            {title}
          </Link>
        ) : (
          <p
            className={cn(
              "line-clamp-2 text-[15px] font-medium leading-snug text-ink",
              done && "line-through",
            )}
          >
            {title}
          </p>
        )}
        {paper && paper.authors.length > 0 && (
          <p className="mt-0.5 truncate text-[12.5px] text-ink-3">
            {formatAuthors(paper.authors)}
          </p>
        )}
        {editing ? (
          <Input
            autoFocus
            value={goal}
            placeholder="e.g. Sections 1–3, or pages 4–10"
            onChange={(e) => setGoal(e.target.value)}
            onBlur={saveGoal}
            onKeyDown={(e) =>
              e.key === "Enter" && (e.currentTarget as HTMLInputElement).blur()
            }
            className="mt-2 h-9 text-[14px]"
          />
        ) : item.goal ? (
          <button
            onClick={() => setEditing(true)}
            className="mt-1 text-left text-[13.5px] text-accent"
          >
            {item.goal}
          </button>
        ) : null}
        {details.length > 0 && (
          <p className="mt-1 text-[12px] text-ink-3">{details.join(" · ")}</p>
        )}
      </div>
      <div className="flex shrink-0 items-center">
        {paper && !done && (
          <Link
            href={routes.read(paper.id)}
            onClick={onOpen}
            aria-label="Read now"
            className="grid h-9 w-9 place-items-center rounded-full text-accent hover:bg-accent-soft"
          >
            <ArrowRight size={18} />
          </Link>
        )}
        <Menu
          trigger={(p) => (
            <button
              {...p}
              aria-label="More"
              className="grid h-9 w-9 place-items-center rounded-full text-ink-3 hover:bg-surface-2"
            >
              <MoreHorizontal size={18} />
            </button>
          )}
          items={[
            {
              label: item.goal ? "Edit goal" : "Add a goal",
              onSelect: () => setEditing(true),
            },
            {
              label: "Move to next day",
              icon: <ArrowRight size={16} />,
              onSelect: async () => {
                await movePlanItem(item.id, tomorrowOf(item.day));
                toast("Moved to the next day");
              },
            },
            "divider",
            {
              label: "Remove from plan",
              icon: <Trash2 size={16} />,
              danger: true,
              onSelect: () => removePlanItem(item.id),
            },
          ]}
        />
      </div>
    </li>
  );
}

function AddToDay({
  day,
  papers,
  planned,
  onDone,
}: {
  day: string;
  papers: Paper[];
  planned: PlanItem[];
  onDone: () => void;
}) {
  const [q, setQ] = useState("");
  const plannedIds = new Set(planned.map((i) => i.paper_id));
  const query = q.trim().toLowerCase();
  // Suggest what you're reading, then your queue, then everything else; finished papers last.
  const rank = (p: Paper) =>
    ({ reading: 0, queue: 1, completed: 2 })[p.reading_status] ?? 1;
  const matches = papers
    .filter((p) => !plannedIds.has(p.id))
    .filter(
      (p) =>
        !query ||
        p.title.toLowerCase().includes(query) ||
        p.authors.some((a) => a.toLowerCase().includes(query)),
    )
    .sort(
      (a, b) =>
        rank(a) - rank(b) ||
        (b.last_opened_at ?? b.created_at).localeCompare(
          a.last_opened_at ?? a.created_at,
        ),
    )
    .slice(0, 8);

  const add = async (input: { paperId?: string; title?: string }) => {
    try {
      const { existed } = await addToPlan({ day, ...input });
      toast(existed ? "Already in the plan" : "Added to the plan");
      setQ("");
    } catch (e) {
      toast((e as Error).message, { tone: "error" });
    }
  };

  return (
    <div
      className="rounded-2xl border border-line p-3"
      data-testid="plan-picker"
    >
      <div className="relative mb-2">
        <Search
          size={16}
          className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-ink-3"
        />
        <Input
          autoFocus
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Find a paper, or type a task"
          className="pl-9"
          onKeyDown={(e) => {
            if (e.key !== "Enter" || !q.trim()) return;
            if (
              matches[0] &&
              query &&
              matches[0].title.toLowerCase().includes(query)
            )
              void add({ paperId: matches[0].id });
            else void add({ title: q });
          }}
        />
      </div>
      <ul className="flex max-h-72 flex-col overflow-y-auto">
        {matches.map((p) => (
          <li key={p.id}>
            <button
              onClick={() => add({ paperId: p.id })}
              className="flex w-full items-center gap-3 rounded-xl px-2 py-2 text-left hover:bg-surface-2"
            >
              <Plus size={16} className="shrink-0 text-accent" />
              <span className="min-w-0 flex-1">
                <span className="line-clamp-1 text-[14px] text-ink">
                  {p.title}
                </span>
                <span className="block truncate text-[12px] text-ink-3">
                  {[
                    p.reading_status === "reading"
                      ? "Reading"
                      : p.reading_status === "completed"
                        ? "Finished"
                        : "To read",
                    formatAuthors(p.authors),
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </span>
            </button>
          </li>
        ))}
        {q.trim() && (
          <li>
            <button
              onClick={() => add({ title: q })}
              className="flex w-full items-center gap-3 rounded-xl px-2 py-2 text-left hover:bg-surface-2"
            >
              <Plus size={16} className="shrink-0 text-ink-3" />
              <span className="text-[14px] text-ink-2">
                Add “{q.trim()}” as a task
              </span>
            </button>
          </li>
        )}
        {!q.trim() && matches.length === 0 && (
          <li className="px-2 py-2 text-[13.5px] text-ink-3">
            {papers.length
              ? "Every paper is already planned for this day."
              : "Add a paper to your library first, or type a task."}
          </li>
        )}
      </ul>
      <div className="mt-2 flex justify-end">
        <Button variant="ghost" size="sm" onClick={onDone}>
          <X size={15} /> Done
        </Button>
      </div>
    </div>
  );
}
