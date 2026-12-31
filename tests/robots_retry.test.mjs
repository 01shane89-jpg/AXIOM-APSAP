// A site's robots.txt is read once a run and answers for every search on that site, so one dropped connection must not switch them all
// off (31 Dec 2026: two runs lost all 288 Bing searches). It is asked again; no answer at all is still "no".
// Run from the repo root: node tests/robots_retry.test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import { robotsText, robotsAllow, ROBOTS_WAITS } from "../tools/news_fetch.mjs";

const site = "https://search.test", reader = (...answers) => { const f = async (u) => { f.asked.push(u); const a = answers[Math.min(f.asked.length, answers.length) - 1]; if (a instanceof Error) throw a; return a; }; f.asked = []; return f; };
const drop = new Error("fetch failed"), RULES = "User-agent: *\nDisallow: /private";

let r = reader(drop, RULES);
assert.equal(await robotsText(site, r, [0, 0]), RULES, "a dropped connection is tried again and the rules are read");
assert.deepEqual(r.asked, [site + "/robots.txt", site + "/robots.txt"]);
r = reader(new Error("HTTP 503"), drop, RULES);
assert.equal(await robotsText(site, r, [0, 0]), RULES, "a server error, then a dropped connection, then the rules");
r = reader(drop);
assert.equal(await robotsText(site, r, [0, 0]), null, "never answered: no permission is assumed");
assert.equal(r.asked.length, 3, "and it stops asking");
r = reader(new Error("HTTP 404"));
assert.equal(await robotsText(site, r, [0, 0]), "", "no robots.txt: no rules");
assert.equal(r.asked.length, 1, "a refusal is an answer, so it is not asked again");
assert.ok(ROBOTS_WAITS.reduce((a, b) => a + b, 0) <= 15000, "the pauses stay short: every search on the site waits for them");

// the same through the check the jobs use, with the network cut on the first ask only
ROBOTS_WAITS.fill(0);
let n = 0; const real = globalThis.fetch;
globalThis.fetch = async () => { if (!n++) throw new TypeError("fetch failed"); return new Response(RULES, { headers: { "content-type": "text/plain" } }); };
assert.equal(await robotsAllow(site + "/news?q=a"), true, "searches run after the second ask");
assert.equal(await robotsAllow(site + "/private/x"), false, "and a path the site closes stays closed");
assert.equal(n, 2, "the answer is kept for the rest of the run");
globalThis.fetch = real;

// no job keeps its own one-try copy
for (const f of fs.readdirSync("tools").filter((x) => /^refresh_.*\.mjs$/.test(x))) assert.ok(!/robots\.txt", "text\/plain"\)\.catch/.test(fs.readFileSync("tools/" + f, "utf8")), f + " reads robots.txt through robotsText");
console.log("robots retry: all passed");
