"use client";
import { useMemo, useState } from "react";
import { CalendarCheck } from "lucide-react";
import { dayKey } from "@/lib/activity/days";
import { usePlanRange } from "@/lib/data/hooks";
import { PlanSheet } from "./PlanSheet";

/** Floating button that opens today's reading plan; the badge counts what's left today. */
export function PlanButton() {
  const [open, setOpen] = useState(false);
  const today = dayKey();
  const items = usePlanRange(today, today);
  const left = useMemo(
    () => (items ?? []).filter((i) => !i.done_at).length,
    [items],
  );

  return (
    <>
      <button
        onClick={() => setOpen(true)}
        aria-label={left ? `Reading plan, ${left} left today` : "Reading plan"}
        data-testid="plan-fab"
        className="fixed right-4 bottom-[calc(5.75rem+env(safe-area-inset-bottom))] z-30 grid h-14 w-14 place-items-center rounded-full border border-line bg-surface text-accent shadow-pop transition active:scale-95 md:right-8 md:bottom-8"
      >
        <CalendarCheck size={23} strokeWidth={1.9} />
        {left > 0 && (
          <span className="absolute -top-0.5 -right-0.5 grid h-5 min-w-5 place-items-center rounded-full bg-accent px-1 text-[11px] font-semibold text-accent-ink ring-2 ring-bg">
            {left}
          </span>
        )}
      </button>
      <PlanSheet open={open} onClose={() => setOpen(false)} />
    </>
  );
}
