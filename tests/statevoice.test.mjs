// State media of one government never confirm each other (assets/osap-statevoice.js, tools/voices_lib.mjs, tools/world_lib.mjs,
// tools/daily_lib.mjs, flash alerts). Planted cases, no network. Run from the repo root: node tests/statevoice.test.mjs
// The same rule on the real page: tests/flash_proof_smoke.mjs.
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { voices, stateOf } from "../tools/voices_lib.mjs";
import { sources, worldStories } from "../tools/world_lib.mjs";
import { isFlash, upgradeOf } from "../tools/flash_lib.mjs";
import { table, govOf, count } from "../tools/state_voice.mjs";
import { outletBook } from "../tools/stories_lib.mjs";

const S = createRequire(import.meta.url)("../assets/osap-statevoice.js");
let fails = 0, n = 0;
const ok = (c, m) => { n++; if (!c) { fails++; console.log("FAIL", m); } };

// the count
ok(S.count(["Xinhua", "CGTN", "China Daily", "Global Times"]) === 1, "four outlets of one state are one source");
ok(S.count(["Xinhua", "Ministry of National Defense of China (spokesperson)", "PLA Eastern Theater Command (China Military Online)", "Taiwan Affairs Office (statements)"]) === 1, "a ministry, the army and state media of one state are one source");
ok(S.count(["Xinhua", "Reuters"]) === 2 && S.count(["Xinhua", "TASS"]) === 2, "an independent outlet, or another state's, is a second source");
ok(S.count(["Reuters", "Associated Press", "AFP"]) === 3 && S.count([]) === 0 && S.count(null) === 0, "independent outlets are untouched");
ok(S.govOf("Xinhua (via Bing News)") === "cn" && S.govOf("CGTN on MSN") === "cn" && S.govOf("RTHK") === "cn" && S.govOf("Taipei Times") === "", "names as the feeds write them");
ok(!S.govOf("Office of the Governor of Iowa") && !S.govOf("Fontana Police Department"), "separate governments in one country are not one source");

