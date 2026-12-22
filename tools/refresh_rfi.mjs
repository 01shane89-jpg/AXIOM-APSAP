// Possible radar emitters from Sentinel-1 (rules in tools/rfi_lib.mjs, "rfi-v1"). One run lists new Sentinel-1 IW GRD scenes on
// the Microsoft Planetary Computer, reads each scene's small RFI annotation file (about 40 KB; no image is downloaded), keeps a
// compact record per scene for WINDOW_D days and writes the page's file.
// Run by .github/workflows/refresh-rfi.yml, or by hand with Node 20+ from the repo root:
//   node tools/refresh_rfi.mjs OUT_DIR [PREV_DIR]          (env BBOX="w,s,e,n" limits the run to one area, for tests)
// PREV_DIR holds the last published files: state.json.gz { rules, bf (oldest day listed so far), scenes: [record with n (listen-only
// packets) and b (burst reports; scenes read before fix-v1 get them by the burst backfill)], skip: {id: n}, lines: { days, l }
// (fix-v2: burst lines of passes up to LINE_KEEP_D days old, see rfi_lib compactLines) }
// and rfi.json. OUT_DIR gets both:
//   rfi.json { schema, rules, built, src, window, counts, sites: [{ id, la, lo, r (km), st (recurring|new|quiet), hits, looks, days,
//              geo, recent [hits, looks], base [hits, looks], psd, first, last, passes: [{ t, id, sat, dir, rel, sw, psd }] (newest 4),
//              fix?: { la, lo, a, b (95 % semi-axes, km), az, n, g, lines } (fix-v1, where at least 3 passes' burst lines cross),
//              kr?: known public radars near (tools/rfi_refs.mjs), ka?: nearest big airfield, act (act-v1: one character a day, see
//              rfi_lib activity()), back?: { t, id, gap, quiet } (flagged again after a quiet spell), sats: [[sat, hits, looks]] and
//              cf: { g, pts, why, loc } (conf-v1, rfi_lib confidence()) }], refs, acc (answer-key
//              scorecard); window.holes: days Sentinel-1 data is missing (re-listed REPAIR_DAYS a run) }
// rfi-new.json { schema, rules, built, credit, sites: [{ id, la, lo, r, geo, hits, looks, days, first, last, since: { t, id }, kind?: "back",
//   gap?, quiet? }] }: new sites, and sites flagged again after a quiet spell; plus kind "watch" alerts from the standing border and
//   Ream watch (tools/rfi_watch.mjs: wk "repeat" | "fix", area, fix?), kept WATCH_KEEP_D days. state.watch { scenes, alerted, recent }.
// Rebuildable: delete state.json.gz and the next runs list the window again (BF_DAYS a run). Logs carry counts only.
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { NEWEST_MAX_H, newestTooOld, RULES, SCHEMA, SOURCE, WINDOW_D, RECENT_D, FIX, ACT, CONF, LINE_KEEP_D, confidence, parseRfi, sceneRecord, findSites, HIST, fixSites, prune, newSites, holes, coverage, burstLines, compactLines, expandLines, pruneLines } from "./rfi_lib.mjs";
import { loadRefs, loadAirfields, knownNear, scoreRefs } from "./rfi_refs.mjs";
import { SEA, SEA_KEEP_D, COAST_DEG, seaFlags, keepSea, markSites, aisCheck } from "./rfi_sea.mjs";
import { WARZONE, WAR_DELAY_D, WAR_RING_KM, ZONES, warZones, outsideZones } from "./rfi_warzone.mjs";
import { WATCH, WATCH_KEEP_D, keepWatch, watchReport, watchAlerts } from "./rfi_watch.mjs";
import { SCORE, SCORE_KEEP, scorecard, scoreDue, scoreLine } from "./rfi_score.mjs";
import { proofStep, proofLine } from "./rfi_proof.mjs";
import { ccsAt } from "./geo_cc.mjs";
import { SOURCE as AIS_SOURCE } from "./darkships_lib.mjs";
import { OPENWATERS_OWNER } from "./ais_sources.mjs";
import { usable } from "./nc_strip.mjs";

