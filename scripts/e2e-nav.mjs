// Navigation on a slow connection: taps respond instantly and always arrive.
// Usage: node scripts/e2e-nav.mjs <baseUrl>
import puppeteer from "puppeteer-core";
const [base = "http://localhost:3000"] = process.argv.slice(2);
const chrome = process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe";
const browser = await puppeteer.launch({ executablePath: chrome, headless: true });
const page = await browser.newPage();
await page.setViewport({ width: 412, height: 860, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const check = (n, c) => results.push(`${c ? "PASS" : "FAIL"}  ${n}`);
const navBox = (label) =>
  page.evaluate((l) => {
    const a = [...document.querySelectorAll('nav[aria-label="Main"] a')].find((e) => e.textContent.trim() === l);
    const r = a.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  }, label);
try {
  // First visit: the service worker must not download the whole app up front.
  const swFetches = [];
  page.on("request", (r) => r.isNavigationRequest() || swFetches.push(r.url()));
  await page.goto(base, { waitUntil: "networkidle0" });
  await sleep(3000);
  check(`first load stays light (${swFetches.filter((u) => u.includes("pdf.worker")).length} PDF-engine downloads)`, !swFetches.some((u) => u.includes("pdf.worker")));
  const controlled = await page.waitForFunction(() => !!navigator.serviceWorker.controller, { timeout: 10000 }).then(() => true, () => false);
  check("service worker takes control right away", controlled);
  const scripts = await page.evaluate(async () => (await navigator.serviceWorker.getRegistration())?.active?.scriptURL?.replace(location.origin, ""));
  check(`worker is versioned per build (${scripts})`, /\/sw\.js\?v=\w+/.test(scripts ?? ""));

  // Slow network: every request takes 2.5 s
  const cdp = await page.createCDPSession();
  await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 2500, downloadThroughput: 200000, uploadThroughput: 50000 });
  for (const [label, path] of [["Notes", "/vault"], ["Graph", "/vault/graph"]]) {
    const b = await navBox(label);
    await page.touchscreen.tap(b.x, b.y);
    await sleep(250);
    const instant = await page.evaluate((l) => {
      const a = [...document.querySelectorAll('nav[aria-label="Main"] a')].find((e) => e.textContent.trim() === l);
      return { lit: a.getAttribute("aria-current") === "page", bar: !!document.querySelector(".nav-progress") };
    }, label);
    check(`${label}: tab lights up and loading bar shows within 250 ms`, instant.lit && (instant.bar || new URL(page.url()).pathname === path));
    const arrived = await page.waitForFunction((p) => location.pathname === p && document.querySelector("h1"), { timeout: 20000 }, path).then(() => true, () => false);
    check(`${label}: screen arrives on a slow connection`, arrived);
    check(`${label}: loading bar gone after arrival`, !(await page.$(".nav-progress")));
  }
  await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });

  // Stuck client navigation (screen data never arrives) → falls back to a full page load within ~6 s
  await page.setRequestInterception(true);
  page.on("request", (r) => {
    if (r.isInterceptResolutionHandled()) return;
    if (r.url().includes("_rsc") || r.headers()["rsc"] === "1") return; // hang forever
    r.continue();
  });
  await page.goto(`${base}/`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector('nav[aria-label="Main"] a');
  await sleep(1500);
  const b = await navBox("Notes");
  const t0 = Date.now();
  await page.touchscreen.tap(b.x, b.y);
  const recovered = await page.waitForFunction(() => location.pathname === "/vault" && document.querySelector("h1")?.textContent === "Notes", { timeout: 15000 }).then(() => true, () => false);
  check(`stuck navigation recovers by itself (${Date.now() - t0} ms)`, recovered);
} catch (e) {
  results.push(`FAIL  exception: ${e.message}`);
} finally {
  console.log(results.join("\n"));
  console.log(errors.length ? `page errors:\n${errors.join("\n")}` : "no page errors");
  await browser.close();
}
