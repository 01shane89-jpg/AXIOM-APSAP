// Which steps each refresh lane runs (.github/workflows/refresh-flood.yml, started by refresh-keeper.yml). The news lane must commit as
// soon as the stories are built: Deep South and social run in the "people" lane (28 Dec 2026, the US strike on Havana: they held each
// news commit back 3 to 15 minutes). No step may fall out of every lane. Run from the repo root: node tests/refresh_lanes.test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";

const wf = fs.readFileSync(".github/workflows/refresh-flood.yml", "utf8"), keeper = fs.readFileSync(".github/workflows/refresh-keeper.yml", "utf8");
const job = wf.slice(wf.indexOf("\n  refresh:"), wf.indexOf("\n  evsum:"));
const steps = job.split(/\n(?= {6}- )/).slice(1).map((s) => ({ name: (s.match(/- name: (.*)/) || [])[1] || "", if: (s.match(/\n {8}if: \$\{\{ (.*) \}\}/) || [])[1] || "true" }));
// a GitHub expression as JavaScript, on main, every earlier step fine
const run = (cond, inputs) => !!new Function("inputs", "github", "vars", "steps", "always", "cancelled", "startsWith", "hashFiles", "return (" + cond.replace(/steps\.([\w-]+)\.outputs\.[\w-]+/g, "'x'").replace(/steps\.[\w-]+\.outcome/g, "'success'") + ")")(
  { only: "", lane: "", ...inputs }, { ref: "refs/heads/main" }, {}, {}, () => true, () => false, (a, b) => String(a).startsWith(b), () => "x");
const names = (inputs) => steps.filter((s) => s.name && run(s.if, inputs)).map((s) => s.name);

const news = names({ lane: "news" }), fast = names({ lane: "fast" }), people = names({ lane: "people", only: "people" }), all = names({});
const DS = "Pull Deep South insurgency reporting and translate Thai headlines", SOC = "Pull official and established social media accounts";
const COMMIT = "Commit if a snapshot changed", STORIES = "Build reporting spikes, home vs abroad, layer feed, story coverage and World pictures";
assert.ok(news.includes(STORIES) && news.includes(COMMIT), "the news lane builds the stories and commits");
assert.ok(!news.includes(DS) && !news.includes(SOC) && !fast.includes(DS) && !fast.includes(SOC), "nothing about Deep South or social holds it back");
assert.deepEqual(news.slice(news.indexOf(STORIES), news.indexOf(COMMIT)).filter((n) => /^Pull /.test(n)), [], "no pull stands between the stories and the commit");
for (const n of [DS, SOC, COMMIT, "Write the data health file", "Answer and close analyst-decision issues", "Restore the translation model", "Install the translation runtime", "Install the Claude check client (only with the ANTHROPIC_API_KEY secret)"]) assert.ok(people.includes(n), "the people lane runs: " + n);
assert.ok(!people.some((n) => /local news|news search index|ThaiWater|claim ledgers|Park /.test(n)), "and nothing of the other lanes");
assert.deepEqual(all.filter((n) => ![...news, ...fast, ...people].includes(n)), [], "every step a full run has belongs to a lane");
assert.match(keeper, /for lane in fast news people; do/, "the keeper starts all three");
assert.match(keeper, /\[ \$lane = people \] && echo '-f only=people'/, "the people lane with its steps named");
assert.match(wf, /MT_CACHE_LANE: \$\{\{ inputs\.lane != 'people' && inputs\.lane \|\| '' \}\}/, "the people lane adds no translation file (tools/translate.mjs reads three)");
console.log("refresh lanes: all checks passed");
