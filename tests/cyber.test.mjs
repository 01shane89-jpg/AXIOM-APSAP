// The cyber attack trail (tools/cyber_lib.mjs, rules cyber-v1, and the pure parts of assets/osap-cyber.js). The headlines are real
// ones OSAP held on 29 Dec 2026, answered by hand: who each names as hit, or nobody. A change to the rules must keep them.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import * as L from "../tools/cyber_lib.mjs";
import { planted } from "../tools/cyber_planted.mjs";
import { COUNTRIES } from "../tools/geo_cc.mjs";
import { TIER_SEALED, tierOfPath } from "../tools/tiers.mjs";
const V = createRequire(import.meta.url)("../assets/osap-cyber.js");
let bad = 0; const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) bad++; };
L.setPlaces(L.placeNames(COUNTRIES));

/* 1. who was hit */
const HIT = [["Industrial Automation Giant Phoenix Contact Hit by Cyberattack", "phoenix contact"], ["UK Telecommunications Company Vodafone Says Digital Business Hit by a Cyberattack", "vodafone"],
  ["Canadian Telecom Giant Rogers Discloses Second Data Breach of 2026", "rogers"], ["Hackers breach Microsoft Cloud Partner environments at Dicker Data", "dicker data"], ["Casio says Yotpo breach exposed 1.35 million customer records", "casio"],
  ["1 Million Email Addresses Exposed in Nestle Data Breach", "nestle"], ["Nestlé confirms data breach after two hacking groups claim responsibility", "nestle"], ["Fake Job Interview Led to 1Password Data Breach", "1password"],
  ["US Justice Department Reportedly Hacked via NemesIIS Vulnerability", "justice department"], ["Japanese cybersecurity giant Trend Micro breached through Microsoft vulnerability", "trend micro"], ["Bare metal host Latitude.sh breach led to customer server hacks", "latitude.sh"],
  ["Cyberattack on French bank BRED exposes customer data, disrupts transactions", "bred"], ["Hackers Accessed Data of 26.5 Million Yazio Users", "yazio"], ["UK’s governing Labour Party hit by cyber incident", "labour party"], ["Game marketplace itch.io discloses data breach affecting early users", "itch.io"],
  ["274 Million Emails Potentially Impacted by DoorDash Data Breach", "doordash"], ["Cyberattack on investment giant Principal bars millions from accessing retirement accounts", "principal"], ["US Power Giant NRG Reveals Customer Data Theft", "nrg"], ["KFC Japan warns of data breach affecting up to 17.45 million customers", "kfc japan"],
  ["Barnes & Noble discloses data breach exposing customer info", "barnes and noble"], ["South Korean Battery Maker LG Energy Solution Resumes Production Following Cyberattack", "lg energy solution"], ["Port of Rotterdam Authority discloses data breach after cyberattack", "port of rotterdam authority"]];
const NONE = ["DPDC suspends app-based meter recharge for ‘security testing’, denies cyberattack", "MTN network outage was not a cyber breach – Sam George", "National Cybersecurity Center warns Christmas is peak activity period for hackers", "New York City finance official warns AI could be weaponized in cyberattacks", "Australia grapples with dozens of cyberattacks as PM blames AI", "Greece takes tax portal offline amid investigation into cyberattack", "What to do if your email is hacked", "Akira ransomware disrupted in global takedown of 300 servers, domains", "Hackers exploit critical FortiWeb flaw to create rogue admin accounts",
  "NYC pension fund says vendor incident exposed member data", "Moscow film school suspends instructor after hackers expose sexual harassment allegations", "South Africa port operator declares Force Majeure after cyberattack", "More than 20 brands hit in 10 days as Britain’s Christmas cyber breach wave spreads",
  "Cyberattacks on Ghanaian Banks Spark Fears of 'AI Swarms'", "In Other News: Cyber Command Hack, Celebrity Passports Exposed, Chinese Car Ban", "Suspected cyberattack disrupts major Russian pharmacy chains", "British Leader Says Russia was Behind a Cyberattack on the UK Energy Sector in June"];
for (const [t, k] of HIT) { const v = L.victimsOf(t, []); ok(v.length && v[0].key === k, `hit: ${k} <- ${t.slice(0, 60)}` + (v.length ? "" : " (none)") + (v.length && v[0].key !== k ? " got " + v[0].key : "")); }
for (const t of NONE) { const v = L.victimsOf(t, ["Akira"]); ok(!v.length, "names no single victim: " + t.slice(0, 60) + (v.length ? " got " + v[0].name : "")); }
ok(L.victimsOf("Casio says Yotpo breach exposed 1.35 million customer records", [])[0].supplier.key === "yotpo", "the supplier is read from the headline");

