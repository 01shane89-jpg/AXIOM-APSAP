// The nightly source-count check's side in the repo (docs/SOURCE_COUNT_CHECK.md). Reads published data files and writes only to DIR.
//   node tools/event_sample.mjs draw DIR      draws tonight's events: DIR/events.md to read, DIR/answers.json to fill in. DIR/key.json says which
//                                             one is planted: the reader must not open it
//   node tools/event_sample.mjs send DIR      checks the answers, takes the planted event out and saves the night (once a day)
//   node tools/event_sample.mjs send DIR --dry   the same, without saving
// The site's run token is added by the session's network proxy, as for tools/qa_run.mjs; run "send" with NODE_USE_ENV_PROXY=1.
import fs from "node:fs";
import path from "node:path";
import { randomInt } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readStore } from "./evsum_store.mjs";
import { population, drawSample, makeNight, VERDICTS } from "./event_check.mjs";

const SITE = process.env.OSAP_SITE || "https://osap.axiom-intelligence-systems.com", TOKEN = String(process.env.QA_RUN_TOKEN || "").trim();
const [cmd, dir, flag] = process.argv.slice(2), LIVE = process.env.EVENT_LIVE || "data/live";
const readJs = (f) => { const t = fs.readFileSync(f, "utf8"); return JSON.parse(t.slice(t.search(/=\s*[{[]/) + 1).trim().replace(/;$/, "")); };
const save = (f, x) => fs.writeFileSync(path.join(dir, f), typeof x === "string" ? x : JSON.stringify(x, null, 1) + "\n");
const load = (f) => JSON.parse(fs.readFileSync(path.join(dir, f), "utf8"));

if (cmd === "draw" && dir) {
  if (fs.existsSync(path.join(dir, "key.json"))) { console.error("A sample is already in " + dir + ". A night is drawn once."); process.exit(1); }
  const evsum = readStore(LIVE + "/evsum.js"), stories = [], headlines = new Map();
  for (const f of fs.readdirSync(LIVE + "/stories").filter((f) => /^[a-z]{2,3}\.js$/.test(f) && f !== "ww.js")) stories.push(readJs(LIVE + "/stories/" + f));
  // the last days' headlines as each outlet wrote them: a pool row is an array whose link starts with http
  for (const f of fs.readdirSync(LIVE + "/news-index").filter((f) => /^\d{4}-\d\d-\d\d\.js$/.test(f)).sort().slice(-5))
    for (const r of readJs(LIVE + "/news-index/" + f)) if (Array.isArray(r) && r[5] && r[2]) headlines.set(r[5], r[2]);
  const pop = population({ evsum, stories, headlines }), { items, planted } = drawSample(pop, randomInt);
  let commit = ""; try { commit = execFileSync("git", ["rev-parse", "HEAD"]).toString().trim(); } catch { /* not a clone */ }
  fs.mkdirSync(dir, { recursive: true });
  save("key.json", { planted }); save("events.json", { commit, asof: evsum.asof, items });
  save("events.md", items.map((e) => "## Event " + e.no + "\n\n" + e.claims + " sources" + (e.reports.length < e.claims ? " (" + e.reports.length + " reports listed)" : "") + "\n\n" +
    e.reports.map((r) => "- " + r.ts + " | " + r.source + " | " + r.title + "\n  " + r.url).join("\n")).join("\n\n") + "\n");
  save("answers.json", items.map((e) => ({ no: e.no, verdict: "", strays: 0, opened: 0, why: "" })));
  console.log("drawn from " + pop.page.length + " page events and " + pop.story.length + " stories, data of " + evsum.asof + ". Read " + dir + "/events.md, fill in " + dir + "/answers.json (" + VERDICTS.join(", ") + ").");
} else if (cmd === "send" && dir) {
  const { commit, asof, items } = load("events.json"), { planted } = load("key.json"), ans = new Map(load("answers.json").map((a) => [a.no, a]));
  const empty = items.filter((e) => !VERDICTS.includes((ans.get(e.no) || {}).verdict)).map((e) => e.no);
  if (empty.length) { console.error("No answer yet for event " + empty.join(", ") + "."); process.exit(1); }
  const body = { day: new Date().toISOString().slice(0, 10), commit, asof, control: ans.get(planted).verdict,
    items: items.filter((e) => e.no !== planted).map((e) => { const a = ans.get(e.no); return { kind: e.kind, id: e.id, cc: e.cc, title: e.reports[0].title, url: e.reports[0].url, claims: e.claims, verdict: a.verdict, strays: a.strays, why: a.why, opened: a.opened }; }) };
  const night = makeNight(body, Date.now());
  console.log("same " + night.same + ", mixed " + night.mixed + ", could not tell " + night.cant_tell + ". Planted event " + planted + ": " + (night.control === "mixed" ? "caught" : "MISSED, so this night is not counted") + ".");
  if (flag === "--dry") process.exit(0);
  const r = await fetch(SITE + "/api/osap-source-count", { method: "POST", headers: { "content-type": "application/json", ...(TOKEN ? { authorization: "Bearer " + TOKEN } : {}) }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { console.error("NOT SAVED: " + r.status + " " + (j.error || "")); process.exit(1); }
  console.log("saved for " + j.day + ". The page shows: " + j.show + ".");
} else { console.error("usage: draw DIR | send DIR [--dry]"); process.exit(2); }
