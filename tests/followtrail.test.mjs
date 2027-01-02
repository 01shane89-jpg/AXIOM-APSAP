// Follow the trail (assets/osap-followtrail.js): what the section says about one report. A file that could not be read, a plan that
// lacks the trail and a report nobody else carried are three different answers. Run from the repo root: node tests/followtrail.test.mjs
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
const F = createRequire(import.meta.url)("../assets/osap-followtrail.js");
const { ccsInText, NOT_COUNTRY } = await import("../tools/geo_cc.mjs");
let n = 0, fails = 0; const ok = (c, m) => { n++; if (!c) fails++; console.log((c ? "PASS " : "FAIL ") + m); };
const base = { cc: "cn", u: "https://a.example.com/1", read: true };
const s = (o) => F.state({ ...base, ...o });
ok(s({}) === "out" && s({ place: { one: 1 } }) === "one" && s({ place: { g: {} } }) === "small" && s({ place: { b: [9, "T"] } }) === "story", "what the trails files say of a report: a followed story, a smaller one, one outlet only, or not compared");
ok(s({ thread: {} }) === "story" && s({ ledger: {}, read: false }) === "story", "a story or a ledger holds it: the trail, on every plan");
ok(s({ read: false }) === "unread", "a file that could not be read is never called one outlet only");
ok(s({ u: "" }) === "nolink" && s({ own: 1 }) === "own" && s({ cc: "ww" }) === "nocc" && s({ cc: "" }) === "nocc", "no link, a source's own record, and no country each say so");
ok(["nolink", "own", "nocc", "unread", "out"].every((k) => F.SAY[k]) && /does not mean nobody did/.test(F.SAY.unread) && /Others may have it/.test(F.SAY.out), "every answer has its words");
const words = [...Object.values(F.SAY), F.alone({ n: 2503 }, "Cuba"), F.alone({ past: true }, "Cuba"), ...["one", "own", "out"].flatMap((k) => F.steps({ s: "CBS News" }, k, { cite: "" }, "1 Jan"))].join(" ");
ok(!/\b(false|true|verified|confirms|proves|first report|original)\b/i.test(words) && !/no trail/i.test(words), "no answer rules on the claim, calls a report the first or the original, or says there is no trail");
ok(/2,503 headlines it holds about Cuba from the last 72 hours/.test(F.alone({ n: 2503 }, "Cuba")) && /from the days around it/.test(F.alone({ n: 9, past: true }, "Cuba")) && /may still have it/.test(F.alone({ n: 1 }, "x")), "one outlet only: what it was compared with, and that it is not proof nobody else has it");
ok(F.steps({ s: "CBS News" }, "one", { cite: "Reuters" }, "1 Jan").join("|") === "CBS News, 1 Jan: the only report of this OSAP holds|Its headline gives Reuters as its source" && /does not name/.test(F.steps({ s: "X" }, "one", { cite: "" }, "")[1]) && /no other outlet/.test(F.steps({}, "one", {}, "")[1]) && F.steps({ s: "X" }, "out", {}, "1 Jan").length === 1, "the report's own trail: who, when, and what its headline gives as its source, nothing added");
ok(F.ledgerOf([{ id: "a", rows: [[0, 0, 0, 0, "x"]] }, { id: "b", rows: [[0, 0, 0, 0, base.u]] }], base.u).id === "b" && F.ledgerOf([{ id: "a", rows: [[0, 0, 0, 0, ""]] }], "") === null && F.ledgerOf(null, "x") === null, "a ledger is found by the report's own link, never by an empty one");
ok(F.keyOf({ u: base.u, t: "T" }) === "rp:" + base.u && F.keyOf({ u: "javascript:x", t: "T  t" }) === "rp:T t" && F.keyOf({ k: "th:1", u: base.u }) === "th:1", "where a report's readings are kept");
/* a story filed under another country (owner 2027-01-01: the top United States story, on the strike on Cuba, said "No trail yet") */
const CCS = [{ id: "us", name: "United States" }, { id: "cu", name: "Cuba" }, { id: "ss", name: "South Sudan" }, { id: "sd", name: "Sudan" }, { id: "ww", name: "World" }, { id: "ne", name: "Niger" }, { id: "ng", name: "Nigeria" }];
ok(F.named("World leaders condemn Trump's strike on Cuba", CCS, "us").join() === "cu" && F.named("US and Cuba talk", CCS, "cu").join() === "us", "the countries a headline names say where to look, never the page's own or World");
ok(F.named("South Sudan and Nigeria sign", CCS, "us").sort().join() === "ng,ss" && !F.named("cuba in lower case, BUS routes", CCS, "ww").length && !F.named("", CCS, "us").length && !F.named("x", null, "us").length, "whole names only: South Sudan is not Sudan, Nigeria not Niger");
{ /* people, shoes and a US state are not the country they share a name with, on the page and in the news job alike */
  const L = [{ id: "jo", name: "Jordan" }, { id: "ge", name: "Georgia" }, { id: "td", name: "Chad" }, { id: "us", name: "United States" }], both = (t) => [F.named(t, L, "").join(), ccsInText(t).join()].join("/");
  const not = ["Ohio Rep. Jim Jordan prepares to lead a Republican minority", "Le d\u00e9placement de Jordan Bardella aux Antilles", "Air Jordan 4 restock", "Georgia Republican lawmaker's lawsuit over election loss", "Governor warns deadly South Georgia floods could worsen", "Chad Smith on drums"];
  const yes = { "Jordan executes four": "jo", "Strikes near the border of Jordan": "jo", "Georgia Supreme Court rejects appeal": "ge", "Protests in Georgia, police arrest 12": "ge", "56 Chad soldiers killed": "td", "Jim Jordan visits Jordan": "jo" };
  ok(JSON.stringify(F.NOT_COUNTRY) === JSON.stringify(NOT_COUNTRY) && not.every((t) => both(t) === "/") && Object.keys(yes).every((t) => both(t) === yes[t] + "/" + yes[t]), "a person, a shoe or a US state is not the country of the same name " + JSON.stringify([...not, ...Object.keys(yes)].map(both)));
}
const ROW = { "https://www.cbs.example/a": ["CBS News", "2026-12-30T14:09"], "https://g.example/b": ["Global News", "2026-12-30T10:00"], "https://cbs2.example/c": ["CBS News", "2026-12-30T11:00"] }, oth = F.others("https://www.cbs.example/a", ["https://www.cbs.example/a", "https://cbs2.example/c", "https://www.n.example/d", "https://g.example/b", "https://g.example/e", "javascript:x"], (u) => ROW[u] || null);
ok(oth.map((o) => o.s).join() === "Global News,n.example", "the card's other outlets, each once, the timed one first, the report's own outlet left out " + JSON.stringify(oth));
ok(s({ others: oth }) === "card" && s({ others: oth, cc: "ww" }) === "card" && s({ others: [] }) === "out" && s({ others: oth, thread: {} }) === "story", "a card that names other outlets never says there is no trail");
const sw = readFileSync("sw.js", "utf8"), html = readFileSync("index.html", "utf8");
ok(sw.includes('"assets/osap-followtrail.js"') && html.includes('<script src="assets/osap-followtrail.js"></script>'), "the script is on the page and in the offline list");
/* every view that lists a report with only a link to its outlet carries the button */
const views = ["today", "coverage", "news", "daily", "conflicts", "areasum", "socialstats", "entities", "evsum", "ask", "spikes", "homeabroad", "since", "tlreport", "areareport", "rb"];
const miss = views.filter((v) => !/OSAP_FOLLOW\.btn\(/.test(readFileSync(`assets/osap-${v}.js`, "utf8")));
ok(!miss.length, "every view that lists reports carries Follow the trail " + JSON.stringify(miss));
console.log(`${n - fails}/${n} passed`); process.exit(fails ? 1 : 0);
