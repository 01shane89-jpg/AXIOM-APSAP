// Push watches (run by .github/workflows/refresh-flood.yml, job "push", after each refresh on main; or by hand with Node 18+).
// For each watch kept on OSAP's server (added from the app's Push to phone button; tools/push_lib.mjs fetchList):
//   1. The watch's country page is opened headless on the repo's own data (index.html?watchscan=1, network cut off) and
//      window.OSAP_WATCH.matches(watch) lists the reports it matches: the app's own rules (area, categories, severity, words,
//      last 7 days, grouped into events), so a push and the in-app Watch never disagree.
//   2. Reports not seen before for that watch, dated in the last PUSH_MAX_AGE_H hours, are sent to the watch's ntfy.sh channel:
//      one alert per event, at most PER_WATCH per watch per run, then one "and N more" alert. A report joining an event that was
//      already sent is noted, not sent again. The first check of a new watch only notes what is already there.
//   3. Once a local morning, each ntfy channel also gets a morning brief for the countries its watches are on
//      (tools/push_brief.mjs), sent after the alerts and inside the same per-run cap.
//   4. What was seen is kept in PUSH_STATE (the job keeps it in the Actions cache, never in the repo). Losing it only means the
//      next check notes everything again without sending.
// Flash alerts (tools/flash_lib.mjs): a serious event carried by an official source or by two or more different sources is sent
// first, marked FLASH, at ntfy's top priority. A watch set to "flash only" sends nothing else. A serious event sent while one
// non-official source carried it gets one follow-up when more sources, or an official one, report it.
// Count jumps (tools/count_jump_lib.mjs): when a watch matches an official body's daily count and today's number is well above that
// series' recent normal, its alert says so and goes first, once per day of the series. Flash-only watches do not get it.
// Since 2026-10-24 the job also runs after the fast lane (hazards, warnings), so those alerts no longer wait for the news lane.
// A push is a notice about a report, never a finding: it carries the source, the report's status and "reported, not verified".
// Report text is data; nothing in it is followed. Logs name watch ids and counts only, never report text.
// Env: PUSH_STATE (default .push-state/state.json), PUSH_TEST=1 (send the newest match of each watch as a test, keep no state),
//      PUSH_BRIEF=0 (no morning briefs), PUSH_DRY=1 (send nothing, print what would be sent; still keeps state), PUSH_NTFY (default https://ntfy.sh), CHROME_PATH.
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { fetchList, actionsToken, WEBPUSH_API, LIVE, appLink, missedFor, silentZero, countriesOf, joinCountries, storyKeys } from "./push_lib.mjs";
import { rulesForPage } from "./tiers.mjs";
import * as BRIEF from "./push_brief.mjs";
import { readPaid, paidPath } from "./tier_read.mjs";
import { restore } from "./paid_branch.mjs";
import { isFlash, upgradeOf, wanted, lagMin, median } from "./flash_lib.mjs";
import { findLedger, changes, remember, compose, ledgerAgeH, claimSilent, LEDGER_STALE_H, RULES as CWATCH } from "./claim_watch_lib.mjs";
import { jumpFor, jumpLine, readDays, RULES as CJUMP } from "./count_jump_lib.mjs";

const STATE = process.env.PUSH_STATE || ".push-state/state.json";
const NTFY = (process.env.PUSH_NTFY || "https://ntfy.sh").replace(/\/$/, "");
const TEST = !!process.env.PUSH_TEST, DRY = !!process.env.PUSH_DRY;
const MAX_AGE_H = +(process.env.PUSH_MAX_AGE_H || 48), PER_WATCH = 3, PER_RUN = +(process.env.PUSH_PER_RUN || 60), KEEP_KEYS = 4000;
const now = Date.now();
const SETTLE = Math.max(2, +(process.env.PUSH_SETTLE || 4)), SETTLE_MS = Math.max(100, +(process.env.PUSH_SETTLE_MS || 400));

let list;
// an unreadable list is a fault, not "no watches": the job goes red (exit 1) so a broken list read is never a silent zero
try { list = (await fetchList()).watches; } catch (e) { console.log("push: SILENT ZERO: could not read the push list:", e.message); process.exit(1); }
// team claim watches (tools/claim_watch_lib.mjs) compare a claim ledger, not a country page: kept apart from the area scan
const claimList = list.filter((w) => w.kind === "claim");
list = list.filter((w) => w.kind !== "claim");
if (!list.length && !claimList.length) { console.log("push: no push watches"); process.exit(0); }

function loadState() { try { return JSON.parse(fs.readFileSync(STATE, "utf8")); } catch (e) { return { watches: {} }; } }
function saveState(s) { fs.mkdirSync(path.dirname(STATE), { recursive: true }); fs.writeFileSync(STATE, JSON.stringify(s)); }

