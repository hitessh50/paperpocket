// End-to-end: paste a link → PDF found and downloaded automatically → saved → opens in reader.
// Usage: node scripts/e2e-findpdf.mjs <baseUrl> <link> [<link> ...]   (needs internet)
import puppeteer from "puppeteer-core";

const [base = "http://localhost:3000", ...links] = process.argv.slice(2);
const chrome = process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe";
const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ["--no-first-run"] });
const page = await browser.newPage();
await page.setViewport({ width: 412, height: 860, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
const results = [];
const check = (name, ok) => results.push(`${ok ? "PASS" : "FAIL"}  ${name}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
try {
  for (const link of links) {
    await page.goto(`${base}/add`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector("input[inputmode=url]");
    await page.type("input[inputmode=url]", link);
    const t0 = Date.now();
    await page.evaluate(() => [...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "Find paper").click());
    const ready = await page
      .waitForSelector("[data-testid=pdf-ready]", { timeout: 240000 })
      .then(() => true)
      .catch(() => false);
    const chip = ready ? await page.$eval("[data-testid=pdf-ready]", (e) => e.textContent) : await page.evaluate(() => document.body.innerText.slice(0, 300));
    check(`${link} → PDF ready in ${Math.round((Date.now() - t0) / 1000)}s: ${chip.replace(/\s+/g, " ").trim()}`, ready);
    if (!ready) continue;
    await page.evaluate(() => [...document.querySelectorAll("button")].find((b) => /^Save to library/.test(b.textContent.trim())).click());
    await page.waitForFunction(() => /\/paper/.test(location.pathname) || location.search.includes("id="), { timeout: 30000 });
    await sleep(1500);
    await page.evaluate(() => [...document.querySelectorAll("a,button")].find((b) => /Start reading|Continue reading/.test(b.textContent)).click());
    const rendered = await page
      .waitForSelector("canvas", { timeout: 60000 })
      .then(() => true)
      .catch(() => false);
    check(`  saved and the PDF opens in the reader`, rendered);
  }
} catch (e) {
  results.push(`FAIL  exception: ${e.message}`);
} finally {
  console.log(results.join("\n"));
  await browser.close();
}
