// Is a national outlet's report about its own country? (tools/report_home.mjs), and the re-test of stored lines (tools/brief_lib.mjs
// recheckHome). Real headlines from the country reports of December 2026.
//   node tests/report_home.test.mjs
import { reportHome, homeNames, section } from "../tools/report_home.mjs";
import { collectReports, recheckHome, offSubject, checkLine } from "../tools/brief_lib.mjs";

let fails = 0;
const ok = (c, m) => { console.log((c ? "ok   " : "FAIL ") + m); if (!c) fails++; };
// a small gazetteer in the real one's shape, so the test needs no network
const town = (name, o = {}) => [name.toLowerCase(), { name, kind: "city", pop: 50000, cap: false, amb: false, a1: "", ...o }];
const gaz = (o) => Object.fromEntries(Object.entries(o).map(([cc, list]) => { const m = new Map(list);
  return [cc, { m, regs: new Map(), capital: null, re: new RegExp("(?<![\\p{L}\\p{N}])(" + [...m.keys()].join("|") + ")(?![\\p{L}\\p{N}])", "giu") }]; }));
const gz = gaz({ is: [town("Reykjavík", { cap: true })], lb: [town("Beirut", { cap: true, pop: 1900000 })], li: [town("Vaduz", { cap: true, pop: 5000 })], th: [town("Bangkok", { cap: true, pop: 5000000 })], de: [town("Magdeburg")] });
const t = (cc, title, url = "https://news.example/a/b") => reportHome(gz, cc, { title, url });

ok(t("is", "Eisenkot says it has formed a government", "https://www.visir.is/g/20262973521d/eisenkot") === "foreign", "a foreign leader's name, no country named: foreign (the Iceland report)");
ok(t("is", "Far-right in power for the first time since World War II") === "unknown", "nothing says where: unknown, so never used");
ok(t("is", "Large-scale stabbing attack at gas station", "https://www.mbl.is/frettir/erlent/2026/12/26/x/") === "foreign", "the outlet filed it under foreign news");
ok(t("is", "Reykjavík police close a street") === "home" && t("is", "Icelandic fishing quota cut") === "home", "a home town or the people's name: home");
ok(t("is", "Man stabbed downtown", "https://www.visir.is/innlent/x") === "home", "the outlet filed it under home news");
ok(t("de", "Severe riots in Tel Aviv – Netanyahu calls for the overthrow of the government") === "foreign", "a foreign city and leader: foreign");
ok(t("mk", "Explosions heard in Beirut's suburbs") === "foreign", "a foreign capital: foreign");
ok(t("by", "Belgrade strengthens control of water and air quality after explosion at defence plant") === "foreign", "Belgrade is not Belarus");
ok(t("il", "Netanyahu faces a vote") === "home" && t("ua", "Explosions in Kyiv") === "home", "the same names at home: home");
ok(t("th", "Thailand and Cambodia talk border") === "home", "a report naming this country and another stays");
ok(t("om", "Two ships hit by unknown missiles in the Strait of Hormuz") === "home" && t("sb", "Two ships hit by unknown missiles in the Strait of Hormuz") !== "home", "the Strait of Hormuz is home news for the countries on it only");
ok(reportHome(null, "is", { title: "Icelandic fishing quota cut", url: "x" }) === "home", "works without place names and with a broken link");
ok(section("https://x.example/world/mena/story", "ae") === "world" && section("https://x.example/iceland/story", "is") === "home" && section("https://x.example/spain/story", "is") === "world", "sections: world, own country, another country");
const names = homeNames([{ cc: "fj", pmesii: { political: { text: "Rabuka leads the coalition. Police are paid." } } }, { cc: "sb", pmesii: { political: { text: "The police serve Wale." } } }]);
ok(names.fj.has("Rabuka") && !names.fj.has("Police") && reportHome(gz, "fj", { title: "Rabuka pledges disaster aid", url: "x" }, names.fj) === "home", "a name only this country's background uses ties a headline to it; an everyday word does not");

