// Headless check of the power grid section (assets/osap-power.js): its switches sit in Map overlays (Infrastructure); lines, substations
// load from OpenStreetMap (Postpass first, then the Overpass servers, both answered here by fixtures) only when switched on and zoomed in, 200 kV and up at
// region zoom and everything close in, coloured by voltage with a map legend; a busy server is reported, not hidden; the plants switch
// hands over to the stored all-fuel plants (assets/osap-infra.js, fixture here) with the fuel filter under it and never asks Overpass;
// outage headlines come from the news pool; classic layout on a phone.
// Run from the repo root: node tests/power_smoke.mjs   (needs the playwright package and Chromium; OUT=dir saves screenshots)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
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
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
const settle = (p, ms = 3500) => p.waitForTimeout(ms);
const shown = (p, s) => p.evaluate((s) => { const e = document.querySelector(s); return !!e && !e.hidden && getComputedStyle(e).display !== "none" && e.getClientRects().length > 0; }, s);

// a small grid near Bangkok: one 500 kV, one 230 kV and one 115 kV line, a cable, two substations and two plants (Overpass
// plants are no longer drawn by this module)
const FIX = { elements: [
  { type: "way", id: 1, tags: { power: "line", voltage: "500000;230000", name: "Test 500" }, geometry: [{ lat: 13.70, lon: 100.40 }, { lat: 13.80, lon: 100.60 }] },
  { type: "way", id: 2, tags: { power: "line", voltage: "230000" }, geometry: [{ lat: 13.72, lon: 100.45 }, { lat: 13.78, lon: 100.55 }] },
  { type: "way", id: 3, tags: { power: "line", voltage: "115000" }, geometry: [{ lat: 13.74, lon: 100.47 }, { lat: 13.76, lon: 100.52 }] },
  { type: "way", id: 4, tags: { power: "cable", voltage: "230000" }, geometry: [{ lat: 13.73, lon: 100.50 }, { lat: 13.75, lon: 100.56 }] },
  { type: "node", id: 5, lat: 13.75, lon: 100.50, tags: { power: "substation", voltage: "230000", name: "Test sub <b>x</b>" } },
  { type: "way", id: 6, center: { lat: 13.76, lon: 100.53 }, tags: { power: "substation" } },
  { type: "way", id: 7, center: { lat: 13.71, lon: 100.49 }, tags: { power: "plant", name: "Big plant", "plant:output:electricity": "1,200 MW" } },
  { type: "way", id: 8, center: { lat: 13.77, lon: 100.51 }, tags: { power: "plant", name: "Rooftop", "plant:output:electricity": "2 MW" } }
] };
/* the same grid as Postpass answers it: GeoJSON, osm_type letters, a line as a MultiLineString, substations as points */
const PPFIX = { type: "FeatureCollection", features: FIX.elements.filter((e) => e.tags.power !== "plant").map((e) => ({ type: "Feature",
  geometry: e.geometry ? { type: "MultiLineString", coordinates: [e.geometry.map((g) => [g.lon, g.lat])] } : { type: "Point", coordinates: [(e.center || e).lon, (e.center || e).lat] },
  properties: { osm_type: e.type[0].toUpperCase(), osm_id: e.id, tags: e.tags } })) };