/* 2. traits: a flaw's own name, a flaw in a product, a CVE under its known name, a group that is also a word */
const atk = L.attackersFrom({ plain: ["ShinyHunters"], word: ["Chaos"] }, [{ id: "G1", name: "RTM", names: [], url: "", desc: "" }, { id: "G2", name: "Sandworm Team", names: ["Sandworm Team", "Seashell Blizzard"], url: "u", desc: "d" }]);
const nm = L.flawNames(["NemesIIS (CVE-2026-142748): Critical Remote Code Execution"], L.productWords([])), kn = { products: L.productWords([]), attackers: atk, flaws: new Map([["nemesiis", "NemesIIS"]]), ...nm };
const tr = (t) => L.traitsOf(t, kn).map((x) => x[0] + ":" + x[1]);
ok(tr("Trend Micro Hacked via NemesIIS Vulnerability").includes("flaw:nemesiis") && tr("Patch CVE-2026-142748 now").includes("flaw:nemesiis"), "a flaw's name and its CVE number are one trait");
ok(tr("Hackers exploit critical FortiWeb flaw").includes("flaw:in:fortiweb"), "FortiWeb is the product with the flaw, not the flaw's name");
ok(!tr("CISA Adds Three Known Exploited Vulnerabilities to Catalog").some((x) => x.startsWith("flaw:")), "no flaw is made up from a list's title");
ok(tr("Chaos ransomware sites seized").includes("attacker:chaos") && !tr("Chaos at the airport after cyberattack").some((x) => x.startsWith("attacker")), "a group whose name is a word counts only as a group");
ok(!atk.some((a) => a.name === "RTM"), "a group with no usable name matches nothing (not everything)");

/* 3. sources */
ok(planted(COUNTRIES).length === 0, "every planted attack is found: " + planted(COUNTRIES).join("; "));
ok(L.isSecurity("Drift offline", "attackers compromised tokens; unauthorized access confirmed") && !L.isSecurity("Site down", "This was not a security incident or a cyberattack."), "a status entry that says it was not an attack is dropped");
ok(L.personal("John A. Smith") && L.personal("Jane Doe, DDS") && !L.personal("Vagaro") && !L.personal("Park Dental Partners"), "a sole practitioner's own name is not published as a victim");
ok(L.hibpRows([{ Name: "X", Title: "X", Domain: "x.org", AddedDate: "2026-12-01T00:00:00Z", IsSensitive: true }, { Name: "Y", Title: "Y", Domain: "y.org", AddedDate: "2026-12-01T00:00:00Z", BreachDate: "2026-11-01", PwnCount: 5, IsVerified: true, DataClasses: [] }]).length === 1, "breaches of sensitive sites are left out");
ok(L.secName("Material cybersecurity incident reported to the SEC: INTERNATIONAL BANCSHARES CORP (IBOC)") === "International Bancshares CORP", "SEC item: the company is read, not the word Material");
const CA = '<tr><td class="a"><a href="https://oag.ca.gov/ecrime/databreach/reports/sb24-1">Acme &amp; Co</a></td><td>06/15/2026</td><td>12/21/2026</td></tr><tr><td><a href="https://oag.ca.gov/ecrime/databreach/reports/sb24-2">Jane Doe, DDS</a></td><td>06/15/2026</td><td>12/21/2026</td></tr>';
ok(JSON.stringify(L.caRows(CA).map((r) => [r.victim, r.from, r.date])) === '[["Acme & Co","2026-06-15","2026-12-21"]]', "California's table: name, attack date, filing date");

