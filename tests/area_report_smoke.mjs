// Headless check of the printable Area report (assets/osap-areareport.js): draw an area over the Deep South, open the report
// from the Area menu tool, the Reports menu and the Area summary panel, and check its maps (overview + one per section, drawn
// area, map icons, scale bar), its sections and rows (each with a source link or "Not mapped" and a SHA-256
// fingerprint), the report fingerprint, the period and base-map switches, and the AI summary (a mocked on-device model): it
// carries the "AI generated" tag and drops a sentence that cites nothing. The report changes no record and no area.
// Run from the repo root: node tests/area_report_smoke.mjs   (needs the playwright package and Chromium; OUT=dir saves screenshots)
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
const ctx = await browser.newContext({ serviceWorkers: "block", viewport: { width: 1400, height: 900 } });
await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
await ctx.addInitScript(() => {
  try { localStorage.setItem("osap-home", "map"); localStorage.setItem("osap-ui", "classic"); } catch (e) {}
  /* a stand-in on-device model: one cited sentence, one uncited sentence that shares nothing with any item */
  self.LanguageModel = { availability: async () => "available", create: async () => ({ prompt: async () => "Several incidents were reported in the area [1][2]. Zebra quantum marmalade xylophone.", destroy() {} }) };
});
const p = await ctx.newPage(); const errors = []; p.on("pageerror", (e) => errors.push(e.message));
await p.goto(base + "#th/timeline", { waitUntil: "domcontentloaded" });
await p.waitForFunction(() => window.TSAP && window.TSAP.areaApi && window.OSAP_AREAREPORT, null, { timeout: 60000 });
await p.waitForTimeout(9000);
await p.evaluate(() => { if (window.OSAP_TODAY && window.OSAP_TODAY.isOpen()) document.querySelector(".tdmap").click(); });
await p.evaluate(() => { document.querySelector('#period-seg [data-p="all"]').click(); document.querySelector('#view-seg [data-view="cf-thailand-deep-south"]').click(); });
await p.waitForTimeout(5000);
ok(await p.evaluate(() => (window.OSAP_AREA_TOOLS || []).some((t) => t.id === "areareport")), "Area menu lists Area report");
ok(await p.evaluate(() => window.OSAP_REPORTS.list().some((r) => r.id === "areareport" && !r.ready)), "Reports menu lists Area report, greyed until an area is drawn");
ok(await p.evaluate(() => window.OSAP_AREAREPORT.open() === false && document.getElementById("brief").hidden), "no area: the report does not open");
const P = [[6.0, 100.9], [6.0, 102.1], [7.0, 102.1], [7.0, 100.9]];
const before = await p.evaluate((P) => { window.TSAP.areaApi.setArea(P); return { n: window.TSAP.areaApi.records().length, a: JSON.stringify(window.TSAP.areaApi.area()) }; }, P);
await p.waitForTimeout(800);
ok(await p.evaluate(() => window.OSAP_REPORTS.list().some((r) => r.id === "areareport" && r.ready)), "Reports menu: Area report ready once an area is drawn");
ok(await p.evaluate(() => !!document.querySelector('#area-ctl [data-area="report"]')), "classic area panel has an Area report button");
await p.evaluate(() => document.querySelector('#area-ctl [data-area="report"]').click());
await p.waitForSelector("#brief .arp", { timeout: 15000 });
const r = await p.evaluate(() => {
  const b = document.getElementById("brief"), q = (s) => b.querySelectorAll(s);
  return { open: !b.hidden && document.documentElement.classList.contains("briefing"), maps: q(".arpmap").length, secs: [...q("h3.tls")].map((h) => h.textContent),
    area: q(".arpover path[stroke='#b3261e']").length, syms: q(".arpover use").length, scale: [...q(".arpover text")].some((t) => / k?m$/.test(t.textContent)),
    rowsI: q("tr[id^='arp-I']").length, rowsR: q("tr[id^='arp-R']").length, rowsM: q("tr[id^='arp-M']").length,
    noLink: [...q("tr[id^='arp-I'],tr[id^='arp-R']")].filter((tr) => !tr.querySelector("a[href^='http']")).length,
    cites: q("a.arpc").length, badCite: [...q("a.arpc")].filter((a) => !b.querySelector(a.getAttribute("href"))).length,
    auto: !!b.querySelector("h3.tls .aitag"), tiles: q("img.arpt").length, outline: q(".arpbase path").length };
});
ok(r.open, "report opens in the brief overlay");
ok(r.maps >= 3, "overview map plus section maps (" + r.maps + ")");
ok(r.secs.some((s) => /Overview map/.test(s)) && r.secs.some((s) => /Reported incidents/.test(s)) && r.secs.some((s) => /Other reports/.test(s)) && r.secs.some((s) => /Map objects/.test(s)), "sections: summary, overview, incidents, other reports, map objects");
ok(r.area >= r.maps, "every map draws the area outline");
ok(r.syms > 0, "icons on the maps (" + r.syms + ")");
ok(r.scale, "scale bar");
ok(r.rowsI > 0 && r.rowsR > 0, "incident rows " + r.rowsI + ", other report rows " + r.rowsR);
ok(r.rowsM > 0, "map object rows from the map's own layers (" + r.rowsM + ")");
ok(r.cites > 0 && r.badCite === 0, "Automatic summary cites report rows (" + r.cites + "), all resolve");
ok(r.auto, "Automatic tag on the summary");
ok(r.tiles > 0 && r.outline > 0, "base tiles requested, outlines underneath for offline");
await p.waitForFunction(() => /^[0-9a-f]{64}$/.test((document.getElementById("arp-fp") || {}).textContent || ""), null, { timeout: 15000 });
ok(await p.evaluate(() => [...document.querySelectorAll("#brief [data-arpfp]")].every((s) => /^[0-9a-f]{64}$/.test(s.textContent))), "every row has a SHA-256 fingerprint, plus the report fingerprint");
const okRec = await p.evaluate(() => { const b = document.getElementById("brief"), c = window.OSAP_AREAREPORT._collect(); const it = c.inc.concat(c.rep).filter((x) => x.rec)[0];
  return !it || (b.querySelector('[data-arpfp="' + it.no + '"]').textContent === window.TSAP.areaApi.fingerprints()[it.rec.id]); });
