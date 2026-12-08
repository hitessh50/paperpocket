"use client";
import { useState } from "react";
import { addDays, dayKey } from "@/lib/activity/days";
import { addToPlan } from "@/lib/data/plan";
import { dayLabel } from "@/lib/plan/days";
import { Sheet } from "@/components/ui/Sheet";
import { Button } from "@/components/ui/Button";
import { Field, Input } from "@/components/ui/Input";
import { toast } from "@/components/ui/Toast";
import { cn } from "@/components/ui/cn";

/** Plan one paper for a day, with an optional goal. */
export function SchedulePaperSheet({
  paperId,
  open,
  onClose,
}: {
  paperId: string;
  open: boolean;
  onClose: () => void;
}) {
  const today = dayKey();
  const choices = [
    today,
    dayKey(addDays(new Date(), 1)),
    dayKey(addDays(new Date(), 2)),
  ];
  const [day, setDay] = useState(today);
  const [goal, setGoal] = useState("");

  const save = async () => {
    const { existed } = await addToPlan({ day, paperId, goal });
    toast(
      existed
        ? `Already planned for ${dayLabel(day, today).toLowerCase()}`
        : `Planned for ${dayLabel(day, today).toLowerCase()}`,
    );
    setGoal("");
    onClose();
  };

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Add to reading plan"
      size="sm"
      footer={
        <Button
          variant="primary"
          className="w-full"
          onClick={save}
          data-testid="schedule-save"
        >
          Plan for {dayLabel(day, today).toLowerCase()}
        </Button>
      }
    >
      <div className="mb-4 flex flex-wrap gap-2">
        {choices.map((d) => (
          <button
            key={d}
            onClick={() => setDay(d)}
            aria-pressed={day === d}
            className={cn(
              "h-9 rounded-full px-4 text-[14px] font-medium transition-colors",
              day === d
                ? "bg-accent text-accent-ink"
                : "bg-surface-2 text-ink-2 hover:bg-surface-3",
            )}
          >
            {dayLabel(d, today)}
          </button>
        ))}
        <label
          className={cn(
            "relative flex h-9 cursor-pointer items-center rounded-full px-4 text-[14px] font-medium",
            choices.includes(day)
              ? "bg-surface-2 text-ink-2"
              : "bg-accent text-accent-ink",
          )}
        >
          {choices.includes(day) ? "Another day…" : dayLabel(day, today)}
          <input
            type="date"
            data-no-autofocus
            min={today}
            aria-label="Pick a day"
            className="absolute inset-0 cursor-pointer opacity-0"
            onChange={(e) => e.target.value && setDay(e.target.value)}
          />
        </label>
      </div>
      <Field label="Goal (optional)">
        <Input
          value={goal}
          onChange={(e) => setGoal(e.target.value)}
          placeholder="e.g. Sections 1–3, or pages 4–10"
          onKeyDown={(e) => e.key === "Enter" && void save()}
        />
      </Field>
    </Sheet>
  );
}
