// Follow the trail (assets/osap-followtrail.js): what the section says about one report. A file that could not be read, a plan that
// lacks the trail and a report nobody else carried are three different answers. Run from the repo root: node tests/followtrail.test.mjs
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
const F = createRequire(import.meta.url)("../assets/osap-followtrail.js");
let n = 0, fails = 0; const ok = (c, m) => { n++; if (!c) fails++; console.log((c ? "PASS " : "FAIL ") + m); };
const now = Date.parse("2026-12-23T10:00Z"), base = { cc: "cn", u: "https://a.example.com/1", d: "2026-12-23T01:00", held: true, now };
const s = (o) => F.state({ ...base, ...o });
ok(s({}) === "none", "a report in no story: no trail yet");
ok(s({ thread: {} }) === "story" && s({ ledger: {}, locked: true, held: false }) === "story", "a story or a ledger holds it: the trail, on every plan");
ok(s({ held: false }) === "unread", "a story file that could not be read is not called no trail");
ok(s({ locked: true }) === "none" && s({ locked: true, held: false }) === "unread" && s({ locked: true, d: "2026-12-10" }) === "plan", "Free has the trail, so a recent report gets the same answer as on Full; past 72 hours it says claim ledgers are Full");
ok(s({ u: "" }) === "nolink" && s({ own: 1 }) === "own" && s({ cc: "ww" }) === "nocc" && s({ cc: "" }) === "nocc", "no link, a source's own record, and no country each say so");
ok(s({ d: "2026-12-10" }) === "old" && s({ d: "2026-12-20" }) === "none" && s({ d: "last week" }) === "none", "an older report says what the 72 hours cover");
ok(["nolink", "own", "nocc", "unread", "old", "none", "plan"].every((k) => F.SAY[k]) && /does not mean nobody did/.test(F.SAY.unread) && /Full plan/.test(F.SAY.plan), "every answer has its words");
ok(!/\b(false|true|verified|confirms|proves|first report)\b/i.test(Object.values(F.SAY).join(" ")), "no answer rules on the claim or calls a report the first");
ok(F.ledgerOf([{ id: "a", rows: [[0, 0, 0, 0, "x"]] }, { id: "b", rows: [[0, 0, 0, 0, base.u]] }], base.u).id === "b" && F.ledgerOf([{ id: "a", rows: [[0, 0, 0, 0, ""]] }], "") === null && F.ledgerOf(null, "x") === null, "a ledger is found by the report's own link, never by an empty one");
ok(F.keyOf({ u: base.u, t: "T" }) === "rp:" + base.u && F.keyOf({ u: "javascript:x", t: "T  t" }) === "rp:T t" && F.keyOf({ k: "th:1", u: base.u }) === "th:1", "where a report's readings are kept");
const sw = readFileSync("sw.js", "utf8"), html = readFileSync("index.html", "utf8");
ok(sw.includes('"assets/osap-followtrail.js"') && html.includes('<script src="assets/osap-followtrail.js"></script>'), "the script is on the page and in the offline list");
/* every view that lists a report with only a link to its outlet carries the button */
const views = ["today", "coverage", "news", "daily", "conflicts", "areasum", "socialstats", "entities", "evsum", "ask", "spikes", "homeabroad", "since", "tlreport", "areareport", "rb"];
const miss = views.filter((v) => !/OSAP_FOLLOW\.btn\(/.test(readFileSync(`assets/osap-${v}.js`, "utf8")));
ok(!miss.length, "every view that lists reports carries Follow the trail " + JSON.stringify(miss));
console.log(`${n - fails}/${n} passed`); process.exit(fails ? 1 : 0);
