"use client";
/**
 * Service-worker registration and update handling.
 *
 * - Registers /sw.js?v=<build>, so every deploy installs a fresh worker.
 * - When a new version takes over, the next tap on a nav link does a full
 *   page load (instead of mixing old and new code), and coming back to the
 *   app after 30 s or more away reloads it quietly.
 * - If code for a screen fails to load (an old page asking for files a new
 *   deploy removed), reload once instead of leaving buttons dead.
 * - After the app has been idle for a while, ask the worker to fetch the
 *   remaining pages for offline use, one at a time.
 */
let updateReady = false;

export function hasPendingUpdate() {
  return updateReady;
}

const RELOAD_KEY = "pp-chunk-reload-at";
function reloadOnce() {
  const last = Number(sessionStorage.getItem(RELOAD_KEY) || 0);
  if (Date.now() - last < 30_000) return; // never loop
  sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
  location.reload();
}

const CHUNK_ERROR = /ChunkLoadError|Loading chunk|Loading CSS chunk|Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module/i;

let started = false;

export function setUpServiceWorker() {
  if (started) return;
  started = true;
  window.addEventListener("unhandledrejection", (e) => {
    const msg = String((e.reason as Error)?.message ?? e.reason ?? "");
    if (CHUNK_ERROR.test(msg) || (e.reason as Error)?.name === "ChunkLoadError") reloadOnce();
  });
  window.addEventListener("error", (e) => {
    if (CHUNK_ERROR.test(e.message ?? "")) reloadOnce();
  });

  if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
  const build = process.env.NEXT_PUBLIC_BUILD_ID || "dev";
  const hadController = !!navigator.serviceWorker.controller;

  navigator.serviceWorker
    .register(`/sw.js?v=${encodeURIComponent(build)}`, { scope: "/" })
    .then((reg) => {
      // Check for a newer deploy whenever the app comes back to the foreground.
      document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "visible") void reg.update().catch(() => {});
      });
    })
    .catch((e) => console.warn("Service worker failed", e));

  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (!hadController) return; // first install: nothing old to replace
    updateReady = true;
    // Refresh quietly when you come back to the app after a while away
    // (never while you're leaving a page, which would cancel where you were going).
    let hiddenAt = 0;
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") hiddenAt = Date.now();
      else if (hiddenAt && Date.now() - hiddenAt > 30_000) location.reload();
    });
  });

  // Offline warm-up, only when idle and not on a data-saver / very slow connection.
  const conn = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
  if (conn?.saveData || /(^|-)2g$/.test(conn?.effectiveType ?? "")) return;
  setTimeout(() => {
    const go = () => navigator.serviceWorker.controller?.postMessage("warm");
    if ("requestIdleCallback" in window) requestIdleCallback(go, { timeout: 10_000 });
    else go();
  }, 20_000);
}
