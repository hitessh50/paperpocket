// PWA checks against a production build: service worker, offline reading,
// offline note-taking and the Android share target (file hand-off).
// Usage: node scripts/e2e-offline.mjs <baseUrl> <samplePdfPath> <screenshotDir>
import puppeteer from "puppeteer-core";
import { mkdirSync, readFileSync } from "node:fs";

const [base = "http://localhost:3000", samplePdf, shots = "./e2e-shots"] = process.argv.slice(2);
mkdirSync(shots, { recursive: true });
const chrome = process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe";
const browser = await puppeteer.launch({ executablePath: chrome, headless: true });
const page = await browser.newPage();
await page.setViewport({ width: 412, height: 860, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
await page.emulateMediaFeatures([{ name: "prefers-color-scheme", value: "light" }]);
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const check = (n, c) => results.push(`${c ? "PASS" : "FAIL"}  ${n}`);
const clickText = (sel, t) =>
  page.evaluate((s, t) => [...document.querySelectorAll(s)].find((e) => e.textContent.includes(t))?.click(), sel, t);

try {
  await page.goto(base, { waitUntil: "networkidle0" });
  const manifest = await (await fetch(`${base}/manifest.webmanifest`)).json();
  check("manifest has icons + share_target", manifest.icons.length >= 3 && manifest.share_target?.action === "/share-target");
  await page.evaluate(() => navigator.serviceWorker.ready);
  await sleep(1500);
  const swActive = await page.evaluate(async () => !!(await navigator.serviceWorker.getRegistration())?.active);
  check("service worker active", swActive);
  await page.reload({ waitUntil: "networkidle0" }); // now controlled by the SW
  await page.screenshot({ path: `${shots}/pwa-01-home-light.png` });

  // Add a paper while online (via share target with a URL, like sharing from X).
  await page.goto(`${base}/add?share_text=${encodeURIComponent("Worth reading 👉 https://arxiv.org/abs/1706.03762 #ml")}`, { waitUntil: "networkidle0" });
  await page.waitForFunction(() => document.body.innerText.includes("Check the details"), { timeout: 45000 });
  check("shared text with URL resolves to paper", (await page.$eval("textarea", (e) => e.value)) === "Attention Is All You Need");
  await clickText("button", "Save to library");
  await page.waitForFunction(() => location.pathname === "/paper", { timeout: 90000 });
  const id = await page.evaluate(() => new URLSearchParams(location.search).get("id"));
  await page.goto(`${base}/read?id=${id}`, { waitUntil: "networkidle0" });
  await page.waitForSelector(".pdf-page canvas", { timeout: 30000 });
  await sleep(2500); // let text extraction finish

  // The worker fetches unvisited pages once the app has been idle ~20 s.
  const warmed = await page
    .waitForFunction(
      async () => {
        for (const k of await caches.keys()) if (k.endsWith("-shell") && (await (await caches.open(k)).match("/library"))) return true;
        return false;
      },
      { timeout: 90000, polling: 1000 },
    )
    .then(() => true, () => false);
  check("idle warm-up cached pages not yet visited", warmed);

  // ---- go offline ----
  await page.setOfflineMode(true);
  await page.goto(base, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => /continue reading/i.test(document.body.innerText), { timeout: 15000 });
  check("app shell opens offline", true);
  await page.goto(`${base}/read?id=${id}&page=2`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector(".pdf-page canvas", { timeout: 20000 });
  await sleep(1000);
  check("downloaded PDF renders offline", (await page.$eval('button[aria-label="Go to page"]', (b) => b.textContent)).startsWith("2 /"));
  await page.screenshot({ path: `${shots}/pwa-02-reader-offline.png` });
  await page.$eval('button[aria-label="Quick thought"]', (b) => b.click());
  await page.waitForSelector("[role=dialog] textarea");
  await page.type("[role=dialog] textarea", "Written on the train, offline");
  await clickText("[role=dialog] button", "Save");
  await sleep(500);
  await page.goto(`${base}/notes`, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => document.body.innerText.includes("Written on the train"), { timeout: 15000 });
  check("note created offline is in the notes library", true);
  await page.goto(`${base}/library`, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => document.body.innerText.includes("Attention Is All You Need"), { timeout: 15000 });
  check("library opens offline (never visited online)", true);
  await page.goto(`${base}/add`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector("input");
  await page.type("input", "10.1038/nature14539");
  await clickText("button", "Find paper");
  await page.waitForFunction(() => document.body.innerText.includes("You're offline"), { timeout: 10000 });
  check("add-by-link explains it needs a connection", true);
  await page.setOfflineMode(false);

  // ---- Android share target with a PDF file (POST handled by the service worker) ----
  if (samplePdf) {
    const bytes = readFileSync(samplePdf).toString("base64");
    await page.goto(base, { waitUntil: "networkidle0" });
    await page.evaluate(async (b64) => {
      const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      const form = document.createElement("form");
      form.method = "POST";
      form.action = "/share-target";
      form.enctype = "multipart/form-data";
      const input = document.createElement("input");
      input.type = "file";
      input.name = "pdf";
      const dt = new DataTransfer();
      dt.items.add(new File([bin], "shared-paper.pdf", { type: "application/pdf" }));
      input.files = dt.files;
      form.append(input);
      document.body.append(form);
      form.submit();
    }, bytes);
    await page.waitForFunction(() => document.body.innerText.includes("Check the details"), { timeout: 60000 });
    const t = await page.evaluate(() => document.body.innerText);
    check("shared PDF file arrives in Add flow", t.includes("PDF · 15 pages"));
    await page.screenshot({ path: `${shots}/pwa-03-share-file.png` });
  }
} catch (e) {
  results.push(`FAIL  exception: ${e.message}`);
  await page.screenshot({ path: `${shots}/pwa-failure.png` }).catch(() => {});
} finally {
  console.log(results.join("\n"));
  console.log(`\nPage errors (${errors.length}):\n${errors.slice(0, 10).join("\n")}`);
  await browser.close();
}
