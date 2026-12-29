// Planted attacks for the cyber attack trail: made-up documents whose right answer is known. tools/refresh_cyber.mjs runs them
// before every refresh and stops red when one is missed, so "nothing found" can never be a broken rule (owner, 16 Dec 2026: every
// detector proves it can fire). The Pipedream entry copies the shape of the real notice OSAP missed in December 2026.
// What would make it lie: headlines written in a shape the rules do not know, a victim whose name is an ordinary word, two attacks
// on one victim inside 45 days (one record, marked "may hold more than one attack"), and a different organization with the same name.
import * as L from "./cyber_lib.mjs";
const now = Date.parse("2026-12-20T00:00Z"), d = (day) => "2026-12-" + day + "T09:00:00Z";
const P = (title, day, kind = "press", src = "Planted") => ({ kind, src, title, link: "https://example.org/" + encodeURIComponent(title), date: d(day) });
export function planted(countries) {
  const miss = [], need = (ok, m) => { if (!ok) miss.push(m); };
  const known = { products: L.productWords([]), attackers: L.attackersFrom({ plain: ["ShinyHunters"], word: ["Chaos"] }, []), flaws: new Map([["plantiis", "PlantIIS"]]) }, names = known.attackers.map((a) => a.name);
  const status = L.statusRows([{ title: "Outage - Planted Workflows", link: "https://status.example.org/1", date: "Fri, 18 Dec 2026 00:06:00 +0000",
    body: "<p><small>Dec <var>18</var>, <var>00:06</var> UTC</small> Restored.</p><p><small>Dec <var> 4</var>, <var>21:37</var> UTC</small> We have revoked all Connect API client secrets and user API keys.</p>" },
    { title: "Elevated latency", link: "https://status.example.org/2", date: "Fri, 18 Dec 2026 00:06:00 +0000", body: "Requests were slow. This incident has been resolved." }], "Plantdream");
  need(status.length === 1, "status page: the security notice kept, the ordinary outage dropped"); need(status[0] && status[0].date.slice(0, 10) === "2026-12-04", "status page: dated by its first update");
  const rows = [...status, P("Planted Corp Hacked via PlantIIS Vulnerability", "10"), P("Insurance giant Plantlife confirms cyberattack exploiting PlantIIS flaw", "12"),
    P("Plantlife says Seedcloud breach exposed 2 million customer records", "14"), P("ShinyHunters claims data theft as Planted Corp discloses data breach", "11"), P("Seedcloud discloses data breach after stolen API keys", "13")];
  const docs = rows.map((r) => L.docOf(r, known, names)).filter(Boolean), cases = L.buildCases(docs, countries, now), by = (k) => cases.find((c) => c.key === k), has = (c, t, k) => !!c && c.tr.some((x) => x[0] === t && x[1] === k);
  need(has(by("plantdream"), "method", "keys"), "company notice: stolen or revoked keys");
  need(has(by("planted"), "flaw", "plantiis") && has(by("plantlife"), "flaw", "plantiis"), "two victims share a named flaw");
  need(has(by("plantlife"), "supplier", "seedcloud"), "supplier read from the headline"); need(by("plantlife") && by("plantlife").docs.length === 2, "two documents on one victim in one record");
  need(has(by("seedcloud"), "method", "keys"), "method read from the headline");
  need(!L.docOf({ ...P("x", "10"), link: "javascript:alert(1)" }, known, names), "a link that is not https is refused");
  return miss;
}
