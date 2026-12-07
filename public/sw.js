/* PaperPocket service worker
 *
 *  - App shell: every page route is cached (network-first) so the app opens offline.
 *  - Static assets (/_next/static, /pdfjs, icons, fonts): cache-first (they are immutable).
 *  - PDFs and notes are NOT cached here: they live in IndexedDB (see src/lib/db/local.ts).
 *  - Share target: Android "Share → PaperPocket" posts here; shared PDF files are
 *    parked in Cache Storage and picked up by /add.
 */
const VERSION = "pp-v1";
const SHELL = `${VERSION}-shell`;
const ASSETS = `${VERSION}-assets`;
const SHARE = "pp-share";

const PAGES = ["/", "/library", "/add", "/notes", "/search", "/settings", "/paper", "/read"];
const STATIC = [
  "/manifest.webmanifest",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/favicon-48.png",
  "/pdfjs/pdf.worker.min.mjs",
];

async function precache() {
  const shell = await caches.open(SHELL);
  const assets = await caches.open(ASSETS);
  await Promise.all(STATIC.map((u) => assets.add(u).catch(() => {})));
  // Cache each page plus the JS/CSS chunks it references, so pages never
  // visited online still open offline.
  const chunkUrls = new Set();
  await Promise.all(
    PAGES.map(async (p) => {
      try {
        const res = await fetch(p, { credentials: "same-origin" });
        if (!res.ok) return;
        const html = await res.clone().text();
        await shell.put(p, res);
        for (const m of html.matchAll(/\/_next\/static\/[^"'\s)\\]+/g)) chunkUrls.add(m[0]);
      } catch {
        /* offline during install: runtime caching fills in later */
      }
    }),
  );
  await Promise.all([...chunkUrls].map((u) => assets.add(u).catch(() => {})));
}

self.addEventListener("install", (event) => {
  event.waitUntil(precache().then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys.filter((k) => k.startsWith("pp-") && !k.startsWith(VERSION) && k !== SHARE).map((k) => caches.delete(k)),
      );
      await self.clients.claim();
    })(),
  );
});

function isStaticAsset(url) {
  return (
    url.pathname.startsWith("/_next/static/") ||
    url.pathname.startsWith("/pdfjs/") ||
    url.pathname.startsWith("/icons/") ||
    url.pathname.startsWith("/__nextjs_font/") ||
    /\.(woff2?|png|svg|ico)$/.test(url.pathname)
  );
}

async function cacheFirst(request) {
  const cache = await caches.open(ASSETS);
  const hit = await cache.match(request);
  if (hit) return hit;
  const res = await fetch(request);
  if (res.ok) cache.put(request, res.clone());
  return res;
}

async function networkFirstPage(request, url) {
  const cache = await caches.open(SHELL);
  try {
    const res = await Promise.race([
      fetch(request),
      new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), 4000)),
    ]);
    if (res.ok && res.type === "basic") cache.put(url.pathname, res.clone());
    return res;
  } catch {
    // Pages read their ids from the query string, so the cached shell for
    // the pathname works for any paper.
    return (
      (await cache.match(url.pathname)) ||
      (await cache.match("/")) ||
      new Response("<h1>Offline</h1><p>Open the app once while online to enable offline use.</p>", {
        headers: { "Content-Type": "text/html" },
        status: 503,
      })
    );
  }
}

async function handleShare(request) {
  try {
    const form = await request.formData();
    const cache = await caches.open(SHARE);
    await cache.delete("/__share/file");
    const file = form.get("pdf");
    if (file && typeof file !== "string" && file.size > 0) {
      await cache.put(
        "/__share/file",
        new Response(file, {
          headers: { "Content-Type": file.type || "application/pdf", "X-File-Name": encodeURIComponent(file.name || "shared.pdf") },
        }),
      );
    }
    const meta = {};
    for (const k of ["url", "text", "title"]) {
      const v = form.get(k);
      if (typeof v === "string" && v.trim()) meta[k] = v.trim();
    }
    await cache.put("/__share/meta", new Response(JSON.stringify(meta), { headers: { "Content-Type": "application/json" } }));
    return Response.redirect("/add?share=1", 303);
  } catch {
    return Response.redirect("/add?share_error=file", 303);
  }
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return; // Supabase, publishers: straight to network

  if (request.method === "POST" && url.pathname === "/share-target") {
    event.respondWith(handleShare(request));
    return;
  }
  if (request.method !== "GET") return;
  if (url.pathname.startsWith("/api/")) return;

  if (isStaticAsset(url)) {
    event.respondWith(cacheFirst(request));
    return;
  }
  // React Server Component payloads for client-side navigation: network only.
  // When offline the fetch fails and Next.js falls back to a full page load,
  // which is answered from the shell cache below.
  if (request.headers.get("RSC") === "1" || url.searchParams.has("_rsc")) return;

  if (request.mode === "navigate") {
    event.respondWith(networkFirstPage(request, url));
  }
});
