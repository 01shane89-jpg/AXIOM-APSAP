// Deep South refresh (run by .github/workflows/refresh-flood.yml, step "deepsouth", or by hand with Node 18+).
// Feeds Thailand's insurgency layer only: Pattani, Yala, Narathiwat and Songkhla's Chana, Thepha, Na Thawi and Saba Yoi districts.
//   1. Deep South outlets, official bodies and news searches (tools/deepsouth_feeds.json), kept only when an item names a
//      Deep South place (unless the feed is Deep South only) AND a security word. Thai text is machine-translated (tools/translate.mjs).
//   2. Thailand's general outlets are not fetched again: their Deep South items are taken from data/live/news.js (the news step).
//   3. UCDP candidate events for the Patani conflict over the past 13 months (the monthly files; refresh_more.mjs keeps only the newest).
// Each item gets a kind (ied, shooting, arson, raid_or_arrest, clash ...) from words in its headline, and the district it names;
// both are marked as machine-sorted. Items are unverified reports, never evidence. Items are kept for three years (merged by link).
// Writes data/live/deepsouth.js. PROBE=1 writes probe-out/deepsouth.json instead (per-feed result and sample headlines), never data/.
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { translateAll, saveCache, decodeEntities, forget } from "./translate.mjs";
import { parseFeed } from "./feedparse.mjs";

const PROBE = process.env.PROBE === "1", TIMEOUT = 20000, KEEP_DAYS = 1095, CAP = 4000, OUT = "data/live/deepsouth.js";
const stamp = new Date().toISOString().slice(0, 16).replace("T", " ") + "Z";
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0 Safari/537.36 (AXIOM-OSAP Deep South refresh)";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const iso = (d) => { const t = new Date(d); return isNaN(t) ? "" : t.toISOString().slice(0, 16); };

async function get(url, accept) {
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), TIMEOUT);
  try {
    const r = await fetch(url, { signal: ctl.signal, redirect: "follow", headers: { "user-agent": UA, accept: accept || "application/rss+xml, application/xml, text/xml, */*" } });
    if (!r.ok) throw new Error("HTTP " + r.status);
    return await r.text();
  } finally { clearTimeout(t); }
}

import { classify, figure, place, relevant, markAlerts, KILLED, INJURED, placeSubst, placeMismatch } from "./deepsouth_lib.mjs";
import { staleSearchResult } from "./conflict_lib.mjs";
import { stripOutletText } from "./outlet_text.mjs";
import { searchDated } from "./news_dedupe.mjs";
import { readIndex, plan as capturePlan, write as captureWrite, toCapture, toTranslation } from "./capture_lib.mjs";
import { plan as claimPlan, RULES as CLAIM_RULES } from "./claim_lib.mjs";
import { build as buildIncidents } from "./incident_lib.mjs";
import { plan as decisionPlan, TITLE as DECISION_TITLE } from "./decision_lib.mjs";
import { publicSource, feedId } from "./feed_ids.mjs";

// Kept from refresh_news.mjs: a search engine's result list is read only where its robots.txt allows the path for every agent.
const robotsCache = {};
async function robotsAllow(url) {
  const u = new URL(url);
  if (!(u.origin in robotsCache)) robotsCache[u.origin] = get(u.origin + "/robots.txt", "text/plain").catch((e) => (/HTTP 4/.test(e.message) ? "" : null));
  const txt = await robotsCache[u.origin];
  if (txt === null) return false;
  let on = false, best = { len: -1, allow: true };
  const path = u.pathname + u.search;
  for (const raw of txt.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, "").trim(), m = line.match(/^([a-z-]+)\s*:\s*(.*)$/i); if (!m) continue;
    const k = m[1].toLowerCase(), v = m[2].trim();
    if (k === "user-agent") { on = v === "*"; continue; }
    if (!on || (k !== "allow" && k !== "disallow") || !v) continue;
    const re = new RegExp("^" + v.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\\\$$/, "$"));
    if (re.test(path) && v.length > best.len) best = { len: v.length, allow: k === "allow" };
  }
  return best.allow;
}
function unwrap(link) {
  try { const u = new URL(link); if (/bing\.com$/.test(u.hostname) && u.searchParams.get("url")) return u.searchParams.get("url"); } catch (e) {}
  return link;
}

