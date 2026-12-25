// India's official warnings (tools/warn_sachet.mjs): the list page that replaced the RSS feed on 3 Dec 2026, each alert's CAP file, and
// answers that are not a feed. Run from the repo root: node tests/warn_sachet.test.mjs
import { sachetList, sachetCap, sachet } from "../tools/warn_sachet.mjs";
import { isFeed } from "../tools/feedparse.mjs";
let bad = 0; const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) bad++; };
const L = "https://sachet.ndma.gov.in/cap_public_website/FetchXMLFile?identifier=", NOW = Date.parse("2026-12-25T13:10:00Z");
const row = (id, t, d) => `<dd>\n<a href="${L}${id}">${t}</a>\n</dd>\n<dt>\n<br>\n<span class="comments">${d}</span>\n</dt>\n`;
const page = (rows) => `<html><head><link href="feed.css" rel="stylesheet"></head><body><a href="https://sachet.ndma.gov.in/cap_public_website/rss/rss_india.xml">All India: CAP Disaster Alert Feeds</a><dl>${rows}</dl></body></html>`;
const info = (lang, head, o = {}) => `<cap:info><cap:language>${lang}</cap:language><cap:event>${o.event || "Dense Fog"}</cap:event><cap:severity>${o.sev || "Severe"}</cap:severity><cap:expires>${o.exp || "2026-12-26T11:00:00+05:30"}</cap:expires><cap:headline>${head}</cap:headline><cap:area><cap:areaDesc>18 districts of Uttar Pradesh</cap:areaDesc></cap:area></cap:info>`;
const cap = (infos, { status = "Actual", type = "Alert" } = {}) => `<cap:alert xmlns:cap="urn:oasis:names:tc:emergency:cap:1.2"><cap:sender>IMD</cap:sender><cap:status>${status}</cap:status><cap:msgType>${type}</cap:msgType>${infos}</cap:alert>`;

const body = page(row(1, "घना कोहरा छा सकता है", "Fri, 25 Dec 2026 13:00:17 GMT") + row(2, "Thunderstorm over Amritsar", "Fri, 25 Dec 2026 12:35:38 GMT") + row(3, "Drill", "Fri, 25 Dec 2026 11:00:00 GMT") +
  row(4, "हल्की बारिश", "Fri, 25 Dec 2026 10:00:00 GMT") + row(5, "Old", "Mon, 21 Dec 2026 21:46:12 GMT"));
const list = sachetList(body);
ok(list.length === 5 && list[0].link === L + 1 && list[0].date === "2026-12-25T13:00:17.000Z" && list[1].title === "Thunderstorm over Amritsar", "each alert keeps its own headline, time and link");
let threw = 0; try { sachetList("<html><body>Service unavailable</body></html>"); } catch (e) { threw = 1; } ok(threw, "a page that is not the list fails: it is not an all-clear");
ok(sachetList(page("")).length === 0, "the real list with nothing on it is empty, not a failure");
const c = sachetCap(cap(info("HI", "घना कोहरा") + info("en-IN", "Dense Fog over Basti")));
ok(c.title === "Dense Fog over Basti" && c.severity === "Severe" && c.area === "18 districts of Uttar Pradesh", "the English block is read, wherever it stands");
ok(!sachetCap(cap(info("en-IN", "x"), { status: "Exercise" })) && !sachetCap(cap(info("en-IN", "x"), { type: "Cancel" })) && !sachetCap(cap("")), "drills, cancelled alerts and empty files raise nothing");
const files = { [L + 1]: cap(info("HI", "घना कोहरा") + info("en-IN", "Dense Fog over Basti")), [L + 2]: cap(info("en-IN", "Thunderstorm over Amritsar")), [L + 3]: cap(info("en-IN", "Drill"), { status: "Test" }) }, asked = [];
const out = await sachet({ url: "u" }, async (u) => { asked.push(u); if (u === "u") return body; if (!files[u]) throw new Error("HTTP 500"); return files[u]; }, NOW);
const by = Object.fromEntries(out.map((o) => [o.link.slice(-1), o]));
ok(out.length === 3 && by[1].title === "Dense Fog over Basti" && by[1].lang === "en" && by[1].expires, "alerts of the last day, in English where the agency gives it, with their end time");
ok(by[4] && by[4].title === "हल्की बारिश" && by[4].lang === "hi" && !by[4].expires, "an alert whose own file fails keeps its headline, marked Hindi so it is translated");
ok(!asked.includes(L + 5), "an alert older than a day is not asked for");
ok(isFeed('<?xml version="1.0"?><rss version="2.0"><channel></channel></rss>') && isFeed("<feed xmlns='http://www.w3.org/2005/Atom'>") && isFeed('<rdf:RDF xmlns="x">') && isFeed("<cap:alert>"), "RSS, Atom, RDF and CAP are feeds, with or without items");
ok(!isFeed(body) && !isFeed('<?xml version="1.0"?><urlset></urlset>') && !isFeed(""), "a web page, a site map and an empty answer are not");
if (bad) { console.error(bad + " failed"); process.exit(1); } console.log("warn_sachet tests passed");
