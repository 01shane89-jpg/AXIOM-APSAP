// Headless check of the team safety check-in (assets/osap-team.js): opt-in only, call signs only, sealed under the team's key.
// Browser profiles stand in for the team's owner (the lead), an editor and a viewer, with a stand-in Nostr relay that refuses
// bad signatures (never the real relays). Nothing is sent before the editor turns check-ins on; "I'm safe" without a position
// carries only call sign, state and time; "Need help" with the position box ticked carries the position rounded; the lead sees
// both in the team panel and the second on the map as a friend-frame symbol with the call sign, in its own pane that conflict
// tabs keep; a plain member's map shows none; a viewer cannot check in; Stop checking in takes the member off the lead's map;
// nothing readable reaches the relay; the panel fits a phone.
// Run from the repo root: node tests/team_checkin_smoke.mjs   (needs the playwright package and Chromium; OUT=dir saves screenshots)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { createRequire } from "node:module";
import { chromium } from "playwright";
const C = createRequire(import.meta.url)("../assets/osap-sync.js");
const OUT = process.env.OUT || "";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml" };
const root = process.cwd();
const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^([/\\])+/, "") || "index.html";
  try { const body = await readFile(join(root, path)); res.writeHead(200, { "Content-Type": TYPES[extname(path)] || "application/octet-stream" }); res.end(body); }
  catch { res.writeHead(404); res.end(); }
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const base = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
let fails = 0;
function ok(c, m, x) { console.log((c ? "PASS " : "FAIL ") + m + (x === undefined ? "" : " " + JSON.stringify(x))); if (!c) fails++; }

/* ---------- the stand-in relay: checks each event's id and signature, keeps the newest per author and name ---------- */
const RELAY = "wss://relay.test/", store = new Map(), seen = [], refused = [];
let nCtx = 0;
function keep(e) { const d = (e.tags.find((t) => t[0] === "d") || [])[1] || "", k = e.pubkey + ":" + e.kind + ":" + d, old = store.get(k); if (!old || e.created_at >= old.created_at) store.set(k, e); }
function relayFor(ctx, dev) {
  return ctx.routeWebSocket(RELAY, (ws) => {
    ws.onMessage(async (m) => {
      let a; try { a = JSON.parse(m); } catch { return; }
      if (a[0] === "EVENT") {
        const e = a[1];
        if (!(await C.checkEvent(e, e.pubkey))) { refused.push(e); ws.send(JSON.stringify(["OK", e && e.id, false, "invalid: bad signature"])); return; }
        seen.push({ e, dev }); keep(e);
        ws.send(JSON.stringify(["OK", e.id, true, ""]));
      } else if (a[0] === "REQ") {
        const f = a[2];
        for (const e of store.values()) if ((!f.authors || f.authors.includes(e.pubkey)) && (!f.kinds || f.kinds.includes(e.kind))) ws.send(JSON.stringify(["EVENT", a[1], e]));
        ws.send(JSON.stringify(["EOSE", a[1]]));
      }
    });
  });
}

async function ready(p) { await p.waitForFunction(() => window.OSAP_TEAM && window.OSAP_WS && window.__asapMap, null, { timeout: 30000 }); await p.waitForTimeout(400); }
async function device(seed, vp, url) {
  const ctx = await browser.newContext({ viewport: vp || { width: 1200, height: 800 }, serviceWorkers: "block" });
  const dev = ++nCtx;
  await relayFor(ctx, dev);
  await ctx.grantPermissions(["clipboard-read", "clipboard-write"], { origin: base });
  const p = await ctx.newPage(); const errs = []; p.on("pageerror", (e) => errs.push(e.message));
  p.on("dialog", (d) => d.accept());
  await p.addInitScript((S) => {
    window.OSAP_SYNC_RELAYS = ["wss://relay.test/"]; window.OSAP_TEAM_RELAYS = ["wss://relay.test/"];
    if (!sessionStorage.getItem("seeded")) { sessionStorage.setItem("seeded", "1"); localStorage.setItem("osap-home", "map"); sessionStorage.setItem("osap-today", "0"); for (const k in S) localStorage.setItem(k, S[k]); }
  }, seed);
  await p.goto(url || base + "#th/map"); await ready(p);
  return { ctx, p, errs, dev };
}
const tid = (D) => D.p.evaluate(() => (OSAP_TEAM.list()[0] || {}).id);
async function synced(D) {
  const id = await tid(D);
  await D.p.waitForFunction((id) => !OSAP_TEAM.status(id).busy, id, { timeout: 30000 });
  return D.p.evaluate((id) => OSAP_TEAM.syncNow(id), id);
}
const ptsIn = (D, wsName) => D.p.evaluate((n) => {
  const r = JSON.parse(localStorage.getItem("osap-ws")), w = r.list.find((x) => x.name === n);
  const raw = w.id === r.active ? localStorage.getItem("osap-atak-pts") : (JSON.parse(localStorage.getItem("osap-ws-data-" + w.id) || "{}").keys || {})["osap-atak-pts"];
  return JSON.parse(raw || "[]").map((p) => p.id + ":" + p.n + ":" + (p.addedBy || "")).sort();
}, wsName);