/* 4. records */
const now = Date.parse("2026-12-20T00:00Z"), D = (t, d, o) => L.docOf({ kind: "press", src: "Outlet " + d, title: t, link: "https://example.org/" + encodeURIComponent(t + d), date: d + "T00:00Z", ...o }, kn, atk.map((a) => a.name));
const docs = [D("Acme Corp discloses data breach", "2026-08-01"), D("Acme discloses second data breach", "2026-12-01"), D("Acme data breach exposes 2 million people", "2026-12-10"), D("Zeta hacked via NemesIIS vulnerability", "2026-12-11"), D("Beta Bank hit by ransomware attack exploiting NemesIIS flaw", "2026-12-12")];
const cases = L.buildCases(docs, COUNTRIES, now), acme = cases.filter((c) => c.key === "acme");
ok(acme.length === 2 && acme.some((c) => c.docs.length === 2 && c.more), "months apart: two records; \"second breach\" marks one that may hold more than one attack");
ok(cases.every((c) => c.tr.every((t) => t[3].length && t[3].every((s) => c.docs.includes(s[0])))), "every trait points at a document of its own record");
ok(!JSON.stringify(D("Acme discloses data breach", "2026-12-01", { text: "SECRET SUMMARY with CVE-2026-142748" })).includes("SUMMARY") && D("Acme discloses data breach", "2026-12-01", { text: "with CVE-2026-142748" }).x.some((x) => x[1] === "nemesiis" && x[3] === "b"), "an outlet's text is read for a flaw and never kept");
ok(L.docOf({ kind: "press", src: "x", title: "Acme hacked", link: "javascript:alert(1)", date: "2026-12-01" }, kn, []) === null, "only https links are kept");
const w = L.corroborate(docs, cases, [["us", "2026-12-11T01:00", "Zeta opens new office", "", "O", "https://example.org/a"], ["us", "2026-12-11T01:00", "Zeta confirms cyberattack", "", "O", "https://example.org/b"]].filter((r) => L.PLAIN_ATTACK.test(r[2])), kn, []);
ok(w.length === 1 && w[0].u.endsWith("/b"), "other outlets' headlines join only when they say the victim was attacked");

/* 5. what is shared, and what is not said */
const O = { docs, cases, asof: "2026-12-20 00:00Z" }, by = V.index(O), zi = cases.findIndex((c) => c.key === "zeta"), R = V.related(O, by, zi);
ok(R.length === 1 && cases[R[0].i].key === "beta bank" && R[0].strong && R[0].shared[0].type === "flaw" && R[0].shared[0].n === 2, "the shared flaw ties the two victims, with how many show it and the document on each side");
const many = Array.from({ length: 40 }, (_, i) => ({ id: "c" + i, key: "co" + i, name: "Co" + i, first: "2026-12-0" + (1 + (i % 9)), last: "2026-12-10", docs: [0], tr: i < 20 ? [["method", "ransomware", "Ransomware", [[0, "h"]]]] : i < 22 ? [["method", "wiper", "Wiper", [[0, "h"]]]] : [] })), M = { docs, cases: many };
ok(V.related(M, V.index(M), 0).length === 0, "ransomware alone, shown by half the attacks, ties nothing"); ok(V.related(M, V.index(M), 20).length === 1 && !V.related(M, V.index(M), 20)[0].strong, "one rare method close in time is listed, marked weak");
const S = { docs, cases: [{ id: "a", key: "casio", name: "Casio", first: "2026-12-01", last: "2026-12-01", docs: [0], tr: [["supplier", "yotpo", "Yotpo", [[0, "h"]]]] }, { id: "b", key: "yotpo", name: "Yotpo", first: "2026-12-02", last: "2026-12-02", docs: [1], tr: [] }] };
ok(V.related(S, V.index(S), 1)[0].link.up === 0 && V.related(S, V.index(S), 0)[0].link.who === "Yotpo", "a supplier and its customer are tied both ways");
ok(V.missing(O, cases[zi]).join() === "company,register,official,research", "what is not held is listed");
const ui = readFileSync("assets/osap-cyber.js", "utf8"), lib = readFileSync("tools/cyber_lib.mjs", "utf8");
ok(/never OSAP's statement of who did it/.test(ui) && /not proof of a link/.test(ui) && !/was behind|is responsible for/i.test(ui), "the page never says who did an attack");
ok(!/ip_address|ipblocklist|onion|exploit-db/i.test(lib + readFileSync("tools/refresh_cyber.mjs", "utf8") + readFileSync("tools/cyber_sources.json", "utf8")), "no addresses, leak sites or exploit code are read");

/* 6. paid, and sealed in the public repository */
ok(tierOfPath("data/live/cyber/attacks.js") === "full" && TIER_SEALED.some((r) => r.test("data/live/cyber/attacks.js")) && /^\/\*osap-sealed/.test(readFileSync("data/live/cyber/attacks.js", "utf8")), "the records are Full and committed sealed");
ok(!/title|https:\/\/(?!example)/.test(readFileSync("data/live/cyber.js", "utf8")), "the plain index holds counts only");
process.exit(bad ? 1 : 0);
