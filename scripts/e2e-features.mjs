// End-to-end: reading heatmap, reading time, citations, daily highlight, backup nudge, backup & restore.
// Usage: node scripts/e2e-features.mjs <baseUrl> <workDir>
import puppeteer from "puppeteer-core";
import { mkdirSync, readdirSync, readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";

const [base = "http://localhost:3000", work = "./e2e-features"] = process.argv.slice(2);
const shots = `${work}/shots`;
const dl = `${work}/downloads`.replace(/\//g, "\\");
mkdirSync(shots, { recursive: true });
mkdirSync(dl, { recursive: true });
const pdfPath = `${work}/test.pdf`;
execFileSync("node", [new URL("./make-test-pdf.mjs", import.meta.url).pathname.replace(/^\/([A-Z]:)/, "$1"), pdfPath]);

const chrome = process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe";
const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ["--no-first-run"] });
const page = await browser.newPage();
await page.setViewport({ width: 412, height: 860, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const cdp = await page.createCDPSession();
await cdp.send("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: dl });
const errors = [];
page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
page.on("console", (m) => m.type() === "error" && errors.push(`console: ${m.text()}`));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let n = 0;
const shot = (name) => page.screenshot({ path: `${shots}/${String(++n).padStart(2, "0")}-${name}.png`, fullPage: true });
const text = () => page.evaluate(() => document.body.innerText);
const waitText = (t, timeout = 15000) => page.waitForFunction((t) => document.body.innerText.includes(t), { timeout }, t);
const click = async (sel, t) => {
  const ok = await page.evaluate(
    (sel, t) => {
      const els = [...document.querySelectorAll(sel)].filter((e) => e.getClientRects().length);
      const el = els.reverse().find((e) => (e.textContent?.trim() ?? "").includes(t) || e.getAttribute("aria-label") === t);
      if (el) el.click();
      return !!el;
    },
    sel,
    t,
  );
  if (!ok) throw new Error(`No ${sel} "${t}"`);
  await sleep(400);
};
const results = [];
const check = (name, cond) => results.push(`${cond ? "PASS" : "FAIL"}  ${name}`);

/** Run a function against the app's IndexedDB (raw API, no app code). */
const idb = (fn, arg) =>
  page.evaluate(
    async (src, arg) => {
      const db = await new Promise((res, rej) => {
        const r = indexedDB.open("paperpocket-local");
        r.onsuccess = () => res(r.result);
        r.onerror = () => rej(r.error);
      });
      const tx = (store, mode = "readonly") => db.transaction(store, mode).objectStore(store);
      const req = (r) => new Promise((res, rej) => ((r.onsuccess = () => res(r.result)), (r.onerror = () => rej(r.error))));
      try {
        return await new Function("tx", "req", "arg", `return (${src})(tx, req, arg)`)(tx, req, arg);
      } finally {
        db.close();
      }
    },
    fn.toString(),
    arg,
  );
const localDay = (daysAgo) => {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

try {
  // 1. Add a paper by PDF upload
  await page.goto(`${base}/add`, { waitUntil: "networkidle0" });
  await click("button", "Upload PDF");
  const input = await page.$('input[type=file][accept*="pdf"]');
  await input.uploadFile(pdfPath);
  await waitText("Check the details", 30000);
  const titleBox = await page.$("textarea");
  await titleBox.focus();
  await page.keyboard.down("Control");
  await page.keyboard.press("a");
  await page.keyboard.up("Control");
  await page.keyboard.press("Backspace");
  await page.type("textarea", "Attention Is All You Need");
  await click("button", "Save to library");
  await page.waitForFunction(() => location.pathname === "/paper", { timeout: 60000 });
  const paperId = new URL(page.url()).searchParams.get("id");
  check("paper with PDF added", !!paperId);

  // 2. Read for ~35 s with some scrolling → reading time recorded for today
  await page.goto(`${base}/read?id=${paperId}`, { waitUntil: "networkidle0" });
  await page.waitForSelector(".pdf-page canvas", { timeout: 30000 });
  for (let i = 0; i < 7; i++) {
    await page.mouse.click(200, 400);
    await page.evaluate(() => {
      const s = document.querySelector(".pdf-page")?.closest(".overflow-auto");
      if (s) s.scrollTop += 40;
    });
    await sleep(5000);
  }
  await page.goto(`${base}/`, { waitUntil: "networkidle0" }); // leaving the reader flushes the last tick
  await sleep(500);
  const todayRow = await idb((tx, req, a) => req(tx("activity").get([a.day, a.id])), { day: localDay(0), id: paperId });
  check(`reading time recorded for today (${todayRow?.seconds ?? 0}s, expect 25–45)`, todayRow && todayRow.seconds >= 25 && todayRow.seconds <= 45);

  // 3. Heatmap: inject 45 min three days ago and a highlight; check shading + day detail
  await idb(
    (tx, req, a) =>
      req(tx("activity", "readwrite").put({ date: a.day, paper_id: a.id, seconds: 2700, updated_at: new Date().toISOString() })),
    { day: localDay(3), id: paperId },
  );
  const now = new Date().toISOString();
  await idb((tx, req, a) => req(tx("highlights", "readwrite").put(a)), {
    id: "hl-test-1",
    user_id: "local",
    paper_id: paperId,
    page_number: 2,
    selected_text: "Attention mechanisms let models weigh context from the whole sequence.",
    annotation: "Key idea",
    color: "yellow",
    rects: [],
    created_at: now,
    updated_at: now,
    deleted_at: null,
  });
  await page.goto(`${base}/`, { waitUntil: "networkidle0" });
  await waitText("Your reading");
  const cell = await page.$eval(`[data-day="${localDay(3)}"]`, (e) => e.dataset.level);
  check("45-minute day shaded level 3", cell === "3");
  const todayLevel = await page.$eval(`[data-day="${localDay(0)}"]`, (e) => e.dataset.level);
  check("today shaded (highlight written)", Number(todayLevel) >= 1);
  const futureCells = await page.$$eval("[data-day]", (els) => els.filter((e) => e.dataset.day > new Date().toISOString().slice(0, 10) + "~").length);
  check("no future days drawn", futureCells === 0);
  await page.click(`[data-day="${localDay(3)}"]`);
  await sleep(300);
  const detail = await page.$eval('[data-testid="day-detail"]', (e) => e.innerText);
  check("tapping a day shows minutes and the paper", detail.includes("45 min reading") && detail.includes("Attention Is All You Need"));
  check("'From your highlights' shows the passage", (await text()).includes("Attention mechanisms let models weigh context"));
  await shot("home-heatmap");

  // 4. Paper page: reading time + Cite
  await page.goto(`${base}/paper?id=${paperId}`, { waitUntil: "networkidle0" });
  await waitText("Start reading").catch(() => waitText("Continue"));
  check("paper page shows total reading time", /read for 4[56] min/.test(await text()));
  await click("button", "More");
  await click("[role=menuitem]", "Cite");
  await waitText("Cite this paper");
  const apa = await page.$eval('[data-testid="cite-apa"]', (e) => e.textContent);
  const bib = await page.$eval('[data-testid="cite-bibtex"]', (e) => e.textContent);
  check("APA citation built from real details", apa.includes("Attention Is All You Need") && apa.includes("(n.d.)"));
  check("BibTeX has a key and title", /^@misc\{anon\w*attention,/.test(bib) && bib.includes("title = {{Attention Is All You Need}}"));
  check("missing author/year flagged, not invented", (await text()).includes("left out"));
  await shot("cite");
  await page.keyboard.press("Escape");

  // 5. Backup nudge: pretend the last backup was 20 days ago
  await idb((tx, req) => req(tx("meta", "readwrite").put({ key: "last_backup_at", value: new Date(Date.now() - 20 * 864e5).toISOString() })));
  await page.goto(`${base}/`, { waitUntil: "networkidle0" });
  await waitText("since your last backup");
  check("backup reminder appears after 2 weeks", true);
  await click("button", "Later");
  await sleep(500);
  check("'Later' hides the reminder", !(await text()).includes("since your last backup"));

  // 6. Back up everything → file in Downloads
  await page.goto(`${base}/settings`, { waitUntil: "networkidle0" });
  await click("button", "Back up everything");
  let file = null;
  for (let i = 0; i < 40 && !file; i++) {
    await sleep(250);
    file = readdirSync(dl).find((f) => f.endsWith(".paperpocket"));
  }
  const bytes = file ? readFileSync(`${dl}/${file}`) : Buffer.alloc(0);
  check(`backup file saved (${file}, ${bytes.length} bytes)`, bytes.subarray(0, 20).toString() === "PAPERPOCKET-BACKUP-2");
  check("backup contains the PDF bytes", bytes.includes(Buffer.from("%PDF-1.4")));
  await waitText("Last backup");
  check("settings shows last backup time", /Last backup (just now|\d+ (s|sec))/i.test(await text()) || (await text()).includes("Last backup"));

  // 7. Wipe the device, restore, verify everything came back
  await page.evaluate(
    () =>
      new Promise((res) => {
        const r = indexedDB.deleteDatabase("paperpocket-local");
        r.onsuccess = r.onerror = r.onblocked = () => res();
      }),
  );
  await page.goto(`${base}/`, { waitUntil: "networkidle0" });
  await waitText("Add your first paper");
  check("library empty after wipe", true);
  await page.goto(`${base}/settings`, { waitUntil: "networkidle0" });
  const restore = await page.$('[data-testid="restore-input"]');
  await restore.uploadFile(`${dl}/${file}`);
  await waitText("Restored:", 30000);
  check("restore reports papers and PDFs", /Restored: 1 papers in the backup, 1 PDFs added/.test(await text()));
  await restore.uploadFile(`${dl}/${file}`);
  await waitText("already here", 30000);
  check("restoring twice changes nothing", true);
  const act = await idb((tx, req, a) => req(tx("activity").get([a.day, a.id])), { day: localDay(3), id: paperId });
  check("reading history restored (not doubled)", act?.seconds === 2700);
  await page.goto(`${base}/read?id=${paperId}`, { waitUntil: "networkidle0" });
  await page.waitForSelector(".pdf-page canvas", { timeout: 30000 });
  check("restored PDF opens in the reader", true);
  await page.goto(`${base}/notes`, { waitUntil: "networkidle0" });
  await waitText("Attention mechanisms let models weigh context");
  check("restored highlight in Notes", true);
  await shot("after-restore");
} catch (e) {
  results.push(`FAIL  exception: ${e.message}`);
  await shot("error").catch(() => {});
} finally {
  console.log(results.join("\n"));
  console.log(errors.length ? `page errors:\n${errors.join("\n")}` : "no page errors");
  await browser.close();
}