const T = createRequire(import.meta.url)("../assets/osap-team.js");
/* the check-ins on the relay, opened with the team's key from the editor link (as any member could) */
async function relayCheckins(code) {
  const m = T.decode(code), K = await T.teamKeys(m), out = [];
  for (const e of store.values()) {
    if (e.pubkey !== m.pk) continue;
    const d = (e.tags.find((t) => t[0] === "d") || [])[1];
    const p = await C.open(K, d, e.content, 8e6).catch(() => null);
    if (p && p.type === "checkin") out.push(p);
  }
  return out;
}

/* ---------- the lead makes a team ---------- */
const A = await device({ "osap-atak-pts": JSON.stringify([{ id: "pt-a1", n: "Alpha CP", lat: 6.54, lon: 101.25, cc: "th" }]) });
await A.p.evaluate(() => OSAP_WS.open());
await A.p.click("#wsdlg [data-tm-share]");
await A.p.waitForSelector("#teamdlg:not([hidden]) [data-tm-make]");
await A.p.fill("#teamdlg [data-tm-name]", "Ops North");
await A.p.fill("#teamdlg [data-tm-call]", "LEAD 6");
await A.p.click("[data-tm-make]");
await A.p.waitForSelector("#teamdlg [data-tm-copy=v]", { timeout: 30000 });
const aId = await tid(A);
await A.p.waitForFunction((id) => OSAP_TEAM.status(id).last && OSAP_TEAM.status(id).last.ok, aId, { timeout: 30000 });
const editorLink = await A.p.inputValue('#teamdlg input[aria-label="Editor link"]'), viewerLink = await A.p.inputValue('#teamdlg input[aria-label="Viewer link"]');
const ecode = editorLink.split("#team=")[1];
ok(/Safety check-in/.test(await A.p.textContent("#teamdlg")) && /No check-ins yet/.test(await A.p.textContent("#teamdlg")), "the lead's panel has a Safety check-in section, empty");
ok(await A.p.evaluate(() => !document.querySelector("#atk-tools [data-atk=checkin]")), "no new toolbar button");

/* ---------- an editor joins on a phone: check-ins are off until turned on ---------- */
const B = await device({}, { width: 390, height: 844 }, editorLink);
await B.ctx.grantPermissions(["geolocation"], { origin: base });
await B.ctx.setGeolocation({ latitude: 6.5432178, longitude: 101.2345678, accuracy: 10 });
await B.p.waitForSelector("#teamdlg:not([hidden]) [data-tm-join]", { timeout: 15000 });
await B.p.fill("#teamdlg [data-tm-call]", "RAVEN 2"); await B.p.click("[data-tm-join]");
await B.p.waitForSelector("#teamdlg [data-tm-ci-on]", { timeout: 30000 });
const bId = await tid(B);
await B.p.waitForFunction((id) => OSAP_TEAM.status(id).last && OSAP_TEAM.status(id).last.ok, bId, { timeout: 30000 });
ok(/Off\. If you turn it on/.test(await B.p.textContent("#teamdlg [data-tm-ci]")) && !(await B.p.locator("#teamdlg [data-tm-ci=safe]").count()), "check-ins start off: no I'm safe button until turned on");
ok(!(await B.p.isChecked("#teamdlg [data-tm-ci-pos]")), "Include my position starts unticked");
ok((await relayCheckins(ecode)).length === 0, "nothing is sent before opting in");
const early = await B.p.evaluate((id) => OSAP_TEAM.checkIn(id, "safe").then(() => "sent", (e) => e.message), bId);
ok(/Turn on/.test(early) && (await relayCheckins(ecode)).length === 0, "a check-in is refused before opting in", early);