const [OUT, PREV] = process.argv.slice(2);
if (!OUT) { console.error("usage: node tools/refresh_rfi.mjs OUT_DIR [PREV_DIR]"); process.exit(2); }
const num = (v, d) => (v != null && v !== "" && isFinite(+v) ? +v : d);
const LINE_BF_DAYS = num(process.env.LINE_BF_DAYS, 30), REPAIR_DAYS = num(process.env.REPAIR_DAYS, 4), MAX_FETCH = num(process.env.MAX_FETCH, 8000), BURST_BF = num(process.env.BURST_BF, 20000), CONC = 24, BF_DAYS = num(process.env.BF_DAYS, 12), NEW_DAYS = 6, BUDGET_MS = num(process.env.BUDGET_MIN, 22) * 60e3;
const BBOX = process.env.BBOX ? process.env.BBOX.split(",").map(Number) : null;
const UA = { "user-agent": "AXIOM-OSAP/1.0 (situational awareness; Sentinel-1 RFI annotation)" };
const t0 = Date.now(), now = t0, DAY = 864e5;

function readState() {
  try { const s = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(PREV, "state.json.gz"))).toString("utf8")); if (s && s.rules === RULES && Array.isArray(s.scenes)) return s; } catch (e) {}
  return { rules: RULES, bf: null, scenes: [], skip: {} };
}
const state = PREV ? readState() : { rules: RULES, bf: null, scenes: [], skip: {} };
if (BBOX && state.bbox !== String(BBOX)) Object.assign(state, { bf: null, scenes: [], skip: {}, bbox: String(BBOX) });

