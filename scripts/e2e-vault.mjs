// End-to-end test of the vault: links, autocomplete, backlinks, rename, tags, tasks, daily note, graph, switcher, export.
// Usage: node scripts/e2e-vault.mjs <baseUrl> <workDir>
import puppeteer from "puppeteer-core";
import { mkdirSync, readdirSync, readFileSync } from "node:fs";
import { unzipSync, strFromU8 } from "fflate";

const [base = "http://localhost:3000", work = "./e2e-vault"] = process.argv.slice(2);
const chrome = process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe";
const shots = `${work}/shots`;
const dl = `${work}/downloads`;
mkdirSync(shots, { recursive: true });
mkdirSync(dl, { recursive: true });
const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ["--no-first-run"] });
const page = await browser.newPage();
await page.setViewport({ width: 412, height: 860, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
await page.emulateMediaFeatures([{ name: "prefers-color-scheme", value: "light" }]);
const cdp = await page.createCDPSession();
await cdp.send("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: dl.replace(/\//g, "\\") });
const errors = [];
page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
page.on("console", (m) => m.type() === "error" && errors.push(`console: ${m.text()}`));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let n = 0;
const shot = (name) => page.screenshot({ path: `${shots}/v${String(++n).padStart(2, "0")}-${name}.png` });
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
  await sleep(400);
};
const results = [];
const check = (name, cond) => results.push(`${cond ? "PASS" : "FAIL"}  ${name}`);
const typeEditor = async (s) => {
  await page.focus("[data-testid=vault-editor]");
  await page.keyboard.type(s, { delay: 5 });
  await sleep(300);
};
const setTitle = async (t) => {
  await page.focus("[data-testid=vault-title]");
  await page.$eval("[data-testid=vault-title]", (e) => e.select());
  await page.keyboard.press("Backspace");
  await page.keyboard.type(t);
  await page.keyboard.press("Enter");
  await sleep(500);
};
const source = () => page.$eval("[data-testid=vault-editor]", (e) => e.value);
const mode = async (want) => {
  const label = await page.$eval("[data-testid=vault-mode]", (e) => e.textContent.trim());
  if ((want === "read" && label === "Read") || (want === "edit" && label === "Edit")) await page.click("[data-testid=vault-mode]");
  await sleep(500);
};

try {
  // A paper to link to
  await page.goto(`${base}/add`, { waitUntil: "networkidle0" });
  await click("button", "Manual");
  await waitText("Check the details");
  await page.type("textarea", "Attention Is All You Need");
  await click("button", "Save to library");
  await page.waitForFunction(() => location.pathname === "/paper", { timeout: 60000 });

  // 1. Notes tab opens the vault
  await page.goto(`${base}/`, { waitUntil: "networkidle0" });
  await click('nav[aria-label="Main"] a', "Notes");
  await page.waitForFunction(() => location.pathname === "/vault", { timeout: 15000 });
  check("Notes tab opens the vault", (await text()).includes("Your vault is empty"));
  check("tabs link to notes from papers", !!(await page.$('a[href="/notes"]')));

  // 2. New note, title, [[ autocomplete to a paper
  await page.click("[data-testid=vault-new]");
  await page.waitForSelector("[data-testid=vault-editor]");
  await setTitle("Ideas");
  await typeEditor("Thinking about [[Atte");
  await page.waitForSelector("[data-testid=link-suggest]");
  await click("[data-testid=link-suggest] button", "Attention Is All You Need");
  check("[[ suggests papers and inserts the link", (await source()).includes("[[Attention Is All You Need]]"));
  await page.keyboard.type(" and [[Methods]] #ml\n- [ ] read section 3", { delay: 5 });
  await sleep(300);
  await page.keyboard.press("Enter");
  await page.keyboard.type("second item", { delay: 5 });
  check("Enter continues a task list", (await source()).includes("- [ ] second item"));
  await shot("editor");

  // 3. Reading view: links, missing link, tag, checkbox
  await mode("read");
  const view = await page.evaluate(() => ({
    paper: document.querySelector('[data-testid=vault-view] a.wikilink[data-kind="paper"]')?.textContent,
    missing: document.querySelector("[data-testid=vault-view] a.wikilink.is-missing")?.textContent,
    tag: document.querySelector("[data-testid=vault-view] a.vault-tag")?.textContent,
    boxes: document.querySelectorAll("[data-testid=vault-view] input[type=checkbox]").length,
  }));
  check("reading view renders paper link, missing link, tag, tasks", view.paper === "Attention Is All You Need" && view.missing === "Methods" && view.tag === "#ml" && view.boxes === 2);
  await page.evaluate(() => document.querySelector("[data-testid=vault-view] input[type=checkbox]").click());
  await sleep(600);
  await shot("read");
  await mode("edit");
  check("ticking a checkbox updates the Markdown", (await source()).includes("- [x] read section 3"));

  // 4. Follow a link to a note that doesn't exist yet → created
  await mode("read");
  await page.evaluate(() => document.querySelector("[data-testid=vault-view] a.wikilink.is-missing").click());
  await page.waitForFunction(() => document.querySelector("[data-testid=vault-title]")?.value === "Methods", { timeout: 10000 });
  check("following a missing link creates the note", true);
  check("backlink shows on the new note", (await page.$eval("[data-testid=backlinks]", (e) => e.innerText)).includes("Ideas"));
  await typeEditor("We go back to our ideas here.");
  await sleep(800);

  // 5. Unlinked mention → Link
  await page.goto(`${base}/vault`, { waitUntil: "networkidle0" });
  await click("[data-testid=vault-list] a", "Ideas");
  await page.waitForSelector("[data-testid=unlinked]");
  check("unlinked mention found", (await page.$eval("[data-testid=unlinked]", (e) => e.innerText)).includes("Methods"));
  await click("[data-testid=unlinked] button", "Link");
  await sleep(600);
  check("linking a mention adds a backlink", (await page.$eval("[data-testid=backlinks]", (e) => e.innerText)).includes("Methods"));

  // 6. Rename updates links elsewhere
  await click("[data-testid=backlinks] a", "Methods");
  await page.waitForFunction(() => document.querySelector("[data-testid=vault-title]")?.value === "Methods");
  await setTitle("Methodology");
  await page.goto(`${base}/vault`, { waitUntil: "networkidle0" });
  await click("[data-testid=vault-list] a", "Ideas");
  await page.waitForSelector("[data-testid=vault-view]");
  await mode("edit");
  check("rename updates [[links]] in other notes", (await source()).includes("[[Methodology]]") && !(await source()).includes("[[Methods]]"));

  // 7. Paper page shows the mention
  const paperId = await page.evaluate(async () => {
    const db = await new Promise((res) => { const r = indexedDB.open("paperpocket-local"); r.onsuccess = () => res(r.result); });
    return await new Promise((res) => { const q = db.transaction("papers").objectStore("papers").getAll(); q.onsuccess = () => res(q.result[0].id); });
  });
  await page.goto(`${base}/paper?id=${paperId}`, { waitUntil: "networkidle0" });
  await page.waitForSelector("[data-testid=paper-mentions]");
  check("paper page lists notes that link to it", (await page.$eval("[data-testid=paper-mentions]", (e) => e.innerText)).includes("Ideas"));

  // 8. Tags filter
  await page.goto(`${base}/vault`, { waitUntil: "networkidle0" });
  await click("[data-testid=vault-tags] button", "#ml");
  await sleep(400);
  const tagged = await page.$$eval("[data-testid=vault-list] li", (els) => els.map((e) => e.innerText));
  check("tag filter shows only tagged notes", tagged.length === 1 && tagged[0].includes("Ideas"));

  // 9. Daily note
  await page.goto(`${base}/vault`, { waitUntil: "networkidle0" });
  await page.click("[data-testid=vault-today]");
  await page.waitForSelector("[data-testid=vault-title]");
  const today = await page.evaluate(() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; });
  check("Today opens a daily note named by date", (await page.$eval("[data-testid=vault-title]", (e) => e.value)) === today);
  await page.goto(`${base}/vault`, { waitUntil: "networkidle0" });
  await page.click("[data-testid=vault-today]");
  await sleep(800);
  const dailyCount = await page.evaluate(async (today) => {
    const db = await new Promise((res) => { const r = indexedDB.open("paperpocket-local"); r.onsuccess = () => res(r.result); });
    return await new Promise((res) => { const q = db.transaction("vault_notes").objectStore("vault_notes").getAll(); q.onsuccess = () => res(q.result.filter((x) => x.title === today && !x.deleted_at).length); });
  }, today);
  check("tapping Today again reuses the same note", dailyCount === 1);

  // 10. Graph
  await page.goto(`${base}/vault/graph`, { waitUntil: "networkidle0" });
  await page.waitForSelector("canvas");
  await sleep(1500);
  const counts = await page.$eval("[data-testid=graph-counts]", (e) => e.textContent);
  check("graph shows notes, papers and links", /3 notes · 1 paper · 2 links/.test(counts));
  const pix = await page.evaluate(() => {
    const c = document.querySelector("canvas");
    const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
    let painted = 0;
    for (let i = 3; i < d.length; i += 4 * 50) if (d[i] > 0) painted++;
    return painted;
  });
  check("graph is drawn", pix > 20);
  await shot("graph");
  await page.evaluate(() => [...document.querySelectorAll("[data-testid=graph-node]")].find((b) => b.textContent === "Ideas").click());
  await page.waitForSelector("[data-testid=graph-card]");
  await click("[data-testid=graph-card] button", "Open");
  await page.waitForFunction(() => location.pathname === "/vault/note", { timeout: 10000 });
  check("tapping a node opens it", (await page.$eval("[data-testid=vault-title]", (e) => e.value)) === "Ideas");
  await page.goto(`${base}/vault/graph?focus=${paperId}`, { waitUntil: "networkidle0" });
  await sleep(800);
  check("local graph shows only neighbours", /1 note · 1 paper · 1 link/.test(await page.$eval("[data-testid=graph-counts]", (e) => e.textContent)));

  // 11. Quick switcher
  await page.goto(`${base}/vault`, { waitUntil: "networkidle0" });
  await page.click("[data-testid=switcher-open]");
  await page.waitForSelector("[data-testid=switcher-input]");
  await page.keyboard.type("method");
  await sleep(300);
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => document.querySelector("[data-testid=vault-title]")?.value === "Methodology", { timeout: 10000 });
  check("quick switcher jumps to a note", true);

  // 12. Global search finds vault notes
  await page.goto(`${base}/search`, { waitUntil: "networkidle0" });
  await page.type("input", "section 3");
  await page.waitForSelector("[data-testid=search-vault]", { timeout: 10000 }).catch(() => {});
  check("search finds text in vault notes", ((await page.$eval("[data-testid=search-vault]", (e) => e.innerText).catch(() => "")) || "").includes("Ideas"));

  // 13. Persists after reload
  await page.goto(`${base}/vault`, { waitUntil: "networkidle0" });
  await page.reload({ waitUntil: "networkidle0" });
  check("vault persists after reload", (await page.$$("[data-testid=vault-list] li")).length === 3);
  await shot("vault");

  // 14. Export as an Obsidian vault
  await page.goto(`${base}/settings`, { waitUntil: "networkidle0" });
  await page.click("[data-testid=export-obsidian]");
  let zipName = null;
  for (let i = 0; i < 40 && !zipName; i++) {
    await sleep(250);
    zipName = readdirSync(dl).find((f) => f.endsWith(".zip"));
  }
  if (!zipName) throw new Error("no zip downloaded");
  const files = unzipSync(new Uint8Array(readFileSync(`${dl}/${zipName}`)));
  const names = Object.keys(files).sort();
  check("export contains notes, daily note and paper", names.includes("PaperPocket/Notes/Ideas.md") && names.includes(`PaperPocket/Daily/${today}.md`) && names.includes("PaperPocket/Papers/Attention Is All You Need.md"));
  check("exported note keeps its links", strFromU8(files["PaperPocket/Notes/Ideas.md"]).includes("[[Attention Is All You Need]]"));
} catch (e) {
  results.push(`FAIL  exception: ${e.message}`);
  await shot("error").catch(() => {});
} finally {
  console.log(results.join("\n"));
  console.log(errors.length ? errors.slice(0, 10).join("\n") : "no page errors");
  await browser.close();
}
