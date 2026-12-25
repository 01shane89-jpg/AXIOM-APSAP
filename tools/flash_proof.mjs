// Planted case for flash alerts (tools/flash_lib.mjs, sent by tools/push_watches.mjs): proves that today's page and rule can still
// raise a FLASH alert. CEO rules 16 Dec 2026, item 1: every detector gets a known positive replayed through the REAL rule on a
// schedule, and no flag means the job goes red, because a quiet day cannot be told from a broken rule otherwise (airdark-v1's
// timing bug kept its live rule silent for days with a full feed).
//
// What is replayed: two outlets' headlines about one real event (tools/flash_proof_case.json; recorded headlines, dates moved to
// "a few minutes ago" at run time) are laid into that country's news file, the country page is opened headless on the repo's own
// data exactly as the push check opens it (index.html?watchscan=1, network cut off), window.OSAP_WATCH.matches() lists what a
// watch on that country matches, and flash_lib.isFlash() decides, as tools/push_watches.mjs does. The case passes only when:
//   - every planted positive is matched and grouped into ONE event carried by two or more sources, and that event is a flash;
//   - every planted negative (a violence word used for something else, one source) is matched and is NOT a flash;
//   - the planted follow-up (two outlets on one event first reported more than a day ago, the newest report minutes old) is matched
//     as ONE serious event with two sources and is NOT a flash, because only its age rules it out (flash_lib.freshEvent).
// The second check keeps the proof honest the other way: a rule that flags everything would also "fire".
//
// Flash alerts are not a locked feature (they are a notice about reports, situational awareness only), so the case and the result
// are public. Nothing is sent and nothing is written to data/: the planted items exist only inside the headless page.
//
//   node tools/flash_proof.mjs [case.json] [out.json]
//     prints one line per check, writes the result to out.json when given (keeping that file's last_ok when this run fails),
//     exits 1 when the case did not fire as it should.
// Result (osap-flash-proof/1): { schema, at, case, ok, last_ok, checks: [{ ok, what }], ms }. .github/workflows/proof-flash.yml
// runs it every day and commits it as data/live/flash-proof.json; the Push to phone panel (assets/osap-push.js) shows
// "Flash alerts last proved able to fire on <day>", or in red that the self-test failed.
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { isFlash, serious } from "./flash_lib.mjs";

export const SCHEMA = "osap-flash-proof/1", CASE_SCHEMA = "osap-flash-proof-case/1";
const HERE = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.resolve(HERE, "..");

/** The case file, checked. Throws when it is not one. */
export function readCase(fx) {
  if (!fx || fx.schema !== CASE_SCHEMA || !/^[a-z]{2}$/.test(fx.cc || "") || !Array.isArray(fx.positive) || fx.positive.length < 2)
    throw new Error("not a flash planted case file");
  const outlets = new Set(fx.positive.map((p) => p.outlet));
  if (outlets.size < 2) throw new Error("a planted positive needs two different outlets");
  return fx;
}

/** "YYYY-MM-DDTHH:MM" (UTC, minutes), as the news files date items */
export const stamp = (ms) => new Date(ms).toISOString().slice(0, 16);

/** The news items to lay into the country's file: each planted headline as tools/flash_news.mjs would have made it, dated
    `ago` minutes before now. Links are on a reserved .invalid host, so a planted item can never be mistaken for a real report. */
export function plantedItems(fx, now = Date.now()) {
  const one = (p, i, kind) => plantItem(p, `${kind}/${i}`, fx.geo, now);
  return { pos: fx.positive.map((p, i) => one(p, i, "pos")), neg: (fx.negative || []).map((p, i) => one(p, i, "neg")), old: (fx.followup || []).map((p, i) => one(p, i, "old")) };
}
/** One planted headline as a news item (also used by tools/area_proof.mjs). p.geo, when given, wins over the case's geo. */
export function plantItem(p, id, geo, now = Date.now()) {
  const g = p.geo || geo;
  return {
    title: p.title, title_en: p.title, summary: p.summary || "", summary_en: p.summary || "", mt: null,
    date: stamp(now - (p.ago == null ? 10 : p.ago) * 6e4), link: `https://planted.osap.invalid/${id}`,
    outlet: p.outlet, lang: "en", via: "RSS", state: false, sum_rel: "keep",
    geo: g ? { n: g.n, la: g.la, lo: g.lo, p: g.p || "city" } : null,
  };
}

