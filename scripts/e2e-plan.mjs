// End-to-end test of the reading plan: floating button, plan a day, tick off, carry over, persist.
// Usage: node scripts/e2e-plan.mjs <baseUrl> <screenshotDir>
import puppeteer from "puppeteer-core";
import { mkdirSync } from "node:fs";

const [base = "http://localhost:3000", shots = "./e2e-shots"] = process.argv.slice(2);
const chrome = process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe";
mkdirSync(shots, { recursive: true });
const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ["--no-first-run"] });
const page = await browser.newPage();
await page.setViewport({ width: 412, height: 860, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
await page.emulateMediaFeatures([{ name: "prefers-color-scheme", value: "light" }]);
const errors = [];
page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
page.on("console", (m) => m.type() === "error" && errors.push(`console: ${m.text()}`));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let n = 0;
const shot = (name) => page.screenshot({ path: `${shots}/p${String(++n).padStart(2, "0")}-${name}.png` });
const text = () => page.evaluate(() => document.body.innerText);
const waitText = (t, timeout = 10000) => page.waitForFunction((t) => document.body.innerText.includes(t), { timeout }, t);
const click = async (sel, t) => {
  const ok = await page.evaluate(
    (sel, t) => {
      const els = [...document.querySelectorAll(sel)].filter((e) => e.offsetParent !== null || e.getClientRects().length);
      const el = els.reverse().find((e) => (e.textContent?.trim() ?? "").includes(t) || e.getAttribute("aria-label") === t);
      if (el) el.click();
      return !!el;
    },
    sel,
    t,
  );
  if (!ok) throw new Error(`No ${sel} "${t}"`);
  await sleep(350);
};
const badge = () => page.evaluate(() => document.querySelector("[data-testid=plan-fab]")?.getAttribute("aria-label") ?? "none");
const results = [];
const check = (name, cond) => results.push(`${cond ? "PASS" : "FAIL"}  ${name}`);

async function addManual(title) {
  await page.goto(`${base}/add`, { waitUntil: "networkidle0" });
  await click("button", "Manual");
  await waitText("Check the details");
  await page.type("textarea", title);
  await click("button", "Save to library");
  await page.waitForFunction(() => location.pathname === "/paper", { timeout: 60000 });
}

try {
  await addManual("Deep learning");
  await addManual("Reducing the Dimensionality of Data with Neural Networks");

  // 1. Plan a paper for tomorrow from its page
  await click("button", "More");
  await click("[role=menuitem]", "Add to reading plan");
  await click("button", "Tomorrow");
  await page.type("input[placeholder^='e.g. Sections']", "Sections 1-3");
  await click("[data-testid=schedule-save]", "Plan for tomorrow");
  await waitText("Planned for tomorrow");
  check("plan a paper from its page", true);

  // 2. Floating button on Home; nothing today yet
  await page.goto(`${base}/`, { waitUntil: "networkidle0" });
  check("floating button on home", (await badge()) === "Reading plan");
  await click("[data-testid=plan-fab]", "Reading plan");
  await page.waitForSelector("[data-testid=plan-sheet]");
  check("sheet opens on today, nothing planned", (await text()).includes("Nothing planned"));

  // 3. Add a paper and a free-text task to today
  await click("[data-testid=plan-add]", "Add to today");
  await click("[data-testid=plan-picker] button", "Deep learning");
  await page.type("[data-testid=plan-picker] input", "Skim related work");
  await page.keyboard.press("Enter");
  await sleep(500);
  await click("[data-testid=plan-picker] button", "Done");
  const items = await page.$$eval("[data-testid=plan-item]", (els) => els.map((e) => e.textContent));
  check("today has the paper and the task", items.length === 2 && items.some((t) => t.includes("Deep learning")) && items.some((t) => t.includes("Skim related work")));
  check("count shows 2 to read", (await text()).includes("2 to read"));
  await shot("today");

  // 4. Goal on the item
  await page.evaluate(() => document.querySelector("[data-testid=plan-item] button[aria-label=More]").click());
  await sleep(300);
  await click("[role=menuitem]", "Add a goal");
  await page.keyboard.type("Intro and figure 1");
  await page.keyboard.press("Enter");
  await sleep(400);
  check("goal saved on item", (await text()).includes("Intro and figure 1"));

  // 5. Tick one off
  await page.evaluate(() => document.querySelector("[data-testid=plan-item] button[aria-label='Mark as done']").click());
  await sleep(400);
  check("ticking off updates the count", (await text()).includes("1 to read"));

  // 6. Tomorrow tab shows the paper planned from its page, with its goal
  const tomorrowSel = await page.evaluate(() => {
    const tabs = [...document.querySelectorAll("[role=tab]")];
    tabs[1].click();
    return tabs.length;
  });
  await sleep(300);
  const t2 = await text();
  check("tomorrow shows planned paper and goal", tomorrowSel >= 14 && t2.includes("Reducing the Dimensionality") && t2.includes("Sections 1-3"));
  await shot("tomorrow");

  // 7. Badge counts what's left today
  await page.keyboard.press("Escape");
  await sleep(300);
  check("badge shows 1 left today", (await badge()) === "Reading plan, 1 left today");

  // 8. Carry over: an unfinished item from yesterday
  await page.evaluate(async () => {
    const d = new Date(); d.setDate(d.getDate() - 1);
    const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    const db = await new Promise((res, rej) => { const r = indexedDB.open("paperpocket-local"); r.onsuccess = () => res(r.result); r.onerror = rej; });
    await new Promise((res, rej) => {
      const tx = db.transaction("reading_plan", "readwrite");
      const ts = new Date().toISOString();
      tx.objectStore("reading_plan").put({ id: "old-item", user_id: "local", paper_id: null, title: "Finish reading notes", day, goal: null, done_at: null, position: 0, created_at: ts, updated_at: ts, deleted_at: null });
      tx.oncomplete = res; tx.onerror = rej;
    });
    db.close();
  });
  await page.reload({ waitUntil: "networkidle0" });
  await click("[data-testid=plan-fab]", "Reading plan, 1 left today");
  await page.waitForSelector("[data-testid=plan-earlier]");
  check("unfinished item from yesterday is offered", (await text()).includes("Finish reading notes"));
  await shot("carried-over");
  await click("[data-testid=plan-earlier] button", "Move all to today");
  await sleep(500);
  const moved = await page.$$eval("[data-testid=plan-item]", (els) => els.map((e) => e.textContent));
  check("move all to today", moved.some((t) => t.includes("Finish reading notes")) && !(await page.$("[data-testid=plan-earlier]")));

  // 9. Persists after reload
  await page.reload({ waitUntil: "networkidle0" });
  check("plan persists after reload", (await badge()) === "Reading plan, 2 left today");

  // 10. Read now opens the reader; button hidden in reader and on Add
  await click("[data-testid=plan-fab]", "Reading plan, 2 left today");
  await page.evaluate(() => {
    const row = [...document.querySelectorAll("[data-testid=plan-item]")].find((e) => e.textContent.includes("Reducing") || e.textContent.includes("Deep learning"));
    (row?.querySelector("a[aria-label='Read now']") ?? row?.querySelector("a"))?.click();
  });
  await page.waitForFunction(() => location.pathname === "/read", { timeout: 15000 }).catch(() => {});
  check("tapping a planned paper opens the reader", await page.evaluate(() => location.pathname === "/read"));
  check("no floating button in the reader", !(await page.$("[data-testid=plan-fab]")));
  await page.goto(`${base}/add`, { waitUntil: "networkidle0" });
  check("no floating button on Add", !(await page.$("[data-testid=plan-fab]")));

  // 11. Visible on the other main screens
  for (const p of ["/library", "/notes", "/search"]) {
    await page.goto(`${base}${p}`, { waitUntil: "networkidle0" });
    check(`floating button on ${p}`, !!(await page.$("[data-testid=plan-fab]")));
  }
  // Dark mode screenshot
  await page.emulateMediaFeatures([{ name: "prefers-color-scheme", value: "dark" }]);
  await page.goto(`${base}/`, { waitUntil: "networkidle0" });
  await click("[data-testid=plan-fab]", "Reading plan, 2 left today");
  await sleep(400);
  await shot("dark");
} catch (e) {
  results.push(`FAIL  exception: ${e.message}`);
  await shot("error").catch(() => {});
} finally {
  console.log(results.join("\n"));
  console.log(errors.length ? errors.slice(0, 10).join("\n") : "no page errors");
  await browser.close();
}
