// Tip and cue (rules tipcue-v1 in assets/osap-tipcue-lib.js, owner 16 Dec 2026): every hour, for every aircraft gone quiet
// (live-air/dark.json, airdark) and every ship gone quiet or back after a gap (live-ais/darkships.json, dark-v2), ask the
// Sentinel-2, Landsat and (ships only) Sentinel-1 catalogs which passes saw its likely area while it was dark, whether each is
// usable (share of the area seen, cloud), and when the next passes are expected while it is still dark. This is the automatic
// check the analyst can repeat by hand: the same rules run in the owner's pop-up ("Check now"), and each pass opens in Satellite
// before/after, where Planes in the air, Check this pass and the radar section are.
//
// A target is asked again every run until its window is closed and the catalogs' lag (LAG_H) has passed (`final`), and kept
// KEEP_D days after its window so a flag that has dropped out of the sensor's own file still gets its late passes. At most
// MAX_ASK targets are asked per run (open ones and the newest first); the rest wait for the next run and say when they were
// last checked.
//
//   node tools/refresh_tipcue.mjs <OUT_DIR> [PREV_DIR]
//     PREV_DIR: the last published files (state.json, the job's memory), opened by the workflow. OUT gets tipcue.json (the page's
//     file), state.json and, when the planted case does not fire, proof-failed (the workflow's last step then goes red).
// Env: TIPCUE_RAW (base for the live branches), TIPCUE_NOW (ISO, tests), TIPCUE_FIXTURES (dir with dark.json, darkships.json and
// answers.json { "<key>": { during: { s2, ls, s1 }, hist: {...} } } instead of the network, tests), OSAP_OWNER_KEY (opens the sealed inputs).
//
// OWNER-ONLY (tools/locked.mjs "tipcue"): the inputs are opened inside the job only, and every file it writes is sealed by the
// workflow before it is pushed to live-tipcue. Only the area's bounding box and the dates leave the job, to the public catalogs.
// Logs carry counts only: never ids, call signs, names or positions.
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { isSealed, open as openSealed } from "./seal_lib.mjs";
import { loadOwnerPriv, OWNER_PUB } from "./seal_owner.mjs";
import { clientFor } from "./client_name.mjs";

const require = createRequire(import.meta.url);
const HERE = path.dirname(fileURLToPath(import.meta.url));
export const LIB = require(path.join(HERE, "..", "assets", "osap-tipcue-lib.js"));
export const SCHEMA = "osap-tipcue/1", STATE = "osap-tipcue-state/1", PROOF = "osap-tipcue-proof/1";
export const KEEP_D = 7, MAX_ASK = 60, MAX_CUES = 300, RECHECK_MIN = 50, CONC = 4, TIMEOUT_MS = 30000;
const SRCS = [
  { id: "s2", name: "Sentinel-2 L2A (Element 84 Earth Search)", credit: "Contains modified Copernicus Sentinel data" },
  { id: "ls", name: "Landsat 8/9 Collection 2 Level-2 (Microsoft Planetary Computer)", credit: "Landsat: courtesy of the U.S. Geological Survey" },
  { id: "s1", name: "Sentinel-1 GRD (Alaska Satellite Facility search)", credit: "Contains modified Copernicus Sentinel data" },
];

/** The targets in the sensors' own files: aircraft quiet flags, ships quiet and ships back after a gap. */
export function targetsFrom(dark, ships, now) {
  const out = [];
  for (const e of (dark && Array.isArray(dark.events) ? dark.events : [])) if (e && e.k === "quiet") { const t = LIB.target("air", e, now); if (t) out.push(t); }
  for (const e of (ships && Array.isArray(ships.quiet) ? ships.quiet : [])) { const t = LIB.target("sea", e, now); if (t) out.push(t); }
  for (const e of (ships && Array.isArray(ships.events) ? ships.events : [])) if (e && e.k === "reappeared") { const t = LIB.target("sea", e, now); if (t) out.push(t); }
  return out;
}

/** Merge this run's targets into the kept ones: a newer copy of the same key replaces the old (quiet -> heard again). */
export function mergeTargets(kept, fresh, now) {
  const m = new Map();
  for (const t of kept || []) if (t && t.key) m.set(t.key, t);
  for (const t of fresh) { const o = m.get(t.key); m.set(t.key, o && o.t1 && !t.t1 ? o : t); }
  for (const [k, t] of m) if (now - (t.t1 || now) > KEEP_D * 864e5 || now - t.t0 > (KEEP_D + 3) * 864e5) m.delete(k);
  return [...m.values()];
}