/** Judge what the page matched. ms: OSAP_WATCH.matches() rows; planted: plantedItems(). Returns { ok, checks: [{ ok, what }] } */
export function judge(ms, planted) {
  const checks = [], add = (ok, what) => checks.push({ ok: !!ok, what });
  const byUrl = (u) => ms.filter((m) => m.url === u);
  const pos = planted.pos.map((it) => byUrl(it.link)), neg = planted.neg.map((it) => byUrl(it.link));
  add(pos.every((a) => a.length), `page matched every planted positive (${pos.filter((a) => a.length).length} of ${pos.length})`);
  const rows = pos.flat(), groups = new Set(rows.map((m) => m.gk));
  add(rows.length && groups.size === 1, `planted positives grouped into one event (${groups.size} group${groups.size === 1 ? "" : "s"})`);
  const ns = rows.length ? Math.max(...rows.map((m) => +m.ns || 1)) : 0;
  add(ns >= 2, `the event is carried by two or more sources (${ns})`);
  add(rows.length && rows.every((m) => serious(m)), "the event is serious (flash_lib.serious)");
  add(rows.length && rows.every((m) => isFlash(m)), "the event is a FLASH (flash_lib.isFlash)");
  neg.forEach((a, i) => {
    add(a.length, `page matched planted negative ${i + 1}`);
    add(a.length && !a.some((m) => isFlash(m)), `planted negative ${i + 1} is not a flash`);
  });
  if ((planted.old || []).length) {
    const old = planted.old.map((it) => byUrl(it.link)), all = old.flat();
    add(old.every((a) => a.length) && new Set(all.map((m) => m.gk)).size === 1 && all.every((m) => (+m.ns || 1) >= 2 && serious(m)),
      "the planted follow-up is matched as one serious event with two or more sources");
    add(all.length && !all.some((m) => isFlash(m)), "a follow-up to an event first reported over a day ago is not a flash");
  }
  return { ok: checks.every((c) => c.ok), checks };
}

function loadPlaywright() {
  const req = createRequire(import.meta.url);
  for (const m of ["playwright-core", "playwright", "/opt/node22/lib/node_modules/playwright"]) { try { return req(m); } catch (e) {} }
  throw new Error("playwright-core is not installed (npm install --no-save playwright-core)");
}
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".css": "text/css", ".png": "image/png", ".svg": "image/svg+xml", ".webmanifest": "application/manifest+json" };
function serve(root, newsCc, addItems) {
  const srv = http.createServer((q, s) => {
    const p = path.normalize(decodeURIComponent(q.url.split("?")[0])).replace(/^(\.\.[/\\])+/, "");
    const f = path.join(root, p === "/" ? "index.html" : p);
    if (!f.startsWith(root)) { s.writeHead(403); return s.end(); }
    fs.readFile(f, (e, b) => {
      if (e) { s.writeHead(404); return s.end(); }
      // the planted items are laid into the country's own news file as the page asks for it; the file on disk is never changed
      if (p.replace(/\\/g, "/") === `/data/live/news/${newsCc}.js`) b = Buffer.from(String(b) + `\n;(function(){var n=window.ASAP_NEWS;if(!n)return;var it=n.items=n.items||{};it[${JSON.stringify(newsCc)}]=(it[${JSON.stringify(newsCc)}]||[]).concat(${JSON.stringify(addItems)});})();\n`);
      s.writeHead(200, { "content-type": TYPES[path.extname(f)] || "application/octet-stream" }); s.end(b);
    });
  });
  return new Promise((r) => srv.listen(0, "127.0.0.1", () => r(srv)));
}

/** Open the country page with the planted items and return OSAP_WATCH.matches() for a watch on the whole country, or, when
    `watches` (a list of watch rules) is given, one matches() list per watch, in order (tools/area_proof.mjs). */
