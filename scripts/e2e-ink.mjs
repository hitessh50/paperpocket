// End-to-end test of notebook mode: write on the paper and in the margin, erase, lasso-move,
// undo/redo, and check the ink is saved and stays attached to the page across zoom and reload.
// Usage: node scripts/e2e-ink.mjs <baseUrl> <screenshotDir> <testPdf>
import puppeteer from "puppeteer-core";
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";

const [base = "http://localhost:3000", shots = "./e2e-shots", pdf = "./test.pdf"] = process.argv.slice(2);
const chrome = process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe";
mkdirSync(shots, { recursive: true });
const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ["--no-first-run"] });
const page = await browser.newPage();
await page.setViewport({ width: 1400, height: 900, deviceScaleFactor: 1 });
await page.emulateMediaFeatures([{ name: "prefers-color-scheme", value: "light" }]);
const errors = [];
page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
page.on("console", (m) => m.type() === "error" && errors.push(`console: ${m.text()}`));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let n = 0;
const shot = (name) => page.screenshot({ path: `${shots}/i${String(++n).padStart(2, "0")}-${name}.png` });
const waitText = (t, timeout = 15000) => page.waitForFunction((t) => document.body.innerText.includes(t), { timeout }, t);
const click = async (sel, t) => {
  const ok = await page.evaluate(
    (sel, t) => {
      const els = [...document.querySelectorAll(sel)].filter((e) => e.getClientRects().length);
      const el = els.reverse().find((e) => e.getAttribute("aria-label")?.startsWith(t) || (e.textContent?.trim() ?? "") === t);
      if (el) el.click();
      return !!el;
    },
    sel,
    t,
  );
  if (!ok) throw new Error(`No ${sel} "${t}"`);
  await sleep(300);
};
const results = [];
const check = (name, cond, extra = "") => results.push(`${cond ? "PASS" : "FAIL"}  ${name}${cond ? "" : `  ${extra}`}`);

