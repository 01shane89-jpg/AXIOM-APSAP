// Reported strikes (tools/strike_lib.mjs) and what they do to a security level (tools/risk_lib.mjs). Headlines are real ones from
// December 2026. Run from the repo root: node tests/strikes.test.mjs
import fs from "node:fs";
import * as S from "../tools/strike_lib.mjs";
import * as L from "../tools/risk_lib.mjs";
let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
const M = S.matcher(S.targets(JSON.parse(fs.readFileSync("data/risk/cities.json", "utf8")).cities)), cc = (t) => M(t).map((x) => x.cc).join();
for (const [t, want] of [
  ["Trump says US military launched precision strike against Cuba", "cu"], ["US struck Cuba, Trump Says", "cu"], ["World condemns US strikes on Cuba", "cu"],
  ["Iran claims drone attack on US military base in Kuwait", "kw"], ["Four injured as debris from intercepted Houthi missile hits Riyadh office tower", "sa"],
  ["267-meter skyscraper in Riyadh hit by drone - Video", "sa"], ["Drone strike in Iraq kills Kataeb Hezbollah commander, 3 Iranians", "iq"]
]) ok(cc(t) === want, "counts for " + want + ": " + t);
for (const t of [
  // talk of a strike the day before it happened, and denials
  "They want to stop the US attack on Cuba. New initiative in the region", "Growing concerns over US attack on Cuba", "Backlash from US politicians after Trump hints at imminent attack on Cuba",
  "\"War is enough now\"... Trump's 'attack on Cuba' movement also reacts from within the party", "World warns against more strikes on Cuba", "China's attack on Taiwan inevitable? Author analysis",
  // the attacker is not the target; not military; no strike on land
  "World leaders denounce U.S. airstrikes", "Israel airstrikes Hezbollah for the first time under new prime minister", "Turkey strongly condemns terrorist attack in Chad", "14 dead in Serbia bombings",
  "Ecuador, Peru and Paraguay hit by heavy rains associated with El Niño", "Russian missile over Finland. President Nawrocki took the floor", "Teachers strike hits Kenya", "Current account deficit hits US$ 550 million"
]) ok(cc(t) === "", "not counted: " + t);

const at = (h) => new Date(Date.UTC(2026, 11, 1) + h * 36e5).toISOString().slice(0, 16), rows = (n, h = 0, gap = 1) => Array.from({ length: n }, (_, i) => [at(h + i * gap), "Outlet " + i, "t" + i, "https://x/" + i]);
ok(S.reported(rows(9)) === null && S.reported(rows(10)).outlets === 10, "nine outlets are not enough, ten are");
ok(S.reported(Array.from({ length: 40 }, (_, i) => [at(i / 10), "Same Outlet", "t", "u"])) === null, "forty headlines of one outlet are one outlet");
ok(S.reported(rows(20, 0, 10)) === null, "outlets spread over more than 48 hours do not add up");
const r = S.reported(rows(12)); ok(r.first === at(9) + "Z" && r.last === at(11) + "Z" && r.links.length === S.MAX_LINKS, "first is when the tenth outlet reported it; links are kept");
const t0 = Date.UTC(2026, 11, 1);
ok(S.keep(r, null, t0 + 59 * 864e5) === r && S.keep(r, null, t0 + 62 * 864e5) === null, "kept 60 days after it was last reported, then dropped");
const later = S.reported(rows(15, 480)); const j = S.keep(r, later, t0 + 30 * 864e5); ok(j.first === r.first && j.last === later.last && j.outlets === 15, "a later strike extends the record");

const st = { first: "2026-12-28T07:18Z", last: "2026-12-30T07:00Z", outlets: 511, links: [] }, I = { pv: { v: 0.31 }, deaths: { n: 0, popM: 10 }, homicide: { v: 4.5 }, rl: { v: -1.1 }, u5: { v: 8.6 }, elec: { v: 100 }, net: { v: 70 } };
const a = L.rate(I, {}), b = L.rate({ ...I, strike: st }, {});
ok(a.cats.security.label === "Minimal" && a.overall.level > 0, "without the reports: Minimal, as Cuba read on 30 Dec");
ok(b.cats.security.label === "Partial" && b.overall.label === "Partial" && b.overall.level === 0 && /between 28 Dec 2026 and 30 Dec 2026/.test(b.overall.thin.join()), "with them: Partial, and it says why");
ok(b.cats.security.score === a.cats.security.score && b.overall.score === a.overall.score, "no points are added");
const war = { ...I, deaths: { n: 5000, popM: 30 } }; ok(L.rate({ ...war, strike: st }, {}).cats.security.label === L.rate(war, {}).cats.security.label, "a country already Moderate or above keeps its level");
ok(L.strikeDates({ first: "2026-12-28T07:18Z", last: "2026-12-28T20:00Z" }) === "on 28 Dec 2026", "one day reads as one day");
console.log(fails ? fails + " FAILED" : "ALL PASS"); process.exit(fails ? 1 : 0);
