// Headless check of "Read the text in this photo" (assets/osap-photocheck.js + assets/osap-phototext-worker.js), with the real reader:
// nothing is downloaded before the press; a Cyrillic sign, a Latin sign and Arabic lines come back as text in reading order, each
// beside its piece of the picture; a blank picture says so; other letters can be picked; Stop stops; a missing file gives a plain
// message and can be tried again; the text goes into the saved note; nothing leaves this machine; it fits a phone.
// Run from the repo root: node tests/phototext_smoke.mjs   (needs the playwright package and Chromium; OUT=dir saves screenshots)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
const OUT = process.env.OUT || "", root = process.cwd();
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".jpg": "image/jpeg" };
const asked = []; let broken = false;
const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^([/\\])+/, "") || "index.html";
  if (/vendor\/ocr\//.test(path)) { asked.push(path.split("/").pop()); if (broken) { res.writeHead(503); res.end(); return; } }
  try { const body = await readFile(join(root, path)); res.writeHead(200, { "Content-Type": TYPES[extname(path)] || "application/octet-stream" }); res.end(body); }
  catch { res.writeHead(404); res.end(); }
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const base = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
let fails = 0;
function ok(c, m, x) { console.log((c ? "PASS " : "FAIL ") + m + (x === undefined ? "" : " " + JSON.stringify(x))); if (!c) fails++; }

const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block", permissions: ["clipboard-read", "clipboard-write"] });
const external = [];
await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => { external.push(r.request().url()); r.abort(); });
await ctx.addInitScript(() => { try { localStorage.setItem("osap-home", "map"); } catch (e) {} });
const p = await ctx.newPage(); const errors = []; p.on("pageerror", (e) => errors.push(e.message));
await p.goto(base + "#ua/map", { waitUntil: "domcontentloaded" });
await p.waitForFunction(() => window.TSAP && window.OSAP_PHOTOCHECK && window.OSAP_WORK, null, { timeout: 60000 });
await p.evaluate(() => { if (window.OSAP_TODAY && window.OSAP_TODAY.isOpen()) document.querySelector(".tdmap").click(); window.OSAP_PHOTOCHECK.open({}); });

/* a road sign drawn here, white on blue */
const sign = async (rows) => Buffer.from((await p.evaluate((rows) => {
  const c = document.createElement("canvas"); c.width = 900; c.height = 600; const x = c.getContext("2d");
  x.fillStyle = "#8a9a7a"; x.fillRect(0, 0, 900, 600); x.fillStyle = "#1450a0"; x.fillRect(120, 90, 660, 130 * rows.length + 40);
  x.fillStyle = "#fff"; x.font = "600 72px 'DejaVu Sans', Arial, sans-serif"; rows.forEach((t, i) => x.fillText(t, 170, 190 + i * 130));
  return c.toDataURL("image/png");
}, rows)).split(",")[1], "base64");
const pick = async (name, buffer) => { await p.setInputFiles("#phc input[data-phc-file]", { name, mimeType: "image/png", buffer }); await p.waitForSelector('#phc [data-phc="tx"]'); };
const read = async () => {
  await p.click('#phc [data-phc="tx"]');
  await p.waitForFunction(() => !document.querySelector("#phc .phc-txbusy") && (document.querySelector("#phc .phc-txl") || document.querySelector("#phc .phc-txt [role=status]") || document.querySelector("#phc .phc-txt [role=alert]")), null, { timeout: 120000 });
  return p.evaluate(() => ({ lines: [...document.querySelectorAll("#phc .phc-txw")].map((e) => e.textContent), pics: [...document.querySelectorAll("#phc .phc-txl img")].filter((i) => /^data:image\/jpeg/.test(i.src)).length, all: document.querySelector("#phc .phc-txt").textContent }));
};
const ARABIC = ["مكتب الميناء كل سفينة", "رقم الفاتورة", "تاريخ"];
const letters = () => p.inputValue("#phc [data-phc-script]");