/** Ink rows for the paper, straight from IndexedDB. */
const inkRows = (id) =>
  page.evaluate(async (id) => {
    const dbs = await indexedDB.databases();
    const name = dbs.map((d) => d.name).find((x) => x?.startsWith("paperpocket"));
    const db = await new Promise((res, rej) => {
      const r = indexedDB.open(name);
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
    const rows = await new Promise((res) => {
      const r = db.transaction("ink_pages").objectStore("ink_pages").getAll();
      r.onsuccess = () => res(r.result);
    });
    db.close();
    return rows.filter((x) => x.paper_id === id && !x.deleted_at);
  }, id);
const strokeCount = async (id) => (await inkRows(id)).reduce((a, r) => a + r.strokes.length, 0);

const pageBox = () => page.$eval('.pdf-page[data-page="1"]', (e) => {
  const r = e.getBoundingClientRect();
  return { x: r.left, y: r.top, w: r.width, h: r.height };
});
async function stroke(points) {
  await page.mouse.move(points[0][0], points[0][1]);
  await page.mouse.down();
  for (const [x, y] of points.slice(1)) await page.mouse.move(x, y, { steps: 8 });
  await page.mouse.up();
  await sleep(250);
}
/** Count of non-transparent pixels of the ink canvas in a viewport box. */
const inkPixels = (x, y, w, h) =>
  page.evaluate(
    ({ x, y, w, h }) => {
      const c = document.querySelector("canvas[data-ink]");
      const r = c.getBoundingClientRect();
      const k = c.width / r.width;
      const d = c.getContext("2d").getImageData((x - r.left) * k, (y - r.top) * k, w * k, h * k).data;
      let n = 0;
      for (let i = 3; i < d.length; i += 4) if (d[i] > 40) n++;
      return n;
    },
    { x, y, w, h },
  );

try {
  await page.goto(`${base}/add`, { waitUntil: "networkidle0" });
  await click("button", "Upload PDF");
  await (await page.$("input[type=file]")).uploadFile(resolve(pdf));
  await waitText("Check the details", 30000);
  await click("button", "Save to library");
  await page.waitForFunction(() => location.pathname === "/paper", { timeout: 60000 });
  const id = await page.evaluate(() => new URLSearchParams(location.search).get("id"));
  await page.goto(`${base}/read?id=${id}`, { waitUntil: "networkidle0" });
  await page.waitForSelector(".pdf-page canvas", { timeout: 30000 });
  await sleep(700);

  // 1. Button opens notebook mode: lined sheet + pen tray
  check("notebook button while reading", !!(await page.$("[aria-label='Open notebook']")));
  await click("button", "Open notebook");
  await page.waitForSelector("[role=toolbar][aria-label=Pens]");
  check("lined notebook sheet", !!(await page.$(".nb-sheet")));
  const pb = await pageBox();
  check("page sits left with writing space to its right", pb.x < 120 && pb.x + pb.w < 1400 - 300, JSON.stringify(pb));
  await shot("notebook-open");

  // 2. Write on the paper and in the margin
  await stroke([[pb.x + 100, pb.y + 300], [pb.x + 200, pb.y + 280], [pb.x + 300, pb.y + 330], [pb.x + 400, pb.y + 300]]);
  const marginX = pb.x + pb.w + 80;
  await stroke([[marginX, pb.y + 120], [marginX + 150, pb.y + 140], [marginX + 60, pb.y + 220]]);
  await click("button", "Highlighter");
  await stroke([[pb.x + 60, pb.y + 90], [pb.x + 500, pb.y + 90]]);
  await click("button", "Pen");
  await sleep(1000);
  check("3 strokes saved", (await strokeCount(id)) === 3, String(await strokeCount(id)));
  const rows = await inkRows(id);
  const margin = rows[0]?.strokes.find((s) => s.pts[0] > 612);
  check("margin ink stored beside the page (x beyond page width)", !!margin);
  check("highlighter stored", rows[0]?.strokes.some((s) => s.tool === "highlighter"));
  check("ink drawn in margin", (await inkPixels(marginX - 10, pb.y + 110, 180, 130)) > 50);
  await shot("written");

  // 3. Undo / redo
  await click("button", "Undo");
  await sleep(700);
  check("undo removes last stroke", (await strokeCount(id)) === 2);
  await click("button", "Redo");
  await sleep(700);
  check("redo restores it", (await strokeCount(id)) === 3);

  // 4. Eraser
  await click("button", "Eraser");
  await stroke([[marginX + 75, pb.y + 100], [marginX + 75, pb.y + 160]]);
  await sleep(700);
  check("eraser removes the margin stroke", (await strokeCount(id)) === 2);

  // 5. Lasso + move + delete
  await click("button", "Lasso");
  await stroke([[pb.x + 80, pb.y + 250], [pb.x + 430, pb.y + 250], [pb.x + 430, pb.y + 360], [pb.x + 80, pb.y + 360], [pb.x + 80, pb.y + 252]]);
  check("lasso selects ink", !!(await page.$("[aria-label='Delete selected ink']")));
  const penY = async () => (await inkRows(id))[0].strokes.find((s) => s.tool === "pen").pts[1];
  const before = await penY();
  await stroke([[pb.x + 250, pb.y + 300], [pb.x + 250, pb.y + 400]]);
  await sleep(700);
  const moved = (await penY()) - before;
  check("drag moves lassoed ink", moved > 20, String(moved));
  await shot("lasso");

  // 6. Select mode lets the paper scroll/select again
  await click("button", "Select and read");
  check("select mode passes input through", (await page.$eval("canvas[data-ink]", (c) => c.style.pointerEvents)) === "none");

  // 7. Survives zoom (ink stays on the page) and reload
  await click("button", "Close notebook");
  check("close leaves notebook mode", !(await page.$(".nb-sheet")));
  check("ink still visible when reading", (await inkPixels(0, 0, 1400, 900)) > 50);
  await page.reload({ waitUntil: "networkidle0" });
  await page.waitForSelector(".pdf-page canvas", { timeout: 30000 });
  await sleep(800);
  check("ink persisted after reload", (await strokeCount(id)) === 2 && (await inkPixels(0, 0, 1400, 900)) > 50);

  // 8. Phone layout
  await page.setViewport({ width: 412, height: 860, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await sleep(600);
  await click("button", "Open notebook");
  await sleep(600);
  const mb = await pageBox();
  check("phone: page fits screen, margin reachable by swipe", mb.w <= 412 && (await page.$eval(".nb-sheet", (e) => e.scrollWidth)) > 412);
  await shot("phone");
} catch (e) {
  results.push(`ERROR ${e.message}`);
  await shot("error").catch(() => {});
}

console.log(results.join("\n"));
console.log(errors.length ? `\nBrowser errors:\n${errors.join("\n")}` : "\nNo browser errors");
await browser.close();
process.exit(results.some((r) => !r.startsWith("PASS")) ? 1 : 0);