// subjects
ok(offSubject("Monitor Liechtenstein's financial systems for breaches following an accident on A13.", ["Accident on A13 – car lands on roof"]), "a road accident says nothing about financial systems (the Liechtenstein report)");
ok(!offSubject("Keep an eye on attacks on financial institutions.", ["Cyberattack wave: from Axis Bank to SBI Life"]) && !offSubject("Monitor cyber incidents.", ["Hackers steal data of 85,000 customers"]), "a subject the headline is about passes");
ok(!offSubject("Monitor the banks.", ["ธนาคารถูกโจมตี"]) && !offSubject("Whether terrorist attacks grow.", ["Supostos terroristas queimam aldeia"]), "a headline not in English is not judged on English words");
ok(checkLine({ text: "Monitor financial systems after the accident on A13.", refs: [1] }, [{ title: "Accident on A13 – car lands on roof", outlet: "Z", url: "u", date: "" }], "", "Liechtenstein", { attribution: false }).why === "subject not in the cited reports", "such a watch point is dropped when it is drafted");

// drafting: only reports tied to the country go to the model; official warnings always do
const home = (cc) => (r) => reportHome(gz, cc, r);
const day = { schema: "osap-daily/1", date: "2026-12-08", events: [1, 2, 3].map((n) => ({ text: "e" + n, n: 9 - n, refs: [n], when: "2026-12-08T01:00" })), refs: [
  { n: 1, title: "Eisenkot says it has formed a government", outlet: "Visir", url: "https://v.example/1", date: "2026-12-08T01:00" },
  { n: 2, title: "Reykjavík council votes on roads", outlet: "Visir", url: "https://v.example/2", date: "2026-12-08T01:00" },
  { n: 3, title: "Orange wind warning for the south coast", outlet: "Met Office", url: "https://v.example/3", date: "2026-12-08T01:00", via: "warning" }] };
const got = collectReports({ cc: "is", days: [day] }, Date.parse("2026-12-09T00:00Z"), 16, home("is"));
ok(got.map((r) => r.url.slice(-1)).join() === "2,3", "the draft sees the home report and the official warning, not the foreign story (" + got.map((r) => r.url.slice(-1)).join() + ")");

// stored lines
const mk = () => ({ cc: "is", country: "Iceland", pmesii: {
  political: { text: "x", src: [0], recent: { as_of: "2026-12-09", items: [{ text: "Eisenkot says it has formed a government.", src: [1] }, { text: "Visir reports a council vote.", src: [2, 1, 3] }] } },
  social: { text: "y", src: [0], recent: { as_of: "2026-12-09", items: [{ text: "A researched line.", src: [0] }] } } },
  threat: { categories: [{ name: "Cyber", rating: "High", reason: "Hacks in the US.", src: [1], as_of: "2026-12-09", prev: { rating: "Low", reason: "Few.", src: [0] } }],
    watch_points: ["Monitor the far right.", "Whether the council votes again."], watch_src: [[1], [2]], watch_asof: "2026-12-09" },
  sources: [{ title: "Advisory", url: "a" }, { title: "Eisenkot says it has formed a government", url: "https://v.example/1", kind: "report" },
    { title: "Reykjavík council votes on roads", url: "https://v.example/2", kind: "report" }, { title: "Icelandic roads minister resigns", url: "https://v.example/3", kind: "report" }] });
const b = mk(), off = recheckHome(b, home("is"));
ok(off.length === 2 && b.pmesii.political.recent.items.length === 1 && b.threat.watch_points.join() === "Whether the council votes again.", "the foreign line and watch point come off, the home ones stay (" + off.length + ")");
const S = (a) => a.map((i) => b.sources[i].url.slice(-1)).join();
ok(S(b.pmesii.political.recent.items[0].src) === "2,3" && S(b.threat.watch_src[0]) === "2", "a kept line loses only its foreign citation, and citations still point at their sources");
ok(b.pmesii.social.recent.items.length === 1, "a line resting on a researched source is not touched");
ok(b.threat.categories[0].rating === "High", "a rating is not changed unless asked");
const r = mk(); recheckHome(r, home("is"), { ratings: true });
ok(r.threat.categories[0].rating === "Low" && !r.threat.categories[0].prev && r.sources[r.threat.categories[0].src[0]].url === "a", "asked: a rating moved on a foreign story goes back to the researched one");
const again = JSON.stringify(b); ok(!recheckHome(b, home("is")).length && JSON.stringify(b) === again, "a second run changes nothing");

console.log(fails ? `${fails} failed` : "all passed");
process.exit(fails ? 1 : 0);
