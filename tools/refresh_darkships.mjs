// Ships gone quiet near chokepoints and AIS position jumps (rules in tools/darkships_lib.mjs, "dark-v1"). One sweep: asks each
// ship source OSAP may use (tools/ais_sources.mjs: Fintraffic Digitraffic, AISHub once our receiver earns a key, Open Waters only
// in the free version), merges what they heard per chokepoint box, updates the job's memory and writes the page's file.
// Run by .github/workflows/refresh-darkships.yml every five minutes while a run lasts, or by hand with Node 20+ from the repo root:
//   node tools/refresh_darkships.mjs OUT_DIR [PREV_DIR]
// PREV_DIR holds the last published files (state.json, the job's memory; darkships.json, the page's file). OUT_DIR gets both:
//   darkships.json { schema, rules, built, srcs: [{ id, name, url, lic, credit, link, ok, n, error }], src (summary, null when
//                    none answered), boxes: [{ id, name, bbox, ok, srcs, fixes, cells, steady, quiet, error }],
//                    quiet: [ship gone quiet], events: [reappeared or jump], counts, off (only when no source can be asked) }
//                    (quiet ships and events carry their heard route, `before` and `after`, track-v1; and `sanc` on a sanctions match)
//                    sanc: { src, built, n, ok, error } (the OFAC list used)
//                    dark-v2: explained: [dark-v1 candidates an innocent explanation fits, with `why`]; quiet ships carry `area`
//                    (darea-v1) and `grade` (dkgrade-v1, a proposal); reappeared events carry both too; sea: the learned sea map
//   state.json     the held vessels per box (last fix, number of fixes, route) and coverage of the last sweeps (never read by the page).
//   sanctions.json the OFAC SDN vessels (tools/vessel_sanctions.mjs), fetched at most once a day; the last good copy is kept.
// Rebuildable: delete state.json and the next runs learn again (a ship needs three fixes over 30 minutes before it can be flagged).
// Logs carry counts only, never ship names or keys. DARKSHIPS_SOURCES=id,id limits the sources (tests, comparisons).
import fs from "node:fs";
import path from "node:path";
import { RULES, SCHEMA, TRACK, AREA, GRADE, BOXES, boxArea, emptyState, sweepBox, sweepContext, keepEvents, landMask, toFix } from "./darkships_lib.mjs";
import { SOURCES, OPENWATERS_OWNER, MAX_BYTES, covers, fromDigitraffic, fromAishub, fromStations, mergeFeatures } from "./ais_sources.mjs";
import { SANC_SCHEMA, SANC_SOURCE, SANC_MAX_AGE_H, SANC_MAX_BYTES, parseSdnVessels, sanctionsMatcher } from "./vessel_sanctions.mjs";
import { usable, COMMERCIAL } from "./nc_strip.mjs";
import * as idtricks from "./idtricks_lib.mjs";
import * as thinning from "./thinning_lib.mjs";
import { runPlanted } from "./darkships_planted.mjs";
import { s1Snap } from "./s1_snap.mjs";

const [OUT, PREV] = process.argv.slice(2);
if (!OUT) { console.error("usage: node tools/refresh_darkships.mjs OUT_DIR [PREV_DIR]"); process.exit(2); }
const UA = "AXIOM-OSAP/1.0 (situational awareness; AIS gap check; https://osap.axiom-intelligence-systems.com)";
const env = (k) => String(process.env[k] || "").trim();
// Open Waters AIS personal token (GitHub secret OPENWATERS_TOKEN, granted 20 Nov 2026 while OSAP was free). Sent only to
// ais.openwaters.io as a Bearer header, never written to a file or a log. Without it Open Waters is asked anonymously.
// A refused token is dropped for the rest of the sweep, so a bad secret never empties the layer; darkships.json says so.
const OW_TOKEN = env("OPENWATERS_TOKEN");
let owToken = OW_TOKEN ? "used" : "none";
const owHeaders = () => ({ "user-agent": UA, accept: "application/json", ...(owToken === "used" ? { authorization: "Bearer " + OW_TOKEN } : {}) });
const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch (e) { return null; } };