// flash alerts: ns is this count
const now = Date.parse("2026-12-28T00:00Z"), hit = (names) => ({ sev: 3, wx: 0, off: 0, layer: "news", t: "Bomb blast kills four at market", rt: "Bomb blast kills four at market", ts: "2026-12-27T23:50", t0: now - 6e5, ns: S.count(names) });
ok(isFlash(hit(["Reuters", "Associated Press"]), now), "control: two independent outlets still raise a flash");
ok(isFlash(hit(["Xinhua", "Reuters"]), now), "state media plus an independent outlet still raise a flash");
ok(!isFlash(hit(["Xinhua", "CGTN"]), now), "two outlets of one state do not raise a flash");
ok(!upgradeOf({ ns: 1, off: 0 }, hit(["Xinhua", "CGTN", "China Daily"])), "nor do they make a sent alert 'corroborated'");
const page = readFileSync("index.html", "utf8");
ok(/ns: v \? \(window\.OSAP_STATEVOICE \? OSAP_STATEVOICE\.count\(v\.srcs\)/.test(page), "the page counts an alert's sources with it");

// separate voices
let t = Date.parse("2026-12-10T00:00Z");
const rep = (outlet, title, link, kind, occ) => ({ outlet, title, link, kind, occ, ms: (t += 36e5) });
const facts = { "news.cn": { own: [["State Council", "Q1"]] }, "cgtn.com": { own: [["China Media Group", "Q2"]] }, "chinadaily.com.cn": { own: [["Publicity Department", "Q3"]] } };
const X = rep("Xinhua", "China conducts patrol near Huangyan Dao", "https://news.cn/1", "state", "cn"), G = rep("CGTN", "Chinese military completes combat readiness drill", "https://cgtn.com/1", "state", "cn"),
  D = rep("China Daily", "PLA says it drove away foreign vessel", "https://chinadaily.com.cn/1", "state", "cn"), P = rep("Philstar", "Manila protests blocking of supply boat", "https://philstar.com/1", "other", "ph"), T = rep("TASS", "Beijing reports naval incident at shoal", "https://tass.com/1", "state", "ru");
let v = voices([X, G, D], facts);
ok(v.o === 3 && v.n === 1 && v.st === 1 && v.ss === 2, "three Chinese state outlets with three owners on paper are one voice (got " + v.n + ")");
ok(v.g.some((g) => g[0] === "state" && g[1] === "cn" && g[3] === 2), "and the fold says why");
v = voices([X, G, P, T], facts); ok(v.n === 3 && v.st === 2, "an independent outlet and another state's agency stay separate");
v = voices([rep("Daily Star", "Ship sank near shoal, Xinhua reports", "https://dailystar.example/1", "other", "lb"), G], facts); ok(v.n === 1 && v.st === 1, "a headline citing Xinhua and CGTN's own report are the same voice");
v = voices([rep("Governor", "Storm closes roads", "https://gov-a.example/1", "state", "us"), rep("Sheriff", "Deputies rescue drivers from flood", "https://sheriff-b.example/1", "state", "us")], null); ok(v.n === 2, "separate governments in one country stay separate");
ok(stateOf("state", "cn") === "cn" && !stateOf("other", "cn") && !stateOf("state", "") && !stateOf("state", "us"), "stateOf");
const L = createRequire(import.meta.url)("../assets/osap-ledger.js").voicesText(voices([X, G, D], facts));
ok(/2 outlets are state media of the same government/.test(L.why) && L.groups.some((g) => /^State media of one government: China: CGTN, China Daily/.test(g)), "the ledger says it in words");

// World's order
const src = (list) => list.map(([o, k, cc], i) => [o, k, "out", cc, "2026-12-27T20:00", "https://" + o.replace(/\W/g, "") + ".example/" + i, "h", 0, 0]);
ok(sources(src([["Xinhua", "state", "cn"], ["CGTN", "state", "cn"], ["Reuters", "other", "gb"]])) === 2, "World counts one state once");
const story = (id, title, list) => ({ id, t: title, u: "https://" + id + ".example/", d: "2026-12-27T20:00", n: list.length, src: src(list) });
const W = worldStories(new Map([["cn", { stories: [story("s1", "Planted: patrol at shoal", [["Xinhua", "state", "cn"], ["CGTN", "state", "cn"], ["China Daily", "state", "cn"], ["Global Times", "state", "cn"], ["Aa", "other", "ph"]])] }],
  ["ph", { stories: [story("s2", "Planted: ferry sinks", [["Bb", "other", "ph"], ["Cc", "other", "ph"], ["Dd", "other", "sg"]])] }]]), { end: now });
ok(W.stories[0].id === "s2" && W.stories.length === 2, "three separate outlets outrank one state's four plus one");

// a newer telling carried only by one state's outlets does not replace an older story (moveOn)
{
  const tell = (id, title, outs, d) => ({ id, t: title, u: "https://" + id + ".example/", d, n: outs.length, src: outs.map(([o, k, cc], i) => [o, k, "out", cc, d, "https://" + id + i + ".example/", title, 0, 0]) });
  const old = tell("old", "Manila says patrol boat rammed near disputed Scarborough shoal", ["A1", "A2", "A3"].map((o) => [o, "other", "ph"]), "2026-12-26T10:00"), title = "Manila patrol boat rammed near disputed Scarborough shoal, Beijing denies";
  const ids = (outs) => worldStories(new Map([["ph", { stories: [old, tell("new", title, outs, "2026-12-27T20:00"), tell("x1", "Typhoon floods Luzon rice farms", [["B1", "other", "ph"], ["B2", "other", "ph"]], "2026-12-27T20:00")] }]]), { end: now }).stories.map((s) => s.id);
  ok(!ids(["C1", "C2", "C3"].map((o) => [o, "other", "ph"])).includes("old"), "control: three separate outlets' newer telling takes the older one's place");
  ok(ids([["Xinhua", "state", "cn"], ["CGTN", "state", "cn"], ["China Daily", "state", "cn"]]).includes("old"), "one state's three outlets do not");
}

// the table is current with the lists it is built from
const now2 = table(), book = outletBook(JSON.parse(readFileSync("tools/news_feeds.json", "utf8")).feeds, JSON.parse(readFileSync("tools/outlet_owners.json", "utf8")), null);
const miss = Object.entries(now2.names).flatMap(([cc, l]) => l.filter((k) => S.govOf(k) !== cc));
ok(!miss.length, "assets/osap-statevoice.js is out of date (run node tools/state_voice.mjs): " + miss.slice(0, 5).join(", "));
for (const x of ["Xinhua", "TASS (Russian)", "24KZ", "Reuters", "Fontana Police Department", "CGTN on MSN"]) ok(govOf(x) === S.govOf(x), "page and jobs agree on " + x);
ok(count(["Xinhua", "CGTN", "Reuters"]) === 2, "the jobs count as the page does");
ok(book.of("PLA Eastern Theater Command (China Military Online)").cc === "cn" && book.of("Taiwan Affairs Office (statements)").cc === "cn", "Beijing's offices for Taiwan are China's, not Taiwan's");
ok(book.of("Ministry of National Defense").cc === "tw", "Taiwan's own ministry stays Taiwan's");

if (fails) { console.log(fails + " of " + n + " failed"); process.exit(1); }
console.log("statevoice: ok (" + n + " checks)");
