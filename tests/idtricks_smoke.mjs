// Headless check of "Identity tricks (spoofing)" (assets/osap-idtricks.js, rules idtrick-v4, owner only, MASINT section).
// The two sealed files (locked/live-air/ids.json, locked/live-ais/ids.json) are replaced by made-up files built here with
// stand-in IDs; every other outside host is blocked.
//   - The row sits in Map overlays > MASINT with its own switch, off by default, and nothing is fetched until it is switched on.
//   - Switched on: the aircraft file (planted case fired) draws its events; a call sign carrying markup is shown as text;
//     the pop-up gives possible reasons and the caveat.
//   - The ship file whose planted case did NOT fire: its events are not drawn and the row says why.
//   - Dark fleet: as the owner (netlify/functions/osap-darkfleet.mjs run for real behind a route, in-memory store), the pop-up
//     offers "Add to Dark fleet", which needs a reason, and the entry keeps the flag with this file as its source.
//   - Files missing: the row says it could not load, and the page has no errors.
//   - Not the owner (the app file is a 404, tools/locked.mjs): no row, no errors.
// Run from the repo root: node tests/idtricks_smoke.mjs   (playwright and Chromium). OUT=dir saves screenshots.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
import fn, { useStore, useWho } from "../netlify/functions/osap-darkfleet.mjs";
import { memoryStore } from "./codes_store.mjs";
const OUT = process.env.OUT || "";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".webp": "image/webp", ".css": "text/css" };
const root = process.cwd();
const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^([/\\])+/, "") || "index.html";
  try { const body = await readFile(join(root, path)); res.writeHead(200, { "Content-Type": TYPES[extname(path)] || "application/octet-stream" }); res.end(body); }
  catch { res.writeHead(404); res.end(); }
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const base = `http://127.0.0.1:${server.address().port}/`;
let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
const now = Math.floor(Date.now() / 1000);
const REASONS = { two_places: "two aircraft sharing one ID, or a spoofed position", jump: "a bad position fix or a spoofed position", cs_change: "a renumbered flight or a crew entry error", id_change: "a sale or renaming", imo_two_mmsi: "a new radio or a copied IMO" };
const AIR = JSON.stringify({ schema: "osap-idtricks/1", kind: "air", rules: "idtrick-v4", built: new Date().toISOString(), reasons: REASONS, proof: { ok: true },
  counts: { two_places: 1, cs_change: 3, hex_change: 1 },
  events: [
    { k: "two_places", kind: "air", id: "a00010", t: now - 600, cs: "TEST10", type: "A320", a: [25.1, 51.2, now - 650, "adsb.fi"], b: [27.0, 49.0, now - 600, "adsb.lol"], nm: 160, dt_s: 50 },
    { k: "cs_change", kind: "air", id: "a00013", t: now - 300, cs: "<img src=x onerror=alert(1)>", type: "B738", a: [30.0, 40.0, now - 420, "adsb.fi"], b: [30.2, 40.3, now - 300, "adsb.fi"], from: "TEST13", to: "<img src=x onerror=alert(1)>", alt: 33000, dt_s: 120, odd: 1,
      look: [["id", "ok", "same address throughout"], ["track", "ok", "18 nm in 2 min needs 540 kt, it reported 520 kt"], ["gap", "none", "<img src=x onerror=alert(1)>"], ["turn", "odd", "course changed by 75\u00b0"], ["fit", "ok", "fits the 9 others"]] },
    { k: "cs_change", kind: "air", id: "a00014", t: now - 400, cs: "TEST15", type: "B738", a: [31.0, 41.0, now - 700, "adsb.fi"], b: [31.2, 41.6, now - 400, "adsb.fi"], from: "TEST14", to: "TEST15", alt: 35000, dt_s: 300, odd: 0, look: [["id", "ok", "same address throughout"]] },
    { k: "cs_change", kind: "air", id: "a00017", t: now - 450, cs: "TEST18", type: "B738", a: [33.0, 41.0, now - 750, "adsb.fi"], b: [33.2, 41.6, now - 450, "adsb.fi"], from: "TEST17", to: "TEST18", alt: 35000, dt_s: 300, odd: 0, mix: { id: "a0001f", cs: "TEST18", bits: 1, nm: 90 }, look: [["id", "ok", "TEST18 belongs to A0001F, 90 nm away, whose address differs by one bit: most likely a receiver mixed the two up"], ["fit", "none", "not compared"]] },
    { k: "hex_change", kind: "air", id: "a00016", t: now - 500, cs: "TEST16", type: "B738", was: "a00015", was_type: "A320", off_nm: 3, alt: 35000, dt_s: 600, a: [32.0, 42.0, now - 1100, "adsb.fi"], b: [32.0, 43.4, now - 500, "adsb.fi"] },
  ] });