await B.p.click("#teamdlg [data-tm-ci-on]");
await B.p.waitForSelector("#teamdlg [data-tm-ci=safe]");
const fit = await B.p.evaluate(() => { const b = document.querySelector("#teamdlg .cbox").getBoundingClientRect(), d = document.querySelector("#teamdlg"), s = document.querySelector("#teamdlg [data-tm-ci=safe]").getBoundingClientRect(); return { l: b.left, r: b.right, sw: d.scrollWidth, cw: d.clientWidth, h: s.height }; });
ok(fit.l >= 0 && fit.r <= 390 && fit.sw <= fit.cw && fit.h >= 44, "phone: the panel fits and the check-in buttons are easy to tap", fit);
await B.p.click("#teamdlg [data-tm-ci=safe]");
await B.p.waitForFunction(() => /Checked in: SAFE/.test(document.querySelector("#teamdlg").textContent), null, { timeout: 20000 });
let rc = await relayCheckins(ecode);
ok(rc.length === 1 && rc[0].call === "RAVEN 2" && rc[0].s === "safe" && !("lat" in rc[0]) && Object.keys(rc[0]).sort().join() === "at,call,s,type,v", "I'm safe without a position: only call sign, state and time", rc);
if (OUT) await B.p.screenshot({ path: OUT + "/checkin-member.png" });

/* the lead syncs: the member is listed, but not on the map (no position) */
await synced(A);
let ci = await A.p.evaluate((id) => OSAP_TEAM.checkins(id), aId);
ok(ci.some((c) => c.call === "RAVEN 2" && c.s === "safe" && c.lat == null), "the lead has RAVEN 2: SAFE", ci);
await A.p.evaluate((id) => OSAP_TEAM.open("team", id), aId);
ok(/RAVEN 2 SAFE/.test(await A.p.textContent("#teamdlg [data-tm-ci-list]")) && /no position sent/.test(await A.p.textContent("#teamdlg [data-tm-ci-list]")), "the lead's panel lists it, no position");
ok(await A.p.locator(".leaflet-tmsafepane-pane .leaflet-marker-icon").count() === 0, "nothing on the map without a position");

/* ---------- Need help, with the position box ticked ---------- */
await B.p.check("#teamdlg [data-tm-ci-pos]");
await B.p.click("#teamdlg [data-tm-ci=help]");
await B.p.waitForFunction(() => /Checked in: NEEDS HELP/.test(document.querySelector("#teamdlg").textContent), null, { timeout: 20000 });
rc = await relayCheckins(ecode);
ok(rc.length === 1 && rc[0].s === "help" && rc[0].lat === 6.5432 && rc[0].lon === 101.2346, "Need help replaces the older check-in and carries the position, rounded", rc);
ok(await B.p.evaluate(() => { for (let i = 0; i < localStorage.length; i++) if (/6\.543|101\.234/.test(localStorage.getItem(localStorage.key(i)))) return false; return true; }), "the position is not kept on the member's device");
await synced(B);
ok(await B.p.locator(".leaflet-tmsafepane-pane .leaflet-marker-icon").count() === 0, "a member who is not the lead sees no check-ins on the map");