export async function runPage(fx, planted, root = ROOT, watches) {
  const { chromium } = loadPlaywright(), laid = planted.pos.concat(planted.neg, planted.old || []);
  const srv = await serve(root, fx.cc, laid), port = srv.address().port;
  const opts = {}, chrome = process.env.CHROME_PATH || ["/usr/bin/google-chrome", "/opt/pw-browsers/chromium"].find((p) => fs.existsSync(p));
  if (chrome) opts.executablePath = chrome;
  const browser = await chromium.launch(opts);
  try {
    const ctx = await browser.newContext({ serviceWorkers: "block" }), LEAFLET = path.join(root, "assets/vendor/leaflet-1.9.4.js");
    await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => (/leaflet(\.min)?\.js$/.test(r.request().url()) && fs.existsSync(LEAFLET)
      ? r.fulfill({ status: 200, contentType: "text/javascript", body: fs.readFileSync(LEAFLET, "utf8") }) : r.abort()));
    const p = await ctx.newPage(), urls = new Set(laid.map((i) => i.link));
    await p.goto(`http://127.0.0.1:${port}/index.html?watchscan=1#` + (fx.cc === "th" ? "" : fx.cc + "/") + "timeline", { timeout: 60000 });
    await p.waitForFunction(() => window.OSAP_WATCH && window.TSAP, null, { timeout: 60000 });
    // wait until every planted item is a record (the news lane loads after the page), at most 60 s, then let the count settle
    await p.waitForFunction((u) => (window.TSAP.records || []).filter((r) => u.indexOf(r.url) >= 0).length >= u.length, [...urls], { timeout: 60000 }).catch(() => {});
    for (let last = -1, same = 0, t0 = Date.now(); same < 4 && Date.now() - t0 < 30000; ) {
      const n = await p.evaluate(() => (window.TSAP.records || []).length);
      same = n === last ? same + 1 : 0; last = n; await p.waitForTimeout(400);
    }
    const ws = watches || [{ layers: [], kw: [], minSev: 1 }];
    const res = await p.evaluate((ws) => ws.map((w) => window.OSAP_WATCH.matches(w)), ws);
    return watches ? res : res[0];
  } finally { await browser.close(); srv.close(); }
}

const safeJson = (t) => { try { return JSON.parse(t); } catch (e) { return null; } };
/** when the rule last fired: this run's time when it did, else the previous result's last_ok (null when it never has) */
export function lastOk(res, prev) {
  if (res && res.ok) return res.at;
  return prev && prev.schema === SCHEMA && typeof prev.last_ok === "string" && !isNaN(Date.parse(prev.last_ok)) ? prev.last_ok : null;
}

async function main() {
  const [casePath = path.join(HERE, "flash_proof_case.json"), outPath] = process.argv.slice(2);
  const t0 = Date.now(), res = { schema: SCHEMA, at: new Date().toISOString(), case: null, ok: false, checks: [] };
  try {
    const fx = readCase(JSON.parse(fs.readFileSync(casePath, "utf8")));
    res.case = fx.id;
    const planted = plantedItems(fx), ms = await runPage(fx, planted);
    Object.assign(res, judge(ms, planted));
  } catch (e) { res.checks.push({ ok: false, what: "could not run the case: " + String(e.message || e).split("\n")[0] }); }
  res.ms = Date.now() - t0;
  res.last_ok = lastOk(res, outPath && fs.existsSync(outPath) ? safeJson(fs.readFileSync(outPath, "utf8")) : null);
  if (outPath) fs.writeFileSync(outPath, JSON.stringify(res, null, 1) + "\n");
  for (const c of res.checks) console.log(`flash proof: ${c.ok ? "ok  " : "FAIL"} ${c.what}`);
  console.log(`flash proof: ${res.ok ? "FIRED" : "DID NOT FIRE as it should"} (${res.case || "no case"}, ${(res.ms / 1000).toFixed(1)} s); last proved able to fire ${res.last_ok || "never"}`);
  process.exit(res.ok ? 0 : 1);
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
