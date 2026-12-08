/* PaperPocket service worker
 *
 *  - Installs instantly and downloads nothing up front, so it never competes
 *    with what you're tapping on a slow connection.
 *  - Pages: network-first, cached as you visit them, so the app opens offline.
 *  - Static assets (/_next/static, /pdfjs, icons, fonts): cache-first (immutable).
 *  - Once the app is idle, the page asks for a gentle "warm-up": the remaining
 *    pages are fetched one at a time so they open offline too.
 *  - Each deploy registers /sw.js?v=<build>, which makes a fresh worker with
 *    its own caches; the old caches are deleted when it takes over.
 *  - PDFs and notes are NOT cached here: they live in IndexedDB.
 *  - Share target: Android "Share → PaperPocket" posts here; shared PDF files are
 *    parked in Cache Storage and picked up by /add.
 */
const BUILD = new URL(self.location.href).searchParams.get("v") || "dev";
const VERSION = `pp-${BUILD}`;
const SHELL = `${VERSION}-shell`;
const ASSETS = `${VERSION}-assets`;
const SHARE = "pp-share";

const PAGES = ["/", "/library", "/add", "/notes", "/search", "/settings", "/paper", "/read", "/vault", "/vault/note", "/vault/graph"];

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys.filter((k) => k.startsWith("pp-") && !k.startsWith(`${VERSION}-`) && k !== SHARE).map((k) => caches.delete(k)),
      );
      await self.clients.claim();
    })(),
  );
});

let warming = false;
/** Fetch the pages you haven't visited yet (and their chunks), one request at a time. */
async function warm() {
  if (warming) return;
  warming = true;
  try {
    const shell = await caches.open(SHELL);
    const assets = await caches.open(ASSETS);
    for (const p of PAGES) {
      if (await shell.match(p)) continue;
      const res = await fetch(p, { credentials: "same-origin" });
      if (!res.ok) continue;
      const html = await res.clone().text();
      await shell.put(p, res);
      for (const m of html.matchAll(/\/_next\/static\/[^"'\s)\\]+/g)) {
        if (await assets.match(m[0])) continue;
        const r = await fetch(m[0]);
        if (r.ok) await assets.put(m[0], r);
      }
    }
  } catch {
    /* offline or slow: try again next time */
  } finally {
    warming = false;
  }
}

self.addEventListener("message", (event) => {
  if (event.data === "warm") event.waitUntil(warm());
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
  const network = fetch(request).then((res) => {
    if (res.ok && res.type === "basic") cache.put(url.pathname, res.clone());
    return res;
  });
  // Pages read their ids from the query string, so the cached shell for the
  // pathname works for any paper.
  const cached = () => cache.match(url.pathname);
  try {
    // Fresh page if the network answers within 4 s…
    return await Promise.race([network, new Promise((_, rej) => setTimeout(() => rej(new Error("slow")), 4000))]);
  } catch {
    // …otherwise the saved copy, if there is one; if not, keep waiting for the network.
    const hit = await cached();
    if (hit) return hit;
    try {
      return await network;
    } catch {
      return (
        (await cache.match("/")) ||
        new Response("<h1>Offline</h1><p>Open the app once while online to enable offline use.</p>", {
          headers: { "Content-Type": "text/html" },
          status: 503,
        })
      );
    }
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