await synced(A);
await A.p.waitForFunction(() => document.querySelectorAll(".leaflet-tmsafepane-pane .leaflet-marker-icon").length === 1, null, { timeout: 10000 });
const mk = await A.p.evaluate(() => { const m = document.querySelector(".leaflet-tmsafepane-pane .leaflet-marker-icon"); return { cls: m.className, text: m.textContent, img: !!m.querySelector("img") }; });
ok(/msk-tm_help/.test(mk.cls) && /RAVEN 2 HELP/.test(mk.text) && mk.img, "the lead's map shows RAVEN 2 with the help symbol (friend frame) and call sign label", mk);
ok(/NEEDS HELP/.test(await A.p.textContent("#teamdlg [data-tm-ci-list]")) && await A.p.locator("#teamdlg [data-tm-ci-go]").count() === 1, "the lead's panel lists NEEDS HELP with Show");
if (OUT) await A.p.screenshot({ path: OUT + "/checkin-lead-panel.png" });
await A.p.click("#teamdlg [data-tm-ci-go]");
await A.p.evaluate(() => { if (window.OSAP_WS && OSAP_WS.close) OSAP_WS.close(); });
await A.p.waitForTimeout(600);
const c = await A.p.evaluate(() => { const z = __asapMap.getCenter(); return [z.lat, z.lng, __asapMap.getZoom()]; });
ok(Math.abs(c[0] - 6.5432) < 0.01 && Math.abs(c[1] - 101.2346) < 0.01 && c[2] >= 13, "Show moves the map to the member", c);
/* opened through Leaflet (a toast or the panel closing can sit over the marker for a moment) */
await A.p.evaluate(() => { __asapMap.eachLayer((l) => { if (l.options && l.options.pane === "tmsafepane" && l.openPopup) l.openPopup(); }); });
await A.p.waitForTimeout(500);
const pop = await A.p.evaluate(() => [...document.querySelectorAll(".leaflet-popup-content")].map((e) => e.textContent).join(" | "));
ok(/RAVEN 2.*NEEDS HELP/.test(pop) && /not a report/.test(pop), "its pop-up says who and the state, as the team's own message, not a report", pop);
if (OUT) await A.p.screenshot({ path: OUT + "/checkin-lead-map.png" });
ok(await A.p.evaluate(() => getComputedStyle(document.querySelector(".leaflet-tmsafepane-pane")).visibility) === "visible", "the check-in pane is visible");
ok(/"tmsafepane"/.test(await readFile(join(root, "assets/osap-conflicts.js"), "utf8")), "conflict tabs keep the check-in pane");

/* the lead turns the map off and on again */
await A.p.evaluate((id) => OSAP_TEAM.open("team", id), aId);
await A.p.uncheck("#teamdlg [data-tm-ci-map]");
ok(await A.p.locator(".leaflet-tmsafepane-pane .leaflet-marker-icon").count() === 0, "Show check-ins on my map off: the marker goes");
await A.p.check("#teamdlg [data-tm-ci-map]");
ok(await A.p.locator(".leaflet-tmsafepane-pane .leaflet-marker-icon").count() === 1, "and comes back");

/* ---------- a viewer cannot check in ---------- */
const V = await device({}, null, viewerLink);
await V.p.waitForSelector("#teamdlg:not([hidden]) [data-tm-join]", { timeout: 15000 });
await V.p.fill("#teamdlg [data-tm-call]", "VIEW 3"); await V.p.click("[data-tm-join]");
await V.p.waitForSelector("#teamdlg [data-tm-ro]", { timeout: 30000 });
const vId = await tid(V);
ok(/Viewer links cannot check in/.test(await V.p.textContent("#teamdlg [data-tm-ci]")) && !(await V.p.locator("#teamdlg [data-tm-ci-on]").count()), "a viewer is told it cannot check in");
const vr = await V.p.evaluate((id) => OSAP_TEAM.checkIn(id, "safe").then(() => "sent", (e) => e.message), vId);
ok(/Viewer links cannot/.test(vr) && (await relayCheckins(ecode)).length === 1, "and a check-in from the viewer is refused", vr);

/* ---------- the member stops: off the lead's map ---------- */
await B.p.click("#teamdlg [data-tm-ci-stop]");
await B.p.waitForFunction(() => /check-ins are off/.test(document.querySelector("#teamdlg").textContent), null, { timeout: 20000 });
rc = await relayCheckins(ecode);
ok(rc.length === 1 && rc[0].s === "off" && !("lat" in rc[0]), "Stop sends a last 'stopped' check-in with no position", rc);
ok(await B.p.locator("#teamdlg [data-tm-ci-on]").count() === 1, "and the member is back to off");
await synced(A);
ok(await A.p.locator(".leaflet-tmsafepane-pane .leaflet-marker-icon").count() === 0, "the member leaves the lead's map");
await A.p.evaluate((id) => OSAP_TEAM.open("team", id), aId);
ok(/RAVEN 2 stopped checking in/.test(await A.p.textContent("#teamdlg [data-tm-ci-list]")), "the lead's list says RAVEN 2 stopped checking in");

/* ---------- privacy ---------- */
const relayText = JSON.stringify([...store.values()]);
ok(!/RAVEN|LEAD 6|checkin|6\.5432|101\.2346|help/.test(relayText), "nothing readable on the relay: no call sign, state or position");
for (const D of [A, B, V]) ok(!D.errs.length, "no page errors", D.errs);

await browser.close(); server.close();
console.log(fails ? fails + " failed" : "all passed");
process.exit(fails ? 1 : 0);
