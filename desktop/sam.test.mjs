// Checks for Sam's panel (sam.js), headless, with a stand-in page and a stand-in Sam (xvfb-run -a node sam.test.mjs).
//  1. a computer without Sam: the window is exactly as before, no strip and no panel
//  2. with Sam: a strip beside OSAP; opening it shows her page beside the map; it stays open after a restart
//  3. OSAP's text goes to her only when "Add what's open" is pressed, and selected words come first
//  4. walls: OSAP's page can't see the panel, her page can reach nothing but her, no camera or microphone
//  5. the map: she can go to a place and switch public layers, and nothing else
//  6. the sandbox: its own storage, nothing saved or sent, wiped on every start, and the real OSAP left as it was
//  7. Sam closing and opening again on another port
import { _electron as electron } from "playwright-core";
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";

const tmp = (n) => fs.mkdtempSync(path.join(os.tmpdir(), n));
let fails = 0;
const ok = (cond, msg) => { console.log(`${cond ? "PASS" : "FAIL"} ${msg}`); if (!cond) fails++; };
const listen = (s) => new Promise((r) => s.listen(0, "127.0.0.1", () => r(s.address().port)));
const until = async (fn, ms = 15000) => { const end = Date.now() + ms; for (;;) { const v = await Promise.resolve().then(fn).catch(() => false); if (v || Date.now() > end) return v; await new Promise((r) => setTimeout(r, 100)); } };

const SITE = `<!doctype html><title>AXIOM OSAP · Japan</title><body style="margin:0"><div id="map" style="height:200px">map</div>
<section id="rv" style="height:200px"><h2>Reports</h2><select><option>All sources</option><option>NOT-CHOSEN</option></select><p id="first">Two ferries stopped near Naha.</p><p hidden>HIDDEN-WORDS</p></section>
<div id="rail-alerts" hidden>OTHER-TAB</div><div id="today" hidden style="position:fixed;inset:0;background:#fff"><h2>Top stories</h2>TODAY-PAGE<button class="tdmap" onclick="this.parentNode.hidden=true">Map</button></div>
<button data-atk="search" onclick="srch.hidden=false">Search</button>
<div id="srch" hidden><input id="srch-q"><button data-sx onclick="srch.hidden=true">x</button><ul id="srch-list"></ul><p class="srch-st"></p></div>
<div id="ml-panel"><label><input type="checkbox" data-trf="sea">Ships</label><label><input type="checkbox" data-trf="air" disabled>Air</label>
<div data-tier-need="full"><input type="checkbox" data-mm="on"></div><div id="ml-locked"><input type="checkbox" data-wg="sea"><input type="checkbox" data-gnss="on"></div></div>
<script>const went = []; const q = document.getElementById("srch-q"), list = document.getElementById("srch-list"), st = document.querySelector(".srch-st");
q.addEventListener("input", () => { list.innerHTML = '<li data-i="0" data-g="tool"><b>Settings</b></li>'; st.textContent = "Searching"; setTimeout(() => { if (/nowhere/.test(q.value)) st.textContent = 'No places found for "x".'; else list.innerHTML += '<li data-i="1"><b>Naha</b><span>Okinawa, Japan</span></li>'; }, 300); });
list.addEventListener("click", (e) => { went.push(e.target.closest("li").dataset.i + " " + q.value); srch.hidden = true; });</script></body>`;
const posts = [];
const site = http.createServer((q, r) => { if (q.method !== "GET") posts.push(`${q.method} ${q.url}`); r.writeHead(200, { "content-type": "text/html; charset=utf-8" }); r.end(SITE); });
const url = `http://127.0.0.1:${await listen(site)}/`;
const outside = http.createServer((q, r) => { hits++; r.writeHead(200, { "access-control-allow-origin": "*" }); r.end("x"); });
let hits = 0;
const outsideUrl = `http://127.0.0.1:${await listen(outside)}/`;

