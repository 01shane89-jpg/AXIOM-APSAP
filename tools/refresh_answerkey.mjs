// Answer key of known switch-offs: the hourly run (rules answerkey-v1 in tools/answerkey_lib.mjs; .github/workflows/refresh-answerkey.yml).
// Usage: node tools/refresh_answerkey.mjs OUT_DIR [PREV_DIR]
//   AK_KEY  the opened key file (data/locked/answerkey.json, sealed in the repository, opened by the job)
//   AK_AIR  the opened live-air/dark.json        AK_SEA  the opened live-ais/darkships.json   (either may be missing)
// Writes OUT/answerkey.json (the page's file) and OUT/state.json (the tally: one line per event ever seen, kind:id@time, with
// its latest proposed grade and the key entries it matched). OUT/proof-failed when the planted case did not fire.
// Logs counts only: never ids, names or positions.
import fs from "node:fs";
import path from "node:path";
import * as AK from "./answerkey_lib.mjs";

const [OUT, PREV] = process.argv.slice(2);
if (!OUT) { console.error("usage: node tools/refresh_answerkey.mjs OUT_DIR [PREV_DIR]"); process.exit(2); }
const readJson = (p) => { try { return p ? JSON.parse(fs.readFileSync(p, "utf8")) : null; } catch { return null; } };
const nowS = Math.round((Number(process.env.AK_NOW) || Date.now()) / 1000);

let key, keyNote = "ok";
try { key = AK.checkKey(readJson(process.env.AK_KEY)); } catch (e) { key = { schema: AK.SCHEMA, updated: "", entries: [] }; keyNote = "key not read: " + String(e.message || e).slice(0, 80); }
const air = readJson(process.env.AK_AIR), sea = readJson(process.env.AK_SEA);
const prevState = (PREV && readJson(path.join(PREV, "state.json"))) || {};
const prevOut = PREV && readJson(path.join(PREV, "answerkey.json"));

const events = AK.eventsFrom(air, sea);
const run = AK.tally(prevState, events, AK.index(key.entries), nowS);
const prf = AK.proof();
const inputs = { key: keyNote, entries: key.entries.length, air: air ? "ok" : "missing", sea: sea ? "ok" : "missing",
  air_built: (air && air.built) || null, sea_built: (sea && sea.built) || null, events: events.length };
const out = AK.publish(key, run, prevOut && prevOut.schema === AK.OUT_SCHEMA ? prevOut.matches : [], nowS, prf, inputs);

fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, "answerkey.json"), JSON.stringify(out) + "\n");
fs.writeFileSync(path.join(OUT, "state.json"), JSON.stringify(run.state) + "\n");
if (!prf.ok) fs.writeFileSync(path.join(OUT, "proof-failed"), JSON.stringify(prf) + "\n");
console.log("answer key (" + AK.RULES + "): " + key.entries.length + " entries (" + keyNote + "), " + events.length + " events this run (" + run.added + " new), " +
  run.onKey + " on the key, " + out.seen + " in the tally; order air " + out.calibration.order.air + ", sea " + out.calibration.order.sea +
  "; planted case " + (prf.ok ? "fired" : "DID NOT FIRE"));
