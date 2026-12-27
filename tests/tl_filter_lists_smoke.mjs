// Headless check of the Master timeline's Layer, Record and Source lists (index.html fillFilters): they are built from the records
// themselves and rebuilt as records arrive, so sources that load after start-up (news, posts, live feeds) are listed; sources are
// grouped by source type with a whole-group choice; every count matches the records; choosing a group or a source lists only its
// records; Clear filters empties every list choice. One outlet is one line, whether its report came from its own feed, a copy
// sorted into a topic or a news search. owner 2026-12-14: "there is not options for source type".
// Run from the repo root: node tests/tl_filter_lists_smoke.mjs   (needs the playwright package and Chromium)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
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

async function check(cc) {
  const ctx = await browser.newContext({ serviceWorkers: "block", viewport: { width: 1400, height: 900 } });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  await ctx.addInitScript(() => { try { localStorage.setItem("osap-home", "map"); localStorage.setItem("asap-period", JSON.stringify({ p: "all" })); } catch (e) {} });
  const p = await ctx.newPage(); const errors = []; p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(base + "#" + cc + "/timeline", { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => window.TSAP && window.TSAP.timeline && window.TSAP.records.some((r) => r.layer === "news"), null, { timeout: 90000 });
  await p.waitForTimeout(2500);
  await p.evaluate(() => { if (window.OSAP_TODAY && window.OSAP_TODAY.isOpen()) document.querySelector(".tdmap").click(); }); await p.waitForTimeout(300);
  const lists = () => p.evaluate(() => {
    const R = window.TSAP.records, opts = (id) => [...document.getElementById(id).options].map((o) => ({ v: o.value, t: o.textContent, g: o.parentNode.tagName === "OPTGROUP" ? o.parentNode.label : "" }));
    const n = (o) => +((o.t.match(/\((\d+)\)$/) || [])[1]);
    const plain = (t) => String(t || "").replace(/\s*\((?:via [^()]*|Bing search)\)\s*$/i, "").trim().toLowerCase(), name = (o) => plain(o.t.replace(/ \(\d+\)$/, ""));
    const bySrc = {}, ids = {}, byLayer = {}, byType = {};
    R.forEach((r) => { if (r.src && r.src.id) { const k = plain(r.src.name); bySrc[k] = (bySrc[k] || 0) + 1; ids[r.src.id] = 1; } byLayer[r.layer] = (byLayer[r.layer] || 0) + 1; byType[r.type] = (byType[r.type] || 0) + 1; });
    const src = opts("tl-src"), lay = opts("tl-layer"), typ = opts("tl-type");
    const one = src.filter((o) => o.v && o.v.slice(0, 2) !== "t:"), grp = src.filter((o) => o.v.slice(0, 2) === "t:"), listed = {};
    one.forEach((o) => { listed[name(o)] = (listed[name(o)] || 0) + n(o); });
    const outlets = one.filter((o) => o.v.slice(0, 2) === "o:").map((o) => o.g + "|" + name(o));
    return {
      nSrc: Object.keys(bySrc).length, one: Object.keys(listed).length, nIds: Object.keys(ids).length, twice: outlets.filter((k, i) => outlets.indexOf(k) !== i), outlets: outlets.length, groups: grp.map((o) => o.g), groupSum: grp.reduce((a, o) => a + n(o), 0), nRec: R.filter((r) => r.src && r.src.id).length,
      srcBad: Object.keys(bySrc).filter((k) => listed[k] !== bySrc[k]).slice(0, 5), news: one.some((o) => /^o:news:/.test(o.v)),
      grouped: src.filter((o) => o.v).every((o) => o.g), layBad: lay.filter((o) => o.v && n(o) !== byLayer[o.v]).map((o) => o.v),
      layAll: Object.keys(byLayer).filter((l) => !lay.some((o) => o.v === l)), typBad: typ.filter((o) => o.v && n(o) !== byType[o.v]).map((o) => o.v),
      typAll: Object.keys(byType).filter((t) => !typ.some((o) => o.v === t)), first: (one.find((o) => o.v.slice(0, 2) === "o:") || one[0] || {}).v, newsGroup: grp.some((o) => o.v === "t:news"),
    };
  });
  const L = await lists();
  ok(L.one === L.nSrc && L.nSrc > 1, `${cc}: Source lists every source on the timeline (${L.one} of ${L.nSrc})`);
  ok(L.outlets > 0 && !L.twice.length, `${cc}: one outlet is one line in its group (${L.outlets} outlets, ${L.nIds} source ids)${L.twice.length ? " (twice: " + L.twice.slice(0, 5).join(", ") + ")" : ""}`);
  ok(L.news, `${cc}: news outlets that load after start-up are in the Source list`);
  ok(L.grouped && L.groups.length >= 2, `${cc}: sources grouped by source type (${L.groups.join(", ")})`);
  ok(L.groupSum === L.nRec, `${cc}: source-type group counts add up to the records (${L.groupSum} = ${L.nRec})`);
  ok(!L.srcBad.length, `${cc}: each source's count matches its records${L.srcBad.length ? " (off: " + L.srcBad.join(", ") + ")" : ""}`);
  ok(!L.layBad.length && !L.layAll.length, `${cc}: Layer list counts match and every layer with records is listed${L.layAll.length ? " (missing " + L.layAll.join(", ") + ")" : ""}`);
  ok(!L.typBad.length && !L.typAll.length, `${cc}: Record list counts match and every kind is listed (incl. reports)${L.typAll.length ? " (missing " + L.typAll.join(", ") + ")" : ""}`);
  const pick = async (id, v) => { await p.selectOption("#" + id, v); await p.waitForTimeout(400); };
  const shownSrc = () => p.evaluate(() => { const by = {}; window.TSAP.records.forEach((r) => { by[r.id] = r; }); return window.TSAP.timeline().ids.map((i) => by[i] && by[i].src && by[i].src.id); });
  const shownNames = () => p.evaluate(() => { const by = {}; window.TSAP.records.forEach((r) => { by[r.id] = r; }); return window.TSAP.timeline().ids.map((i) => String(by[i] && by[i].src && by[i].src.name).replace(/\s*\((?:via [^()]*|Bing search)\)\s*$/i, "").trim().toLowerCase()); });
  if (L.newsGroup) {
    await pick("tl-src", "t:news");
    const ids = await shownSrc(), ok1 = await p.evaluate((ids) => ids.length > 0 && ids.every((i) => i && /^news-/.test(i) || /News outlet|News search/.test(((window.TSAP.records.find((r) => r.src && r.src.id === i) || {}).src || {}).kind || "")), ids);
    ok(ok1, `${cc}: "All news outlets" lists only news outlet records (${ids.length})`);
  }
  await pick("tl-src", L.first);
  const one = await shownNames(), want = L.first.replace(/^o:[a-z]+:/, "");
  ok(one.length > 0 && one.every((i) => i === want), `${cc}: one source lists only that source (${L.first}: ${one.length})`);
  ok(await p.evaluate((v) => document.getElementById("tl-src").value === v, L.first), `${cc}: the choice stays selected after the list is rebuilt`);
  await p.evaluate(() => document.getElementById("tl-reset").click()); await p.waitForTimeout(400);
  ok(await p.evaluate(() => ["tl-layer", "tl-type", "tl-src"].every((i) => document.getElementById(i).value === "")), `${cc}: Clear filters empties every list`);
  ok(!errors.length, `${cc}: no page errors${errors.length ? ": " + errors.slice(0, 2).join(" | ") : ""}`);
  await ctx.close();
}
await check("th");
await check("jp");
await browser.close(); server.close();
console.log(fails ? fails + " FAILED" : "all passed");
process.exit(fails ? 1 : 0);