const SEA = JSON.stringify({ schema: "osap-idtricks/1", kind: "sea", rules: "idtrick-v4", built: new Date().toISOString(), reasons: REASONS, proof: { ok: false },
  counts: { id_change: 1 }, events: [{ k: "id_change", kind: "sea", id: "299999001", t: now - 900, name: "STAND IN", b: [60.0, 25.0, now - 900, "digitraffic"], changes: [["name", "OLD", "NEW"]], since: now - 9000 }] });
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
useStore(() => memoryStore(), "");
useWho(async () => ({ id: "u-owner", email: "o@example.test", confirmed_at: "2026-01-01", app_metadata: { roles: ["owner"] } }));
async function page(opts, serve, fleet) {
  const ctx = await browser.newContext({ serviceWorkers: "block", ...opts });
  await ctx.addInitScript(() => { try { localStorage.setItem("osap-home", "map"); } catch (e) {} });
  if (fleet) {
    await ctx.route(/\/api\/osap-darkfleet/, async (r) => {
      const q = r.request(), res = await fn(new Request(q.url().replace(/^http:\/\/127\.0\.0\.1:\d+/, "https://osap.test"), { method: q.method(), headers: { authorization: "Bearer t" }, body: q.method() === "POST" ? q.postData() : undefined }));
      r.fulfill({ status: res.status, contentType: "application/json", body: await res.text() });
    });
    await ctx.addInitScript(() => { let t; Object.defineProperty(window, "OSAP_TIER", { configurable: true, get() { return t; }, set(v) { t = v; if (v) v.token = () => Promise.resolve("t"); } }); });
  }
  const asked = [];
  await ctx.route("**/*", (r) => {
    const u = r.request().url();
    if (u.startsWith(base + "locked/live-air/ids.json")) { asked.push(u); return serve === true ? r.fulfill({ status: 200, contentType: "application/json", body: AIR }) : r.fulfill({ status: 404, body: "" }); }
    if (u.startsWith(base + "locked/live-ais/ids.json")) { asked.push(u); return serve === true ? r.fulfill({ status: 200, contentType: "application/json", body: SEA }) : r.fulfill({ status: 404, body: "" }); }
    if (serve === "notowner" && /\/assets\/osap-idtricks\.js/.test(u)) return r.fulfill({ status: 404, body: "" });
    if (fleet && /\/api\/osap-darkfleet/.test(u)) return r.fallback();
    if (u.startsWith(base)) return r.continue();
    return r.abort();
  });
  const p = await ctx.newPage(), errs = [];
  p.on("pageerror", (e) => errs.push(String(e.message || e)));
  p.on("dialog", (d) => { errs.push("dialog: " + d.message()); d.dismiss().catch(() => {}); });
  await p.goto(base, { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => window.__asapMap && document.getElementById("ml-panel") && window.OSAP_RADARHUB, null, { timeout: 90000 });
  await p.waitForTimeout(1500);
  await p.evaluate(() => { if (window.OSAP_TODAY && window.OSAP_TODAY.isOpen()) document.querySelector(".tdmap").click(); }); await p.waitForTimeout(300);
  return { ctx, p, errs, asked };
}
for (const [name, opts] of [["desktop", { viewport: { width: 1360, height: 860 } }], ["phone", { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }]]) {
  const { ctx, p, errs, asked } = await page(opts, true);
  await p.waitForFunction(() => document.querySelector("#ml-locked-rows #ml-idtricks"), null, { timeout: 30000 }).catch(() => {});
  ok(await p.evaluate(() => !!document.querySelector("#ml-locked-rows #ml-idtricks")), name + ": row sits in the MASINT section");
  ok(await p.evaluate(() => { const c = document.querySelector("#ml-idtricks input[data-idton]"); return !!c && !c.checked; }), name + ": its own switch, off by default");
  ok(asked.length === 0, name + ": nothing fetched while off");
  await p.evaluate(() => window.OSAP_RADARHUB.open()); await p.waitForTimeout(600);
  await p.evaluate(() => document.querySelector("#ml-idtricks input[data-idton]").scrollIntoView({ block: "center" }));
  await p.click("#ml-idtricks input[data-idton]"); await p.waitForTimeout(1500);
  ok(asked.length >= 2 && await p.evaluate(() => window.OSAP_IDTRICKS.on() && !!window.OSAP_IDTRICKS.data().air), name + ": switched on, both files load");
  ok(await p.evaluate(() => window.OSAP_IDTRICKS.list().length === 5 && window.OSAP_IDTRICKS.list().every((e) => e.kind === "air")), name + ": only the aircraft events are listed (ship planted case failed)");
  ok(await p.evaluate(() => /Ships: the planted case did not fire/.test(document.getElementById("idt-st").textContent) && /Aircraft: 5 in 72 h/.test(document.getElementById("idt-st").textContent)), name + ": the row says what was shown and why ships are hidden");
  ok(await p.evaluate(() => document.querySelectorAll("#idt-list [data-idtgo]").length === 5 && !document.querySelector("#idt-list img")), name + ": five list rows, markup in a call sign is text");
  ok(await p.evaluate(() => { const t = document.getElementById("idt-list").textContent; return /stands out: turn/.test(t) && /nothing stands out/.test(t) && /Same call sign, new address/.test(t) && /Call sign mixed up by a receiver \(likely\)/.test(t) && /most likely A0001F's call sign/.test(t); }), name + ": each call sign change says whether anything stands out");
  if (OUT) await p.screenshot({ path: `${OUT}/idtricks-${name}-row.png` });
  await p.click("#ml-idtricks [data-idtodd]"); await p.waitForTimeout(200);
  ok(await p.evaluate(() => window.OSAP_IDTRICKS.list().length === 3 && !/nothing stands out/.test(document.getElementById("idt-list").textContent) && document.querySelector("[data-idtodd]").getAttribute("aria-pressed") === "true" && JSON.parse(localStorage.getItem("osap-idtricks")).odd === true), name + ": 'only those that stand out' hides the ordinary one and is remembered");
  await p.click("#ml-idtricks [data-idtodd]"); await p.waitForTimeout(200);
  await p.evaluate(() => { const b = [...document.querySelectorAll("#idt-list [data-idtgo]")].find((x) => /stands out: turn/.test(x.textContent)); b.scrollIntoView({ block: "center" }); b.click(); }); await p.waitForTimeout(900);
  // the app shows the box in the map pop-up, the bottom dock or the Reports panel (index.html popDock / popPkg): find it wherever it went
  const pop = await p.evaluate(() => { const c = [...document.querySelectorAll(".idpop")].pop(); return c ? c.innerHTML : ""; });
  ok(/Call sign changed in the air/.test(pop) && /&lt;img/.test(pop) && !/<img/.test(pop), name + ": the list opens the pop-up, markup shown as text");
  ok(/Possible reasons, not ranked/.test(pop) && /A pointer, not a finding/.test(pop) && /idtrick-v4/.test(pop), name + ": pop-up gives reasons, caveat and rules");
  ok(/Closer look: 1 of 5 checks stand out/.test(pop) && /Turn<\/span><span><b>Stands out\.<\/b> course changed by 75/.test(pop) && /Signal gap<\/span><span><b>Not checked\.<\/b>/.test(pop), name + ": pop-up lists the five checks with their numbers");
  if (OUT) await p.screenshot({ path: `${OUT}/idtricks-${name}-pop.png` });
  await p.evaluate(() => window.OSAP_IDTRICKS.set(false)); await p.waitForTimeout(300);
  ok(await p.evaluate(() => !window.__asapMap.hasLayer(window.OSAP_IDTRICKS.layer())), name + ": switched off, the markers leave the map");
  if (name === "phone") ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "phone: nothing scrolls sideways");
  ok(errs.length === 0, name + ": no page errors " + errs.join(" | "));
  await ctx.close();
}
{ // Dark fleet: the owner adds an identity-trick flag to the register
  const { ctx, p, errs } = await page({ viewport: { width: 1360, height: 860 } }, true, true);
  await p.waitForFunction(() => window.OSAP_IDTRICKS && window.OSAP_DARKFLEET && window.OSAP_DARKFLEET.ready(), null, { timeout: 60000 }).catch(() => {});
  ok(await p.evaluate(() => window.OSAP_DARKFLEET.ready()), "dark fleet: the register answers for the owner");
  await p.evaluate(() => window.OSAP_IDTRICKS.set(true)); await p.waitForTimeout(1500);
  await p.evaluate(() => { let h; window.OSAP_IDTRICKS.layer().eachLayer((l) => { if (l.idt === "cs_change" && !h) h = l; }); h.openPopup(); }); await p.waitForTimeout(700);
  const box = '.idpop [data-dfform="add"]';
  ok(await p.evaluate((b) => !!document.querySelector(b), box), "dark fleet: the pop-up offers Add to Dark fleet");
  await p.evaluate((b) => document.querySelector(b + " [data-dfdo]").click(), box); await p.waitForTimeout(500);
  ok(await p.evaluate(() => window.OSAP_DARKFLEET.entries().length === 0), "dark fleet: nothing is added without a reason");
  await p.evaluate((b) => { document.querySelector(b + " [data-dfreason]").value = "Call sign swap over the Gulf, watch it"; document.querySelector(b + " [data-dfdo]").click(); }, box); await p.waitForTimeout(1500);
  const en = await p.evaluate(() => window.OSAP_DARKFLEET.entries()[0] || null);
  ok(!!en && en.kind === "air" && en.id === "a00013" && en.events.length === 1 && /^Identity trick: Call sign changed/.test(en.events[0].desc) && en.events[0].source.file === "live-air/ids.json" && en.events[0].source.rules === "idtrick-v4",
    "dark fleet: the entry keeps the flag with ids.json and idtrick-v4 as its source " + JSON.stringify(en && en.events[0] && { desc: en.events[0].desc, src: en.events[0].source }));
  ok(errs.length === 0, "dark fleet: no page errors " + errs.join(" | "));
  await ctx.close();
}
{ // files missing
  const { ctx, p, errs } = await page({ viewport: { width: 1360, height: 860 } }, false);
  await p.waitForFunction(() => window.OSAP_IDTRICKS, null, { timeout: 30000 });
  await p.evaluate(() => window.OSAP_IDTRICKS.set(true)); await p.waitForTimeout(1500);
  ok(await p.evaluate(() => /could not load/.test(document.getElementById("idt-st").textContent)), "files missing: the row says it could not load");
  ok(errs.length === 0, "files missing: no page errors " + errs.join(" | "));
  await ctx.close();
}
{ // not the owner
  const { ctx, p, errs } = await page({ viewport: { width: 1360, height: 860 } }, "notowner");
  await p.waitForTimeout(1500);
  ok(await p.evaluate(() => !window.OSAP_IDTRICKS && !document.getElementById("ml-idtricks")), "not the owner: no layer, no row");
  ok(errs.length === 0, "not the owner: no page errors " + errs.join(" | "));
  await ctx.close();
}
await browser.close(); server.close();
console.log(fails ? fails + " FAILED" : "all passed");
process.exit(fails ? 1 : 0);
