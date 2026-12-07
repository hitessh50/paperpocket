// End-to-end smoke test of the main workflows in a phone-sized headless Chrome.
// Usage: node scripts/e2e.mjs <baseUrl> <samplePdfPath> <screenshotDir>
// Requires a local Chrome/Chromium (set CHROME_PATH to override the location).
import puppeteer from "puppeteer-core";
import { mkdirSync } from "node:fs";

const [base = "http://localhost:3000", samplePdf, shots = "./e2e-shots"] = process.argv.slice(2);
const chrome =
  process.env.CHROME_PATH ||
  (process.platform === "win32"
    ? "C:/Program Files/Google/Chrome/Application/chrome.exe"
    : process.platform === "darwin"
      ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
      : "/usr/bin/google-chrome");
mkdirSync(shots, { recursive: true });

const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ["--no-first-run"] });
const page = await browser.newPage();
await page.setViewport({ width: 412, height: 860, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const errors = [];
page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
page.on("console", (m) => m.type() === "error" && errors.push(`console: ${m.text()}`));

let step = 0;
const shot = async (name) => page.screenshot({ path: `${shots}/${String(++step).padStart(2, "0")}-${name}.png` });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const clickText = async (selector, text) => {
  const ok = await page.evaluate(
    (sel, t) => {
      const el = [...document.querySelectorAll(sel)].find((e) => e.textContent?.trim().includes(t));
      if (el) el.click();
      return !!el;
    },
    selector,
    text,
  );
  if (!ok) throw new Error(`No ${selector} with text "${text}"`);
};
const results = [];
const check = (name, cond) => {
  results.push(`${cond ? "PASS" : "FAIL"}  ${name}`);
  if (!cond) console.log(`FAIL: ${name}`);
};

try {
  // 1. Home (empty)
  await page.goto(base, { waitUntil: "networkidle0" });
  await page.waitForSelector("h1");
  check("home renders greeting", /Good (morning|afternoon|evening|night)/.test(await page.$eval("h1", (e) => e.textContent)));
  await shot("home-empty");

  // 2. Add by arXiv link
  await page.goto(`${base}/add`, { waitUntil: "networkidle0" });
  await page.type("input", "https://arxiv.org/abs/1706.03762");
  await clickText("button", "Find paper");
  await page.waitForFunction(() => document.body.innerText.includes("Check the details"), { timeout: 45000 });
  const title = await page.$eval("textarea", (e) => e.value);
  check("arXiv metadata retrieved", title === "Attention Is All You Need");
  await shot("add-review");
  await clickText("button", "Save to library");
  await page.waitForFunction(() => location.pathname === "/paper", { timeout: 90000 });
  await page.waitForFunction(() => document.body.innerText.includes("Start reading"), { timeout: 30000 });
  check("paper saved with PDF", true);
  await shot("paper-detail");

  // 3. Reader
  await clickText("a", "Start reading");
  await page.waitForSelector(".pdf-page canvas", { timeout: 30000 });
  await page.waitForFunction(() => document.querySelectorAll(".textLayer span").length > 20, { timeout: 30000 });
  const canvasW = await page.$eval(".pdf-page canvas", (c) => c.width);
  check("PDF page rendered", canvasW > 300);
  await shot("reader-page1");

  // 4. Highlight a passage by selecting text in the text layer
  await page.evaluate(() => {
    const spans = [...document.querySelectorAll('.pdf-page[data-page="1"] .textLayer span')].filter((s) => s.textContent.trim().length > 3);
    const range = document.createRange();
    range.setStart(spans[2].firstChild, 0);
    range.setEnd(spans[4].firstChild, spans[4].firstChild.length);
    const sel = getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
  });
  await page.waitForSelector('button[aria-label="Highlight yellow"]', { timeout: 5000 });
  await shot("selection-bar");
  await page.$eval('button[aria-label="Highlight green"]', (b) => b.click());
  await page.waitForSelector(".hl-rect.hl-green", { timeout: 5000 });
  check("highlight drawn on page", (await page.$$(".hl-rect.hl-green")).length > 0);

  // 5. Scroll to page 3 and check progress persists across reload
  await page.evaluate(() => {
    const p3 = document.querySelector('.pdf-page[data-page="3"]');
    p3.parentElement.parentElement.parentElement.scrollTop = p3.parentElement.offsetTop + 200;
  });
  await sleep(1800);
  const indicator = await page.$eval('button[aria-label="Go to page"]', (b) => b.textContent);
  check(`page indicator follows scroll (${indicator})`, indicator.startsWith("3 /"));
  await page.reload({ waitUntil: "networkidle0" });
  await page.waitForSelector(".pdf-page canvas", { timeout: 30000 });
  await sleep(1200);
  const restored = await page.$eval('button[aria-label="Go to page"]', (b) => b.textContent);
  check(`reading position restored after reload (${restored})`, restored.startsWith("3 /"));

  // 6. Quick note while reading
  await page.$eval('button[aria-label="Quick thought"]', (b) => b.click());
  await page.waitForSelector("[role=dialog] textarea");
  await page.type("[role=dialog] textarea", "Multi-head attention is the key trick here #transformers");
  await clickText("[role=dialog] button", "Save");
  await sleep(500);
  await shot("reader-after-note");

  // 7. Bookmark
  await page.$eval('button[aria-label="Bookmark this page"]', (b) => b.click());
  await sleep(400);
  check("bookmark toggled", !!(await page.$('button[aria-label="Remove bookmark"]')));

  // 8. Search inside the paper (needs extracted text)
  await page.$eval('button[aria-label="Search in paper"]', (b) => b.click());
  await page.waitForSelector("[role=dialog] input");
  await page.type("[role=dialog] input", "scaled dot-product");
  await page.waitForFunction(() => /\d+ matches/.test(document.querySelector("[role=dialog]")?.innerText ?? ""), { timeout: 30000 });
  await shot("reader-search");
  await page.evaluate(() => document.querySelector("[role=dialog] ul button")?.click());
  await sleep(1500);
  check("search hit marked on page", (await page.$$(".hl-search")).length > 0);
  await shot("reader-search-hit");

  // 9. Reflowed text mode
  await page.$eval('button[aria-label="Switch to text mode"]', (b) => b.click());
  await page.waitForSelector("article.reflow p", { timeout: 30000 });
  await sleep(600);
  check("reflow mode shows text", (await page.$$("article.reflow p")).length > 10);
  check("highlight shown in reflow mode", (await page.$$("article.reflow mark[data-hl]")).length > 0);
  await shot("reader-reflow");
  await page.$eval('button[aria-label="Switch to PDF mode"]', (b) => b.click());

  // 10. Notebook (free writing) from the reader panel
  await page.$eval('button[aria-label="Notes and contents"]', (b) => b.click());
  await page.waitForSelector(".prose-note", { timeout: 10000 });
  await page.click(".prose-note");
  await page.keyboard.type("## My take\nThe paper replaces recurrence with attention.\n- parallelisable\n- simpler");
  await page.waitForFunction(() => document.body.innerText.includes("Saved"), { timeout: 5000 });
  await shot("reader-notebook");
  await page.keyboard.press("Escape");

  // 11. Notes library
  await page.goto(`${base}/notes`, { waitUntil: "networkidle0" });
  await page.waitForFunction(() => document.body.innerText.includes("Multi-head attention"), { timeout: 10000 });
  const notesText = await page.evaluate(() => document.body.innerText);
  check("notes library lists quick note", notesText.includes("Multi-head attention"));
  check("notes library lists notebook", notesText.includes("replaces recurrence"));
  check("notes library lists highlight", notesText.includes("Page 1 →"));
  await shot("notes");

  // 12. Global search over full text + notes
  await page.goto(`${base}/search`, { waitUntil: "networkidle0" });
  await page.type("input", "recurrence");
  await page.waitForFunction(() => document.body.innerText.includes("In the text"), { timeout: 10000 });
  const s = await page.evaluate(() => document.body.innerText);
  check("global search finds paper text", s.includes("In the text"));
  check("global search finds notes", s.includes("Your notes"));
  await shot("search");

  // 13. Duplicate detection via PDF upload of the same paper
  if (samplePdf) {
    await page.goto(`${base}/add`, { waitUntil: "networkidle0" });
    await clickText("button", "Upload PDF");
    const input = await page.waitForSelector('input[type="file"]');
    await input.uploadFile(samplePdf);
    await page.waitForFunction(() => document.body.innerText.includes("Check the details"), { timeout: 60000 });
    const dup = await page
      .waitForFunction(() => document.body.innerText.includes("already in your library"), { timeout: 5000 })
      .then(() => true, () => false);
    check("upload: duplicate warning shown", dup);
    await shot("upload-duplicate");
  }

  // 14. Home with content, then dark mode
  await page.goto(base, { waitUntil: "networkidle0" });
  await page.waitForFunction(() => /continue reading/i.test(document.body.innerText), { timeout: 10000 });
  check("home shows continue reading", true);
  await shot("home");
  await page.evaluate(() => localStorage.setItem("pp:theme", "dark"));
  await page.reload({ waitUntil: "networkidle0" });
  await sleep(500);
  await shot("home-dark");
  await page.goto(`${base}/library`, { waitUntil: "networkidle0" });
  await sleep(500);
  await shot("library-dark");
} catch (e) {
  results.push(`FAIL  exception: ${e.message}`);
  await shot("failure").catch(() => {});
} finally {
  console.log(results.join("\n"));
  const relevant = errors.filter((e) => !/favicon|Download the React DevTools/.test(e));
  console.log(`\nBrowser errors (${relevant.length}):\n${relevant.slice(0, 15).join("\n")}`);
  await browser.close();
}
