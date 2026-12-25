// How first numbers move (tools/figmove_lib.mjs has the rules, figmove-v1): OSAP's own record of how each story's first figure
// compared with the latest one, kept for KEEP_DAYS, and the base rates a ledger shows beside its figures.
// Run after tools/news_stories.mjs (it reads the threads that step just wrote), by .github/workflows/refresh-flood.yml or by hand
// with Node 20+ from the repo root. No network, no AI.
// Reads: data/live/threads/<cc>.js. Writes: data/live/figmove.js (window.OSAP_FIGMOVE { schema, rules, asof, method, days, min,
// k: { kind: [stories, higher, lower, same, at least double] }, s: { kind: sentence } }) and data/live/figmove-state.json, this
// job's own memory (the stories: country, short link hashes, last seen, figures; no headline or link). Delete the state and the
// record starts again from the threads in the window. Logs carry counts only.
//   FIGMOVE_THREADS (data/live/threads), FIGMOVE_OUT (data/live/figmove.js), FIGMOVE_END (now)
import fs from "node:fs";
import { FSCHEMA, RULES, DAYS, MIN_STORIES, fold, rates, sentence, span } from "./figmove_lib.mjs";
import { readPaid, unreadable } from "./tier_read.mjs";

const TH = process.env.FIGMOVE_THREADS || "data/live/threads", OUT = process.env.FIGMOVE_OUT || "data/live/figmove.js";
const STATE = OUT.replace(/\.js$/, "") + "-state.json";
const END = process.env.FIGMOVE_END ? Date.parse(process.env.FIGMOVE_END) : Date.now();
const stamp = new Date(END).toISOString().slice(0, 16).replace("T", " ") + "Z";
const HEAD = /^(?:window\.\w+=window\.\w+\|\|\{\};)?window\.\w+(?:\["[^"]+"\])?=/;
const readJs = (f) => { const t = readPaid(f); return JSON.parse(t.slice(t.match(HEAD)[0].length).trim().replace(/;$/, "")); };
export const LABEL = { killed: "death toll", injured: "count of injured", missing: "count of missing", displaced: "count of displaced or evacuated", arrested: "count of arrests" };
const METHOD = "How first numbers move is OSAP's own record, not a forecast. For every story OSAP grouped from three or more outlets, it notes the first figure of each kind (deaths, injured, missing, displaced, arrests) that two or more reports gave and the latest one it holds, read from headlines by fixed rules, then counts how often the latest was higher, lower or the same. " +
  "A rising figure can be new information, a correction or another event wrongly joined, and OSAP reads only the outlets it follows. It rates no outlet or government and does not say any figure is wrong. Machine word matching, no AI.";

// sealed story files this step cannot open would read as no stories
const shut = unreadable(TH);
if (shut.length) { console.error(`figmove: ${shut.length} story files are sealed and this step cannot open them (is OSAP_TIER_KEY set?); nothing changed`); process.exit(1); }

let state = { since: stamp, stories: [] };
try { const s = JSON.parse(fs.readFileSync(STATE, "utf8")); if (s && Array.isArray(s.stories)) state = { since: s.since || stamp, stories: s.stories }; } catch (e) {}
const threads = [];
for (const f of fs.existsSync(TH) ? fs.readdirSync(TH).filter((f) => /^[a-z]{2,3}\.js$/.test(f)).sort() : []) {
  let file; try { file = readJs(TH + "/" + f); } catch (e) { console.error("figmove: unreadable threads", f); continue; }
  for (const t of file.threads || []) threads.push({ cc: f.slice(0, -3), t });
}
const { stories, nNew } = fold(state, threads, END);
// the record's start: the earliest figure the first run found (its threads reach back about 72 hours), kept from then on
if (state.since === stamp) for (const x of stories) for (const v of Object.values(x.f)) { const d = v[1].replace("T", " ") + "Z"; if (d < state.since) state.since = d; }
const k = rates({ stories }, END, DAYS), s = {}, when = span(state.since, END, DAYS);
for (const [kind, r] of Object.entries(k)) { const x = sentence(r, LABEL[kind] || kind, when); if (x) s[kind] = x; }
fs.writeFileSync(OUT, "window.OSAP_FIGMOVE=" + JSON.stringify({ schema: FSCHEMA, rules: RULES, asof: stamp, since: state.since, method: METHOD, days: DAYS, min: MIN_STORIES, k, s }) + ";\n");
fs.writeFileSync(STATE, JSON.stringify({ schema: "osap-figmove-state/1", rules: RULES, asof: stamp, since: state.since, stories }) + "\n");
console.log(`figmove: ${stories.length} stories kept (${nNew} new) from ${threads.length} threads; ` + Object.entries(k).map(([a, r]) => a + " " + r.join("/")).join(", "));