async function getJson(url, opt = {}, tries = 6) {
  for (let i = 1; ; i++) {
    let wait = 3000 * i;
    try {
      const r = await fetch(url, { ...opt, headers: { ...UA, ...(opt.headers || {}) }, signal: AbortSignal.timeout(60000) });
      if (r.ok) return await r.json();
      if (i >= tries || (r.status < 500 && r.status !== 429)) throw new Error("HTTP " + r.status);
      if (r.status === 429) wait = Math.min(60, +r.headers.get("retry-after") || 10 * i) * 1000;
    } catch (e) { if (i >= tries || /^HTTP 4/.test(e.message)) throw e; }
    await new Promise((res) => setTimeout(res, wait));
  }
}
let token = "", tokenAt = 0;
async function sas() {
  if (token && Date.now() - tokenAt < 30 * 60e3) return token;
  let j = null, err = null;
  for (const u of SOURCE.tokens || [SOURCE.token]) { try { j = await getJson(u); if (j && typeof j.token === "string") break; } catch (e) { err = e; } j = null; }
  if (!j) throw err || new Error("no access token");
  token = j.token; tokenAt = Date.now();
  return token;
}
const FIELDS = { include: ["id", "geometry", "properties.start_datetime", "properties.sat:relative_orbit", "properties.sat:orbit_state", "properties.platform", "assets.schema-product-vv.href", "assets.schema-product-hh.href"], exclude: ["links"] };
async function list(a, b, depth = 0) {
  const body = { collections: ["sentinel-1-grd"], datetime: new Date(a).toISOString() + "/" + new Date(b).toISOString(), limit: 1000, query: { "sar:instrument_mode": { eq: "IW" } }, fields: FIELDS };
  if (BBOX) body.bbox = BBOX;
  const j = await getJson(SOURCE.stac + "/search", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const f = Array.isArray(j && j.features) ? j.features : [];
  if (f.length >= 1000 && depth < 6) { const m = Math.round((a + b) / 2); return (await list(a, m, depth + 1)).concat(await list(m, b, depth + 1)); }
  return f;
}
// six-hour windows (about 250 scenes each), three at a time; a window that fails is counted, the others are kept
let listFails = 0;
async function listDays(fromMs, toMs) {
  const wins = [], out = [];
  for (let a = fromMs; a < toMs; a += 6 * 36e5) wins.push([a, Math.min(toMs, a + 6 * 36e5)]);
  let k = 0, failed = 0;
  await Promise.all(Array.from({ length: 3 }, async () => {
    while (k < wins.length) { const w = wins[k++]; try { out.push(...(await list(w[0], w[1]))); } catch (e) { failed++; listErr = String(e.message || e).slice(0, 120); } }
  }));
  listFails += failed;
  return { out, failed };
}

const known = new Set(state.scenes.map((s) => s.id));
const winFrom = now - WINDOW_D * DAY;
let listed = [], listErr = "";
listed = (await listDays(now - NEW_DAYS * DAY, now)).out;
// backfill: the next BF_DAYS older days each run until the window is covered (not advanced past a window that failed)
const bfTo = Math.min(state.bf ? Date.parse(state.bf) : now - NEW_DAYS * DAY, now - NEW_DAYS * DAY);
if (bfTo > winFrom && BF_DAYS > 0) {
  const bfFrom = Math.max(winFrom, bfTo - BF_DAYS * DAY), r = await listDays(bfFrom, bfTo);
  listed.push(...r.out);
  if (!r.failed) state.bf = new Date(bfFrom).toISOString();
}
// repair: days already behind the backfill that were read only in part (a run that hit its fetch cap or time budget, a listing that
// failed) are listed again, REPAIR_DAYS a run, newest first, so the activity history has no false quiet spells
let repaired = [];
if (!BBOX && REPAIR_DAYS > 0 && state.bf) {
  const bfDay = state.bf.slice(0, 10);
  repaired = holes(state.scenes, now, NEW_DAYS).filter((d) => d >= bfDay).slice(-REPAIR_DAYS);
  for (const d of repaired) { const a = Date.parse(d + "T00:00:00Z"); listed.push(...(await listDays(a, a + DAY)).out); }
}
if (listFails) console.error(`listing: ${listFails} six-hour windows failed (${listErr})`);
const seenIds = new Set();
const queue = listed.filter((f) => f && f.id && !known.has(f.id) && (state.skip[f.id] || 0) < 3 && !seenIds.has(f.id) && seenIds.add(f.id))
  .sort((x, y) => (String(x.properties && x.properties.start_datetime) < String(y.properties && y.properties.start_datetime) ? 1 : -1)).slice(0, MAX_FETCH);

let got = 0, bad = 0, miss = 0, flagged = 0, i = 0;
const fresh = []; // scenes read this run (sea-v1 looks at these)
async function worker() {
  while (i < queue.length && Date.now() - t0 < BUDGET_MS) {
    const f = queue[i++], a = f.assets || {}, href = (a["schema-product-vv"] || a["schema-product-hh"] || {}).href;
    if (!href || !/^https:\/\/sentinel1euwest\.blob\.core\.windows\.net\/s1-grd\//.test(href)) { state.skip[f.id] = 9; bad++; continue; }
    try {
      const r = await fetch(href + "?" + (await sas()), { headers: UA, signal: AbortSignal.timeout(45000) });
      if (r.status === 404) { state.skip[f.id] = 9; miss++; continue; } // older products have no RFI annotation
      if (!r.ok) throw new Error("HTTP " + r.status);
      const len = +r.headers.get("content-length");
      if (len > 2e6) { state.skip[f.id] = 9; bad++; continue; }
      const rec = sceneRecord(f, parseRfi(await r.text()));
      if (!rec) { state.skip[f.id] = 9; bad++; continue; }
      state.scenes.push(rec); got++; fresh.push(rec);
      if (rec.n.some((x) => x[2])) flagged++;
    } catch (e) { state.skip[f.id] = (state.skip[f.id] || 0) + 1; bad++; }
  }
}
try { await sas(); await Promise.all(Array.from({ length: CONC }, worker)); } catch (e) { listErr = listErr || "access token: " + String(e.message || e).slice(0, 80); }

// burst backfill (fix-v1): scenes read before the burst reports were kept are read again, newest first, BURST_BF a run, until every
// scene in the window has them. Their links come from the catalogue by id (100 a request). A scene whose file is gone keeps b: [].
let bGot = 0, bFail = 0;
const noB = state.scenes.filter((s) => !Array.isArray(s.b) && Date.parse(s.t) >= winFrom).sort((x, y) => (x.t < y.t ? 1 : -1)).slice(0, BURST_BF);
if (noB.length && Date.now() - t0 < BUDGET_MS) {
  const href = new Map(), batches = [];
  for (let k = 0; k < noB.length; k += 100) batches.push(noB.slice(k, k + 100));
  let bi = 0;
  await Promise.all(Array.from({ length: 3 }, async () => {
    while (bi < batches.length && Date.now() - t0 < BUDGET_MS) {
      const ids = batches[bi++].map((s) => s.id);
      try {
        const j = await getJson(SOURCE.stac + "/search", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ collections: ["sentinel-1-grd"], ids, limit: 100, fields: { include: ["id", "assets.schema-product-vv.href", "assets.schema-product-hh.href"], exclude: ["links", "geometry"] } }) });
        for (const f of (j && j.features) || []) { const a = f.assets || {}; href.set(f.id, (a["schema-product-vv"] || a["schema-product-hh"] || {}).href); }
      } catch (e) { bFail += ids.length; }
    }
  }));
  let qi = 0;
  await Promise.all(Array.from({ length: CONC }, async () => {
    while (qi < noB.length && Date.now() - t0 < BUDGET_MS) {
      const s = noB[qi++], h = href.get(s.id);
      if (!h || !/^https:\/\/sentinel1euwest\.blob\.core\.windows\.net\/s1-grd\//.test(h)) continue;
      try {
        const r = await fetch(h + "?" + (await sas()), { headers: UA, signal: AbortSignal.timeout(45000) });
        if (r.status === 404) { s.b = []; continue; }
        if (!r.ok) throw new Error("HTTP " + r.status);
        const p = parseRfi(await r.text());
        s.b = p ? p.b.map((x) => [x[0], Math.round(x[1] / 100), Math.round(x[2] * 10)]) : [];
        bGot++;
      } catch (e) { bFail++; }
    }
  }));
}