function loadPlaywright() {
  const req = createRequire(import.meta.url);
  for (const m of ["playwright-core", "playwright", "/opt/node22/lib/node_modules/playwright"]) { try { return req(m); } catch (e) {} }
  throw new Error("playwright-core is not installed (npm install --no-save playwright-core)");
}
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".css": "text/css", ".png": "image/png", ".svg": "image/svg+xml", ".webmanifest": "application/manifest+json" };
function serve(root) {
  const srv = http.createServer((q, s) => {
    const p = path.normalize(decodeURIComponent(q.url.split("?")[0])).replace(/^(\.\.[/\\])+/, "");
    const f = path.join(root, p === "/" ? "index.html" : p);
    if (!f.startsWith(root)) { s.writeHead(403); return s.end(); }
    fs.readFile(f, (e, b) => { if (e) { s.writeHead(404); return s.end(); } s.writeHead(200, { "content-type": TYPES[path.extname(f)] || "application/octet-stream" }); s.end(b); });
  });
  return new Promise((r) => srv.listen(0, "127.0.0.1", () => r(srv)));
}

// ---------- 1. matches, country by country ----------
async function scan() {
  const { chromium } = loadPlaywright();
  const srv = await serve(process.cwd()), port = srv.address().port, base = `http://127.0.0.1:${port}/index.html?watchscan=1#`;
  const opts = {};
  const chrome = process.env.CHROME_PATH || ["/usr/bin/google-chrome", "/opt/pw-browsers/chromium"].find((p) => fs.existsSync(p));
  if (chrome) opts.executablePath = chrome;
  const browser = await chromium.launch(opts);
  const ctx = await browser.newContext({ serviceWorkers: "block" });
  const LEAFLET = "assets/vendor/leaflet-1.9.4.js";
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => (/leaflet(\.min)?\.js$/.test(r.request().url()) && fs.existsSync(LEAFLET)
    ? r.fulfill({ status: 200, contentType: "text/javascript", body: fs.readFileSync(LEAFLET, "utf8") }) : r.abort()));
  // a Mid account's watch is checked on a page that leaves out the files Mid cannot open (assets/osap-datagate.js, with the
  // plan's rules from tools/tiers.mjs), so its alerts carry only what that account sees in the app
  const midCtx = list.some((w) => w.plan === "mid") ? await browser.newContext({ serviceWorkers: "block" }) : null;
  if (midCtx) {
    await midCtx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => (/leaflet(\.min)?\.js$/.test(r.request().url()) && fs.existsSync(LEAFLET)
      ? r.fulfill({ status: 200, contentType: "text/javascript", body: fs.readFileSync(LEAFLET, "utf8") }) : r.abort()));
    const R = rulesForPage();
    await midCtx.addInitScript((p) => { try {
      localStorage.setItem("osap-auth", JSON.stringify({ access_token: "push-scan", until: Date.now() + 864e5 }));
      localStorage.setItem("osap-tier-plan", JSON.stringify(p));
    } catch (e) {} }, { tier: "mid", data: R.data, dataDefault: R.dataDefault });
  }
  const byCc = {};
  list.forEach((w) => countriesOf(w).forEach((cc) => { const k = cc + (w.plan === "mid" ? "|mid" : ""); (byCc[k] = byCc[k] || []).push(w); }));
  const out = {}, parts = {}, whole = {}, failed = [], empty = [], timing = [], queue = Object.keys(byCc), meta = { tz: {}, names: {} };
  let pages = 0;
  // pages side by side (PUSH_PAGES, default 6: a runner has 4 cores and a page spends most of its time waiting for files)
  await Promise.all(Array.from({ length: Math.max(1, Math.min(8, +(process.env.PUSH_PAGES || 6))) }, async () => {
    while (queue.length) {
      const key = queue.shift(), cc = key.split("|")[0], p = await (key.endsWith("|mid") ? midCtx : ctx).newPage(), t0 = Date.now();
      try {
        await p.goto(base + (cc === "th" ? "" : cc + "/") + "timeline", { timeout: 30000 });
        await p.waitForFunction(() => window.OSAP_WATCH && window.TSAP, null, { timeout: 30000 });
        const tReady = Date.now();
        // the live layers load after the page: wait until the report count has held still for SETTLE checks SETTLE_MS apart
        // (default 4 x 400 ms; it was 3 x 1 s, which cost 3 to 4 s a page for the same matches), at most 30 s
        let held = 0;
        for (let last = -1, same = 0, t0 = Date.now(); same < SETTLE && Date.now() - t0 < 30000; ) {
          const n = await p.evaluate(() => (window.TSAP.records || []).length);
          same = n === last ? same + 1 : 0; last = n; held = n; await p.waitForTimeout(SETTLE_MS);
        }
        // SILENT ZERO (9 Dec 2026 CEO brief): a page that loads but holds no reports at all would match nothing for every watch
        // on it and look like a quiet day. Every country page carries reports (news, hazards, warnings), so none is a fault:
        // the page's watches are not counted as checked and keep what was seen, exactly as when the page fails to load.
        if (!held) { empty.push(key); continue; }
        pages++;
        if (key.endsWith("|mid") && !(await p.evaluate(() => !!(window.OSAP_DATA && window.OSAP_DATA.plan() && window.OSAP_DATA.plan().tier === "mid")))) throw new Error("Mid's data rules did not take");
        // each country's main time zone and name, from the page (the morning brief's clock for watches sent without one)
        if (!meta.tz[cc]) Object.assign(meta.tz, await p.evaluate(() => window.OSAP_TZMAP || {}));
        meta.names[cc] = await p.evaluate((c) => { const n = window.OSAP_WATCH.countryName && window.OSAP_WATCH.countryName(c); return typeof n === "string" ? n : ""; }, cc);
        for (const w of byCc[key]) {
          (parts[w.id] = parts[w.id] || {})[cc] = await p.evaluate((w) => {
            return window.OSAP_WATCH.matches(w);
          }, { area: w.area, layers: w.layers, kw: w.kw, q: w.q, minSev: w.minSev, conf: w.conf });
        }
        timing.push(`${key} ${((tReady - t0) / 1000).toFixed(1)}+${((Date.now() - tReady) / 1000).toFixed(1)} s`);
      } catch (e) { failed.push(key + ": " + String(e.message || e).split("\n")[0]); }
      finally { await p.close(); }
    }
  }));
  await browser.close(); srv.close();
  // a watch over several countries is checked with the pages that opened; whole says all of them did
  for (const w of list) { const p = parts[w.id]; if (!p) continue; out[w.id] = w.also ? joinCountries(w, p) : p[w.cc]; whole[w.id] = countriesOf(w).every((cc) => p[cc]); }
  if (failed.length) console.log("push: failed countries: " + failed.join("; "));
  if (empty.length) console.log("push: countries whose page held no reports: " + empty.join(", "));
  // one line every run, read by the speed scorecard (tools/speed_scorecard.mjs): pages checked, failed, empty
  console.log(`push: scan: ${pages} page(s) checked, ${failed.length} failed, ${empty.length} empty`);
  if (process.env.PUSH_TIMING) console.log("push: page load + settle per country: " + timing.join(", "));
  return { out, parts, whole, meta, pages, failed: failed.length, empty: empty.length };
}