/** Which targets to ask this run: not final, not asked in the last RECHECK_MIN minutes; open ones first, then newest. */
export function toAsk(targets, prevCues, now, max = MAX_ASK) {
  return targets.filter((t) => {
    const c = prevCues[t.key];
    if (c && c.final && c.t1 === t.t1) return false;
    return !c || c.t1 !== t.t1 || now - c.at >= RECHECK_MIN * 6e4;
  }).sort((a, b) => (a.open === b.open ? b.t0 - a.t0 : a.open ? -1 : 1)).slice(0, max);
}

/** A source that failed this run keeps what the last run saw from it (marked as not read now). */
export function carry(cue, prev) {
  if (!prev || prev.t1 !== cue.t1) return cue;
  for (const [src, ok] of Object.entries(cue.ok)) if (ok === false && prev.during) {
    cue.during = cue.during.concat(prev.during.filter((p) => p.src === src).map((p) => ({ ...p, carried: true }))).sort((a, b) => a.t - b.t);
  }
  if (cue.state !== "usable" && cue.during.some((p) => p.usable)) cue.state = "usable";
  return cue;
}

/** The planted case: recorded catalog answers for a made-up aircraft and ship (stand-in ids) dark while a real pass went over.
    Each must give a usable pass during its window, and the same case moved three days later must give none (so it is the
    window that finds it, not luck). */
export function proof(fx, now) {
  const cases = [];
  for (const c of (fx && Array.isArray(fx.cases) ? fx.cases : [])) {
    const tg = LIB.target(c.kind, c.ev, fx.now), cu = tg && LIB.cue(tg, c.answers, fx.now);
    const fired = !!(cu && cu.during.some((p) => p.usable));
    const moved = tg && LIB.cue({ ...tg, t0: tg.t0 + 3 * 864e5, t1: tg.t1 ? tg.t1 + 3 * 864e5 : null }, c.answers, fx.now + 3 * 864e5);
    const control = !!(moved && moved.during.length === 0);
    cases.push({ kind: c.kind, fired, control, pass: fired ? cu.during.filter((p) => p.usable).map((p) => p.sat + " " + new Date(p.t).toISOString().slice(0, 16) + "Z")[0] : null });
  }
  const ok = cases.length >= 2 && cases.every((c) => c.fired && c.control);
  return { schema: PROOF, v: LIB.RULES, ok, at: new Date(now).toISOString(), recorded: fx && fx.recorded, cases };
}

async function getJSON(r) {
  const res = await fetch(r.url, { method: r.body ? "POST" : "GET", headers: { "user-agent": clientFor(r.url), ...(r.body ? { "content-type": "application/json" } : {}) },
    body: r.body ? JSON.stringify(r.body) : undefined, signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!res.ok) throw new Error("HTTP " + res.status);
  return res.json();
}
async function pool(items, n, fn) {
  const out = new Array(items.length); let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k], k); } }));
  return out;
}

