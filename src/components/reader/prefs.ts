"use client";
import { useCallback, useState } from "react";

export type ReaderTheme = "light" | "sepia" | "dark";
export interface ReaderPrefs {
  theme: ReaderTheme;
  mode: "pdf" | "text";
  zoom: number;
  textSize: number;
}

const KEY = "pp:reader";

function load(): ReaderPrefs {
  const dark = typeof document !== "undefined" && document.documentElement.classList.contains("dark");
  const defaults: ReaderPrefs = { theme: dark ? "dark" : "light", mode: "pdf", zoom: 1, textSize: 19 };
  try {
    return { ...defaults, ...JSON.parse(localStorage.getItem(KEY) || "{}") };
  } catch {
    return defaults;
  }
}

export function useReaderPrefs() {
  const [prefs, setPrefs] = useState<ReaderPrefs>(load);
  const update = useCallback((patch: Partial<ReaderPrefs>) => {
    setPrefs((p) => {
      const next = { ...p, ...patch };
      localStorage.setItem(KEY, JSON.stringify(next));
      return next;
    });
  }, []);
  return [prefs, update] as const;
}