const outBefore = external.length;
await pick("sign-ua.png", await sign(["КИЇВ 25", "ЛЬВІВ 540"]));
ok(asked.length === 0, "nothing is downloaded before the press");
ok((await letters()) === "cyrillic", "in Ukraine the letters start on Cyrillic");
ok(/about 17 MB/.test(await p.textContent("#phc .phc-txt")), "the download size is told first");
let r = await read();
ok(r.lines.join("|").replace(/\s/g, "") === "КИЇВ25|ЛЬВІВ540", "a Cyrillic sign is read, top line first", r.lines);
ok(r.pics === r.lines.length, "each line shows its piece of the picture");
ok(/makes mistakes/.test(r.all), "it says a machine read it");
await p.click('#phc [data-phc="tx-copy"]:not([data-phc-i])'); await p.waitForTimeout(200);
ok((await p.evaluate(() => navigator.clipboard.readText())).split("\n").length === 2, "Copy all copies every line");
if (OUT) { await p.evaluate(() => document.querySelector("#phc .phc-txt").scrollIntoView()); await p.screenshot({ path: OUT + "/phototext-phone.png" }); }
ok(await p.evaluate(() => { const b = document.querySelector("#phc .phc-box"); return b.scrollWidth <= b.clientWidth + 1; }), "no sideways scroll on a phone");
await p.click('#phc [data-phc="work"]'); await p.waitForTimeout(300);
const note = await p.evaluate(() => Object.values(JSON.parse(localStorage.getItem("osap-work") || "{}").items || {}).map((i) => i.note || "").join("\n"));
ok(/Text read from the picture by machine \(Cyrillic[^)]*\)?.*not checked: .*КИЇВ/.test(note), "the saved note carries the text, marked as not checked", note.slice(0, 200));

await pick("sign-la.png", await sign(["Zürich 12", "Genève 280"]));
ok(!(await p.$("#phc .phc-txl")), "a new picture clears the last text");
await p.selectOption("#phc [data-phc-script]", "latin"); r = await read();
ok(r.lines.join("|").replace(/\s/g, "") === "Zürich12|Genève280", "a Latin sign is read with its accents", r.lines);

await pick("arabic.png", await readFile("tests/fixtures/phototext/arabic-lines.png"));
await p.selectOption("#phc [data-phc-script]", "arabic"); r = await read();
console.log("  arabic: " + JSON.stringify(r.lines));
ok(r.lines.length > 0 && ARABIC.every((w) => r.lines.join(" ").includes(w)), "Arabic comes back in reading order, not mirrored");
ok(/Numbers in these letters are often misread/.test(r.all), "and warns that numbers in Arabic lines are often wrong");

await pick("blank.png", await sign([])); r = await read();
ok(!r.lines.length && /no readable text in these letters/i.test(r.all) && /often missed/.test(r.all), "a picture without text says so");

// a missing file: a plain message, and the next press works
broken = true; await p.selectOption("#phc [data-phc-script]", "latin"); await pick("sign-la.png", await sign(["EXIT 7"])); r = await read();
ok(/could not be loaded/.test(r.all), "a failed download is told plainly");
broken = false; r = await read();
ok(/EXIT ?7/.test(r.lines.join(" ")), "and can be tried again", r.lines);

// Stop, and Close while reading
await p.selectOption("#phc [data-phc-script]", "cyrillic"); await p.click('#phc [data-phc="tx"]'); await p.click('#phc [data-phc="tx-stop"]'); await p.waitForTimeout(1500);
ok(!(await p.$("#phc .phc-txbusy")) && !(await p.$("#phc .phc-txl")) && !!(await p.$('#phc [data-phc="tx"]')), "Stop stops it");
await p.click('#phc [data-phc="tx"]'); await p.click('#phc [data-phc="x"]'); await p.waitForTimeout(500);
ok(await p.evaluate(() => !window.OSAP_PHOTOCHECK._state.txt), "Close stops it too");

const out = external.slice(outBefore).filter((u) => /huggingface|jsdelivr|github/.test(u));
ok(out.length === 0, "the reader asked no other site for anything", out);
ok(errors.length === 0, "no page errors", errors);
await browser.close(); server.close();
console.log(fails ? fails + " failed" : "all passed");
process.exit(fails ? 1 : 0);