let state = (PREV && readJson(path.join(PREV, "state.json"))) || emptyState();
if (state.schema !== "osap-darkships-state/1" || state.rules !== RULES) state = emptyState(); // new rules start fresh
const now = Date.now();
// the sources this sweep may ask. Its output is sealed for the owner key and "darkships" is never grantable (tools/locked.mjs), so
// only the owner's own unsold account ever reads it. The owner decided on 17 Dec 2026 ("turn on ... full non-commercial use data
// feeds accessible only to me and not for sale") that this counts as his non-commercial use, so nc sources (Open Waters) are asked
// here even when OSAP_COMMERCIAL is on. OWNER_ONLY_SWEEP=0 brings back the sold-version rule. A source needing a key is skipped
// (and listed) until it has one.
const OWNER_ONLY_SWEEP = env("OWNER_ONLY_SWEEP") !== "0";
const only = env("DARKSHIPS_SOURCES") ? new Set(env("DARKSHIPS_SOURCES").split(",").map((x) => x.trim())) : null;
// Open Waters is off on the owner's account too until it gives a written OK (OPENWATERS_OWNER, tools/ais_sources.mjs; 20 Dec 2026)
const owOff = (x) => x.id === "openwaters" && !OPENWATERS_OWNER;
const ruled = OWNER_ONLY_SWEEP ? SOURCES : usable(SOURCES);
const allowed = ruled.filter((x) => (!only || only.has(x.id)) && !owOff(x));
const srcs = SOURCES.filter((x) => !only || only.has(x.id)).map((x) => {
  const r = { id: x.id, name: x.name, url: x.url, lic: x.lic, credit: x.credit, link: x.link, nc: x.nc };
  if (!ruled.includes(x)) Object.assign(r, { ok: false, skipped: "sold", error: "not used in the sold version (personal use only)" });
  else if (owOff(x)) Object.assign(r, { ok: false, skipped: "off", error: "switched off: no written OK from Open Waters yet (20 Dec 2026)" });
  else if (x.key && !x.keyOptional && !env(x.key)) Object.assign(r, { ok: false, skipped: "no key", error: "no key yet" });
  return r;
});
const live = SOURCES.filter((x) => srcs.some((r) => r.id === x.id && !r.skipped));
const rowOf = (id) => srcs.find((r) => r.id === id);

// sanctioned vessels: reuse the last good list for a day; on a failed refresh keep using it and say so
let sanc = (PREV && readJson(path.join(PREV, "sanctions.json"))) || null, sancErr = "";
if (!sanc || sanc.schema !== SANC_SCHEMA || !Array.isArray(sanc.vessels)) sanc = null;
if (!sanc || now - Date.parse(sanc.built) > SANC_MAX_AGE_H * 36e5) {
  try {
    const r = await fetch(SANC_SOURCE.api, { headers: { "user-agent": UA }, signal: AbortSignal.timeout(60000) });
    if (!r.ok) throw new Error("HTTP " + r.status);
    const t = await r.text();
    if (t.length > SANC_MAX_BYTES) throw new Error("file too large");
    const vessels = parseSdnVessels(t);
    if (vessels.length < 100) throw new Error("only " + vessels.length + " vessels read (layout changed?)");
    sanc = { schema: SANC_SCHEMA, built: new Date(now).toISOString(), src: { ...SANC_SOURCE, api: undefined }, vessels };
  } catch (e) { sancErr = String(e.message || e).slice(0, 120); }
}
const match = sanc ? sanctionsMatcher(sanc.vessels) : null;
const boxes = [], quiet = [], explained = [], fresh = [], attribution = {}, toSweep = [];

async function getJson(url, headers, ms = 60000) {
  const r = await fetch(url, { headers: { "user-agent": UA, accept: "application/json", ...headers }, signal: AbortSignal.timeout(ms) });
  if (!r.ok) throw new Error("HTTP " + r.status);
  const t = await r.text();
  if (t.length > MAX_BYTES) throw new Error("answer too large");
  return JSON.parse(t);
}
// whole-area sources: one ask per sweep, then clipped to each box by sweepBox
const areaFeats = {};
for (const x of live.filter((x) => !x.perBox && BOXES.some((b) => covers(x, b)))) {
  const row = rowOf(x.id);
  try {
    if (x.id === "digitraffic") {
      const h = { "digitraffic-user": "AXIOM-OSAP/1.0" };
      const loc = await getJson(x.api, h);
      let meta = null; try { meta = await getJson(x.meta, h); } catch (e) { row.meta_error = String(e.message || e).slice(0, 80); } // names only
      areaFeats[x.id] = fromDigitraffic(loc, meta);
    } else if (x.id === "aishub") {
      const u = new URL(x.api); u.search = new URLSearchParams({ username: env(x.key), format: "1", output: "json", compress: "0", interval: "120" }).toString();
      areaFeats[x.id] = fromAishub(await getJson(u.toString(), {}, 90000));
    } else if (x.id === "stations") {
      // OSAP's receiver network: only the boxes near a station that posted in the last 15 minutes count as covered
      const st = fromStations(await getJson(x.api, { authorization: "Bearer " + env(x.key) }));
      x.cover = st.cover; row.stations = st.stations;
      areaFeats[x.id] = st.features;
    } else continue;
    Object.assign(row, { ok: true, n: areaFeats[x.id].length });
  } catch (e) {
    if (x.id === "stations") x.cover = []; // no answer: no box counts as covered by it
    Object.assign(row, { ok: false, n: 0, error: String(e.message || e).replace(/username=[^&\s]+/g, "username=***").slice(0, 120) });
  }
}

