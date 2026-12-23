// Headless check of hold to confirm (assets/osap-hold.js), button to progress (assets/osap-press.js, OSAP_PROGRESS) and the
// loading screen's still logo and progress bar (index.html, #osap-boot). On Thailand:
// 1. the loading screen: the logo does not move, the bar fills to 100 % as the cover lifts, and the script count is kept for
//    the next start;
// 2. a data-hold button: a plain click does nothing and shows the hint; a hold let go early drains back and does nothing; a
//    full hold acts once; holding Enter acts once, a quick Enter does not; a click with no pointer behind it (a screen
//    reader's activate) asks the browser's confirm box instead, and only a yes acts;
// 3. OSAP_HOLD.ask(): Escape and Cancel answer no, a full hold answers yes, and focus goes back where it was;
// 4. Erase this device: its button is a hold button, and a plain click erases nothing;
// 5. OSAP_PROGRESS: the button is disabled, says the stage and fills to the share given; done() says Done and then turns the
//    button back as it was; fail() turns it back at once.
// The page throws nothing. External hosts are blocked. Run from the repo root: node tests/hold_smoke.mjs   (needs playwright)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".webp": "image/webp" };
const root = process.cwd();
const server = createServer(async (req, res) => {
  const u = new URL(req.url, "http://x");
  const path = normalize(decodeURIComponent(u.pathname)).replace(/^([/\\])+/, "") || "index.html";
  try { const body = await readFile(join(root, path)); res.writeHead(200, { "Content-Type": TYPES[extname(path)] || "application/octet-stream" }); res.end(body); }
  catch { res.writeHead(404); res.end(); }
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const base = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }

const ctx = await browser.newContext({ serviceWorkers: "block", viewport: { width: 1400, height: 900 } });
await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
await ctx.addInitScript(() => { try { localStorage.setItem("osap-home", "map"); } catch (e) {} });
const p = await ctx.newPage(); const errors = []; p.on("pageerror", (e) => errors.push(e.message));
let dialogAnswer = false, dialogs = 0;
p.on("dialog", (d) => { dialogs++; return dialogAnswer ? d.accept() : d.dismiss(); });

// ---------- 1. loading screen ----------
await p.goto(base + "#timeline", { waitUntil: "commit" });
await p.waitForSelector("#osap-boot .ob-logo", { state: "attached", timeout: 30000 });
const boot0 = await p.evaluate(() => {
  const lg = document.querySelector("#osap-boot .ob-logo"), cs = getComputedStyle(lg), st = getComputedStyle(lg.parentNode);
  return { anim: cs.animationName, sanim: st.animationName, coin: !!document.querySelector(".ob-coin"), bar: !!document.querySelector('#osap-boot .ob-bar[role="progressbar"]') };
});
ok(boot0.anim === "none" && boot0.sanim === "none" && !boot0.coin, "the loading logo stands still (no spinning coin)");
ok(boot0.bar, "the loading screen has a progress bar");
await p.waitForFunction(() => window.TSAP && window.OSAP_HOLD && window.OSAP_PROGRESS && document.getElementById("osap-boot").classList.contains("gone"), null, { timeout: 60000 });
await p.waitForFunction(() => document.readyState !== "loading", null, { timeout: 60000 }); /* the cover can lift before the page has read its last script */
const boot1 = await p.evaluate(() => ({ now: +document.querySelector("#osap-boot .ob-bar").getAttribute("aria-valuenow"), n: +localStorage.getItem("osap-boot-n"), scripts: document.scripts.length }));
ok(boot1.now === 100, "the bar is full when the cover lifts (" + boot1.now + ")");
ok(boot1.n > 20 && boot1.n <= boot1.scripts, "the number of scripts read before the cover lifted is kept for the next start (" + boot1.n + ")");
await p.waitForTimeout(1200);
await p.evaluate(() => { if (window.OSAP_TODAY && window.OSAP_TODAY.isOpen()) window.OSAP_TODAY.hide(); }); await p.waitForTimeout(300);

// ---------- 2. a hold button ----------
await p.evaluate(() => {
  window.__n = 0;
  const b = document.createElement("button"); b.id = "hb"; b.type = "button"; b.setAttribute("data-hold", ""); b.setAttribute("data-hold-ask", "Really?");
  b.textContent = "Hold to delete"; b.style.cssText = "position:fixed;left:300px;top:300px;z-index:2147483000;padding:12px 20px;background:#c92a2a;color:#fff";
  document.body.appendChild(b);
  document.body.addEventListener("click", (e) => { if (e.target.id === "hb") window.__n++; });
});
const n = () => p.evaluate(() => window.__n);
const fillOf = () => p.evaluate(() => +(document.getElementById("hb").style.getPropertyValue("--hold") || 0));
await p.click("#hb");
ok((await n()) === 0, "a plain click does nothing");
ok(await p.evaluate(() => { const t = document.querySelector(".hld-tip"); return !!t && !t.hidden && /Hold the button/.test(t.textContent); }), "a plain click shows the hint");
const bb = await p.locator("#hb").boundingBox();
await p.mouse.move(bb.x + 20, bb.y + 10); await p.mouse.down(); await p.waitForTimeout(450);
const mid = await fillOf(); await p.mouse.up(); await p.waitForTimeout(700);
ok(mid > 0.2 && mid < 0.8, "the fill grows while held (" + mid + ")");
ok((await n()) === 0 && (await fillOf()) === 0, "let go early: it drains back and nothing happens");
await p.mouse.down(); await p.waitForTimeout(1300); await p.mouse.up(); await p.waitForTimeout(200);
ok((await n()) === 1, "a full hold acts once (" + (await n()) + ")");
await p.mouse.move(1, 1);
await p.focus("#hb"); await p.keyboard.press("Enter"); await p.waitForTimeout(500);
ok((await n()) === 1, "a quick Enter does nothing");
await p.keyboard.down("Enter"); await p.waitForTimeout(1300); await p.keyboard.up("Enter"); await p.waitForTimeout(200);
ok((await n()) === 2, "holding Enter acts once (" + (await n()) + ")");
dialogAnswer = false; await p.evaluate(() => document.getElementById("hb").click()); await p.waitForTimeout(200);
ok(dialogs === 1 && (await n()) === 2, "a click with no pointer asks the browser's confirm box; no means nothing happens");
dialogAnswer = true; await p.evaluate(() => document.getElementById("hb").click()); await p.waitForTimeout(200);
ok(dialogs === 2 && (await n()) === 3, "and yes acts once");

// ---------- 3. ask() ----------
await p.evaluate(() => { const i = document.createElement("input"); i.id = "hfocus"; i.style.cssText = "position:fixed;left:10px;top:10px;z-index:2147483000"; document.body.appendChild(i); i.focus(); });
await p.evaluate(() => { window.__a = "pending"; window.OSAP_HOLD.ask("Delete the workspace \"<b>x</b>\"?", { go: "Delete", detail: "Export it first." }).then((v) => { window.__a = v; }); });
const dlg = await p.evaluate(() => { const d = document.getElementById("hlddlg"); return { shown: !d.hidden, text: d.querySelector(".hld-m").textContent, bold: !!d.querySelector(".hld-m b"), go: d.querySelector('[data-hld="go"]').textContent, focus: document.activeElement === d.querySelector('[data-hld="go"]') }; });
ok(dlg.shown && /<b>x<\/b>/.test(dlg.text) && !dlg.bold, "ask() shows the message as text, never as markup");
ok(dlg.go === "Hold to delete" && dlg.focus, "ask() focuses its hold button, labelled Hold to delete");
await p.keyboard.press("Escape"); await p.waitForTimeout(100);
ok((await p.evaluate(() => window.__a)) === false && await p.evaluate(() => document.getElementById("hlddlg").hidden && document.activeElement.id === "hfocus"), "Escape answers no, closes it and puts focus back");
await p.evaluate(() => { window.__a = "pending"; window.OSAP_HOLD.ask("Remove?", { go: "Remove" }).then((v) => { window.__a = v; }); });
await p.click('#hlddlg [data-hld="no"]'); await p.waitForTimeout(100);
ok((await p.evaluate(() => window.__a)) === false, "Cancel answers no");
await p.evaluate(() => { window.__a = "pending"; window.OSAP_HOLD.ask("Remove?", { go: "Remove" }).then((v) => { window.__a = v; }); });
await p.click('#hlddlg [data-hld="go"]'); await p.waitForTimeout(300);
ok((await p.evaluate(() => window.__a)) === "pending", "a plain click on its hold button answers nothing yet");
await p.click('#hlddlg [data-hld="go"]', { delay: 1300 }); await p.waitForTimeout(200);
ok((await p.evaluate(() => window.__a)) === true, "a full hold answers yes");

// ---------- 4. Erase this device ----------
await p.evaluate(() => { localStorage.setItem("hold-keep", "1"); window.OSAP_WIPE.open(); });
const wb = await p.evaluate(() => { const b = document.querySelector('#wipedlg [data-wipe="go"]'); return { hold: b.hasAttribute("data-hold"), text: b.textContent }; });
ok(wb.hold && wb.text === "Hold to erase", "Erase this device's button is a hold button");
await p.click('#wipedlg [data-wipe="go"]'); await p.waitForTimeout(800);
ok(await p.evaluate(() => localStorage.getItem("hold-keep") === "1" && !document.getElementById("wipedlg").hidden), "a plain click on it erases nothing");
await p.click('#wipedlg [data-wipe="no"]');

// ---------- 5. button to progress ----------
await p.evaluate(() => { const b = document.createElement("button"); b.id = "prgb"; b.type = "button"; b.innerHTML = "<span>Export PDF</span>"; b.style.cssText = "position:fixed;left:300px;top:400px;z-index:2147483000"; document.body.appendChild(b); window.__pg = window.OSAP_PROGRESS(b); window.__pg.step(0.5, "Loading map tiles 3 of 6…"); });
await p.waitForTimeout(450);
const pg1 = await p.evaluate(() => { const b = document.getElementById("prgb"); return { dis: b.disabled, text: b.textContent, prog: b.style.getPropertyValue("--prog"), busy: b.getAttribute("aria-busy"), img: getComputedStyle(b).backgroundImage }; });
ok(pg1.dis && pg1.busy === "true" && pg1.text === "Loading map tiles 3 of 6…", "the button is disabled and says the stage");
ok(pg1.prog === "0.5" && /gradient/.test(pg1.img), "the button fills to the share given (" + pg1.prog + ")");
await p.evaluate(() => window.__pg.step(null, "Opening print…"));
ok((await p.evaluate(() => document.getElementById("prgb").style.getPropertyValue("--prog"))) === "0.5", "a stage of unknown length keeps the fill where it is");
await p.evaluate(() => window.__pg.done());
ok((await p.evaluate(() => document.getElementById("prgb").textContent)) === "Done", "done() says Done");
await p.waitForTimeout(1700);
const pg2 = await p.evaluate(() => { const b = document.getElementById("prgb"); return { dis: b.disabled, html: b.innerHTML, cls: b.className }; });
ok(!pg2.dis && pg2.html === "<span>Export PDF</span>" && !/prg-/.test(pg2.cls), "then the button turns back as it was");
await p.evaluate(() => { const g = window.OSAP_PROGRESS(document.getElementById("prgb")); g.step(0.3, "Working…"); g.fail(); });
ok(await p.evaluate(() => { const b = document.getElementById("prgb"); return !b.disabled && b.textContent === "Export PDF"; }), "fail() turns it back at once");

ok(errors.length === 0, "no page errors " + errors.slice(0, 3).join(" | "));
await ctx.close();
await browser.close(); server.close();
console.log(fails ? fails + " failed" : "all passed");
process.exit(fails ? 1 : 0);
