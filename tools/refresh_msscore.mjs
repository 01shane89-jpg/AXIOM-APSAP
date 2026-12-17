// Multi-sensor agreement: the hourly run (rules msscore-v1 in tools/msscore_lib.mjs; .github/workflows/refresh-msscore.yml).
// Usage: node tools/refresh_msscore.mjs OUT_DIR
//   MS_DIR  a folder holding the opened inputs, any of them may be missing:
//           dark.json, ids-air.json (live-air), darkships.json, ids-sea.json (live-ais), tipcue-state.json (live-tipcue state.json),
//           s1ships.json (live-s1ships), answerkey.json (live-answerkey)
//   MS_NOW  milliseconds, for tests (default now)
// Writes OUT/msscore.json (the page's file); OUT/proof-failed when the planted case did not fire.
// Logs counts only: never ids, names or positions.
import fs from "node:fs";
import path from "node:path";
import * as MS from "./msscore_lib.mjs";

const [OUT] = process.argv.slice(2);
if (!OUT) { console.error("usage: node tools/refresh_msscore.mjs OUT_DIR"); process.exit(2); }
const DIR = process.env.MS_DIR || "";
const readJson = (f) => { try { return DIR ? JSON.parse(fs.readFileSync(path.join(DIR, f), "utf8")) : null; } catch { return null; } };
const nowS = Math.round((Number(process.env.MS_NOW) || Date.now()) / 1000);

const FILES = { air: "dark.json", idsAir: "ids-air.json", sea: "darkships.json", idsSea: "ids-sea.json", tipcue: "tipcue-state.json", s1: "s1ships.json", answerkey: "answerkey.json" };
const inp = {}, inputs = {};
for (const [k, f] of Object.entries(FILES)) { inp[k] = readJson(f); inputs[k] = inp[k] ? { ok: true, built: (inp[k].built || inp[k].at || null) } : { ok: false }; }

let prf;
try { prf = MS.proof(nowS); } catch (e) { prf = { schema: MS.PROOF, v: MS.RULES, ok: false, error: String(e.message || e).slice(0, 120), cases: [] }; }
const list = MS.score(inp, nowS);
const out = MS.publish(list, nowS, prf, inputs);

fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, "msscore.json"), JSON.stringify(out) + "\n");
if (!prf.ok) fs.writeFileSync(path.join(OUT, "proof-failed"), JSON.stringify(prf.cases || prf.error) + "\n");
console.log("multi-sensor agreement (" + MS.RULES + "): inputs " + Object.entries(inputs).map(([k, v]) => k + " " + (v.ok ? "ok" : "missing")).join(", ") +
  "; " + list.length + " events, " + out.counts.agree_1 + " with 1+ agreeing, " + out.counts.agree_2 + " with 2+, " + out.counts.against + " with one against" +
  "; planted case " + (prf.ok ? "fired" : "DID NOT FIRE"));