const ow = live.find((x) => x.id === "openwaters");
for (const b of BOXES) {
  const row = { id: b[0], name: b[1], bbox: b.slice(2), srcs: [] };
  const lists = [], errs = [];
  for (const x of live.filter((x) => !x.perBox && covers(x, b))) {
    if (areaFeats[x.id]) { lists.push(areaFeats[x.id]); row.srcs.push(x.id); } else errs.push(x.id + ": " + (rowOf(x.id).error || "failed"));
  }
  if (ow && boxArea(b) <= 100) {
    const orow = rowOf("openwaters");
    try {
      const ask = () => fetch(`${ow.api}?bbox=${b.slice(2).join(",")}`, { headers: owHeaders(), signal: AbortSignal.timeout(30000) });
      let r = await ask();
      if (r.status === 401 && owToken === "used") { owToken = "refused"; r = await ask(); }
      if (!r.ok) throw new Error("HTTP " + r.status);
      const j = await r.json();
      if (!j || !Array.isArray(j.features)) throw new Error("unexpected answer");
      // each result's own credits, passed on to the page as given (Open Waters' terms: carry the attribution field through)
      if (j.attribution && typeof j.attribution === "object") for (const [k, v] of Object.entries(j.attribution)) if (typeof v === "string" && /^[\w.-]{1,40}$/.test(k)) attribution[k] = v.slice(0, 300);
      lists.push(j.features); row.srcs.push("openwaters"); row.truncated = !!j.truncated;
      orow.ok = true; orow.n = (orow.n || 0) + j.features.length;
    } catch (e) { errs.push("openwaters: " + String(e.message || e).slice(0, 80)); if (orow.ok !== true) Object.assign(orow, { ok: false, error: String(e.message || e).slice(0, 120) }); }
    await new Promise((r) => setTimeout(r, 600)); // well under Open Waters' 120 requests a minute
  }
  if (!row.srcs.length) {
    row.ok = false;
    row.error = errs.length ? errs.join("; ").slice(0, 160) : "no source OSAP may use covers this area yet";
    if (!errs.length) row.nosrc = true;
    boxes.push(row); continue;
  }
  if (errs.length) row.partial = errs.join("; ").slice(0, 160);
  toSweep.push([b, row, lists]);
  boxes.push(row);
}
// dark-v2: one context from everything heard this sweep, every box and the water between them (a ship that sailed out of one box
// into another, or out of every box but still in a source's area, is heard, not quiet), then each box is swept with it
const land = landMask(readJson(new URL("./darkships_landmask.json", import.meta.url).pathname)); // landmask-v1; null = learned sea map only
const allFeats = mergeFeatures([...Object.values(areaFeats), ...toSweep.flatMap((x) => x[2])]);
const ctx = sweepContext(state, allFeats, now, land);
// radar ships (s1ships-v1, tools/s1_snap.mjs): keep the Fintraffic reports heard around each expected Sentinel-1 pass over an
// AIS-covered radar area, for tools/refresh_s1ships.mjs; a failure here never stops the sweep (logged as a count, no data)
let s1 = null;
try { s1 = await s1Snap(state, allFeats, now, [...ctx.gcover], fetch, owHeaders()); } catch (e) { s1 = { error: String(e.message || e).slice(0, 80) }; }
// identity tricks (tools/idtricks_lib.mjs, rules idtrick-v1, owner only, sealed as ids.json): every fix every source sent, before
// merging (the same MMSI in two places), and the MMSI -> name/IMO memory kept in state.idt (renamed, one IMO on two MMSIs)
const idFix = [], idSeen = new Set();
for (const list of [...Object.values(areaFeats), ...toSweep.flatMap((x) => x[2])]) for (const f of list || []) {
  const x = toFix(f); if (!x) continue;
  const k = x.mmsi + "|" + x.t + "|" + x.la + "|" + x.lo + "|" + x.src; if (idSeen.has(k)) continue; idSeen.add(k); idFix.push(x);
}
state.idt = state.idt && typeof state.idt === "object" ? state.idt : {};
const idNew = idtricks.shipSweep(idFix, state.idt, now), idProof = idtricks.proof();
const idPrev = PREV ? readJson(path.join(PREV, "ids.json")) : null;
const idKept = idtricks.keep(idPrev && idPrev.schema === idtricks.SCHEMA ? idPrev.events : [], idNew, Math.round(now / 1000));
for (const [b, row, lists] of toSweep) {
  const s = sweepBox(state, b, mergeFeatures(lists), now, match, ctx);
  Object.assign(row, { ok: true, fixes: s.fixes, cells: s.cells, steady: s.steady, quiet: s.quiet.length, explained: s.explained.length });
  quiet.push(...s.quiet); explained.push(...s.explained); fresh.push(...s.events);
}
state.events = keepEvents(state.events, fresh, now);
const counts = { quiet: quiet.length, explained: explained.length, ...Object.fromEntries(["High", "Moderate", "Low"].map((g) => ["grade_" + g.toLowerCase(), quiet.filter((q) => q.grade && q.grade.level === g).length])), reappeared: state.events.filter((e) => e.k === "reappeared").length, jump: state.events.filter((e) => e.k === "jump").length };
const sancNote = { src: { ...SANC_SOURCE, api: undefined }, built: sanc ? sanc.built : null, n: sanc ? sanc.vessels.length : 0, ok: !!sanc && !sancErr };
if (sancErr) sancNote.error = sancErr;
counts.sanc = quiet.filter((q) => q.sanc).length + state.events.filter((e) => e.sanc).length;
const answered = srcs.filter((r) => r.ok);
for (const r of answered) if (r.id !== "openwaters") attribution[r.id] = r.credit;
const body = { schema: SCHEMA, rules: RULES, track: TRACK, area: AREA, grade: GRADE, sea: { cells: Object.keys(state.sea || {}).length, sweeps: state.seaN || 0, learned: !!ctx.seaOk, land: land ? land.v : null }, built: new Date(now).toISOString(), srcs,
  src: answered.length ? { id: answered.map((r) => r.id).join("+"), name: answered.map((r) => r.name).join(" + "), attribution, token: owToken, nc: answered.some((r) => r.nc) } : null,
  sanc: sancNote, boxes, quiet, explained, events: state.events, counts };
