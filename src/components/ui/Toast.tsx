"use client";
import { useSyncExternalStore } from "react";
import { cn } from "./cn";

interface ToastItem {
  id: number;
  message: string;
  tone: "default" | "error";
  action?: { label: string; onClick: () => void };
}
let items: ToastItem[] = [];
let seq = 0;
const subs = new Set<() => void>();
const emit = () => subs.forEach((s) => s());

export function toast(message: string, opts: { tone?: "default" | "error"; action?: ToastItem["action"]; ms?: number } = {}) {
  const id = ++seq;
  items = [...items, { id, message, tone: opts.tone ?? "default", action: opts.action }];
  emit();
  setTimeout(() => {
    items = items.filter((i) => i.id !== id);
    emit();
  }, opts.ms ?? 3200);
}

export function Toaster() {
  const list = useSyncExternalStore(
    (cb) => {
      subs.add(cb);
      return () => subs.delete(cb);
    },
    () => items,
    () => items,
  );
  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-[60] flex flex-col items-center gap-2 px-4 md:bottom-6"
    >
      {list.map((t) => (
        <div
          key={t.id}
          className={cn(
            "animate-fade-up pointer-events-auto flex max-w-md items-center gap-3 rounded-full px-4 py-2.5 text-sm shadow-pop",
            t.tone === "error" ? "bg-danger text-white" : "bg-ink text-bg",
          )}
        >
          <span>{t.message}</span>
          {t.action && (
            <button onClick={t.action.onClick} className="font-semibold underline-offset-2 hover:underline">
              {t.action.label}
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