// ---------- 2. sending ----------
const SEVN = ["", "Low", "Medium", "High"];
function msOf(ts) {
  const s = String(ts || ""); if (!s) return NaN;
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return Date.parse(s + "T12:00:00Z");
  return Date.parse(/[zZ]|[+-]\d\d:?\d\d$/.test(s) ? s.replace(" ", "T") : s.replace(" ", "T") + "Z");
}
function zulu(ts) { const t = msOf(ts); return isFinite(t) ? new Date(t).toISOString().slice(0, 16).replace("T", " ") + "Z" : String(ts || "").slice(0, 16); }
function link(k, cc) { return LIVE + "?wopen=" + encodeURIComponent(k) + "#" + (cc === "th" ? "" : cc + "/") + "timeline"; }
// ntfy headers and JSON fields are plain text; keep them short and single-line where ntfy wants that
function one(s, n) { return String(s || "").replace(/\s+/g, " ").trim().slice(0, n); }
// OSAP's own notifications (2026-11-08): a watch sent from a device that allowed OSAP's notifications carries that device's
// push subscription (w.wp); OSAP's server signs and sends it (netlify/functions/osap-webpush.mjs). ntfy is sent too unless the
// watch says ntfy: false. A subscription the browser withdrew (gone) is not tried again until the watch is sent again.
const goneNow = new Set();
const subKey = (w) => (w.wp ? w.id + "|" + String(w.wp.endpoint).slice(-24) : "");
async function sendWeb(w, msg) {
  if (!w.wp || goneNow.has(subKey(w)) || (state.gone && state.gone[subKey(w)])) return false;
  try {
    const r = await fetch(WEBPUSH_API, { method: "POST", signal: AbortSignal.timeout(20000),
      headers: { authorization: "Bearer " + (await actionsToken()), "x-osap-caller": "actions", "content-type": "application/json" },
      body: JSON.stringify({ sends: [{ sub: w.wp, msg: { title: msg.title, body: msg.message, url: appLink(msg.click), tag: msg.tag || "", flash: msg.priority >= 5 } }] }) });
    if (!r.ok) { console.log(`push: ${w.id}: OSAP notification HTTP ${r.status}`); return false; }
    const res = ((await r.json()).results || [])[0] || {};
    if (res.gone) { goneNow.add(subKey(w)); console.log(`push: ${w.id}: the device withdrew OSAP's notifications`); }
    else if (!res.ok) console.log(`push: ${w.id}: OSAP notification not taken (${res.status || "no answer"})`);
    return !!res.ok;
  } catch (e) { console.log(`push: ${w.id}: OSAP notification ${e.name || "error"}`); return false; }
}
async function send(w, msg) {
  if (DRY) { console.log(`push: [dry] ${w.id}${w.wp ? " (OSAP notification" + (w.ntfy === false ? ")" : " + ntfy)") : ""}: ${msg.title} / ${msg.message.split("\n").join(" / ")} / ${msg.click}`); return true; }
  const web = await sendWeb(w, msg);
  if (w.wp && w.ntfy === false) return web;
  return (await sendNtfy(w, msg)) || web;
}
async function sendNtfy(w, msg) {
  const body = { topic: w.topic, title: msg.title, message: msg.message, click: msg.click, tags: msg.tags, priority: msg.priority };
  if (msg.actions) body.actions = msg.actions;
  for (let a = 0; a < 3; a++) {
    try {
      const r = await fetch(NTFY, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(15000) });
      if (r.ok) { if (TEST) { const j = await r.json().catch(() => ({})); console.log(`push: ${w.id}: ntfy accepted, message id ${j.id || "?"}, event ${j.event || "?"}`); } return true; }
      console.log(`push: ${w.id}: ntfy HTTP ${r.status}`);
      if (r.status !== 429 && r.status < 500) return false;
    } catch (e) { console.log(`push: ${w.id}: ntfy ${e.name || "error"}`); }
    await new Promise((res) => setTimeout(res, 5000 * (a + 1)));
  }
  return false;
}
function carriedBy(m) {
  const n = +m.ns || 1;
  return (m.off ? "Official source" + (n > 1 ? ` and ${n - 1} more` : "") : n > 1 ? `${n} different sources` : "One source so far");
}
/* which of an alert's countries the report is from */
const inCountry = (w, m) => (w.also && m.cc ? " · " + (meta.names[m.cc] || m.cc.toUpperCase()) : "");
/* an official daily count well above its recent normal: the comparison first, then the report as published */
function jumpAlert(w, j) {
  const m = j.m, url = /^https?:\/\//.test(m.url) ? m.url : "";
  return {
    title: one("Count jump · " + w.name, 120),
    message: jumpLine(j) + "\n" + one(m.rt, 300) + "\n" + one([m.rsrc || m.src, "count for " + j.day].filter(Boolean).join(" · "), 200) +
      `\nCompared with ${j.who}'s own counts on ${j.days} of the 28 days before. Its claim, not verified, and not a finding. Tap to open in OSAP.`,
    click: link(m.k, m.cc || w.cc), tags: ["chart_with_upwards_trend", "osap"], priority: 4,
    actions: url ? [{ action: "view", label: "Source", url, clear: false }] : undefined,
  };
}
function alertFor(w, m) {
  const sev = SEVN[m.sev || 1] || "", url = /^https?:\/\//.test(m.url) ? m.url : "", fl = isFlash(m);
  return {
    title: one((TEST ? "[test] " : "") + (fl ? "FLASH · " : "OSAP watch: ") + w.name + inCountry(w, m), 120),
    message: (fl ? "Reported event. " + carriedBy(m) + ".\n" : "") + one(m.rt || m.t, 300) + "\n" + one([m.rsrc || m.src, m.st, !fl && sev && sev + " severity", zulu(m.ts)].filter(Boolean).join(" · "), 200) +
      (m.grp > 1 ? `\nPart of an event with ${m.grp} reports: ${one(m.t, 120)}` : "") + (m.word ? `\nMatched "${one(m.word, 60)}".` : "") + "\nReported, not verified. Tap to open in OSAP.",
    click: link(m.k, m.cc || w.cc), tags: fl ? ["rotating_light", "osap"] : ["osap"], priority: fl ? 5 : (m.sev || 1) >= 3 ? 4 : 3,
    actions: url ? [{ action: "view", label: "Source", url, clear: false }] : undefined,
  };
}
/* the one follow-up for a serious event first sent on a single source */
function upgradeFor(w, m) {
  const url = /^https?:\/\//.test(m.url) ? m.url : "";
  return {
    title: one((isFlash(m) ? "FLASH update · " : "OSAP watch update: ") + w.name + inCountry(w, m), 120),
    message: "Now reported by " + carriedBy(m).toLowerCase().replace(/^official/, "an official") + ".\n" + one(m.t, 200) + "\nLatest: " +
      one([m.rsrc || m.src, zulu(m.ts)].filter(Boolean).join(" · "), 160) + "\nReported, not verified. Tap to open in OSAP.",
    click: link(m.k, m.cc || w.cc), tags: ["osap"], priority: isFlash(m) ? 5 : 3,
    actions: url ? [{ action: "view", label: "Source", url, clear: false }] : undefined,
  };
}