// OFF (locked-layers silent-zero audit, 12-13 Dec 2026): when no source may be asked at all, every count would read 0. Say so in
// the file, so the page shows "off" rather than "0 gone quiet", and "Nobody's reporting this" does not count ships as a working sensor.
if (!live.length) body.off = { why: COMMERCIAL ? "sold" : "none", note: "No ship source OSAP may use in this version is set up, so no chokepoint is watched." };

// planted case (tools/darkships_planted.mjs, CEO brief 16 Dec 2026): proof that the rule can still fire. A failed or missing proof
// writes OUT/proof-failed, and the workflow goes red after publishing the sweep; the date of the last good proof is kept in state.json and shown to the owner.
let proof;
// same context as the live sweep (land mask)
try { proof = runPlanted(undefined, { ctxFor: (st, f, t) => sweepContext(st, f, t, land) }); } catch (e) { proof = { ok: false, error: String(e.message || e).slice(0, 120) }; }
proof.at = new Date(now).toISOString();
if (proof.ok) state.proof_ok = proof.at;
proof.last_ok = state.proof_ok || null;
body.proof = proof;

fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, "darkships.json"), JSON.stringify(body) + "\n");
fs.writeFileSync(path.join(OUT, "state.json"), JSON.stringify(state) + "\n");
fs.writeFileSync(path.join(OUT, "ids.json"), JSON.stringify(idtricks.publish(idKept, new Date(now).toISOString(), idProof, srcs.map((s) => ({ id: s.id, name: s.name, licence: s.lic, credit: s.credit })))) + "\n");
console.log("identity tricks (" + idtricks.RULES + "): " + idNew.length + " new, " + idKept.length + " kept; planted case " + (idProof.ok ? "fired" : "DID NOT FIRE"));
// traffic baselines (tools/thinning_lib.mjs, rules thinning-v1, owner only, sealed as thinning.json): ships heard in each chokepoint
// this sweep (distinct MMSIs), counted only when every source that covers it answered; the baseline is kept per source mix
const tfPrev = PREV ? readJson(path.join(PREV, "thinning.json")) : null;
const tfSamples = BOXES.map((b) => {
  const sw = toSweep.find((x) => x[0] === b), row = boxes.find((x) => x.id === b[0]) || {}, ids = new Set();
  if (sw) for (const list of sw[2]) for (const f of list || []) { const x = toFix(f); if (x && x.la >= b[2] && x.la <= b[4] && x.lo >= b[3] && x.lo <= b[5]) ids.add(x.mmsi); }
  return { kind: "sea", id: b[0], name: b[1], bbox: b.slice(2), sig: (row.srcs || []).slice().sort().join("+") || "none", n: ids.size, looked: !!sw && !row.partial };
});
const tfRun = thinning.step(tfPrev && tfPrev.state, tfSamples, Math.round(now / 1000)), tfProof = thinning.proof();
fs.writeFileSync(path.join(OUT, "thinning.json"), JSON.stringify({ ...thinning.publish(tfRun.rows, tfRun.state, new Date(now).toISOString(), tfProof, srcs.map((s) => ({ id: s.id, name: s.name, licence: s.lic, credit: s.credit }))), state: tfRun.state }) + "\n");
console.log("traffic baselines (" + thinning.RULES + "): " + tfRun.rows.filter((r) => r.looked).length + "/" + tfRun.rows.length + " areas looked, " +
  tfRun.rows.filter((r) => r.state === "learning").length + " learning, " + tfRun.rows.filter((r) => r.state === "thinning").length + " thinning, " +
  tfRun.rows.filter((r) => r.state === "network_dip").length + " network dip; planted case " + (tfProof.ok ? "fired" : "DID NOT FIRE"));
