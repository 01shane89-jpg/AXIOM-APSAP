// Who reported it, who repeated it (tools/lineage_lib.mjs, rules lineage-v1; assets/osap-lineage.js): a mark needs another outlet's name
// where a source stands or the same wording, an outlet that is only the subject gets none, and no report is ever called original.
// Run from the repo root: node tests/lineage.test.mjs
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { lineage, listed, sourceIn, LINRULES } from "../tools/lineage_lib.mjs";
const Q = createRequire(import.meta.url)("../assets/osap-lineage.js");
let n = 0, fails = 0; const ok = (c, m) => { n++; if (!c) fails++; console.log((c ? "PASS " : "FAIL ") + m); };
const is = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), m + (JSON.stringify(a) === JSON.stringify(b) ? "" : " got " + JSON.stringify(a)));

/* a name where a source stands */
for (const [t, w] of [["Ship hit off Yemen, Reuters reports", "Reuters"], ["Reuters: ship hit off Yemen", "Reuters"], ["Ship hit off Yemen - Reuters", "Reuters"], ["Ship hit off Yemen (AFP)", "AFP"], ["Port closed, citing Xinhua", "Xinhua"], ["Minister told AFP the port is closed", "AFP"], ["According to CNN, the port is closed", "CNN"], ["El puerto cierra, según Reuters", "Reuters"]])
  ok(sourceIn(t, "Daily Example") === w, "a source: " + t);
/* a name that is the subject, and an outlet's own name */
for (const t of ["Pakistan bans Al Jazeera", "Indonesia denies Reuters report", "Company comments on New York Times claims", "CNN reporter detained at border", "Reuters journalist killed in strike", "Ship hit off Yemen"])
  is(sourceIn(t, "Daily Example"), "", "not a source: " + t);
is(sourceIn("Ship hit off Yemen - Reuters", "Reuters"), "", "an outlet's own name in its own headline is not another source");
ok(listed("BBC News") === "BBC" && listed("CNN Portugal") === "" && listed("Reuters (World)") === "Reuters" && listed("Daily Example") === "", "a licensee is another newsroom, a desk of the outlet is not");

const T0 = Date.parse("2026-12-28T00:00Z"), COPY = "Two killed as cargo ship sinks near Example Strait during storm, harbor master tells families";
const r = (outlet, h, title, o = {}) => ({ outlet, link: "https://" + outlet.toLowerCase().replace(/\W+/g, "") + ".example/" + h, title, ms: T0 + h * 36e5, mt: false, approx: false, ...o });
const base = [r("Harbor Times", 0, COPY), r("Reuters", 1, "Cargo vessel lost in strait, rescue under way"), r("Coast Daily", 2, "Reuters: cargo vessel lost in strait"), r("Bay Post", 3, COPY), r("Inland News", 4, "Crew missing after vessel goes down, sources say"), r("Hill Record", 5, "What we know about the strait sinking")];
let L = lineage(base);
is([L.rules, L.o, L.k], [LINRULES, 6, [1, 1]], "the counts: six outlets, one gives a source, one shares wording");
is(L.a, [[2, "n", "Reuters", 1, "", ""], [3, "c", "Harbor Times", 0, "", ""], [4, "u", "", -1, "", ""]], "each mark points at the other report; a report with no sign has no mark");
is(lineage([]), { rules: LINRULES, o: 0, k: [0, 0], a: [] }, "no reports, no marks");
/* an agency's own report is where the wording leads, whenever it was read */
L = lineage([r("Harbor Times", 0, COPY), r("Bay Post", 1, COPY), r("Reuters", 2, COPY)]);
is(L.a.map((a) => [a[0], a[1], a[2], a[3], a[5]]), [[0, "c", "Reuters", 2, "qg"], [1, "c", "Reuters", 2, "qg"]], "the agency is named, not marked, and the order is said to be unknown");
/* the order is only claimed when it is known */
is(lineage([r("Harbor Times", 0, COPY), r("Bay Post", 0, COPY)]).a[0][5], "q", "same time: order unknown");
is(lineage([r("Harbor Times", 0, COPY, { approx: true }), r("Bay Post", 3, COPY)]).a[0][5], "q", "a date with no real time: order unknown");
is(lineage([r("Harbor Times", 0, COPY), r("Bay Post", 3, COPY, { mt: true })]).a[0][5], "t", "a machine translation is said");
{ const SHORT = "Cuba announces breaking diplomatic relations with the United States"; is(lineage([r("TASS", 0, SHORT, { mt: true }), r("Bay Post", 3, SHORT, { mt: true })]).a, [], "a short headline alike only after translation proves nothing"); }
is(lineage([r("Harbor Times", 0, "Breaking: US attacks Cuba"), r("Bay Post", 3, "BREAKING: US attacks Cuba")]).a, [], "a few words any outlet would use prove nothing");
is(lineage([r("Harbor Times", 0, COPY), r("Bay Post", 3, COPY.replace("Two", "2")), r("Hill Record", 4, COPY.replace("Two", "9"))]).a, [], "a different figure is a different report");
is(lineage([r("Harbor Times", 0, COPY), r("Harbor Times", 3, COPY)]).a, [], "an outlet does not repeat itself");
is(lineage([r("La Presse", 0, COPY), { ...r("lapresse", 3, COPY), link: "https://www.lapresse.example/2" }]).a, [], "one outlet under two names does not repeat itself");
/* rows a story does not keep */
L = lineage(base, (i) => (i === 1 ? undefined : i > 1 ? i - 1 : i));
is(L.a[0], [1, "n", "Reuters", -1, base[1].link, ""], "the other report's link is kept when its row is not");
is(lineage([r("Coast Daily", 2, "Reuters: cargo vessel lost in strait")]).a[0], [0, "n", "Reuters", -1, "", ""], "a source OSAP holds no report from has no link");

