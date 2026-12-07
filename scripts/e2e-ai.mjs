// "Ask AI" round trip: prompt hand-off to ChatGPT/Claude and saving the answer back.
// window.open is stubbed, so no request is sent to ChatGPT or Claude.
// Usage: node scripts/e2e-ai.mjs <baseUrl> <screenshotDir>
import puppeteer from "puppeteer-core";
import { mkdirSync } from "node:fs";

const [base = "http://localhost:3000", shots = "./e2e-shots"] = process.argv.slice(2);
mkdirSync(shots, { recursive: true });
const chrome = process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe";
const browser = await puppeteer.launch({ executablePath: chrome, headless: true });
const page = await browser.newPage();
await page.setViewport({ width: 412, height: 860, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
await page.emulateMediaFeatures([{ name: "prefers-color-scheme", value: "light" }]);
await page.evaluateOnNewDocument(() => {
  window.__opened = [];
  window.open = (url) => {
    window.__opened.push(String(url));
    // Simulate the user switching to the assistant and coming back.
    window.dispatchEvent(new Event("blur"));
    return null;
  };
});
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
const results = [];
const check = (n, c) => results.push(`${c ? "PASS" : "FAIL"}  ${n}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const clickText = (sel, t) =>
  page.evaluate((s, t) => {
    const el = [...document.querySelectorAll(s)].find((e) => e.textContent.trim().includes(t));
    el?.click();
    return !!el;
  }, sel, t);

try {
  await page.goto(`${base}/add`, { waitUntil: "networkidle0" });
  await page.type("input", "https://arxiv.org/abs/1706.03762");
  await clickText("button", "Find paper");
  await page.waitForFunction(() => document.body.innerText.includes("Check the details"), { timeout: 45000 });
  await clickText("button", "Save to library");
  await page.waitForFunction(() => location.pathname === "/paper", { timeout: 90000 });
  const id = await page.evaluate(() => new URLSearchParams(location.search).get("id"));

  // From the reader: select a passage → Ask AI → ChatGPT
  await page.goto(`${base}/read?id=${id}&page=4`, { waitUntil: "networkidle0" });
  await page.waitForFunction(() => document.querySelectorAll('.pdf-page[data-page="4"] .textLayer span').length > 20, { timeout: 30000 });
  await page.evaluate(() => {
    const spans = [...document.querySelectorAll('.pdf-page[data-page="4"] .textLayer span')].filter((s) => s.textContent.trim().length > 3);
    const r = document.createRange();
    r.setStart(spans[5].firstChild, 0);
    r.setEnd(spans[9].firstChild, spans[9].firstChild.length);
    getSelection().removeAllRanges();
    getSelection().addRange(r);
  });
  await page.waitForSelector('button[aria-label="Ask AI about this passage"]', { timeout: 5000 });
  await page.$eval('button[aria-label="Ask AI about this passage"]', (b) => b.click());
  await page.waitForFunction(() => document.querySelector("[role=dialog]")?.innerText.includes("Explain this passage"), { timeout: 5000 });
  await page.screenshot({ path: `${shots}/ai-01-ask-sheet.png` });
  await clickText("[role=dialog] button", "ChatGPT");
  await sleep(500);
  const opened = await page.evaluate(() => window.__opened);
  const url = opened[0] ?? "";
  check("opens ChatGPT with the prompt prefilled", url.startsWith("https://chatgpt.com/?q="));
  const prompt = decodeURIComponent(url.split("?q=")[1] ?? "");
  check("prompt carries paper, page and passage", prompt.includes("Attention Is All You Need") && prompt.includes("(page 4)") && prompt.includes('"""'));

  // Coming back: banner → paste answer → save
  await page.waitForFunction(() => document.body.innerText.includes("Back from ChatGPT"), { timeout: 5000 });
  check("return banner offers to save the answer", true);
  await page.screenshot({ path: `${shots}/ai-02-return-banner.png` });
  await clickText("[role=status] button", "Save");
  await page.waitForSelector("[role=dialog] textarea");
  // Pasting the prompt by mistake is caught
  await page.type("[role=dialog] textarea", prompt.slice(0, 120));
  check("pasting the question instead of the answer is caught", await page.evaluate(() => document.body.innerText.includes("looks like the question")));
  await page.$eval("[role=dialog] textarea", (t) => {
    const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set;
    set.call(t, "");
    t.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await page.type("[role=dialog] textarea", "Scaled dot-product attention divides by sqrt(d_k) so the softmax doesn't saturate.");
  await page.screenshot({ path: `${shots}/ai-03-save-answer.png` });
  await clickText("[role=dialog] button", "Save answer");
  await sleep(600);
  check("banner disappears after saving", !(await page.evaluate(() => document.body.innerText.includes("Back from ChatGPT"))));

  // The passage is now marked in the PDF; tapping it shows the saved answer.
  await page.waitForSelector(".hl-rect.hl-has-ai", { timeout: 5000 });
  check("asked passage is marked (✦) in the PDF", true);
  await page.screenshot({ path: `${shots}/ai-03b-marked-passage.png` });
  await page.$eval(".hl-rect.hl-has-ai", (el) => el.click());
  await page.waitForFunction(() => document.querySelector("[role=dialog]")?.innerText.includes("sqrt(d_k)"), { timeout: 5000 });
  const card = await page.evaluate(() => document.querySelector("[role=dialog]").innerText);
  check("tapping the passage shows the saved AI answer", /ChatGPT explained/i.test(card));
  await page.screenshot({ path: `${shots}/ai-03c-passage-answer.png` });
  await page.keyboard.press("Escape");
  await sleep(300);
  // Survives a reload (stored, not just in memory)
  await page.reload({ waitUntil: "networkidle0" });
  await page.waitForSelector(".hl-rect.hl-has-ai", { timeout: 15000 });
  check("marked passage persists after reload", true);
  // Text mode shows the marker too
  await page.$eval('button[aria-label="Switch to text mode"]', (b) => b.click());
  await page.waitForSelector("article.reflow mark[data-hl] sup", { timeout: 30000 });
  check("marked passage shown in text mode", true);
  await page.$eval('button[aria-label="Switch to PDF mode"]', (b) => b.click());

  // Shown clearly as AI, separate from own notes
  await page.goto(`${base}/notes`, { waitUntil: "networkidle0" });
  await page.waitForFunction(() => document.body.innerText.includes("sqrt(d_k)"), { timeout: 10000 });
  const t = await page.evaluate(() => document.body.innerText);
  check("AI answer in notes library, labelled", /AI answer · ChatGPT/i.test(t));
  const href = await page.evaluate(() => [...document.querySelectorAll("a")].find((x) => x.textContent.includes("Page 4"))?.getAttribute("href") ?? "");
  check("notes link jumps to the exact passage", href.includes("hl="));
  await clickText("button", "AI answers");
  await sleep(300);
  check("AI answers filter works", (await page.evaluate(() => document.body.innerText)).includes("sqrt(d_k)"));
  await clickText("button", "Thoughts");
  await sleep(300);
  check("AI answers excluded from your own thoughts", !(await page.evaluate(() => document.body.innerText)).includes("sqrt(d_k)"));
  await clickText("button", "Everything");
  await sleep(300);
  await page.screenshot({ path: `${shots}/ai-04-notes.png` });

  // Paper page: summary via Claude
  await page.goto(`${base}/paper?id=${id}`, { waitUntil: "networkidle0" });
  await clickText("button", "Ask AI");
  await page.waitForSelector("[role=dialog]");
  await clickText("[role=dialog] button", "Summarise the paper");
  await clickText("[role=dialog] button", "Claude");
  await sleep(400);
  const opened2 = await page.evaluate(() => window.__opened);
  check("opens Claude with a summary prompt", (opened2.at(-1) ?? "").startsWith("https://claude.ai/new?q=") && decodeURIComponent(opened2.at(-1)).includes("summarise"));
} catch (e) {
  results.push(`FAIL  exception: ${e.message}`);
  await page.screenshot({ path: `${shots}/ai-failure.png` }).catch(() => {});
} finally {
  console.log(results.join("\n"));
  console.log(`\nPage errors (${errors.length}): ${errors.slice(0, 5).join(" | ")}`);
  await browser.close();
}