// A page's own story links (for official and outlet pages whose feeds are gone): link text of 15-200 characters, same site only.
// Such items carry no date; they are dated by first sighting further down.
function pageLinks(html, base) {
  const host = new URL(base).hostname, seen = new Set(), out = [];
  for (const m of html.matchAll(/<a\b[^>]*\bhref="([^"#]+)"[^>]*>([\s\S]{15,400}?)<\/a>/g)) {
    const title = m[2].replace(/<[^>]+>/g, " ").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/&#0?39;|&#8217;|&#8216;/g, "'").replace(/\s+/g, " ").trim();
    if (title.length < 15 || title.length > 200) continue;
    let link; try { link = new URL(m[1].replace(/&amp;/g, "&"), base).href; } catch (e) { continue; }
    if (new URL(link).hostname !== host || seen.has(link)) continue;
    seen.add(link); out.push({ title, summary: "", date: "", link });
  }
  return out.slice(0, 120);
}
const { feeds } = JSON.parse(fs.readFileSync("tools/deepsouth_feeds.json", "utf8"));
const status = [], fresh = [], probe = [];
// The outlets' own feeds are read a few at a time beside the searches, which go one by one, each starting at least a second after
// the one before (counted from its start, so a slow answer is not followed by a further second). Reading every feed one after
// another took about 3 minutes a run. Results are kept in the feeds' listed order, so the merge below is the same either way.
const out = feeds.map(() => ({ fresh: [], status: [], probe: [] }));
let lastSearch = 0;
async function readOne(f, k) {
  const fresh = out[k].fresh, status = out[k].status, probe = out[k].probe;
  if (f.search) { const w = lastSearch + 1000 - Date.now(); if (w > 0) await sleep(w); lastSearch = Date.now(); }
  try {
    if (f.search && !(await robotsAllow(f.url))) throw new Error("robots.txt does not allow this search");
    // Bing sometimes answers a quick run of searches with a short empty page instead of the feed: one more try after a pause
    let body = await get(f.url, f.html ? "text/html" : undefined);
    if (f.search && !/<item[\s>]/.test(body)) { await sleep(4000); body = await get(f.url); }
    const raw = f.html ? pageLinks(body, f.url) : parseFeed(body);
    const kept = [];
    for (const i of raw.slice(0, 60)) {
      const text = i.title + " " + i.summary;
      if (!relevant(f, text)) continue;
      const link = f.search ? unwrap(i.link) : i.link;
      if (!/^https?:\/\//.test(link || "")) continue;
      if (f.search && !iso(i.date)) continue;   // an undated search result cannot be placed in time
      if (!f.html && !f.search && !iso(i.date) && f.state) continue;   // an official feed item without a date cannot be placed in time
      let outlet = f.outlet;
      if (f.search) { try { outlet = (i.source || new URL(link).hostname.replace(/^www\./, "")) + " (via " + f.outlet + ")"; } catch (e) {} }
      kept.push({ title: i.title, summary: i.summary.slice(0, 300), date: iso(i.date), link, outlet, lang: f.lang, via: f.search ? "search" : "RSS",
        ...(f.state ? { state: true } : {}), ...(f.tier ? { ftier: f.tier } : {}), ...(f.html ? { undated: true } : {}), ...(f.nc ? { nc: true } : {}), feed: f.id });
    }
    fresh.push(...kept);
    status.push({ id: f.id, source: f.outlet, url: f.url, ok: true, n: raw.length, kept: kept.length });
    if (PROBE) probe.push({ id: f.id, url: f.url, ok: true, items: raw.length, kept: kept.length, newest: raw.map((i) => iso(i.date)).sort().pop() || "",
      sample: raw.slice(0, 5).map((i) => i.title), kept_sample: kept.slice(0, 5).map((i) => i.title) });
  } catch (e) {
    const error = e.name === "AbortError" ? "timed out" : e.message;
    status.push({ id: f.id, source: f.outlet, url: f.url, ok: false, error });
    if (PROBE) probe.push({ id: f.id, url: f.url, ok: false, error });
  }
}
{
  const t0 = Date.now(), srch = [], own = [];
  feeds.forEach((f, k) => (f.search ? srch : own).push(k));
  await Promise.all([(async () => { for (const k of srch) await readOne(feeds[k], k); })(),
    ...Array.from({ length: 4 }, async () => { for (let k; (k = own.shift()) !== undefined; ) await readOne(feeds[k], k); })]);
  out.forEach((o) => { fresh.push(...o.fresh); status.push(...o.status); probe.push(...o.probe); });
  console.log("Deep South: " + feeds.length + " feeds and searches read in " + ((Date.now() - t0) / 1000).toFixed(0) + " s");
}
// Thailand's general outlets, already read by the news step this run: keep only their Deep South items (no second fetch)
try {
  const t = fs.readFileSync("data/live/news.js", "utf8"), n = JSON.parse(t.slice(t.indexOf("=") + 1).trim().replace(/;$/, ""));
  const th = (n.items && n.items.th) || [];
  const kept = th.filter((i) => relevant({}, [i.title, i.summary, i.title_en, i.summary_en].filter(Boolean).join(" ")))
    .map((i) => ({ title: i.title, summary: (i.summary || "").slice(0, 300), date: i.date, link: i.link, outlet: i.outlet, lang: i.lang, via: "news step",
      ...(i.title_en ? { title_en: i.title_en } : {}), ...(i.summary_en ? { summary_en: i.summary_en } : {}), ...(i.mt ? { mt: i.mt } : {}),
      ...(i.state ? { state: true } : {}), ...(i.nc ? { nc: true } : {}), feed: "news" }));
  fresh.push(...kept);
  status.push({ id: "news", source: "Thailand's national outlets (from the news step)", ok: true, n: th.length, kept: kept.length });
} catch (e) { status.push({ id: "news", source: "Thailand's national outlets (from the news step)", ok: false, error: "news.js unreadable: " + e.message }); }

// Deep South Watch's own statistics posts (its RSS stopped in 2022): the site's newest-post listing, kept only for posts whose title
// names statistics or its DSID incident database. Figures stay in DSW's words, as its claims; nothing is computed from them.
const dswStatus = { id: "dsw-stats", source: "Deep South Watch statistics posts", ok: false, n: 0 }, dsw = [];
try {
  for (const u of ["https://deepsouthwatch.org/th/node", "https://deepsouthwatch.org/th/node?page=1"]) {
    const h = await get(u, "text/html");
    for (const m of h.matchAll(/<a[^>]+href="(\/th\/node\/\d+)"[^>]*>([^<]{8,300})<\/a>/g)) {
      const title = m[2].replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
      if (!/สถิติ|DSID|ฐานข้อมูล|statistic/i.test(title)) continue;
      const link = "https://deepsouthwatch.org" + m[1];
      if (!dsw.some((x) => x.link === link)) dsw.push({ title, link, outlet: "Deep South Watch", lang: "th", via: "site listing", kind: "statistics", claim: true, date: "", feed: "dsw-stats" });
    }
    dswStatus.pages = (dswStatus.pages || 0) + 1;
  }
  Object.assign(dswStatus, { ok: true, n: dsw.length });
  if (PROBE) console.log("DSW listing:", dsw.length, "statistics posts;", dsw.slice(0, 8).map((x) => x.title + " <" + x.link + ">").join(" | "));
} catch (e) { dswStatus.error = e.name === "AbortError" ? "timed out" : e.message; if (PROBE) console.log("DSW listing FAIL", dswStatus.error); }
status.push(dswStatus);

// UCDP candidate events for the Patani conflict, one file per month, the past 13 months. Files already read are not re-read.
let prev = {};
try { const t = fs.readFileSync(OUT, "utf8"); prev = JSON.parse(t.slice(t.indexOf("=") + 1).trim().replace(/;$/, "")); } catch (e) {}
const ucdp = new Map((prev.ucdp || []).map((e) => [e.id, e])), ucdpFiles = new Set(prev.ucdp_files || []), ucdpStatus = { id: "ucdp", source: "UCDP candidate events (monthly files)", ok: false, n: 0 };
function csvRows(t) {
  const rows = []; let row = [], cell = "", q = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) { if (c === '"') { if (t[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; continue; }
    if (c === '"') q = true; else if (c === ",") { row.push(cell); cell = ""; } else if (c === "\n") { row.push(cell); rows.push(row); row = []; cell = ""; } else if (c !== "\r") cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}
try {
  const h = await get("https://ucdp.uu.se/downloads/", "text/html");
  const since = new Date(Date.now() - 400 * 864e5), names = [...new Set([...h.matchAll(/candidateged\/(GEDEvent_v(\d+)_0_(\d+)\.csv)/g)].map((m) => m[1]))]
    .map((n) => { const m = n.match(/v(\d+)_0_(\d+)/); return { n, d: new Date(Date.UTC(2000 + +m[1], +m[2] - 1, 28)) }; }).filter((x) => x.d >= since).sort((a, b) => a.d - b.d);
  // The downloads page links only the newest months; earlier monthly files keep the same name pattern, so ask for those too.
  for (let t = new Date(since); t < new Date(); t.setUTCMonth(t.getUTCMonth() + 1)) {
    const n = "GEDEvent_v" + String(t.getUTCFullYear()).slice(2) + "_0_" + (t.getUTCMonth() + 1) + ".csv";
    if (!names.some((x) => x.n === n)) names.push({ n, d: new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), 28)), guess: true });
  }
  names.sort((a, b) => a.d - b.d);
  const listed = names.filter((x) => !x.guess), newest = listed.length ? listed[listed.length - 1].n : "", missing = [];
  let read = 0;
  for (const { n } of names) {
    if (ucdpFiles.has(n) && n !== newest) continue;   // the newest file is re-read each run: UCDP revises it
    const url = "https://ucdp.uu.se/downloads/candidateged/" + n;
    let csv = "";
    try { csv = await get(url, "text/csv"); } catch (e) { missing.push(n + " (" + e.message + ")"); continue; }
    const rows = csvRows(csv), head = rows.shift().map((x) => x.trim()), ix = (k) => head.indexOf(k);
    if (["latitude", "longitude", "date_start", "best", "country"].some((k) => ix(k) < 0)) throw new Error("unexpected columns in " + n);
    for (const r of rows) {
      if (!/thailand/i.test(r[ix("country")] || "")) continue;
      const lat = +r[ix("latitude")], lon = +r[ix("longitude")];
      if (!(lat > 5.5 && lat < 7.3 && lon > 100.3 && lon < 102.2) && !/patani/i.test(r[ix("conflict_name")] || "")) continue;
      ucdp.set(r[ix("id")], { id: r[ix("id")], date: (r[ix("date_start")] || "").slice(0, 10), lat, lon, where: r[ix("where_description")] || "", adm1: r[ix("adm_1")] || "",
        conflict: r[ix("conflict_name")] || "", sideA: r[ix("side_a")] || "", sideB: r[ix("side_b")] || "", best: +r[ix("best")] || 0, low: +r[ix("low")] || 0, high: +r[ix("high")] || 0,
        deaths_civilians: +r[ix("deaths_civilians")] || 0, prec: +r[ix("where_prec")] || null, headline: (r[ix("source_headline")] || "").slice(0, 200), file: n });
    }
    ucdpFiles.add(n); read++;
  }
  Object.assign(ucdpStatus, { ok: true, files: [...ucdpFiles], read, missing, n: ucdp.size });
} catch (e) { ucdpStatus.error = e.name === "AbortError" ? "timed out" : e.message; }
status.push(ucdpStatus);

if (PROBE) {
  fs.mkdirSync("probe-out", { recursive: true });
  fs.writeFileSync("probe-out/deepsouth.json", JSON.stringify({ at: stamp, feeds: probe, ucdp: ucdpStatus, ucdp_sample: [...ucdp.values()].slice(-5) }, null, 1));
  probe.forEach((p) => { console.log(p.ok ? "ok  " : "FAIL", p.id, p.ok ? p.items + " items, " + p.kept + " Deep South, newest " + p.newest : p.error); if (p.ok) p.kept_sample.forEach((t) => console.log("      kept:", t.slice(0, 110))); });
  console.log("UCDP:", JSON.stringify(ucdpStatus));
  process.exit(0);
}

// Merge with what earlier runs kept (by link), drop items older than a year, translate what is new, sort and place.
const byLink = new Map();
for (const i of prev.items || []) if (i && i.link) byLink.set(i.link, i);
// An article's date from its outlet's own feed is kept over a search engine's date for the same link, which can be hours off
// (Khaosod and Naewna articles came 7 hours early through Bing, 22 and 20 Oct 2026).
for (const i of fresh) {
  const o = byLink.get(i.link), keepDate = o && o.date && !searchDated(o) && searchDated(i);
  byLink.set(i.link, { ...(o || {}), ...i, ...(keepDate ? { date: o.date, via: o.via, outlet: o.outlet } : {}), first_seen: (o && o.first_seen) || stamp });
}
// ...and from the news history (data/history/th.js), which keeps the outlets' own copies after they leave the live news list, so
// a search date already stored is put right on a later run too
try {
  const t = fs.readFileSync("data/history/th.js", "utf8"), h = JSON.parse(t.slice(t.indexOf('["th"]=') + 7).trim().replace(/;$/, ""));
  const own = new Map((h.news || []).filter((n) => n.link && n.date && !searchDated(n)).map((n) => [n.link, n]));
  let fixed = 0;
  for (const i of byLink.values()) {
    const n = own.get(i.link);
    if (n && searchDated(i) && i.date !== n.date) { i.date = n.date; i.via = n.via || "RSS"; i.outlet = n.outlet || i.outlet; fixed++; }
  }
  console.log("Deep South: " + fixed + " search dates replaced by the outlet's own date from the news history");
} catch (e) { console.log("Deep South: news history unreadable, search dates kept (" + e.message + ")"); }
// Page links have no date: dated by first sighting. A page's first run is a baseline (old stories) and never alerts.
const hadFeed = new Set((prev.items || []).map((i) => i.feed));
for (const i of byLink.values()) if (i.undated) {
  if (!i.date) { i.date = i.first_seen.replace(" ", "T").replace(/Z$/, ""); i.date_seen = true; if (!hadFeed.has(i.feed)) i.seed = true; }
}
const cutoff = new Date(Date.now() - KEEP_DAYS * 864e5).toISOString().slice(0, 16);
let items = [...byLink.values()].filter((i) => !i.date || i.date >= cutoff).sort((a, b) => ((b.date || "") > (a.date || "") ? 1 : -1)).slice(0, CAP);
// an old story that a search listed with a fresh date (its own text states only older dates) is left out
{ const stale = items.filter((i) => i.via === "search" && staleSearchResult([i.title, i.summary].join(" "), i.date, 60, { link: i.link }));
  if (stale.length) { const st = new Set(stale); items = items.filter((i) => !st.has(i)); console.log("Deep South: " + stale.length + " search results dropped as old stories re-dated"); } }
// A translation that lost or changed a Deep South place name ("Ra-ngae, Narathiwat" came out as "Ranah, Narayanganj") is done again,
// this time with the place names already in English in the text the model is given.
for (const i of items) if (i.mt && i.title_en && !/^en\b/i.test(i.lang || "") && (placeMismatch(i.title, i.title_en) || (i.summary_en && placeMismatch(i.summary, i.summary_en)))) {
  delete i.title_en; delete i.summary_en; delete i.title_from_summary; i.mt_redo = "place";
}
const todo = items.filter((i) => !/^en\b/i.test(i.lang || "") && !i.title_en);
if (todo.length) {
  // Search results cut headlines off with "..." and open with "ด่วน!" ("urgent"); the model invents text for such fragments, so both are
  // dropped from what it is given (the original stays as published).
  // Deep South place names go to the model already in English, so it cannot turn "ระแงะ" into a place in another country.
  const clean = (t) => placeSubst(decodeEntities(t).replace(/^\s*(?:ข่าวด่วน|ด่วน|ด่วนที่สุด)\s*!+\s*/, "").replace(/\s*(?:\.{3}|…)\s*$/, "").replace(/\s+(?:จ|อ)\.\s*$/, "").trim());
  // The open model sometimes invents text or loops ("police, police, ..."). A translation is kept only when it carries every number in
  // the original (as digits or, up to twenty, as a word), brings in no year the original does not have (Thai years are Buddhist Era:
  // 2569 or "ปี 69" is 2026), and repeats no word run. A rejected model translation is asked once more of the fallback service;
  // if that fails too the original Thai is shown and the item is retried on the next run.
  const WORDS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen",
    "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen", "twenty"];
  const ORD = ["zeroth", "first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth", "eleventh", "twelfth",
    "thirteenth", "fourteenth", "fifteenth", "sixteenth", "seventeenth", "eighteenth", "nineteenth", "twentieth"];
  // how often a number appears in the English: as digits ("4", "4th") or a word ("four", "fourth"); a Thai headline giving
  // "killed 1 injured 1" needs two of them, so a dropped figure is caught. "a"/"an" does not count as one: it let "injured 1"
  // through as "shot and killed a volunteer".
  const count = (en, x) => (en.match(new RegExp("(^|\\D)" + x + "(?:st|nd|rd|th)?(?=\\D|$)", "g")) || []).length +
    (+x <= 20 ? (en.match(new RegExp("\\b(?:" + WORDS[+x] + "|" + ORD[+x] + ")\\b", "gi")) || []).length : 0);
  const has = (en, x, n = 1) => count(en, x) >= n;
  // the forms a number in the Thai may take in English: itself, a word, or a Buddhist Era year as a Common Era one
  const forms = (x) => [x, ...(+x >= 2400 && +x <= 2700 ? [String(+x - 543)] : []), ...(x.length === 2 ? [String(1957 + +x)] : [])];
  // why a translation fails the check ("" when it passes), so the job log shows which rule holds headlines back
  const why = (orig, en) => {
    if (!en) return "empty";
    const o = clean(orig).replace(/(\d),(?=\d{3}(?!\d))/g, "$1"), nums = (o.match(/\d+/g) || []).filter((x) => x.length < 5);
    en = en.replace(/(\d),(?=\d{3}(?!\d))/g, "$1");
    const need = (x) => (+x <= 20 ? nums.filter((y) => +y === +x).length : 1);
    const lost = nums.find((x) => !forms(x).some((f) => has(en, f, need(x)))); if (lost) return "number " + lost + " missing";
    const ys = new Set(nums.flatMap(forms).map(Number));
    const yr = (en.match(/\b(1[0-9]|2[0-9])\d\d\b/g) || []).find((y) => !ys.has(+y)); if (yr) return "year " + yr + " added";
    // a figure of two or more digits the Thai does not have was made up ("from 35 years and four months to 20 years")
    const added = (en.match(/\d{2,}/g) || []).find((x) => x.length < 5 && !ys.has(+x)); if (added) return "number " + added + " added";
    if (/\b(\w+)(?:[\s,.]+\1\b){3,}/i.test(en)) return "repeated words";
    // a Thai headline that reports only wounded ("บาดเจ็บ 1") must not come out as a killing
    if (/เจ็บ/.test(o) && !/เสียชีวิต|ดับ|ตาย|สังหาร|พลีชีพ|ศพ/.test(o) && /\b(?:kill\w*|dead|died|death)\b/i.test(en)) return "wounded became killed";
    if (placeMismatch(orig, en)) return "place or term lost";
    return en.length < 4 * o.length + 40 ? "" : "too long";
  };
  const sane = (orig, en) => !why(orig, en);
  const texts = [...todo.map((i) => ({ text: clean(i.title), lang: i.lang })), ...todo.map((i) => ({ text: clean(i.summary), lang: i.lang }))];
  const tr = await translateAll(texts);
  const origOf = (k) => (k < todo.length ? todo[k].title : todo[k - todo.length].summary);
  const bad = tr.map((r, k) => (r.en && r.tool && !sane(origOf(k), r.en) ? k : -1)).filter((k) => k >= 0);
  if (bad.length) {
    bad.forEach((k) => forget(texts[k].text, texts[k].lang));
    // public headlines only (never summaries' outlet text): the rule each one failed, for tuning the check
    bad.filter((k) => k < todo.length).slice(0, 12).forEach((k) => console.log("  rejected (" + why(origOf(k), tr[k].en) + "): " + String(texts[k].text).slice(0, 90) + " -> " + String(tr[k].en).slice(0, 110)));
    bad.forEach((k) => { tr[k] = { en: null, tool: tr[k].tool }; });   // no fallback service since 2026-10-17 (tools/translate.mjs); retried next run
    console.log("Deep South: " + bad.length + " model translations failed the check and were dropped");
  }
  todo.forEach((i, n) => {
    const t = tr[n].en, sm = tr[todo.length + n].en;
    i.mt = tr[n].tool || tr[todo.length + n].tool || "untranslated";
    i.summary_en = sane(i.summary, sm) ? sm.slice(0, 400) : null;
    delete i.mt_rejected; delete i.title_from_summary; delete i.mt_redo;
    if (sane(i.title, t)) i.title_en = t;
    else if (i.summary_en) { i.title_en = i.summary_en.split(/(?<=[.!?])\s/)[0].slice(0, 160); i.title_from_summary = true; }
    else { i.title_en = null; if (t) i.mt_rejected = true; }
  });
  saveCache();
}
for (const i of items) {
  // a kept item no longer holds its summary (tools/outlet_text.mjs): its kind and place stay as the summary set them
  if (i.summary == null && i.kind) continue;
  const en = [i.title_en || (/^en\b/i.test(i.lang || "") ? i.title : ""), i.summary_en || (/^en\b/i.test(i.lang || "") ? i.summary : "")].join(" ");
  const all = en + " " + i.title + " " + (i.summary || "");
  { const th = !/^en\b/i.test(i.lang || ""), h = classify(th ? i.title : i.title_en || i.title); i.kind = h !== "other" ? h : classify(th ? i.title + " " + (i.summary || "") : all); }
  i.killed = figure(i.title_en || i.title, KILLED); i.injured = figure(i.title_en || i.title, INJURED);   // English wording only; Thai figures stay in the text
  i.geo = place([i.title, i.title_en, i.summary, i.summary_en]);
}
// IED watch: which items are confirmed enough to push (official source, or corroborated); the rest stay on the map only
markAlerts(items, (i) => [i.title, i.title_en, i.summary, i.summary_en].filter(Boolean).join(" "));
const ok = status.some((s) => s.ok && s.id !== "ucdp") || ucdpStatus.ok;
if (!ok) { console.error("every Deep South source failed; old file left untouched"); process.exit(1); }
// Capture records (tools/capture_lib.mjs): every item read this run that the layer keeps is written once to data/captures/deepsouth,
// append-only, with the source's own time, OSAP's first sighting and this run's time kept apart. A failure here is logged and
// never stops the layer file below.
try {
  const EV_DIR = "data/captures/deepsouth", EV_RETAIN_DAYS = 365;
  const registered = new Set(JSON.parse(fs.readFileSync("tools/sources/deepsouth.json", "utf8")).sources.map((s) => s.source_id));
  const ctx = { collected: stamp.replace(" ", "T").replace(/Z$/, ""), retainDays: EV_RETAIN_DAYS,
    sourceOf: (i) => (registered.has(i.feed) ? i.feed : "unregistered:" + (i.feed || "unknown")) };
  const seenNow = new Set(fresh.map((i) => i.link));
  const { records, index } = capturePlan(items.filter((i) => seenNow.has(i.link)), readIndex(EV_DIR), ctx);
  const r = captureWrite(EV_DIR, records, index, ctx);
  const late = records.filter((x) => x.time_check).length;
  console.log(`Deep South captures: ${records.filter((x) => x.type === "capture").length} capture and ${records.filter((x) => x.type === "translation").length} translation records written` +
    (late ? `, ${late} with a source time after this run` : "") + (r.dropped ? `, ${r.dropped} day files past retention removed` : ""));
  // Claim records (tools/claim_lib.mjs): each statement a captured report makes (event kind, places, casualty figures), tied to its
  // words, unassessed. Written once per capture revision; a translation that arrives later adds the claims only it supports.
  try {
    const CL_DIR = "data/claims/deepsouth";
    const caps = items.filter((i) => seenNow.has(i.link) && /^https?:\/\//.test(i.link || "")).map((i) => {
      const cap = toCapture(i, ctx); cap.rev = (index[cap.capture_id] || {}).rev || 1;
      return { cap, tr: toTranslation(cap, i) };
    });
    const cl = claimPlan(caps, readIndex(CL_DIR), ctx.collected);
    captureWrite(CL_DIR, cl.records, cl.index, ctx);
    const by = {}; for (const c of cl.records) by[c.predicate] = (by[c.predicate] || 0) + 1;
    console.log(`Deep South claims: ${cl.records.length} written ${JSON.stringify(by)} (rules ${CLAIM_RULES})`);
  } catch (e) { console.error("Deep South claims not written:", e.message); }
  // Analyst decisions (tools/decision_lib.mjs): the repository owner's decision issues, opened from the app's review panel, are read
  // with the job's own token, checked against the stores and recorded once each in data/decisions/deepsouth (never pruned). What to
  // tell each issue goes to a file outside the repo for tools/decisions_close.mjs, which answers and closes them after the commit.
  const DEC_DIR = "data/decisions/deepsouth";
  try {
    const token = process.env.GITHUB_TOKEN, repo = process.env.GITHUB_REPOSITORY, owner = process.env.GITHUB_REPOSITORY_OWNER;
    if (token && repo && owner) {
      const url = "https://api.github.com/repos/" + repo + "/issues?state=open&creator=" + encodeURIComponent(owner) + "&per_page=100&sort=created&direction=asc";
      const res = await fetch(url, { headers: { authorization: "Bearer " + token, accept: "application/vnd.github+json", "user-agent": "osap-refresh" }, signal: AbortSignal.timeout(20000) });
      if (!res.ok) throw new Error("issues HTTP " + res.status);
      const issues = (await res.json()).filter((i) => String(i.title || "").startsWith(DECISION_TITLE));
      const known = { captures: new Set(Object.keys(readIndex(EV_DIR))), claims: new Set(Object.keys(readIndex("data/claims/deepsouth"))) };
      const d = decisionPlan(issues, owner, known, readIndex(DEC_DIR), ctx.collected);
      captureWrite(DEC_DIR, d.records, d.index, { collected: ctx.collected });
      fs.writeFileSync(path.join(process.env.RUNNER_TEMP || os.tmpdir(), "osap-decision-replies.json"), JSON.stringify(d.replies));
      console.log(`Deep South analyst decisions: ${issues.length} decision issues open, ${d.records.length} recorded, ${d.replies.filter((r) => !r.recorded).length} refused`);
    } else console.log("Deep South analyst decisions: no token, not read (a local run)");
  } catch (e) { console.error("Deep South analyst decisions not read:", e.message); }
  // Incident candidates (tools/incident_lib.mjs): which reports may describe the same event, rebuilt from the stores each run, with
  // the analyst's recorded decisions applied on top. A projection (data/live/ds-incidents.json): it can be deleted and rebuilt.
  try {
    const inc = buildIncidents(EV_DIR, "data/claims/deepsouth", JSON.parse(fs.readFileSync("tools/places/deepsouth.json", "utf8")).places, stamp, DEC_DIR);
    fs.mkdirSync("data/live", { recursive: true });
    fs.writeFileSync("data/live/ds-incidents.json", JSON.stringify(inc));
    console.log("Deep South incident candidates:", JSON.stringify(inc.totals));
  } catch (e) { console.error("Deep South incident candidates not written:", e.message); }
} catch (e) { console.error("Deep South captures not written:", e.message); }
// headline, link and what OSAP derived only: the outlet's summary is dropped before the layer file is written (tools/outlet_text.mjs).
// The capture and claim stores above still keep it (follow-up: the evidence stores, 2026-10-17).
for (const i of items) stripOutletText(i);
fs.mkdirSync("data/live", { recursive: true });
fs.writeFileSync(OUT, "window.ASAP_DS=" + JSON.stringify({ asof: stamp, keep_days: KEEP_DAYS, sources: status.map((s) => publicSource(s, s.id)), items,
  ucdp: [...ucdp.values()].filter((e) => e.date >= cutoff.slice(0, 10)).sort((a, b) => (a.date < b.date ? 1 : -1)), ucdp_files: [...ucdpFiles] }).replace(/<\//g, "<\\/") + ";\n");
status.forEach((s) => console.log(s.ok ? "ok  " : "FAIL", s.url ? feedId(s.url, "th") : s.id, s.ok ? (s.kept != null ? s.kept + " of " + s.n + " kept" : s.n + " events") : s.error));
console.log("Deep South items kept:", items.length, "(placed:", items.filter((i) => i.geo).length + ")", "IED alerts:", items.filter((i) => i.alert).length, "UCDP events:", ucdp.size);