if (sanc) fs.writeFileSync(path.join(OUT, "sanctions.json"), JSON.stringify(sanc) + "\n");
if (body.off) fs.writeFileSync(path.join(OUT, "off"), body.off.why + "\n"); // the workflow stops after one sweep (nothing to watch)
const ok = boxes.filter((x) => x.ok).length;
console.log("sources: " + srcs.map((r) => r.id + (r.skipped ? " skipped (" + r.skipped + ")" : r.ok ? " ok " + (r.n || 0) : " FAILED " + (r.error || ""))).join(", ") +
  (live.some((x) => x.id === "openwaters") ? "; Open Waters asked " + (owToken === "used" ? "with the personal token" : owToken === "refused" ? "anonymously: the personal token was REFUSED (check OPENWATERS_TOKEN)" : "anonymously") : ""));
console.log(`darkships ${RULES}: ${ok}/${boxes.length} boxes answered; ${counts.quiet} gone quiet, ${fresh.length} new events ` +
  `(${counts.reappeared} reappeared, ${counts.jump} jumps kept); ${counts.explained} explained; grades H/M/L ${counts.grade_high}/${counts.grade_moderate}/${counts.grade_low}; sea map ${body.sea.cells} cells${ctx.seaOk ? "" : " (learning)"}; sanctions list ${sanc ? sanc.vessels.length + " vessels" : "missing"}` +
  `${sancErr ? " (refresh failed: " + sancErr + ")" : ""}, ${counts.sanc} matches; ` + boxes.map((x) => x.id + (x.ok ? ` [${x.srcs.join("+")}] ${x.fixes}/${x.steady}c/${x.quiet}q` : x.nosrc ? " no source" : " failed: " + x.error)).join(", "));
console.log("radar ship AIS snapshots: " + (s1 && s1.error ? "FAILED (" + s1.error + ")" : (s1 ? s1.snaps : 0) + " due now" + (s1 && s1.planned ? ", pass plan refreshed" : "") + (s1 && s1.owErr ? ", " + s1.owErr : "") + ", " + Object.keys(state.s1ais || {}).length + " kept"));
console.log("planted case " + (proof.v || "") + ": " + (proof.ok ? "flagged as it must (proved able to fire)" : "::error::NOT flagged" + (proof.error ? " (" + proof.error + ")" : "") + (proof.flagged && !proof.control ? " (control also flagged)" : "")) + "; last proved " + (proof.last_ok || "never"));
if (body.off) console.log("::warning::Ships gone quiet is OFF: no ship source OSAP may use in this version is set up. Nothing is watched, so 0 means not checked.");
const noSrc = boxes.filter((x) => x.nosrc).length;
if (!body.off && noSrc) console.log(`::notice::${noSrc} of ${boxes.length} chokepoints have no source OSAP may use yet (` + boxes.filter((x) => x.nosrc).map((x) => x.id).join(", ") + ")");
// a sweep where every asked source failed is red; boxes no source covers are not failures, they are stated gaps
if (!body.off && !answered.length) process.exit(1);
// the sweep itself is still good and published; the marker makes the workflow fail after it (.github/workflows/refresh-darkships.yml)
if (!proof.ok) { fs.writeFileSync(path.join(OUT, "proof-failed"), JSON.stringify(proof) + "\n"); console.log("::error::Ships gone quiet planted case did not flag: the rule may no longer be able to fire"); }