ok(okRec, "a record's row fingerprint is its record fingerprint");
// AI summary on request
await p.waitForSelector("#arp-aigo", { timeout: 10000 });
await p.click("#arp-aigo");
await p.waitForSelector("#arp-ai.arpai", { timeout: 10000 });
const ai = await p.evaluate(() => { const b = document.getElementById("arp-ai"); return { tag: b.querySelector(".aitag") && b.querySelector(".aitag").textContent, n: b.querySelectorAll("p.bm").length, txt: b.textContent }; });
ok(ai.tag === "AI generated", "AI summary carries the AI generated tag");
ok(/\[I1\]|\[R1\]/.test(ai.txt) && !/Zebra/.test(ai.txt) && /left out/.test(ai.txt), "AI sentence cites rows; the uncited one is dropped");
if (OUT) await p.screenshot({ path: OUT + "/area-report.png", fullPage: false });
// base map switch
await p.selectOption("#arp-base", "none");
await p.waitForTimeout(300);
ok(await p.evaluate(() => document.querySelectorAll("#brief img.arpt").length === 0 && /Outlines only/.test(document.querySelector("#arp-base option:checked").textContent)), "Map: Outlines only draws no tiles");
await p.selectOption("#arp-base", "streets");
// period switch follows the page period
await p.selectOption("#arp-period", "24h");
await p.waitForTimeout(1500);
ok(await p.evaluate(() => /24 hours/i.test(document.querySelector("#brief .tlrsubt").textContent) && document.querySelector('#period-seg [data-p="24h"]').getAttribute("aria-pressed") === "true"), "Period switch changes the page period and the report");
await p.evaluate(() => document.querySelector('#period-seg [data-p="all"]').click());
// close, then open from the Area summary panel
await p.click("#arp-close");
ok(await p.evaluate(() => document.getElementById("brief").hidden && !document.documentElement.classList.contains("briefing")), "Close shuts the report");
await p.evaluate(() => document.querySelector('#area-ctl [data-area="sum"]').click());
await p.waitForTimeout(800);
const hasBtn = await p.evaluate(() => !!document.querySelector("[data-as-report]"));
ok(hasBtn, "Area summary panel offers Full report with maps");
if (hasBtn) { await p.evaluate(() => document.querySelector("[data-as-report]").click()); await p.waitForSelector("#brief .arp", { timeout: 15000 }); ok(true, "opens from the Area summary"); }
await p.keyboard.press("Escape");
const after = await p.evaluate(() => ({ n: window.TSAP.areaApi.records().length, a: JSON.stringify(window.TSAP.areaApi.area()) }));
ok(after.n === before.n && after.a === before.a, "no record and no area changed");
// the map frame uses the same Web Mercator pixels as Leaflet, so tiles and marks line up
ok(await p.evaluate(() => [[6.5, 101.7, 11], [-33.9, 151.2, 14], [64.1, -21.9, 9]].every(([la, lo, z]) => { const a = window.OSAP_AREAREPORT._merc(la, lo, z), b = L.CRS.EPSG3857.latLngToPoint(L.latLng(la, lo), z); return Math.abs(a[0] - b.x) < 0.01 && Math.abs(a[1] - b.y) < 0.01; })), "map projection matches Leaflet's Web Mercator");
// one story is one item: made-up records stand in for the live ones, so this does not depend on the day's news
const st = await p.evaluate(() => {
  const api = window.TSAP.areaApi, keep = api.records, now = new Date().toISOString(), at = { lat: 6.5, lon: 101.5, ts: now, issued: now, status: "reported", cat: "News" };
  const mk = (o) => Object.assign({}, at, o);
  const rows = [
    mk({ id: "t-n1", layer: "news", news: true, title: "Gang attack leaves 300 dead", url: "https://example.org/a", src: { name: "Example Times" } }),
    mk({ id: "t-l1", layer: "conflict", lf: true, title: "Gang attack leaves 300 dead", url: "https://example.org/a", src: { name: "Example Times (via Google News)" } }),
    mk({ id: "t-l2", layer: "disaster", lf: true, title: "Gang attack leaves 300 dead", url: "https://example.org/a", src: { name: "Example Times" } }),
    mk({ id: "t-u1", layer: "conflict", title: "Government of X vs Y", cat: "Conflict event (UCDP, state-based)", detail: "Deaths: best estimate 7 (low 5, high 9).", url: "https://example.org/u", src: { name: "UCDP" } }),
    mk({ id: "t-f1", layer: "news", news: true, title: "fr report from Le Journal, not translated yet", untr: true, orig: "Le vrai titre", origLang: "fr", url: "https://example.org/f", src: { name: "Le Journal" } }),
    mk({ id: "t-out", layer: "news", news: true, lat: 40, lon: 10, title: "Far away", url: "https://example.org/z", src: { name: "Example Times" } })];
  api.records = () => rows;
  try {
    const g = window.OSAP_AREASUM._gather(), mine = g.items.filter((i) => /^t-/.test(i.id)), c = window.OSAP_AREAREPORT._collect(), S = window.OSAP_AREASUM._story;
    return { ids: mine.map((i) => i.id).sort(), topics: (mine.find((i) => /300 dead/.test(i.title)) || {}).topics, ucdp: (mine.find((i) => i.id === "t-u1") || {}).killed,
      inc: c.inc.map((i) => i.id).filter((i) => /^t-/.test(i)), orig: (mine.find((i) => i.id === "t-f1") || {}).orig, text: JSON.stringify(window.OSAP_AREASUM._automatic(g)),
      srcs: S.sources(["Example Times", "Example Times (via Google News)", "Example Times (Bing search)", "UCDP"]) };
  } finally { api.records = keep; }
});
ok(st.ids.length === 3 && st.ids.filter((i) => /^t-[nl]/.test(i)).length === 1, "an article sorted into two topics is one item, and one outside the area is none: " + st.ids.join(","));
ok(st.topics && st.topics.length === 2, "it keeps both topics: " + (st.topics || []).join(", "));
ok(st.ucdp === 7 && st.inc.includes("t-u1"), "a UCDP event is a reported incident with its best estimate of deaths: " + st.ucdp);
ok(st.orig === "Le vrai titre", "a report not translated yet keeps its own headline");
ok(/highest figure recorded is 7 killed/.test(st.text) && /1 other report mentions deaths or injuries in the headline and may give higher figures/.test(st.text), "the casualty line does not pass a record's 7 off as the highest report");
ok(st.srcs === 2, "one outlet read two ways is one source: " + st.srcs);
// open data whose items share one link (the World Port Index) keep their own positions
const od = await p.evaluate(() => {
  const api = window.TSAP.areaApi, keep = api.openData, two = [["Port: Near", 6.5, 101.5], ["Port: Far away", -35.05, 173.767]];
  api.openData = () => two.map((x) => ({ t: x[0], la: x[1], lo: x[2], u: "https://example.org/ports", src: "Port list", cat: "Infrastructure" }));
  try { const c = window.OSAP_AREAREPORT._collect(); return c.inc.concat(c.rep).filter((i) => /^Port: /.test(i.title)).map((i) => [i.title, i.lat, i.lon].join("|")); } finally { api.openData = keep; }
});
ok(JSON.stringify(od) === JSON.stringify(["Port: Near|6.5|101.5"]), "a port is drawn where it is, not where the last port on the same link is: " + od.join(", "));
// a list that keeps only its newest items never makes a trend: ten posts and ten headlines this week, none from the week before
const tr = await p.evaluate(() => {
  const at = (d) => Date.now() - d * 864e5, it = (kind, d, n) => ({ id: kind + d + "-" + n, title: "Item " + n, detail: "", when: "", t: at(d), src: "Example Times", url: "https://example.org/" + kind + d + n, kind, layer: "News", place: "", sev: 0 });
  const many = (kind, d, n) => Array.from({ length: n }, (_, i) => it(kind, d, i)), write = (g) => window.OSAP_AREASUM._automatic(Object.assign({ events: [], nolocIn: 0, period: "all dates" }, g)).paras.join(" ");
  const capped = [...many("social", 1, 10), ...many("news", 1, 10), ...many("record", 1, 5), ...many("neighbour", 1, 5)];
  return { area: write({ items: capped }), whole: write({ items: [...many("news", 1, 9), ...many("news", 9, 3), ...many("social", 1, 10)], newsFull: true }), even: write({ items: [...many("news", 1, 5), ...many("news", 9, 5), ...many("social", 1, 10)], newsFull: true }) };
});
ok(!/reporting is (rising|falling|steady)/i.test(tr.area) && /No trend is given/.test(tr.area), "an area's items make no trend, and the summary says why");
ok(/News reporting is rising: 9 reports in the last 7 days against 3 the week before/.test(tr.whole), "a news read that holds both weeks whole does, from its news reports only");
ok(/News reporting is steady: 5 reports in the last 7 days and 5 the week before/.test(tr.even), "social posts do not tip it");
// the incident words
const ik = await p.evaluate(() => ["Bomb explodes near school", "Gunmen shoot ranger", "Landmine injures soldier", "Flood warning issued"].map((t) => window.OSAP_AREAREPORT._incKind({ title: t })));
ok(ik.join(",") === "strike,clash,landmine,", "incident kinds by fixed words: " + ik.join(","));
const ik2 = await p.evaluate(() => ["Russians kill four people in Kharkiv Oblast", "Bus crash kills four people", "Ferry sinks, coast guard says storm killed 12 people", "Nurses' strike enters second week"].map((t) => window.OSAP_AREAREPORT._incKind({ title: t })));
ok(ik2.join(",") === "clash,,maritime,", "killing people is an attack only when no accident or disaster is named: " + ik2.join(","));
const ik3 = await p.evaluate(() => ["Gisborne council shoots 115 peacocks in seasonal pest cull", "Police shoot two aggressive dogs", "Man killed in elephant attack", "Boy attacked by a dog", "Tamil Tigers attack navy base", "Snake Island attack kills two soldiers", "Herder killed in attack by cattle herders", "Gunmen shoot man and his dog"].map((t) => window.OSAP_AREAREPORT._incKind({ title: t })));
ok(ik3.join(",") === ",,,,clash,clash,clash,clash", "animals shot or attacking are not a shooting, clash or attack, and names that only sound like animals still are: " + ik3.join(","));
ok(errors.length === 0, "no page errors" + (errors.length ? ": " + errors.slice(0, 3).join(" | ") : ""));
await browser.close(); server.close();
console.log(fails ? fails + " FAILED" : "ALL PASSED");
process.exit(fails ? 1 : 0);