const scanned = list.length ? await scan() : { out: {}, parts: {}, whole: {}, meta: { tz: {}, names: {} }, pages: 0, failed: 0, empty: 0 };
const { out: matches, meta } = scanned;
const state = TEST ? { watches: {} } : loadState();
// miss: since when each watch has gone unchecked (its page failed or held nothing), kept until a check works (missedFor below)
const next = { watches: {}, at: new Date(now).toISOString(), miss: TEST ? {} : missedFor(list, scanned.whole, state.miss, now) };
let sentTotal = 0, noted = 0, failedSends = 0, held = 0, flashSent = 0, upSent = 0;
const lags = [], lagS = [];   // minutes (old log line) and seconds, first report to the moment ntfy took the alert
// 1. what is new for each watch
const jobs = [];
// the earlier days of a count series are read once a run, however many watches match it
const pastDays = {}, past = (s, day) => (pastDays[s.id + day] = pastDays[s.id + day] || readDays(s, day));
let jumpSent = 0, jumpSeen = 0, jumpShort = 0;
for (const w of list) {
  const ms = matches[w.id];
  const prev = state.watches[w.id];
  if (!ms) { if (prev) next.watches[w.id] = prev; continue; }   // country failed to load: keep what was seen
  const seen = (prev && prev.seen) || {}, sent = (prev && prev.sent) || {}, sm = (prev && prev.sm) || {}, first = !prev && !TEST;
  const fresh = [], groups = {}, ups = [];
  // several countries: which of them were checked before (a new one is only noted, as a new watch is), and which country each story
  // was first held under (a story already noted there is not sent again when another of them carries it later)
  const known = w.also ? new Set((prev && prev.ccs) || (prev ? [w.cc] : [])) : null, from = w.also ? { ...((prev && prev.from) || {}) } : null;
  for (const m of ms) {
    if (seen[m.k]) continue;
    seen[m.k] = now;
    if (from) {
      const ks = storyKeys(m), other = ks.some((k) => from[k] && from[k][0] !== m.cc);
      ks.forEach((k) => { from[k] = [from[k] ? from[k][0] : m.cc, now]; });
      if (other || !known.has(m.cc)) continue;
    }
    if (first) continue;
    const t = msOf(m.ts);
    if (!TEST && (!isFinite(t) || now - t > MAX_AGE_H * 36e5 || t > now + 36e5)) continue;
    if (sent[m.gk + ""]) {                               // this event was already sent: at most one follow-up when more sources carry it
      if (!TEST && !groups[m.gk] && upgradeOf(sm[m.gk + ""], m)) { groups[m.gk] = 1; ups.push(m); }
      continue;
    }
    if (groups[m.gk]) continue;
    if (!wanted(w, m)) continue;                         // a flash-only watch sends flash alerts only
    groups[m.gk] = 1; fresh.push(m);
  }
  // a daily count that jumped: told once per day of the series, even when the plain report, or the event it joined, was already sent
  const told = { ...((prev && prev.jump) || {}) }, cj = TEST || w.flash ? null : countriesOf(w).map((cc) => jumpFor(cc, w.also ? ms.filter((m) => m.cc === cc) : ms, past)).find(Boolean) || null;
  let jump = null;
  if (cj && !cj.judged) jumpShort++;
  if (cj && cj.jumps.length) {
    jumpSeen++;
    if (first || (known && !known.has(cj.m.cc))) told[cj.id] = cj.day;
    else if (!(told[cj.id] >= cj.day) && now - msOf(cj.day) <= MAX_AGE_H * 36e5) {
      jump = cj;
      const i = fresh.findIndex((m) => m.gk === cj.m.gk); if (i >= 0) fresh.splice(i, 1);   // the jump alert carries that report
    }
  }
  // flash alerts first, then the newest
  fresh.sort((a, b) => (isFlash(b) ? 1 : 0) - (isFlash(a) ? 1 : 0) || (msOf(b.ts) || 0) - (msOf(a.ts) || 0));
  const todo = TEST ? ms.slice().sort((a, b) => (msOf(b.ts) || 0) - (msOf(a.ts) || 0)).slice(0, 1) : fresh.slice(0, PER_WATCH);
  if (first) noted++;
  const ccs = known ? countriesOf(w).filter((cc) => known.has(cc) || (scanned.parts[w.id] || {})[cc]) : null;
  if (from) for (const k in from) if (now - from[k][1] > 9 * 864e5) delete from[k];   // matches cover 7 days
  jobs.push({ w, ms, ccs, from, seen, sent, sm, first, fresh, todo, told, jump, done: 0, ups: ups.slice(0, PER_WATCH), upDone: 0 });
}
// 2. sending in rounds, the newest alert of every watch first, so with many accounts no watch waits behind another's backlog.
//    An alert the run's cap holds back is not marked seen, so the next run sends it.
//    Count jumps go before the rounds; one that is held back or not taken is tried again on the next run.
for (const j of jobs) {
  if (!j.jump) continue;
  if (sentTotal >= PER_RUN) { held++; continue; }
  if (await send(j.w, jumpAlert(j.w, j.jump))) { sentTotal++; jumpSent++; j.told[j.jump.id] = j.jump.day; j.sent[j.jump.m.gk + ""] = now; }
  else failedSends++;
}
for (let round = 0; round < PER_WATCH; round++) {
  for (const j of jobs) {
    const m = j.todo[round]; if (!m) continue;
    if (sentTotal >= PER_RUN) continue;
    if (await send(j.w, alertFor(j.w, m))) {
      sentTotal++; j.done++; j.sent[m.gk + ""] = now; j.sm[m.gk + ""] = { ns: +m.ns || 1, off: m.off ? 1 : 0 };
      if (isFlash(m)) flashSent++;
      lags.push(lagMin(m, now));
      const t0 = +m.t0, ts = msOf(m.ts);
      const ls = isFinite(t0) && t0 > 0 ? Math.round((Date.now() - t0) / 1000) : isFinite(ts) ? Math.round((Date.now() - ts) / 1000) : null;
      if (ls != null) {
        lagS.push(ls);
        // one line per alert for the speed scorecard (tools/speed_scorecard.mjs): seconds, flash or not, and the layer (news, quakes...)
        console.log(`push: alert lag ${ls} s ${isFlash(m) ? "flash" : "alert"} ${String(m.layer || "-").replace(/[^\w-]/g, "").slice(0, 24) || "-"}`);
      }
    } else failedSends++;
  }
}
// follow-ups for serious events first sent on a single source, after every watch's new alerts
for (const j of jobs) {
  for (const m of j.ups) {
    if (sentTotal >= PER_RUN) { delete j.seen[m.k]; held++; continue; }
    if (await send(j.w, upgradeFor(j.w, m))) { sentTotal++; upSent++; j.upDone++; j.sm[m.gk + ""] = { ...(j.sm[m.gk + ""] || {}), up: 1 }; }
    else { failedSends++; delete j.seen[m.k]; }
  }
}
for (const j of jobs) {
  const { w, seen, sent, sm, fresh, todo } = j;
  j.todo.slice(j.done).forEach((m) => { if (!sent[m.gk + ""] && sentTotal >= PER_RUN) { delete seen[m.k]; held++; } });
  const more = TEST ? 0 : fresh.length - todo.length;
  if (more > 0 && sentTotal < PER_RUN) {
    const ok = await send(w, { title: one("OSAP watch: " + w.name, 120), message: `${more} more new ${w.flash ? "flash event" : "report"}${more === 1 ? "" : "s"} matched this watch. Open OSAP to see them all.`,
      click: LIVE + "#" + (w.cc === "th" ? "" : w.cc + "/") + "timeline", tags: ["osap"], priority: 2 });
    if (ok) { sentTotal++; fresh.slice(todo.length).forEach((m) => { sent[m.gk + ""] = now; }); }
  } else if (more > 0) fresh.slice(todo.length).forEach((m) => { delete seen[m.k]; held++; });
  // keep the newest KEEP_KEYS seen keys, and sent events for 4 days (event ids are only stable while the event is open)
  const ks = Object.keys(seen); if (ks.length > KEEP_KEYS) ks.sort((a, b) => seen[a] - seen[b]).slice(0, ks.length - KEEP_KEYS).forEach((k) => delete seen[k]);
  Object.keys(sent).forEach((k) => { if (now - sent[k] > 4 * 864e5) delete sent[k]; });
  Object.keys(sm).forEach((k) => { if (!sent[k]) delete sm[k]; });
  next.watches[w.id] = { seen, sent, sm, ...(Object.keys(j.told).length ? { jump: j.told } : {}), ...(j.ccs ? { ccs: j.ccs, from: j.from } : {}), checked: now };
  console.log(`push: ${w.id} (${w.cc}${w.also ? " +" + w.also.length + (scanned.whole[w.id] ? "" : ", not all opened") : ""}${w.plan === "mid" ? ", mid" : ""}${w.flash ? ", flash only" : ""}): ${j.ms.length} matching, ${j.first ? "first check, noted only" : fresh.length + " new, " + j.done + " sent" + (more > 0 ? ", +" + more + " more" : "") + (j.upDone ? ", " + j.upDone + " follow-up" + (j.upDone === 1 ? "" : "s") : "")}`);
}
// one line whenever a watch matched a daily count (counts only), so a quiet series can be told from one with too few days on record
if (jumpSeen || jumpShort) console.log(`push: count jumps (${CJUMP}): ${jumpSeen} watch(es) on a jump day, ${jumpSent} sent, ${jumpShort} not judged (too few days on record)`);
// 2b. team claim watches: what changed around each pinned claim since the last look, one alert per claim, inside the same cap.
//     The first look only notes the ledger. A country file that cannot be read keeps what was remembered (nothing is called gone).
const ledgerFiles = {};
// the ledgers' sealed branch (OSAP_PAID_BRANCH, set by the jobs on main), fetched once and only when a claim watch asks for one; a
// failed fetch falls back to the checkout's copy, and a ledger found in neither counts as unread
let paidD = null;
function paidDir() {
  if (paidD === null) {
    paidD = process.env.OSAP_PAID_DIR || "";
    if (process.env.OSAP_PAID_BRANCH) try { const d = fs.mkdtempSync(path.join(os.tmpdir(), "osap-paid-")); if (restore(process.env.OSAP_PAID_BRANCH, d)) paidD = d; } catch (e) { console.error("push: the ledgers' branch could not be read; using the checkout's copy"); }
  }
  return paidD;
}
function ledgerFile(cc) {
  if (cc in ledgerFiles) return ledgerFiles[cc];
  let f;
  try { const t = readPaid(paidPath(`data/live/ledger/${cc}.js`, paidDir())); f = JSON.parse(t.slice(t.indexOf("=") + 1).trim().replace(/;\s*$/, "")); } catch (e) { f = undefined; }
  return (ledgerFiles[cc] = f && Array.isArray(f.ledgers) ? f : undefined);
}
function ledgerLink(cc, id) { return LIVE + "?ldopen=" + encodeURIComponent(cc + ":" + id) + "#" + (cc === "th" ? "" : cc + "/") + "timeline"; }
next.claims = {};
let claimSent = 0, claimNoted = 0, claimHeld = 0, claimUnread = 0, claimStale = 0;
const claimChecked = {};
for (const w of claimList) {
  const prev = (state.claims || {})[w.id], file = ledgerFile(w.cc);
  // unreadable, or older than LEDGER_STALE_H: not compared (a stopped ledger build must never read as "the story went quiet")
  if (!file || ledgerAgeH(file, now) > LEDGER_STALE_H) {
    if (file) claimStale++; else claimUnread++;
    if (prev) next.claims[w.id] = prev;
    continue;
  }
  claimChecked[w.id] = true;
  const l = findLedger(file, w.ledger);
  if (TEST) {
    const ok = await send(w, { title: one("[test] Team claim watch: " + (w.title || w.name), 120), message: (l ? "This claim is followed: " + one(l.t, 160) : "OSAP no longer follows this story.") +
      "\nYou will be told when a new official line, a dispute, a changed figure or a quiet spell shows up. Sources' claims, not verified.", click: ledgerLink(w.cc, w.ledger), tags: ["osap"], priority: 3 });
    if (ok) sentTotal++; else failedSends++;
    continue;
  }
  if (!prev) { next.claims[w.id] = remember(null, l, now); claimNoted++; console.log(`push: ${w.id} (claim, ${w.cc}): first check, noted only`); continue; }
  const ch = changes(prev, l, now);
  if (!ch.length) { next.claims[w.id] = remember(prev, l, now) || prev; continue; }
  if (sentTotal >= PER_RUN) { next.claims[w.id] = prev; claimHeld++; continue; }      // told on the next run
  if (await send(w, compose(w, ch, ledgerLink(w.cc, w.ledger)))) { sentTotal++; claimSent++; next.claims[w.id] = remember(prev, l, now); }
  else { failedSends++; next.claims[w.id] = prev; }
  console.log(`push: ${w.id} (claim, ${w.cc}): ${ch.length} change(s): ${ch.map((c) => c.kind).join(", ")}`);
}
// one line every run with claim watches, so a quiet claim path can be told from a broken one (counts only)
next.claimMiss = TEST ? {} : missedFor(claimList, claimChecked, state.claimMiss, now);
if (claimList.length) {
  console.log(`push: claims: ${Object.keys(claimChecked).length} checked, ${claimUnread} unreadable, ${claimStale} stale`);
  console.log(`push: ${claimList.length} team claim watch(es) (${CWATCH}): ${claimSent} sent, ${claimNoted} noted, ${claimHeld} held for the next run`);
}
// 3. morning briefs, one a local day per channel, after the alerts and inside the same cap. A channel one of whose countries did
//    not load this run waits for the next check (still inside its morning), so a brief never says "nothing" for want of data.
let briefs = 0, briefsHeld = 0;
next.briefs = TEST ? {} : { ...(state.briefs || {}) };
if (process.env.PUSH_BRIEF !== "0") {
  for (const ch of BRIEF.channels(list, meta.tz)) {
    const day = TEST ? BRIEF.local(now, ch.tz).date : BRIEF.dueDate(ch, now, next.briefs[ch.topic]);
    if (!day) continue;
    if (ch.watches.some((w) => !matches[w.id])) { briefsHeld++; continue; }
    if (sentTotal >= PER_RUN) { briefsHeld++; continue; }
    const msg = BRIEF.compose(ch, { matches, names: meta.names, daily: (cc) => BRIEF.dailyOf(cc, now), now, live: LIVE, test: TEST });
    if (!msg) continue;
    if (await send(ch.watches[0], msg)) { sentTotal++; briefs++; next.briefs[ch.topic] = day; } else failedSends++;
  }
  // forget channels that no longer have a watch
  const live = new Set(list.map((w) => w.topic)); Object.keys(next.briefs).forEach((t) => { if (!live.has(t)) delete next.briefs[t]; });
}
console.log(`push: ${briefs} morning brief(s) sent, ${briefsHeld} held for the next check`);
next.gone = { ...(state.gone || {}) }; for (const k of goneNow) next.gone[k] = now;
{ const live = new Set(list.map(subKey).filter(Boolean)); Object.keys(next.gone).forEach((k) => { if (!live.has(k)) delete next.gone[k]; }); }
if (!TEST) saveState(next);
// SILENT ZERO (9 Dec 2026 CEO brief): an alert job that runs green while checking nothing tells a customer their area was quiet.
// Red (exit 1) when no page could be checked at all, or when any watch has gone unchecked for STALE_H hours or more; the same for
// team claim watches, whose ledger file must be readable and fresh (tools/claim_watch_lib.mjs claimSilent).
{ const why = silentZero(list, scanned, next.miss, now).concat(TEST ? [] : claimSilent(claimList, Object.keys(claimChecked).length, claimUnread, claimStale, next.claimMiss, now));
  for (const w of why) console.log("push: SILENT ZERO: " + w);
  if (why.length) process.exitCode = 1; }
