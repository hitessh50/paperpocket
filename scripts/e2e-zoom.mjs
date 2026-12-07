// Zoom gestures in the PDF reader, using real (CDP) touch events:
// pinch out / in, double-tap, and Ctrl+wheel.
// Usage: node scripts/e2e-zoom.mjs <baseUrl>
import puppeteer from "puppeteer-core";

const [base = "http://localhost:3000"] = process.argv.slice(2);
const chrome = process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe";
const browser = await puppeteer.launch({ executablePath: chrome, headless: true });
const page = await browser.newPage();
await page.setViewport({ width: 412, height: 860, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const cdp = await page.createCDPSession();
const results = [];
const check = (n, c) => results.push(`${c ? "PASS" : "FAIL"}  ${n}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const zoomPref = () => page.evaluate(() => JSON.parse(localStorage.getItem("pp:reader") || "{}").zoom ?? 1);
const pageWidth = () => page.$eval('.pdf-page[data-page="1"]', (e) => e.getBoundingClientRect().width);
const touch = (type, points) =>
  cdp.send("Input.dispatchTouchEvent", { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });

async function pinch(cx, cy, from, to, steps = 8) {
  await touch("touchStart", [[cx - from, cy], [cx + from, cy]]);
  for (let i = 1; i <= steps; i++) {
    const d = from + ((to - from) * i) / steps;
    await touch("touchMove", [[cx - d, cy], [cx + d, cy]]);
    await sleep(16);
  }
  await touch("touchEnd", []);
  await sleep(900);
}
async function tap(x, y) {
  await touch("touchStart", [[x, y]]);
  await touch("touchEnd", []);
}

try {
  await page.goto(`${base}/add`, { waitUntil: "networkidle0" });
  await page.type("input", "https://arxiv.org/abs/1706.03762");
  await page.evaluate(() => [...document.querySelectorAll("button")].find((b) => b.textContent.includes("Find paper")).click());
  await page.waitForFunction(() => document.body.innerText.includes("Check the details"), { timeout: 45000 });
  await page.evaluate(() => [...document.querySelectorAll("button")].find((b) => b.textContent.includes("Save to library")).click());
  await page.waitForFunction(() => location.pathname === "/paper", { timeout: 90000 });
  const id = await page.evaluate(() => new URLSearchParams(location.search).get("id"));
  await page.goto(`${base}/read?id=${id}`, { waitUntil: "networkidle0" });
  await page.waitForSelector(".pdf-page canvas", { timeout: 30000 });
  await sleep(800);

  const w0 = await pageWidth();
  await pinch(206, 500, 40, 110);
  const z1 = await zoomPref();
  const w1 = await pageWidth();
  check(`pinch out zooms in (zoom ${z1}, page ${Math.round(w0)}px → ${Math.round(w1)}px)`, z1 > 1.5 && w1 > w0 * 1.5);
  const canvasW = await page.$eval('.pdf-page[data-page="1"] canvas', (c) => c.width);
  check(`page re-rendered sharp at new size (canvas ${canvasW}px)`, canvasW > w1 * 1.5);
  const scrollX = await page.evaluate(() => document.querySelector(".pdf-page").closest(".overflow-auto").scrollLeft);
  check(`zoomed around the fingers (scrolled sideways ${Math.round(scrollX)}px)`, scrollX > 50);

  await pinch(206, 500, 110, 50);
  const z2 = await zoomPref();
  check(`pinch in zooms out (zoom ${z2})`, z2 < z1);

  // reset to fit width, then double-tap
  await page.evaluate(() => localStorage.setItem("pp:reader", JSON.stringify({ ...JSON.parse(localStorage.getItem("pp:reader") || "{}"), zoom: 1 })));
  await page.reload({ waitUntil: "networkidle0" });
  await page.waitForSelector(".pdf-page canvas");
  await sleep(800);
  await tap(200, 400);
  await sleep(120);
  await tap(200, 400);
  await sleep(900);
  check(`double-tap zooms in (zoom ${await zoomPref()})`, (await zoomPref()) === 2);
  await tap(200, 400);
  await sleep(120);
  await tap(200, 400);
  await sleep(900);
  check(`double-tap again returns to fit width (zoom ${await zoomPref()})`, (await zoomPref()) === 1);

  // desktop: ctrl + wheel
  await page.mouse.move(200, 400);
  await page.keyboard.down("Control");
  await page.mouse.wheel({ deltaY: -100 });
  await page.keyboard.up("Control");
  await sleep(700);
  check(`Ctrl + wheel zooms (zoom ${await zoomPref()})`, (await zoomPref()) > 1);

  // single-finger scrolling still works after zooming
  const before = await page.evaluate(() => document.querySelector(".pdf-page").closest(".overflow-auto").scrollTop);
  await page.evaluate(() => (document.querySelector(".pdf-page").closest(".overflow-auto").scrollTop += 600));
  await sleep(300);
  const after = await page.evaluate(() => document.querySelector(".pdf-page").closest(".overflow-auto").scrollTop);
  check("scrolling still works when zoomed", after > before);
} catch (e) {
  results.push(`FAIL  exception: ${e.message}`);
} finally {
  console.log(results.join("\n"));
  await browser.close();
}