// lines-v1 (fix-v2): the burst lines of older passes are kept LINE_KEEP_D days in state.lines { days: { day: lines }, l: rows } and vote
// in the fixes. (1) Each whole day once it is 88 days old, from the scenes already read (while they are still in the window, so no
// pass is lost to the prune; a pass counted twice is harmless, fixSite keeps one line per pass). (2) Backfill: the days before the
// window are listed and their annotation files read again, LINE_BF_DAYS a run, newest first, until LINE_KEEP_D days are covered.
// Only the lines are kept, never the scenes. A day whose listing failed or whose files failed to read (over 3 %) is tried again.
state.lines = pruneLines(state.lines, now);
let lRoll = 0, lBf = 0, lBfFail = 0;
if (!BBOX) {
  const rollTo = new Date(now - 88 * DAY).toISOString().slice(0, 10), byDay = new Map();
  for (const s of state.scenes) { const d = s.t.slice(0, 10); if (d <= rollTo && !(d in state.lines.days)) (byDay.get(d) || byDay.set(d, []).get(d)).push(s); }
  for (const [d, ss] of byDay) {
    if (ss.some((x) => !Array.isArray(x.b))) continue; // the burst backfill has not reached this day yet
    const rows = compactLines(burstLines(ss)).filter((r) => String(r[7]).slice(0, 10) === d);
    state.lines.l.push(...rows); state.lines.days[d] = rows.length; lRoll++;
  }
  const keepFrom = new Date(now - LINE_KEEP_D * DAY).toISOString().slice(0, 10), todo = [];
  for (let t = Date.parse(new Date(winFrom).toISOString().slice(0, 10) + "T00:00:00Z") - DAY; todo.length < LINE_BF_DAYS; t -= DAY) {
    const d = new Date(t).toISOString().slice(0, 10);
    if (d < keepFrom) break;
    if (!(d in state.lines.days)) todo.push(d);
  }
  for (const d of todo) {
    if (Date.now() - t0 > BUDGET_MS) break;
    const a = Date.parse(d + "T00:00:00Z"), r = await listDays(a, a + DAY);
    if (r.failed) { lBfFail++; continue; }
    const items = r.out.filter((f) => f && f.id), recs = [];
    let k = 0, fail = 0;
    await Promise.all(Array.from({ length: CONC }, async () => {
      while (k < items.length && Date.now() - t0 < BUDGET_MS) {
        const f = items[k++], as = f.assets || {}, href = (as["schema-product-vv"] || as["schema-product-hh"] || {}).href;
        if (!href || !/^https:\/\/sentinel1euwest\.blob\.core\.windows\.net\/s1-grd\//.test(href)) continue;
        try {
          const res = await fetch(href + "?" + (await sas()), { headers: UA, signal: AbortSignal.timeout(45000) });
          if (res.status === 404) continue; // older products without the annotation
          if (!res.ok) throw new Error("HTTP " + res.status);
          const rec = sceneRecord(f, parseRfi(await res.text()));
          if (rec) recs.push(rec);
        } catch (e) { fail++; }
      }
    }));
    if (k < items.length || fail > 0.03 * items.length) { lBfFail++; continue; } // out of time or too many failed: next run
    const rows = compactLines(burstLines(recs)).filter((x) => String(x[7]).slice(0, 10) === d);
    state.lines.l.push(...rows); state.lines.days[d] = rows.length; lBf++;
  }
}
const kept = expandLines(state.lines.l);

// watch-v1 (tools/rfi_watch.mjs): every scene over the border and Ream watch areas is kept past the window, before prune drops it.
// The first run raises no alert: spots already past the rule then are the baseline and are marked as told.
const firstWatch = !state.watch || typeof state.watch !== "object";
if (firstWatch) state.watch = { scenes: {}, alerted: {}, recent: [] };
if (!BBOX) state.watch.scenes = keepWatch(state.watch.scenes, state.scenes);
state.scenes = prune(state.scenes, now);
const keep = new Set(listed.map((f) => f.id));
for (const k of Object.keys(state.skip)) if (!keep.has(k) && state.skip[k] < 9) delete state.skip[k];
if (Object.keys(state.skip).length > 200000) state.skip = {};
const sites = findSites(state.scenes, now);
const fx = fixSites(sites, state.scenes.filter((s) => Date.parse(s.t) >= winFrom), kept);
// conf-v1: a grade and its reasons on every site, after the fixes (placement is part of it)
for (const s of sites) s.cf = confidence(s);
// sea-v1 (tools/rfi_sea.mjs): flags at sea from the scenes read this run (every scene in the window on the first run), kept
// SEA_KEEP_D days in the state; the freshest events not inside a site get an AIS check (Open Waters, token from OPENWATERS_TOKEN
// when set, never logged), AIS_EVENTS events and AIS_TRACKS ship tracks a run at most.
const landC = new Map();
const isLand = (la, lo) => { const k = Math.round(la * 20) + ":" + Math.round(lo * 20); if (!landC.has(k)) landC.set(k, ccsAt(la, lo, COAST_DEG).length > 0); return landC.get(k); };
const firstSea = !Array.isArray(state.sea);
state.sea = keepSea(state.sea, seaFlags(firstSea ? state.scenes.filter((x) => Date.parse(x.t) >= now - SEA_KEEP_D * DAY) : fresh, isLand), now);
const seaInSites = markSites(state.sea, sites);
const OW_TOKEN = (process.env.OPENWATERS_TOKEN || "").trim(), AIS_EVENTS = num(process.env.AIS_EVENTS, 6), aisBudget = { tracks: num(process.env.AIS_TRACKS, 40) };
let aisDone = 0, aisErr = "", aisTok = OW_TOKEN ? "used" : "none";
// off since 20 Dec 2026: this job's output is owner-only (locked "rfi"), and Open Waters is switched off on the owner's account until
// it gives a written OK (OPENWATERS_OWNER, tools/ais_sources.mjs). Events keep any AIS check they already had; no new ones are made.
const aisOk = OPENWATERS_OWNER && usable([AIS_SOURCE]).length > 0;
async function owGet(p) {
  for (let k = 0; k < 2; k++) {
    const r = await fetch("https://ais.openwaters.io" + p, { headers: { "user-agent": "AXIOM-OSAP/1.0 (situational awareness; radar heard at sea; https://osap.axiom-intelligence-systems.com)", accept: "application/json",
      ...(aisTok === "used" ? { authorization: "Bearer " + OW_TOKEN } : {}) }, signal: AbortSignal.timeout(30000) });
    if ((r.status === 401 || r.status === 403) && aisTok === "used") { aisTok = "refused"; continue; } // a bad secret: ask anonymously
    if (!r.ok) throw new Error("AIS HTTP " + r.status);
    await new Promise((res) => setTimeout(res, 250)); // polite pace
    return r.json();
  }
  throw new Error("AIS refused");
}
if (aisOk && AIS_EVENTS > 0) {
  for (const e of state.sea.filter((x) => !x.site && !x.ais && now - Date.parse(x.t) <= 36 * 36e5).slice(0, AIS_EVENTS)) {
    if (Date.now() - t0 > BUDGET_MS + 3 * 60e3) break;
    const r = await aisCheck(e, owGet, aisBudget, Date.now(), aisTok === "used" ? 400 : 100);
    if (r) { e.ais = r; aisDone++; if (r.err) aisErr = r.err; }
  }
}

// Answer key (tools/rfi_refs.mjs): known public radars and big airfields near each site (s.kr, s.ka), and the scorecard (body.acc).
// Context only; a missing key file leaves both out and the run goes on.
let acc, refsSrc, nearN = 0, refsErr, refsK = null, afK = [];
try {
  const refs = loadRefs(), af = loadAirfields();
  refsK = refs; afK = af;
  nearN = knownNear(sites, refs, af);
  acc = scoreRefs(sites, refs, af);
  refsSrc = { name: refs.src.name, host: refs.src.host, lic: refs.src.lic, credit: refs.src.credit, fetched: refs.fetched, af: af.length ? "OurAirports (public domain)" : undefined };
} catch (e) { refsErr = String(e.message || e).slice(0, 120); }
// score-v1 (tools/rfi_score.mjs): once a day, the scorecard that tells whether a change made detection better or worse. Kept in
// state.score (SCORE_KEEP days) and written sealed as score.json; the log gets its numbers only.
let card = null, cardErr;
if (!BBOX && process.env.SCORE !== "off" && (process.env.SCORE === "now" || scoreDue(state.score, now)) && Date.now() - t0 < BUDGET_MS + 5 * 60e3) {
  try {
    card = scorecard({ sites, scenes: state.scenes.filter((s) => Date.parse(s.t) >= winFrom), kept, refs: refsK, af: afK, now });
    state.score = (Array.isArray(state.score) ? state.score : []).concat([card]).slice(-SCORE_KEEP);
  } catch (e) { cardErr = String(e.message || e).slice(0, 120); }
}
// proof-v1 (tools/rfi_proof.mjs): the planted case. A frozen known positive (a public civil weather radar's own passes, kept only
// in the sealed state) is replayed through the live rules every run; when it no longer fires, the run goes red after the files are
// written. Area test runs (BBOX) are left out.
let pf = null;
if (!BBOX && process.env.PROOF !== "off") {
  pf = proofStep(state.proof, { sites, scenes: state.scenes, kept, refs: refsK, now });
  if (pf.proof) state.proof = pf.proof;
}
// wz-v1 (tools/rfi_warzone.mjs, owner 7 Dec 2026 "tools, not targets"): inside an active war zone only the picture of
// WAR_DELAY_D days ago leaves the job, as coarse rings without fix, pass lines or outline. After the scorecard, so its numbers
// stay comparable; before anything is written, so no precise or recent position inside a zone reaches rfi.json or rfi-new.json.
const isSea = (la, lo) => !isLand(la, lo);
const wz = warZones(sites, state.scenes, now, isSea);
sites.splice(0, sites.length, ...wz.sites);
if (refsK) { try { knownNear(sites.filter((s) => s.wz), refsK, afK); } catch (e) {} }
const wr = watchReport(state.watch.scenes, state.watch.alerted);
state.watch.recent = watchAlerts(state.watch.recent, firstWatch ? [] : wr.alerts, now);
const oldest = state.scenes.length ? state.scenes[state.scenes.length - 1].t : null, newest = state.scenes.length ? state.scenes[0].t : null;
const counts = {
  scenes: state.scenes.length, flagged: state.scenes.filter((s) => s.n.some((x) => x[2])).length,
  packets: state.scenes.reduce((a, s) => a + s.n.length, 0), hits: state.scenes.reduce((a, s) => a + s.n.filter((x) => x[2]).length, 0),
  wz: { v: WARZONE, dropped: wz.dropped, delayed: wz.delayed, asOf: wz.asOf }, sites: sites.length, new: sites.filter((s) => s.st === "new").length, quiet: sites.filter((s) => s.st === "quiet").length,
  fixed: sites.filter((s) => s.fix).length, conf: { high: sites.filter((s) => s.cf.g === "high").length, moderate: sites.filter((s) => s.cf.g === "moderate").length, low: sites.filter((s) => s.cf.g === "low").length }, merged: fx.merged, known: nearN, back: sites.filter((s) => s.back).length, sea: state.sea.length - seaInSites, bursts: state.scenes.filter((s) => Array.isArray(s.b)).length, lines: fx.lines, keptLines: state.lines.l.length, keptDays: Object.keys(state.lines.days).length,
  run: { listed: listed.length, listFails, queued: queue.length, read: got, flagged, failed: bad, noAnnotation: miss, burstsRead: bGot, burstsFailed: bFail, repaired, linesRolled: lRoll, linesBackfilled: lBf, linesBfFailed: lBfFail, watchScenes: Object.keys(state.watch.scenes).length, watchAlerts: firstWatch ? 0 : wr.alerts.length, seaFresh: fresh.length, aisChecked: aisDone, aisTracks: num(process.env.AIS_TRACKS, 40) - aisBudget.tracks, aisToken: aisTok, aisErr: aisErr || undefined, err: listErr || undefined },
};
const body = {
  schema: SCHEMA, rules: RULES, fix: FIX, act: ACT, conf: CONF, built: new Date(now).toISOString(),
  src: { name: SOURCE.name, host: SOURCE.host, lic: SOURCE.lic, credit: SOURCE.credit, nc: SOURCE.nc },
  window: { days: WINDOW_D, recent: RECENT_D, oldest, newest, complete: !!(state.bf && Date.parse(state.bf) <= winFrom + DAY), holes: holes(state.scenes, now, NEW_DAYS) },
  refs: refsSrc, acc, bbox: BBOX || undefined, counts, sites,
  // proof-v1: whether the frozen known positive still fires (numbers and dates only; the fixture stays in the sealed state)
  proof: pf ? pf.out : undefined,
  // cov-v1: where any pass of the window looked (the map shades where none did)
  cov: coverage(state.scenes, now),
  // sea-v1: single-pass flags at sea, newest first; those inside a site are left out (the site has them)
  seaRules: SEA, sea: outsideZones(state.sea.filter((e) => !e.site), isSea),
  // wz-v1: the zones and their rule, so the page can say why a ring there is coarse and keep its pinpointing tools off
  warzone: { v: WARZONE, delay: WAR_DELAY_D, ring: WAR_RING_KM, asOf: wz.asOf, zones: ZONES },
  // watch-v1: the standing border and Ream watch, every pass kept since the watch began
  watchRules: WATCH, watchKeep: WATCH_KEEP_D, watch: wr.areas,
  aisSrc: state.sea.some((e) => e.ais && e.ais.cov) ? { name: AIS_SOURCE.name, url: AIS_SOURCE.url, credit: AIS_SOURCE.credit, nc: AIS_SOURCE.nc } : undefined,
};
// hist-v1: each site's passes (tools/rfi_lib.mjs history()) go to their own sealed file, read only when the owner opens a site's
// History and patterns panel (assets/osap-rfihist.js), so rfi.json, which every map load reads, does not grow. War-zone sites
// carry the history of their 30-days-late picture only (tools/rfi_warzone.mjs coarse()).
const hist = { schema: "osap-rfi-hist/1", v: HIST, rules: RULES, built: body.built, sites: {} };
for (const s of sites) { if (s.hist) hist.sites[s.id] = s.hist; delete s.hist; }
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, "rfi.json"), JSON.stringify(body) + "\n");
fs.writeFileSync(path.join(OUT, "rfi-hist.json"), JSON.stringify(hist) + "\n");
// rfi-new.json: only the sites that are new (flagged repeatedly in the last RECENT_D days, never in the earlier looks), a few KB.
// The page reads it for Watch alerts (index.html addRfiRecords) without the full file
// Watch alerts (kind "watch") ride along for WATCH_KEEP_D days, so a page that was closed when one was raised still gets it.
const nw = newSites(body);
nw.sites = nw.sites.concat(outsideZones(state.watch.recent, isSea));
fs.writeFileSync(path.join(OUT, "rfi-new.json"), JSON.stringify(nw) + "\n");
// score.json: the scorecard history (score-v1), newest last; carried over unchanged on the runs that do not score
fs.writeFileSync(path.join(OUT, "score.json"), JSON.stringify({ schema: "osap-rfi-score/1", v: SCORE, rules: RULES, fix: FIX, conf: CONF, built: body.built, hist: Array.isArray(state.score) ? state.score : [] }) + "\n");
if (card) console.log(scoreLine(card));
if (cardErr) console.error("scorecard failed: " + cardErr);
if (pf) console.log(proofLine(pf.out));
const noM = (s) => { const c = { ...s }; delete c._m; return c; };
const st = { ...state, scenes: state.scenes.map(noM), watch: { ...state.watch, scenes: Object.fromEntries(Object.entries(state.watch.scenes).map(([k, v]) => [k, noM(v)])) } };
fs.writeFileSync(path.join(OUT, "state.json.gz"), zlib.gzipSync(JSON.stringify(st)));
console.log(`rfi ${RULES}: listed ${listed.length}, read ${got} new scenes (${flagged} with a flagged listen-only packet), ${miss} without annotation, ${bad} failed; ` +
  `${counts.scenes} scenes ${oldest || "-"}..${newest || "-"} in the window (${counts.hits}/${counts.packets} packets flagged); ${sites.length} possible emitters ` +
  `(${counts.new} new, ${counts.quiet} quiet), ${counts.fixed} placed by crossing passes (bursts on ${counts.bursts} scenes, ${bGot} read this run; ${counts.keptLines} older lines kept from ${counts.keptDays} days, ${lBf} days backfilled); ${Math.round((Date.now() - t0) / 1000)} s` + (acc ? `; answer key: ${acc.groups.in.hit}/${acc.groups.in.n} in-band radars within ${acc.km} km, ${nearN} sites with a known radar or airfield near` : "; answer key not read (" + refsErr + ")") +
  `; war zones ${wz.dropped} held back, ${wz.delayed} shown coarse as of ${wz.asOf}; at sea ${counts.sea} single-pass flags (${aisDone} AIS-checked, token ${aisTok}); watch ${counts.run.watchScenes} scenes kept, ${counts.run.watchAlerts} new alerts` + (firstWatch ? " (baseline run)" : "") + (listErr ? "; ERROR " + listErr : ""));