console.log(`push: ${list.length} watch(es), ${sentTotal} alert(s) sent (${flashSent} flash, ${upSent} follow-up), ${failedSends} failed, ${held} held for the next run, ${noted} new watch(es) noted`);
// how long after the first report an alert went out (minutes, counts only): the number to beat
{ const md = median(lags), ln = lags.filter((x) => x != null); if (ln.length) console.log(`push: first report to alert: median ${md} min, fastest ${Math.min(...ln)} min, over ${ln.length} alert(s)`); }
if (lagS.length) console.log(`push: first report to alert in seconds: median ${median(lagS)} s, fastest ${Math.min(...lagS)} s, slowest ${Math.max(...lagS)} s`);
// a test run reads its channels back from ntfy.sh, to prove the alerts arrived (counts only)
if (TEST && !DRY) {
  for (const t of [...new Set(list.map((w) => w.topic))]) {
    try {
      await new Promise((res) => setTimeout(res, 3000));
      const r = await fetch(`${NTFY}/${t}/json?poll=1&since=all`, { signal: AbortSignal.timeout(15000) });
      const lines = (await r.text()).split("\n").filter(Boolean).map((l) => { try { return JSON.parse(l); } catch (e) { return {}; } }).filter((m) => m.event === "message");
      console.log(`push: test read-back: HTTP ${r.status}, ${lines.length} message(s) held on the channel` + (lines.length ? `, newest titled "${one(lines[lines.length - 1].title, 80)}"` : ""));
    } catch (e) { console.log("push: test read-back failed: " + (e.name || "error")); }
  }
}