/* overpass: ok | busy | slow | remark | remark1; postpass: ok | down | slow | bad (200 but not GeoJSON) */
async function open(opts, hash = "#th/timeline", overpass = "ok", postpass = "down") {
  const ctx = await browser.newContext({ serviceWorkers: "block", ...opts });
  await ctx.addInitScript(() => { try { sessionStorage.setItem("osap-mlfold-open", '{"*":1}'); } catch (e) {} }); // Map overlays starts folded: this test works inside its sections
  const errors = [], queries = [], pp = [];
  await ctx.route(/postpass\.geofabrik\.de/, async (r) => {
    pp.push(decodeURIComponent((r.request().postData() || "").replace(/^data=/, "").replace(/\+/g, " ")));
    if (postpass === "down") return r.fulfill({ status: 503, body: "down" });
    if (postpass === "bad") return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ error: "query failed" }) });
    if (postpass === "slow") await new Promise((res) => setTimeout(res, 1500));
    return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(PPFIX) });
  });
  await ctx.route(/overpass/, async (r) => {
    queries.push(decodeURIComponent((r.request().postData() || "").replace(/^data=/, "").replace(/\+/g, " ")));
    if (overpass === "busy") return r.fulfill({ status: 429, body: "busy" });
    if (overpass === "slow") await new Promise((res) => setTimeout(res, 1500));
    /* what the real server did (2026-10-01): 200, no elements, a runtime-error remark */
    if (overpass === "remark" || (overpass === "remark1" && queries.length === 1)) return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ elements: [], remark: 'runtime error: Query ran out of memory in "query" at line 1. It would need at least 32 MB of RAM to continue.' }) });
    return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(FIX) });
  });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)(?!.*overpass)(?!postpass\.)/, (r) => r.abort());
  /* the stored plants for Thailand: a big coal plant and a small solar farm */
  await ctx.route(/\/data\/infra\/index\.json/, (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ v: 1, at: "2026-10-04T00:00Z", sources: {}, countries: { th: { plant: 2 } } }) }));
  await ctx.route(/\/data\/infra\/th\/plant\.json/, (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ v: 1, cc: "th", layer: "plant", lines: [], items: [
    { k: "plant", t: "coal", id: "wri:T1", nm: "Big plant", la: 13.71, lo: 100.49, s: "wri", u: "https://datasets.wri.org/", x: { fuel: "Coal", mw: 1200 }, fp: "ab".repeat(32) },
    { k: "plant", t: "solar", id: "osm:w8", nm: "Solar farm", la: 13.77, lo: 100.51, s: "osm", u: "https://www.openstreetmap.org/way/8", x: { mw: 2 }, fp: "cd".repeat(32) }] }) }));
  await ctx.addInitScript(() => { try { localStorage.setItem("osap-home", "map"); } catch (e) {} });
  const p = await ctx.newPage(); p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(base + (hash || "#th/timeline"), { waitUntil: "domcontentloaded" }); await p.waitForFunction(() => window.TSAP && window.OSAP_ATAK && window.OSAP_POWER, null, { timeout: 60000 }); await settle(p);
  await p.evaluate(() => { if (window.OSAP_TODAY && window.OSAP_TODAY.isOpen()) document.querySelector(".tdmap").click(); }); await p.waitForTimeout(400);
  return { ctx, p, errors, queries, pp };
}
const grid = (p) => p.evaluate(() => {
  const pp = document.querySelector(".leaflet-pwrpt-pane"), st = window.OSAP_POWER.state();
  const inf = window.OSAP_INFRA ? window.OSAP_INFRA.state() : { shown: {} };
  return { st, paths: st.drawn.lines, subs: pp ? pp.querySelectorAll(".pwr-sub").length : 0, plants: inf.shown.plant || 0, osmPlants: st.drawn.points - (pp ? pp.querySelectorAll(".pwr-sub").length : 0),
    legend: /Power grid · voltage/.test(document.body.innerHTML) };
});
const om = async (p, want) => {
  if (await shown(p, "#atk-om") === want) return;
  await p.evaluate((w) => { if (w) window.OSAP_ATAK.overlays("overlays"); else document.querySelector('#atk-om [data-om="x"]').click(); }, want); await p.waitForTimeout(300);
};
// ---------- pure helpers ----------
{
  const { ctx, p, errors, queries: opq } = await open({ viewport: { width: 1360, height: 860 } }, "", "ok", "ok");
  const u = await p.evaluate(() => { const P = window.OSAP_POWER; return {
    kv: [P.kv({ voltage: "400000;220000" }), P.kv({ voltage: "" }), P.kv({ voltage: "33000" })],
    mw: [P.mw({ "plant:output:electricity": "1,200 MW" }), P.mw({ "plant:output:electricity": "1.5 GW" }), P.mw({ "plant:output:electricity": "yes" })],
    band: [P.band(765).l, P.band(230).l, P.band(null).l],
    out: [P.isOutage(["th", "", "Power Cuts Scheduled Across Bangkok Region Today"]), P.isOutage(["ua", "", "Drone strike hits substation in Kharkiv"]),
      P.isOutage(["ng", "", "New power plant will create jobs"]), P.isOutage(["us", "", "Election results announced"])] }; });
  ok(u.kv[0] === 400 && u.kv[1] === null && u.kv[2] === 33, "voltage: highest circuit in kV, none when not mapped " + JSON.stringify(u.kv));
  ok(u.mw[0] === 1200 && u.mw[1] === 1500 && u.mw[2] === null, "plant output in MW " + JSON.stringify(u.mw));
  ok(u.band[0] === "500 kV and up" && u.band[1] === "200 to 299 kV" && u.band[2] === "Voltage not mapped", "voltage bands");
  ok(u.out.join() === "true,true,false,false", "outage headlines: cuts and attacks on grid assets in, plant openings and other news out " + u.out.join());

  // ---------- desktop, tactical toolbar ----------
  ok(!(await p.evaluate(() => !!document.querySelector("#atk-tools [data-opwr]"))), "desktop: no toolbar button of its own");
  let g = await grid(p);
  ok(!g.st.lines && !g.st.subs && !g.st.plants && g.paths.length === 0, "desktop: everything starts off, nothing drawn");
  await om(p, true);
  ok(await shown(p, '#atk-om #pwr-sec input[data-pwr="lines"]'), "desktop: Power grid switches in the Overlays sheet");
  ok(await p.evaluate(() => { const s = document.getElementById("pwr-sec"), h = s.parentElement; return h.id === "ml-infra" ? !h.hidden : /Infrastructure/.test(s.textContent); }), "desktop: under an Infrastructure heading");
  await p.evaluate(() => { const d = document.querySelector("#pwr-sec .pwr-out"); d.open = true; }); await p.waitForTimeout(1500);
  const news = await p.evaluate(() => document.querySelector("#pwr-sec [data-pwrnews]").textContent);
  ok(/Headlines from the news pool|No outage headline/.test(news), "desktop: outage reports read from the news pool: " + news.slice(0, 90));
  await p.evaluate(() => window.__asapMap.setView([13.75, 100.5], 6, { animate: false }));
  await p.check('#pwr-sec input[data-pwr="lines"]'); await p.waitForTimeout(1200);
  g = await grid(p);
  ok(g.paths.length === 0 && /Zoom in/.test(g.st.msg), "desktop: zoomed out, nothing fetched and a zoom-in note: " + g.st.msg);
  await p.evaluate(() => window.__asapMap.setView([13.75, 100.5], 9, { animate: false })); await p.waitForTimeout(1800);
  g = await grid(p);
  ok(g.paths.length === 4 && g.paths.includes("#c2255c") && g.paths.includes("#f08c00") && g.paths.includes("#1c7ed6"), "desktop: region zoom draws the lines coloured by voltage " + g.paths.join(" "));
  ok(g.subs === 0 && g.plants === 0, "desktop: substations and plants stay off until ticked");
  ok(g.legend, "desktop: voltage legend on the map");
  await p.check('#pwr-sec input[data-pwr="subs"]'); await p.check('#pwr-sec input[data-pwr="plants"]'); await p.waitForTimeout(1800);
  g = await grid(p);
  ok(g.subs === 2 && g.plants === 2 && g.osmPlants === 0, "desktop: substations from Postpass, plants from the stored all-fuel list, none from Overpass (" + g.subs + " subs, " + g.plants + " plants, " + g.osmPlants + " live)");
  ok(await p.evaluate(() => !document.querySelector('#inf-sec input[data-inf="plant"]') || document.querySelector('#inf-sec input[data-inf="plant"]').closest(".mlrow").hidden), "desktop: one Power plants switch only (the power grid's)");
  const chips = await p.evaluate(() => Array.from(document.querySelectorAll('#pwr-sec [data-inffuel] button[data-fuel]')).map((b) => b.textContent));
  ok(chips.length === 2 && /Coal 1/.test(chips[0]) && /Solar 1/.test(chips[1]), "desktop: fuel filter under the plants switch, with counts: " + chips.join(" | "));
  await p.click('#pwr-sec [data-inffuel] button[data-fuel="coal"]'); await p.waitForTimeout(400);
  g = await grid(p);
  ok(g.plants === 1, "desktop: coal filtered out leaves the solar farm (" + g.plants + ")");
  await p.click('#pwr-sec [data-inffuel] button[data-fuel="*"]'); await p.waitForTimeout(400);
  g = await grid(p);
  ok(g.plants === 2, "desktop: Show all brings it back (" + g.plants + ")");
  await p.evaluate(() => window.__asapMap.setView([13.75, 100.5], 12, { animate: false }));
  await p.waitForFunction(() => / on screen\.$/.test(window.OSAP_POWER.state().msg), null, { timeout: 15000 }).catch(() => {});
  g = await grid(p);
  ok(/on screen/.test(g.st.msg), "desktop: count note: " + g.st.msg);
  await om(p, false);
  { const r = await p.evaluate(() => { const b = document.querySelector(".leaflet-pwrpt-pane .pwr-sub").getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; }); await p.mouse.click(r[0], r[1]); }
  await p.waitForTimeout(500);
  const pop = await p.evaluate(() => { const x = document.querySelector(".leaflet-popup-content") || document.querySelector("#rv-pkg"); return x ? x.innerHTML : ""; });
  ok(/Substation · OpenStreetMap/.test(pop) && /Test sub/.test(pop) && !/<b>x<\/b>/.test(pop), "desktop: substation opens its details, naming OpenStreetMap and escaping tags");
  if (OUT) await p.screenshot({ path: OUT + "/power-desktop.png" });
  await om(p, true);
  await p.uncheck('#pwr-sec input[data-pwr="lines"]'); await p.uncheck('#pwr-sec input[data-pwr="subs"]'); await p.uncheck('#pwr-sec input[data-pwr="plants"]'); await p.waitForTimeout(500);
  g = await grid(p);
  ok(g.paths.length === 0 && g.subs === 0 && g.plants === 0 && !g.legend, "desktop: all off clears the map and the legend");
  ok(opq.length === 0, "desktop: Postpass answered, so no Overpass server was asked (" + opq.length + ")");
  ok(errors.length === 0, "desktop: no page errors " + errors.join(" | "));
  await ctx.close();
}
// ---------- the Postpass SQL sent: 200 kV and up at region zoom, everything close in; Overpass left alone ----------
{
  const { ctx, p, errors, queries, pp } = await open({ viewport: { width: 1360, height: 860 } }, "", "ok", "ok");
  await p.evaluate(() => { window.__asapMap.setView([13.75, 100.5], 9, { animate: false }); window.OSAP_POWER.set("lines", true); }); await p.waitForTimeout(1500);
  await p.evaluate(() => { window.__asapMap.setView([13.75, 100.5], 12, { animate: false }); }); await p.waitForTimeout(1500);
  ok(pp.length === 2 && queries.length === 0, "postpass: one query per view, Overpass never asked (" + pp.length + " Postpass, " + queries.length + " Overpass)");
  ok(/postpass_line/.test(pp[0] || "") && /voltage/.test(pp[0] || "") && !/substation/.test(pp[0] || ""), "postpass: region zoom asks only for 200 kV+ lines");
  ok(/'line' OR/.test(pp[1] || "") && /ST_MakeEnvelope\(100\.\d+,13\.\d+,100\.\d+,13\.\d+,4326\)/.test(pp[1] || ""), "postpass: close in asks for every line inside the view (west, south, east, north)");
  const g = await grid(p);
  ok(g.paths.length === 4 && /on screen/.test(g.st.msg), "postpass: GeoJSON drawn as lines (" + g.paths.length + "): " + g.st.msg);
  await p.evaluate(() => window.OSAP_POWER.set("subs", true)); await p.waitForTimeout(1500);
  ok(/postpass_pointpolygon/.test(pp[pp.length - 1] || "") && (await grid(p)).subs === 2, "postpass: substations asked for and drawn as points");
  ok(errors.length === 0, "postpass: no page errors " + errors.join(" | "));
  await ctx.close();
}
// ---------- street zoom: local distribution lines too, drawn thin ----------
{
  const { ctx, p, errors, pp } = await open({ viewport: { width: 1360, height: 860 } }, "", "ok", "ok");
  await p.evaluate(() => { window.__asapMap.setView([13.75, 100.5], 12, { animate: false }); window.OSAP_POWER.set("lines", true); }); await p.waitForTimeout(1500);
  ok(!/minor_line/.test(pp[0] || "") && /street level/.test((await grid(p)).st.msg), "local lines: not asked for at zoom 12, the note says zoom in: " + (await grid(p)).st.msg);
  await p.evaluate(() => window.__asapMap.setView([13.75, 100.5], 13, { animate: false })); await p.waitForTimeout(1500);
  ok(/'minor_line'/.test(pp[pp.length - 1] || ""), "local lines: asked for from zoom 13 (" + pp.length + " queries)");
  const d = await p.evaluate(() => { const L = window.L, g = L.layerGroup(); const P = window.OSAP_POWER; P.draw([{ type: "way", id: 9, tags: { power: "minor_line" }, geometry: [{ lat: 13.75, lon: 100.5 }, { lat: 13.76, lon: 100.51 }] }], 13);
    return P.state().drawn.lines; });
  ok(d.length === 1 && d[0] === "#5c7cfa", "local lines: a distribution line with no voltage is drawn as under 100 kV (" + d.join() + ")");
  ok(errors.length === 0, "local lines: no page errors " + errors.join(" | "));
  await ctx.close();
}
// ---------- a source that failed is asked last for a while, not dropped ----------
{
  const { ctx, p, errors, queries, pp } = await open({ viewport: { width: 1360, height: 860 } }, "", "remark1", "down");
  await p.evaluate(() => { window.__asapMap.setView([13.75, 100.5], 10, { animate: false }); window.OSAP_POWER.set("lines", true); }); await p.waitForTimeout(1500);
  const r = await p.evaluate(() => window.OSAP_OSM.query({ ql: "[out:json];node(1);out;" }).then((j) => j.via, (e) => "fail " + e.message));
  ok(r === "overpass.private.coffee", "order: the server that just failed is tried after the ones that answered (" + r + ")");
  ok(pp.length === 1, "order: SQL-less queries never go to Postpass (" + pp.length + ")");
  ok(errors.length === 0, "order: no page errors " + errors.join(" | "));
  await ctx.close();
}
// ---------- Postpass down: the Overpass servers take over with their own queries ----------
{
  const { ctx, p, errors, queries } = await open({ viewport: { width: 1360, height: 860 } });
  await p.evaluate(() => { window.__asapMap.setView([13.75, 100.5], 9, { animate: false }); window.OSAP_POWER.set("lines", true); }); await p.waitForTimeout(1500);
  await p.evaluate(() => { window.__asapMap.setView([13.75, 100.5], 12, { animate: false }); }); await p.waitForTimeout(1500);
  ok(queries.length === 2, "fallback: Postpass down, one Overpass query per view (" + queries.length + ")");
  ok(/voltage/.test(queries[0] || "") && !/substation/.test(queries[0] || ""), "queries: region zoom asks only for 200 kV+ lines");
  ok(/way\["power"="line"\];/.test(queries[1] || ""), "queries: close in asks for every line");
  await p.evaluate(() => window.OSAP_POWER.set("plants", true)); await p.waitForTimeout(800);
  ok(queries.every((q) => !/plant/.test(q)), "queries: Overpass is never asked for plants");
  await p.evaluate(() => { window.__asapMap.setView([13.75, 100.5], 9, { animate: false }); }); await p.waitForTimeout(1500);
  ok(queries.length === 2, "queries: a view seen before is drawn from memory, not asked again");
  ok(errors.length === 0, "queries: no page errors " + errors.join(" | "));
  await ctx.close();
}
// ---------- Postpass answering 200 with something that is not GeoJSON is a failure, not an empty grid ----------
{
  const { ctx, p, errors, queries, pp } = await open({ viewport: { width: 1360, height: 860 } }, "", "ok", "bad");
  await p.evaluate(() => { window.__asapMap.setView([13.75, 100.5], 10, { animate: false }); window.OSAP_POWER.set("lines", true); }); await p.waitForTimeout(2000);
  const g = await grid(p);
  ok(pp.length === 1 && queries.length === 1 && g.st.drawn.lines.length === 4, "postpass bad answer: falls through to Overpass, which draws (" + g.st.drawn.lines.length + " lines): " + g.st.msg);
  ok(errors.length === 0, "postpass bad answer: no page errors " + errors.join(" | "));
  await ctx.close();
}
// ---------- busy server ----------
{
  const { ctx, p, errors, queries } = await open({ viewport: { width: 1360, height: 860 } }, "", "busy");
  await p.evaluate(() => { window.__asapMap.setView([13.75, 100.5], 10, { animate: false }); window.OSAP_POWER.set("lines", true); }); await p.waitForTimeout(2000);
  const g = await grid(p);
  const nOp = await p.evaluate(() => window.OSAP_OSM.OVERPASS.length);
  ok(/busy/.test(g.st.msg) && queries.length === nOp, "busy: Postpass down, tries every Overpass server, then says the server is busy (" + queries.length + " tries): " + g.st.msg);
  ok(/postpass\.geofabrik\.de/.test(g.st.msg) && /overpass-api\.de/.test(g.st.msg), "busy: the note names the sources that went dark: " + g.st.msg);
  const h = await p.evaluate(() => window.OSAP_OSM.health());
  ok(h["postpass.geofabrik.de"] && h["postpass.geofabrik.de"].fail === 1 && h["overpass-api.de"].fail === 1, "busy: health() counts each failure per source " + JSON.stringify(Object.keys(h)));
  ok(errors.length === 0, "busy: no page errors " + errors.join(" | "));
  await ctx.close();
}
// ---------- a server that answers with an error remark is a failure, not an empty grid ----------
{
  const { ctx, p, errors, queries } = await open({ viewport: { width: 1360, height: 860 } }, "", "remark1");
  await p.evaluate(() => { window.__asapMap.setView([13.75, 100.5], 10, { animate: false }); window.OSAP_POWER.set("lines", true); }); await p.waitForTimeout(2000);
  let g = await grid(p);
  ok(queries.length === 2 && g.st.drawn.lines.length > 0 && /on screen/.test(g.st.msg), "remark: first server's out-of-memory remark falls through to the second, which draws (" + queries.length + " tries, " + g.st.drawn.lines.length + " lines): " + g.st.msg);
  ok(!/maxsize/.test(queries[0]), "remark: queries carry no tight memory cap");
  await ctx.close();
  const o = await open({ viewport: { width: 1360, height: 860 } }, "", "remark");
  await o.p.evaluate(() => { window.__asapMap.setView([13.75, 100.5], 10, { animate: false }); window.OSAP_POWER.set("lines", true); }); await o.p.waitForTimeout(2000);
  g = await grid(o.p);
  ok(/did not load/.test(g.st.msg) && g.st.drawn.lines.length === 0, "remark: both servers erroring says the grid did not load, never \"0 lines\": " + g.st.msg);
  ok(errors.length === 0 && o.errors.length === 0, "remark: no page errors " + errors.concat(o.errors).join(" | "));
  await o.ctx.close();
}
// ---------- panning while a view is loading: the newer view still draws ----------
{
  const { ctx, p, errors, pp } = await open({ viewport: { width: 1360, height: 860 } }, "", "ok", "slow");
  await p.evaluate(() => { window.__asapMap.setView([13.75, 100.5], 10, { animate: false }); window.OSAP_POWER.set("lines", true); }); await p.waitForTimeout(300);
  await p.evaluate(() => window.__asapMap.setView([13.9, 100.7], 10, { animate: false }));
  await p.waitForFunction(() => /on screen|did not load/.test(window.OSAP_POWER.state().msg), null, { timeout: 15000 }).catch(() => {});
  await p.waitForTimeout(500);
  const g = await grid(p);
  ok(pp.length === 2 && g.st.drawn.lines.length > 0 && /on screen/.test(g.st.msg), "pan while loading: the newer view draws, no \"did not load\" (" + pp.length + " queries, " + g.st.drawn.lines.length + " lines): " + g.st.msg);
  ok(errors.length === 0, "pan while loading: no page errors " + errors.join(" | "));
  await ctx.close();
}
// ---------- low zoom: the hint shows on the map, not only in the panel ----------
{
  const { ctx, p, errors } = await open({ viewport: { width: 1360, height: 860 } });
  await p.evaluate(() => { window.__asapMap.setView([13.75, 100.5], 5, { animate: false }); window.OSAP_POWER.set("subs", true); }); await p.waitForTimeout(300);
  const t = await p.evaluate(() => { const n = document.getElementById("atk-toast"); return n && n.classList.contains("show") ? n.textContent : ""; });
  ok(/Zoom in/.test(t), "low zoom: switching on shows a map hint: " + t);
  ok(errors.length === 0, "low zoom: no page errors " + errors.join(" | "));
  await ctx.close();
}
// ---------- big plants show zoomed out ----------
{
  const { ctx, p, errors } = await open({ viewport: { width: 1360, height: 860 } });
  await p.evaluate(() => { window.__asapMap.setView([13.75, 100.5], 5, { animate: false }); window.OSAP_POWER.set("plants", true); }); await p.waitForTimeout(1500);
  const g = await grid(p);
  ok(g.plants >= 1, "zoomed out: the stored plants show (" + g.plants + " drawn)");
  ok(/Big plant|Power plants: 2/.test(await p.evaluate(() => window.OSAP_INFRA.state().plantMsg)), "zoomed out: plant count note: " + await p.evaluate(() => window.OSAP_INFRA.state().plantMsg));
  ok(errors.length === 0, "zoomed out: no page errors " + errors.join(" | "));
  await ctx.close();
}
// ---------- phone, classic controls ----------
{
  const { ctx, p, errors } = await open({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }, "", "ok", "ok");
  await p.evaluate(() => { window.OSAP_ATAK.mode(false); if (window.OSAP_TOOLS) window.OSAP_TOOLS.fold(false); }); await p.waitForTimeout(200);
  await p.evaluate(() => document.querySelector(".mlctl .mlbtn").click()); await p.waitForTimeout(200);
  ok(await shown(p, '#pwr-sec input[data-pwr="lines"]'), "phone classic: Power grid switches in the Layers panel");
  await p.evaluate(() => window.__asapMap.setView([13.75, 100.5], 9, { animate: false }));
  await p.check('#pwr-sec input[data-pwr="lines"]'); await p.waitForTimeout(1800);
  const g = await grid(p);
  ok(g.paths.length === 4, "phone classic: lines drawn");
  ok(errors.length === 0, "phone: no page errors " + errors.join(" | "));
  await ctx.close();
}
await browser.close(); server.close();
console.log(fails ? fails + " failed" : "all passed"); process.exit(fails ? 1 : 0);