const SAM = `<!doctype html><meta name="axiom-token" content="t"><title>Sam</title><script>const got = []; const AxiomOsap = { add: (i) => { got.push(i); return true; } }; let toast = ""; const showToast = (t) => { toast = t; };</script>`;
async function openSam(home) {
  const s = http.createServer((q, r) => { r.writeHead(200, { "content-type": "text/html" }); r.end(SAM); });
  const port = await listen(s);
  fs.writeFileSync(path.join(home, "panel.json"), JSON.stringify({ port, pid: 1 }));
  return { port, close: () => new Promise((r) => { s.closeAllConnections(); s.close(r); }) };
}
async function start(dir, home) {
  const app = await electron.launch({ args: ["--no-sandbox", `--user-data-dir=${dir}`, import.meta.dirname], env: { ...process.env, OSAP_URL: url, OSAP_NO_UPDATE: "1", AXIOM_AI_ENGINE_HOME: home } });
  await app.evaluate(({ shell }) => { shell.openExternal = async () => {}; });
  const at = (test) => until(() => app.windows().find((w) => test(w.url())));
  const page = await at((u) => u.startsWith(url));
  await page.waitForLoadState("load");
  return { app, page, at };
}
const isShell = (u) => u.endsWith("/sam.html");

try {
  // 1
  {
    const { app, page } = await start(tmp("osap-nosam-"), path.join(tmp("none-"), "missing"));
    await page.waitForTimeout(1500);
    const wide = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getContentSize()[0]);
    ok(app.windows().length === 1, `without Sam there is only OSAP (${app.windows().length} page)`);
    ok(Math.abs(await page.evaluate(() => innerWidth) - wide) <= 1, "without Sam OSAP fills the window");
    await app.close();
  }

  // 2
  const dir = tmp("osap-sam-"), home = tmp("samhome-");
  let { app, page, at } = await start(dir, home);
  let shell = await at(isShell);
  ok(shell && await shell.isVisible("#tab") && !(await shell.isVisible("#bar")), "with Sam there is a closed strip");
  const full = await until(async () => { const w = await page.evaluate(() => innerWidth); return w > 480 && w; });
  ok(await until(async () => await app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0].getContentSize()[0]) - await page.evaluate(() => innerWidth) === 36), "the strip takes 36 and OSAP has the rest");
  ok(await until(() => app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0].getTitle() === "AXIOM OSAP · Japan")), "the window still carries OSAP's title");
  await shell.click("#tab");
  ok(await until(() => shell.isVisible("#wait")), "opened while she is closed: it says so");
  let sam = await openSam(home);
  const isSam = (u) => u === `http://127.0.0.1:${sam.port}/osap.html`;
  let her = await at(isSam);
  ok(her, "she appears by herself once she is open");
  ok(await until(() => shell.evaluate(() => document.getElementById("wait").hidden && !document.getElementById("add").disabled)), "the strip has her name and its button on");
  const narrow = await until(async () => { const w = await page.evaluate(() => innerWidth); return w < full && w; });
  ok(full - narrow === 380 - 36, `OSAP makes room for her (${full} to ${narrow} wide)`);

  await app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0].setContentSize(700, 600));
  ok(await until(async () => await page.evaluate(() => innerWidth) === 700), "in a small window she lies over OSAP instead of squeezing it");
  await app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0].setContentSize(1280, 800));
  await app.evaluate(({ Menu, BaseWindow }) => { Menu.getApplicationMenu().items[1].submenu.items.find((i) => i.label === "Reload").click(undefined, BaseWindow.getAllWindows()[0]); });
  ok(await until(() => page.evaluate(() => performance.getEntriesByType("navigation")[0].type === "reload")), "Reload in the menu reloads OSAP");

  const mode = (on) => page.evaluate((v) => localStorage.setItem("osap-protect", v), on).then(() => app.evaluate(({ BaseWindow }, [file, origin]) => process.mainModule.require(file).protectedMode(BaseWindow.getAllWindows()[0], origin), [path.join(import.meta.dirname, "update.js"), new URL(url).origin]));
  ok(await mode("1") === true && await mode("0") === false, "the updater still sees OSAP's Protected mode");

  // 3
  await page.waitForTimeout(3000);
  ok(await her.evaluate(() => got.length) === 0, "nothing reaches her before the button is pressed");
  await shell.click("#add");
  let got = await until(() => her.evaluate(() => got[0]));
  ok(got && /Two ferries stopped near Naha/.test(got.text) && /Japan/.test(got.title), `the open list goes to her ("${got && got.title}")`);
  ok(got && !/HIDDEN-WORDS|OTHER-TAB|NOT-CHOSEN/.test(got.text) && /All sources/.test(got.text), "hidden text, closed tabs and choices not made stay out");
  await page.evaluate(() => getSelection().selectAllChildren(document.getElementById("first")));
  await shell.click("#add");
  got = await until(() => her.evaluate(() => got[1]));
  ok(got && got.text === "Two ferries stopped near Naha.", "selected words go on their own");
  await page.evaluate(() => { getSelection().removeAllRanges(); document.getElementById("today").hidden = false; });
  await shell.click("#add");
  got = await until(() => her.evaluate(() => got[2]));
  ok(got && /TODAY-PAGE/.test(got.text) && !/ferries/.test(got.text), "with the Today page on top, what it covers stays out");
  await page.evaluate(() => { document.getElementById("today").hidden = true; document.getElementById("rv").hidden = true; document.getElementById("rv").style.display = "none"; });
  await shell.click("#add");
  ok(await until(() => her.evaluate(() => /no text open/.test(toast) && got.length === 3)), "nothing open: she says so and gets nothing");

  // 4
  ok(await page.evaluate(() => typeof window.samPanel === "undefined" && typeof window.require === "undefined"), "OSAP's page has no way to the panel");
  ok(await her.evaluate(() => typeof window.samPanel === "undefined" && typeof window.require === "undefined"), "her page has no way to the program but the map's");
  const out = await her.evaluate((u) => fetch(u).then(() => "reached", () => "refused"), outsideUrl);
  ok(out === "refused" && hits === 0, `her page can't reach any other address (${out})`);
  const perms = await her.evaluate(async () => ({ mic: (await navigator.permissions.query({ name: "microphone" })).state, geo: (await navigator.permissions.query({ name: "geolocation" })).state }));
  ok(perms.mic === "denied" && perms.geo === "denied", `no microphone or location for her page (${JSON.stringify(perms)})`);

  // 5
  const move = (c) => her.evaluate((x) => samMap.run(x), c);
  const box = (sel) => page.evaluate((x) => document.querySelector(x).checked, sel);
  const req = createRequire(import.meta.url), { LAYERS } = req("./sam-map.js"), pub = req("../assets/osap-layersync.js");
  ok(Object.values(LAYERS).every((id) => pub.ok(id)), `every layer she may ask for is on OSAP's public list (${Object.keys(LAYERS).length})`);
  ok((await her.evaluate(() => samMap.layers())).length === 0 && /only moves in the sandbox/.test((await move({ action: "show", layer: "ships" })).text) && !(await page.evaluate(() => document.querySelector("[data-trf=sea]").checked)), "outside the sandbox she is offered nothing, and the real map doesn't move");
  await page.evaluate(() => { localStorage.setItem("osap-auth", "MINE"); localStorage.setItem("osap-places", "REAL"); });
  const real = page;
  await shell.click("#box");
  const isBox = (w) => w !== real && w.url().startsWith(url) && !w.url().endsWith("/sw.js");
  const sand = await until(async () => { const w = app.windows().find(isBox); return w && await w.evaluate(() => !!document.getElementById("ml-panel")) && w; });
  ok(!!sand, "the sandbox opens");
  page = sand;
  ok(JSON.stringify(await her.evaluate(() => samMap.layers())) === JSON.stringify(Object.keys(LAYERS)), "in it she is told which layers there are");
  await page.evaluate(() => { document.getElementById("today").hidden = false; });
  let said = await move({ action: "go", place: " Naha,\n Japan " });
  ok(said.ok && said.text === "Moved the map to Naha, Okinawa, Japan." && await page.evaluate(() => went.join()) === "1 Naha, Japan" && await page.evaluate(() => today.hidden), `she goes to a place, past the Today page, and never to a tool with that name (${said.text})`);
  said = await move({ action: "go", place: "nowhere" });
  ok(!said.ok && /no such place/.test(said.text) && await page.evaluate(() => srch.hidden && went.length === 1), "a place that isn't found moves nothing and the search closes");
  said = await move({ action: "show", layer: "ships" });
  ok(said.ok && await box("[data-trf=sea]"), said.text);
  ok((await move({ action: "show", layer: "ships" })).text.includes("already on") && await box("[data-trf=sea]"), "asking again doesn't switch it off");
  ok((await move({ action: "hide", layer: "ships" })).ok && !(await box("[data-trf=sea]")), "and off again");
  for (const [layer, sel] of [["air traffic", "[data-trf=air]"], ["military installations", "[data-mm]"], ["sea warnings", "[data-wg=sea]"]]) ok(!(await move({ action: "show", layer })).ok && !(await box(sel)), `${layer}: a switch that is off limits on this account stays as it is`);
  const no = [{ action: "show", layer: "gnss:on" }, { action: "show", layer: "constructor" }, { action: "show", layer: "__proto__" }, { action: "eval", place: "Naha" }, { action: "go", place: "x".repeat(81) }, { action: "go" }, null, "go"];
  ok((await Promise.all(no.map(move))).every((a) => !a.ok) && !(await box("[data-gnss]")) && await page.evaluate(() => went.length) === 1, "anything else is refused, a locked layer's name included");
  ok(await page.evaluate(() => typeof window.samMap === "undefined") && await shell.evaluate(() => typeof window.samMap === "undefined"), "only her page has the map's two calls");

  // 6
  const keys = () => page.evaluate(() => [localStorage.getItem("osap-auth"), localStorage.getItem("osap-places")]);
  ok(JSON.stringify(await keys()) === "[null,null]", "the real OSAP's sign-in and places aren't in it");
  const band = await at((u) => u.endsWith("/sandbox.html"));
  ok(await app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0].getTitle()) === "Sandbox · AXIOM OSAP · Japan", "the window says Sandbox");
  const send = (method, to) => page.evaluate(([m, u]) => fetch(u, { method: m, ...(m === "POST" ? { body: "x" } : {}) }).then(() => "sent", () => "stopped"), [method, to]);
  const tried = [];
  for (const [m, u] of [["POST", "/api/osap-account"], ["PUT", "/.netlify/identity/user"], ["DELETE", "/api/osap-push"], ["POST", "/api/osap-cases"], ["POST", outsideUrl], ["POST", "/.netlify/identity/signup"]]) tried.push(await send(m, u));
  ok(tried.every((t) => t === "stopped") && posts.length === 0 && hits === 0, `nothing can be saved, sent or shared from it (${tried.join()})`);
  ok(await send("POST", "/.netlify/identity/token") === "sent" && await send("GET", "/data/x.json") === "sent", "signing in and reading still work");
  ok(await page.evaluate(() => new Promise((r) => navigator.geolocation.getCurrentPosition(() => r(false), () => r(true)))) && await page.evaluate(() => window.open("/x") === null), "no location and no second window there");
  await page.evaluate(() => { localStorage.setItem("osap-auth", "HERS"); localStorage.setItem("osap-places", "PRACTICE"); return new Promise((r) => { const q = indexedDB.open("practice"); q.onsuccess = () => { q.result.close(); r(); }; }); });
  await band.click("#again");
  ok(await until(async () => JSON.stringify(await keys()) === '["HERS",null]' && await page.evaluate(() => !!document.getElementById("ml-panel"))) && await page.evaluate(async () => (await indexedDB.databases()).length) === 0, "Start again wipes it and keeps its sign-in");
  await page.evaluate(() => localStorage.setItem("osap-places", "PRACTICE"));
  await band.click("#leave");
  ok(await until(() => !app.windows().find(isBox)), "leaving closes it");
  page = real;
  ok(JSON.stringify(await keys()) === '["MINE","REAL"]' && !(await box("[data-trf=sea]")) && await page.evaluate(() => went.length) === 0, "the real OSAP is as it was: its sign-in, its places and its map");
  ok((await her.evaluate(() => samMap.layers())).length === 0, "and she has no map again");
  await shell.click("#box");
  page = await until(async () => { const w = app.windows().find(isBox); return w && await w.evaluate(() => !!document.getElementById("ml-panel")) && w; });
  ok(JSON.stringify(await keys()) === '["HERS",null]', "opened again it is empty, and still signed in");
  await shell.click("#box");
  await until(() => !app.windows().find(isBox));
  page = real;

  // 7
  await sam.close();
  ok(await until(() => shell.isVisible("#wait")), "she closes: the panel says so");
  sam = await openSam(home);
  her = await at(isSam);
  ok(her, "she opens again on another port and comes back");
  await app.close();
  ({ app, page, at } = await start(dir, home));
  shell = await at(isShell);
  ok(await at(isSam) && await until(() => shell.isVisible("#bar")), "the panel is still open after a restart");
  await shell.click("#close");
  ok(await until(async () => await page.evaluate(() => innerWidth) === full && await shell.isVisible("#tab")), "closed again, OSAP has its room back");
  await app.close();
  await sam.close();
} catch (e) { console.log("FAIL", e.stack || e.message); fails++; }
site.close(); outside.close();
console.log(fails ? `${fails} failed` : "all passed");
process.exit(fails ? 1 : 0);
