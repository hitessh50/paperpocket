// End-to-end test of folders: create, nest, file papers, move, delete.
// Usage: node scripts/e2e-folders.mjs <baseUrl> <screenshotDir>
import puppeteer from "puppeteer-core";
import { mkdirSync } from "node:fs";

const [base = "http://localhost:3000", shots = "./e2e-shots"] = process.argv.slice(2);
const chrome = process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe";
mkdirSync(shots, { recursive: true });
const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ["--no-first-run"] });
const page = await browser.newPage();
await page.setViewport({ width: 412, height: 860, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const errors = [];
page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
page.on("console", (m) => m.type() === "error" && errors.push(`console: ${m.text()}`));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let n = 0;
const shot = (name) => page.screenshot({ path: `${shots}/f${String(++n).padStart(2, "0")}-${name}.png` });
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
const typeFocused = async (s) => {
  await page.keyboard.type(s);
  await sleep(150);
};
const results = [];
const check = (name, cond) => results.push(`${cond ? "PASS" : "FAIL"}  ${name}`);

async function addManual(title, folderQuery = "") {
  await page.goto(`${base}/add${folderQuery}`, { waitUntil: "networkidle0" });
  await click("button", "Manual");
  await waitText("Check the details");
  await page.type("textarea", title);
}

try {
  await addManual("Deep learning");
  await click("button", "Save to library");
  await page.waitForFunction(() => location.pathname === "/paper", { timeout: 60000 });
  await addManual("Reducing the Dimensionality of Data with Neural Networks");
  await click("button", "Save to library");
  await page.waitForFunction(() => location.pathname === "/paper", { timeout: 60000 });

  // 1. Create a top-level folder from the library
  await page.goto(`${base}/library`, { waitUntil: "networkidle0" });
  await click("button", "New folder");
  await typeFocused("Machine learning");
  await click("button", "Save");
  await waitText("Machine learning");
  check("create folder from library", (await text()).includes("0 papers"));
  await shot("library-folder");

  // 2. Open it, make a subfolder inside
  await click("a", "Machine learning");
  await page.waitForFunction(() => location.search.includes("collection="));
  await click("button", "New folder");
  await typeFocused("Deep nets");
  await click("button", "Save");
  await waitText("Deep nets");
  check("subfolder created inside folder", /folders inside/i.test(await text()));

  // 3. Add a paper here via "Add papers here"
  await click("button", "Folder options");
  await click("[role=menuitem]", "Add papers here");
  await waitText("Add papers to");
  await click("button", "Deep learning");
  await click("button", "Done");
  await sleep(500);
  check("paper added to folder", (await text()).includes("1 paper"));
  await shot("folder-with-paper");

  // 4. Breadcrumb in subfolder
  await click("a", "Deep nets");
  await page.waitForFunction(() => document.querySelector("nav[aria-label='Folder path']")?.textContent?.includes("Machine learning"));
  check("breadcrumb shows parent folder", true);

  // 5. File a paper from the library row button into the subfolder
  await page.goto(`${base}/library`, { waitUntil: "networkidle0" });
  const filed = await page.evaluate(() => {
    const row = [...document.querySelectorAll("a[href^='/paper']")].find((a) => a.textContent.includes("Reducing"));
    const btn = row?.parentElement?.querySelector("button[aria-label='Put in folders']");
    btn?.click();
    return !!btn;
  });
  await sleep(400);
  await click("button", "Deep nets");
  await click("button", "Done");
  await sleep(500);
  const lib = await text();
  check("row folder button files paper", filed && /Reducing[\s\S]*Deep nets|Deep nets[\s\S]*Reducing/.test(lib));
  await shot("library-filed");

  // 6. Move the subfolder to the top level
  await page.evaluate(() => [...document.querySelectorAll("a")].find((a) => a.textContent.includes("Machine learning"))?.click());
  await page.waitForFunction(() => location.search.includes("collection="));
  await click("a", "Deep nets");
  await sleep(400);
  await click("button", "Folder options");
  await click("[role=menuitem]", "Move to…");
  await click("button", "Library (top level)");
  await page.goto(`${base}/library`, { waitUntil: "networkidle0" });
  const tiles = await page.$$eval("section a[href*='collection=']", (as) => as.map((a) => a.textContent));
  check("folder moved to top level", tiles.some((t) => t.includes("Deep nets")) && tiles.some((t) => t.includes("Machine learning")));

  // 7. Add a new paper straight into a folder
  const dn = await page.$$eval("section a[href*='collection=']", (as) => as.find((a) => a.textContent.includes("Deep nets"))?.getAttribute("href"));
  const fid = new URLSearchParams(dn.split("?")[1]).get("collection");
  await addManual("Mastering the game of Go", `?folder=${fid}`);
  check("add-paper preselects folder", (await text()).includes("Deep nets"));
  await click("button", "Save to library");
  await page.waitForFunction(() => location.pathname === "/paper", { timeout: 60000 });
  await page.goto(`${base}${dn}`, { waitUntil: "networkidle0" });
  check("new paper saved into folder", (await text()).includes("2 papers"));

  // 8. Delete a folder: papers stay in the library
  await click("button", "Folder options");
  await click("[role=menuitem]", "Delete folder");
  await click("button", "Delete");
  await page.waitForFunction(() => location.pathname === "/library" && !location.search);
  await sleep(500);
  const after = await text();
  check("deleted folder gone, papers kept", !after.includes("Deep nets") && after.includes("3 papers"));

  // 9. Survives reload
  await page.reload({ waitUntil: "networkidle0" });
  check("folders persist after reload", (await text()).includes("Machine learning"));
  await shot("final");
} catch (e) {
  results.push(`FAIL  exception: ${e.message}`);
  await shot("failure");
} finally {
  console.log(results.join("\n"));
  console.log(`Browser errors (${errors.length}):`, errors.slice(0, 5));
  await browser.close();
}
