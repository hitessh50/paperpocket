"use client";
import { db } from "../db/local";
import { nowIso } from "../db/ids";
import { dayKey } from "./days";

/** Add active reading seconds to today's row for a paper. */
export async function addReadingTime(paperId: string, seconds: number, when = new Date()) {
  if (!(seconds > 0)) return;
  const d = db();
  const date = dayKey(when);
  await d.transaction("rw", d.activity, async () => {
    const row = await d.activity.get([date, paperId]);
    await d.activity.put({ date, paper_id: paperId, seconds: (row?.seconds ?? 0) + seconds, updated_at: nowIso() });
  });
}

const TICK_MS = 15_000;
/** Without a touch, scroll or key for this long, you've probably put the phone down. */
const IDLE_MS = 2 * 60_000;

/**
 * Count time only while the reader is on screen and you've interacted recently.
 * Returns a stop function. Time is written every 15 s, so closing the app loses at most that.
 */
export function startReadingTimer(paperId: string): () => void {
  let lastActive = Date.now();
  let lastTick = Date.now();
  const poke = () => {
    lastActive = Date.now();
  };
  const tick = () => {
    const now = Date.now();
    const elapsed = Math.min(now - lastTick, TICK_MS * 2);
    lastTick = now;
    if (document.visibilityState === "visible" && now - lastActive < IDLE_MS) {
      void addReadingTime(paperId, Math.round(elapsed / 1000));
    }
  };
  const onVis = () => {
    if (document.visibilityState === "visible") {
      lastTick = Date.now(); // don't count the time the app spent in the background
      poke();
    } else tick();
  };
  const opts = { capture: true, passive: true } as const;
  const evs = ["pointerdown", "keydown", "wheel", "scroll", "touchstart"] as const;
  evs.forEach((e) => document.addEventListener(e, poke, opts));
  document.addEventListener("visibilitychange", onVis);
  const timer = setInterval(tick, TICK_MS);
  return () => {
    clearInterval(timer);
    tick();
    evs.forEach((e) => document.removeEventListener(e, poke, opts));
    document.removeEventListener("visibilitychange", onVis);
  };
}