if (listFails && !listed.length && !got) process.exit(1);
// proof-v1: the detector could not flag its own known positive. The files above are still published; the red run is the alarm
if (pf && pf.red) { console.error("PROOF FAILED: the frozen known positive did not fire under the live rules (" + proofLine(pf.out) + ")"); process.exit(1); }
// stuck data (owner 20 Nov: "we can't afford to have stuck data. Ever."): scenes were waiting and none could be read for want of
// an access token. The files above are still published; the red run is the alarm
if (/^access token/.test(listErr) && queue.length && !got) { console.error("stuck: " + queue.length + " scenes waiting, no access token"); process.exit(1); }
// SILENT ZERO (locked-layers audit, 12-13 Dec 2026): the listing can answer and the run end green while nothing new is read for
// days (only scenes already in the window come back), and the map then looks quiet when it is stale. A newest scene older than
// NEWEST_MAX_H (tools/rfi_lib.mjs newestTooOld) is a red run. The files above are still published. Area test runs (BBOX) are left out.
const staleH = BBOX ? null : newestTooOld(newest, now, num(process.env.NEWEST_MAX_H, NEWEST_MAX_H));
if (staleH != null) {
  console.error(`SILENT ZERO: the newest Sentinel-1 scene in the window is ${Math.round(staleH)} h old (limit ${num(process.env.NEWEST_MAX_H, NEWEST_MAX_H)} h); listed ${listed.length}, read ${got} new`);
  process.exit(1);
}
