"use client";
import { addDays, dayKey, parseDay } from "../activity/days";
import { db } from "../db/local";
import { nowIso, uuid } from "../db/ids";
import type { PlanItem } from "../types";
import { alive, baseRow, putRow, softDelete } from "./write";

async function nextPosition(day: string) {
  const items = (
    await db().reading_plan.where("day").equals(day).toArray()
  ).filter(alive);
  return items.reduce((m, i) => Math.max(m, i.position), -1) + 1;
}

/** Plan a paper (or a free-text task) for a day. A paper is planned at most once per day. */
export async function addToPlan(input: {
  day: string;
  paperId?: string | null;
  title?: string | null;
  goal?: string | null;
}) {
  const paperId = input.paperId ?? null;
  const title = input.title?.trim() || null;
  if (!paperId && !title) throw new Error("Choose a paper or write a task.");
  if (paperId) {
    const same = (
      await db().reading_plan.where("day").equals(input.day).toArray()
    ).find((i) => alive(i) && i.paper_id === paperId);
    if (same) return { item: same, existed: true };
  }
  const item: PlanItem = {
    ...baseRow(),
    id: uuid(),
    paper_id: paperId,
    title: paperId ? null : title,
    day: input.day,
    goal: input.goal?.trim() || null,
    done_at: null,
    position: await nextPosition(input.day),
  };
  return { item: await putRow("reading_plan", item), existed: false };
}

async function patch(id: string, change: Partial<PlanItem>) {
  const cur = await db().reading_plan.get(id);
  if (!cur || cur.deleted_at) return;
  await putRow("reading_plan", { ...cur, ...change });
}

export async function setPlanDone(id: string, done: boolean) {
  await patch(id, { done_at: done ? nowIso() : null });
}

export async function setPlanGoal(id: string, goal: string) {
  await patch(id, { goal: goal.trim() || null });
}

export async function movePlanItem(id: string, day: string) {
  const cur = await db().reading_plan.get(id);
  if (!cur || cur.deleted_at || cur.day === day) return;
  if (cur.paper_id) {
    // Already planned there: just drop this copy.
    const dup = (
      await db().reading_plan.where("day").equals(day).toArray()
    ).find((i) => alive(i) && i.paper_id === cur.paper_id);
    if (dup) return softDelete("reading_plan", cur);
  }
  await putRow("reading_plan", {
    ...cur,
    day,
    position: await nextPosition(day),
  });
}

export async function removePlanItem(id: string) {
  const cur = await db().reading_plan.get(id);
  if (cur && !cur.deleted_at) await softDelete("reading_plan", cur);
}

export const tomorrowOf = (day: string) => dayKey(addDays(parseDay(day), 1));