/* the page */
const story = (reps, lin = lineage(reps)) => ({ rows: reps.map((x) => [x.outlet, "other", "dom", "us", "2026-12-28T01:00", x.link, x.title, 0, 0]), lin });
const ledger = (reps) => ({ rows: reps.map((x) => [x.outlet, "other", "us", "2026-12-28T01:00", x.link, x.title, 0, ""]), lin: lineage(reps) });
const S = story(base), wrap = (h, c, note, inner) => `<h3>${h}</h3>${inner}<p>${note}</p>`, text = (h) => h.replace(/<[^>]+>/g, "");
let h = Q.section(S, "thread", wrap), t = text(h);
ok(/Of 6 outlets, 1 gives another outlet as its source and 1 runs the same wording as another report\./.test(t), "the story in one sentence");
ok(/Reuters \(a report by that outlet\)Given as the source by Coast Daily/.test(t) && /Harbor Times \(its report\)Same wording in Bay Post/.test(t), "where the repeats lead");
ok(/Outlets whose headline shows no sign of repeating: Harbor Times, Reuters, Hill Record/.test(t) && !/sign of repeating: .*Inland/.test(t), "the unmarked outlets are listed as no sign, without the one crediting unnamed sources");
ok(h.includes(`href="${base[1].link}"`) && h.includes(`href="${base[0].link}"`), "both lead to the other report");
ok(Q.section(ledger(base), "ledger", wrap) === h, "a claim ledger says the same as Go deeper");
ok((t.match(/original/gi) || []).length === 1 && /not the same as original/.test(t) && !/\b(verified|false|true|confirmed|unreliable)\b/i.test(t), "no report is called original, and nothing is rated");
ok(Q.mark(S, "thread", 0) === "" && /Gives Reuters as its source/.test(text(Q.mark(S, "thread", 2))) && /Same wording as Harbor Times, which OSAP holds from earlier/.test(text(Q.mark(S, "thread", 3))) && /does not name/.test(Q.mark(S, "thread", 4)), "each report's own line");
ok(/^No sign in this headline.*open it to see what it cites\. 1 other report in this story points to this outlet's report or shares its wording\.$/.test(Q.one(S, "thread", base[0].link)) && Q.one(S, "thread", "https://nowhere.example/") === "", "Follow the trail: one report, and nothing for a report the story does not list");
is([Q.section({ rows: S.rows }, "thread", wrap), Q.line({ rows: S.rows }), Q.mark({}, "thread", 0), Q.one({ rows: S.rows }, "thread", base[0].link)], ["", "", "", ""], "a story built before these rules shows nothing");
ok(/^No outlet's first headline/.test(Q.line(story([base[0], base[5]]))), "a story with no repeats says so");
{ const X = '<img src=x onerror=alert(1)>', bad = Q.section({ rows: [[X, "", "", "", "", "javascript:alert(1)", X], ["B", "", "", "", "", "https://b.example/", "x"]], lin: { o: 2, k: [1, 0], a: [[1, "n", X, 0, "javascript:alert(2)", ""]] } }, "thread", wrap);
  ok(!/<img|javascript:/.test(bad), "names are text and only web links are kept"); }
/* while counts of sources are held back (assets/osap-srcs.js), no count is shown */
{ globalThis.window = { OSAP_SRCS: { list: () => true } }; const many = [r("Reuters", 0, COPY)]; for (let i = 0; i < 12; i++) many.push(r("Paper " + String.fromCharCode(65 + i), i + 1, COPY));
  const s = text(Q.section(story(many), "thread", wrap)) + Q.one(story(many), "thread", many[0].link); ok(!/\d/.test(s) && /Some outlets run the same wording/.test(s) && /Show the others/.test(s), "outlets are named, not counted, while counts are held back"); delete globalThis.window; }
const html = readFileSync("index.html", "utf8");
ok(html.includes('<script src="assets/osap-lineage.js"></script>') && readFileSync("sw.js", "utf8").includes('"assets/osap-lineage.js"'), "the script is on the page and in the offline list");
console.log(`${n - fails}/${n} passed`); process.exit(fails ? 1 : 0);
