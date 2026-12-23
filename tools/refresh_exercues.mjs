// Exercise warnings as watch cues: the hourly run (rules exercue-v1 in tools/exercues_lib.mjs; .github/workflows/refresh-exercues.yml).
// Usage: node tools/refresh_exercues.mjs OUT_DIR
//   EX_GEO  data/live/warnings-geo.json (public; the job reads the checked-out copy)
//   EX_AIR  the opened live-air/dark.json        EX_SEA  the opened live-ais/darkships.json   (either may be missing)
//   EX_NOW  milliseconds, for tests (default now)
// Writes OUT/exercues.json (the page's file); OUT/proof-failed when the planted case did not fire. Logs counts only.
import fs from "node:fs";
import path from "node:path";
import * as EX from "./exercues_lib.mjs";
import { BOXES as AIR_BOXES } from "./airdark_lib.mjs";
import { BOXES as SEA_BOXES } from "./darkships_lib.mjs";

const [OUT] = process.argv.slice(2);
if (!OUT) { console.error("usage: node tools/refresh_exercues.mjs OUT_DIR"); process.exit(2); }
const readJson = (p) => { try { return p ? JSON.parse(fs.readFileSync(p, "utf8")) : null; } catch { return null; } };
const now = Number(process.env.EX_NOW) || Date.now();
const geo = readJson(process.env.EX_GEO), air = readJson(process.env.EX_AIR), sea = readJson(process.env.EX_SEA);
const inputs = { warnings: geo ? { ok: true, built: geo.built || null } : { ok: false }, air: air ? { ok: true, built: air.built || null } : { ok: false }, sea: sea ? { ok: true, built: sea.built || null } : { ok: false } };

let prf;
try { prf = EX.proof(); } catch (e) { prf = { schema: EX.PROOF, v: EX.RULES, ok: false, error: String(e.message || e).slice(0, 120), cases: [] }; }
const list = EX.warnings(geo);
const cueList = EX.cues(list, now, AIR_BOXES, SEA_BOXES);
const evCues = EX.eventCues(list, EX.eventsFrom(air, sea));
const out = EX.publish(cueList, evCues, now, prf, inputs);

fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, "exercues.json"), JSON.stringify(out) + "\n");
if (!prf.ok) fs.writeFileSync(path.join(OUT, "proof-failed"), JSON.stringify(prf.cases || prf.error) + "\n");
console.log("exercise cues (" + EX.RULES + "): inputs " + Object.entries(inputs).map(([k, v]) => k + " " + (v.ok ? "ok" : "missing")).join(", ") + "; " + list.length + " military warnings, " +
  out.counts.cues + " cues (" + out.counts.active_now + " active now, " + out.counts.not_watched + " outside watched areas), " + out.counts.events + " flagged events near one; planted case " + (prf.ok ? "fired" : "DID NOT FIRE"));