async function main() {
  const OUT = process.argv[2] || "/tmp/tipcue/out", PREV = process.argv[3] || "";
  const RAW = process.env.TIPCUE_RAW || "https://raw.githubusercontent.com/01shane89-jpg/axiom-apsap";
  const NOW = process.env.TIPCUE_NOW ? Date.parse(process.env.TIPCUE_NOW) : Date.now(), FX = process.env.TIPCUE_FIXTURES || "";
  fs.mkdirSync(OUT, { recursive: true });
  const PRIV = await loadOwnerPriv(process.env.OSAP_OWNER_KEY).catch(() => null);
  const plain = async (buf) => {
    if (!buf || !isSealed(buf.subarray(0, 32).toString("latin1"))) return buf;
    if (!PRIV) throw new Error("sealed for the owner; OSAP_OWNER_KEY not set");
    return Buffer.from(await openSealed(buf.toString("utf8"), PRIV, OWNER_PUB));
  };
  const inputs = [];
  const read = async (name, branch, file) => {
    try {
      const buf = FX ? fs.readFileSync(path.join(FX, file)) : Buffer.from(await (await (async () => { const r = await fetch(RAW + "/" + branch + "/" + file, { headers: { "user-agent": clientFor(RAW + "/" + branch + "/" + file) }, signal: AbortSignal.timeout(60000) }); if (!r.ok) throw new Error("HTTP " + r.status); return r; })()).arrayBuffer());
      const j = JSON.parse((await plain(buf)).toString("utf8")); inputs.push({ name, ok: true }); return j;
    } catch (e) { inputs.push({ name, ok: false, error: String(e.message || e).slice(0, 120) }); return null; }
  };
  const dark = await read("Aircraft gone quiet (airdark)", "live-air", "dark.json");
  const ships = await read("Ships gone quiet (dark-v2)", "live-ais", "darkships.json");
  let st = null;
  try { st = PREV ? JSON.parse(fs.readFileSync(path.join(PREV, "state.json"), "utf8")) : null; } catch { st = null; }
  if (!st || st.schema !== STATE) st = { schema: STATE, targets: [], cues: {} };

  const targets = mergeTargets(st.targets, targetsFrom(dark, ships, NOW), NOW);
  const keys = new Set(targets.map((t) => t.key)), cues = {};
  for (const [k, c] of Object.entries(st.cues || {})) if (keys.has(k)) cues[k] = c;
  const ask = toAsk(targets, cues, NOW), answersFx = FX && fs.existsSync(path.join(FX, "answers.json")) ? JSON.parse(fs.readFileSync(path.join(FX, "answers.json"), "utf8")) : null;
  const tally = { s2: [0, 0], ls: [0, 0], s1: [0, 0] };
  await pool(ask, CONC, async (tg) => {
    const rq = LIB.requests(tg, NOW), ans = { during: {}, hist: rq.hist ? {} : null }, fx = answersFx ? answersFx[tg.key] || {} : null;
    for (const part of ["during", "hist"]) for (const src of Object.keys(rq[part] || {})) {
      try { ans[part][src] = fx ? (fx[part] || {})[src] || null : await getJSON(rq[part][src]); } catch { ans[part][src] = null; }
      tally[src][ans[part][src] ? 0 : 1]++;
    }
    cues[tg.key] = carry(LIB.cue(tg, ans, NOW), cues[tg.key]);
  });
  // a planted case that does not fire turns the run red (proof-failed) and the page shows no cues as checked
  let pr;
  try { pr = proof(JSON.parse(fs.readFileSync(path.join(HERE, "tipcue_planted.json"), "utf8")), NOW); }
  catch (e) { pr = { schema: PROOF, v: LIB.RULES, ok: false, at: new Date(NOW).toISOString(), error: String(e.message || e).slice(0, 120), cases: [] }; }

  const list = Object.values(cues).sort((a, b) => b.t0 - a.t0).slice(0, MAX_CUES);
  const sources = SRCS.map((s) => ({ ...s, asked: tally[s.id][0] + tally[s.id][1], failed: tally[s.id][1] }));
  const counts = { targets: targets.length, asked: ask.length, waiting: targets.filter((t) => !cues[t.key]).length,
    usable: list.filter((c) => c.state === "usable").length, seen_not_usable: list.filter((c) => c.state === "seen_not_usable").length,
    none_yet: list.filter((c) => c.state === "none_yet").length, none: list.filter((c) => c.state === "none").length };
  const body = { schema: SCHEMA, rules: LIB.RULES, built: new Date(NOW).toISOString(), inputs, sources, proof: pr, counts, cues: list,
    note: "A pass listed here saw the area while the aircraft or ship was dark. It is a picture to look at, not a finding: nothing here says what it shows, which aircraft or ship is in it, or why it went dark." };
  fs.writeFileSync(path.join(OUT, "tipcue.json"), JSON.stringify(body) + "\n");
  fs.writeFileSync(path.join(OUT, "state.json"), JSON.stringify({ schema: STATE, at: new Date(NOW).toISOString(), targets, cues: Object.fromEntries(list.map((c) => [c.key, c])) }) + "\n");
  if (!pr.ok) fs.writeFileSync(path.join(OUT, "proof-failed"), JSON.stringify(pr.cases) + "\n");
  console.log(`tipcue ${LIB.RULES}: inputs ${inputs.map((x) => (x.ok ? "ok" : "failed")).join("/")}; ${targets.length} targets, ${ask.length} asked; ` +
    `${counts.usable} with a usable pass, ${counts.seen_not_usable} seen but not usable, ${counts.none_yet} none listed yet, ${counts.none} none; ` +
    Object.entries(tally).map(([k, v]) => `${k} ${v[0]} ok ${v[1]} failed`).join(", ") + `; planted case ${pr.ok ? "fired" : "DID NOT FIRE"}`);
  if (!pr.ok) console.log("::error::Tip and cue planted case did not fire: the rule or a catalog parser is broken (" + JSON.stringify(pr.cases) + ")");
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
