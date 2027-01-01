// Cyber attack trail (rules cyber-v1, tools/cyber_lib.mjs): every 6 hours, reads what is published about attacks (press, public
// breach registers and filings, official advisories, security researchers, and companies' own status pages), puts the documents that
// name the same victim into one attack record, and marks the traits each document shows. Writes:
//   data/live/cyber/attacks.js  window.OSAP_CYBER: the records and documents. Paid (Full), sealed for the tier key before it is
//                               committed (tools/tiers.mjs TIER_SEALED); the next run opens it to keep what the feeds have dropped.
//   data/live/cyber.js          window.OSAP_CYBER_IX: time, counts and which sources answered. Plain, for health and empty screens.
// It never states who did an attack, never says two attacks are linked, and keeps no outlet's text (headline and link only).
// Stops without writing when its own planted attacks are not found, when no press feed or no breach register could be read, or when
// the earlier file is sealed and this run has no key. So a broken run goes red instead of publishing an empty or thinner list.
//   CYBER_DIR (data/live), CYBER_FRESH=1 (start without the earlier file), CYBER_NO_ATTACK=1 (skip the MITRE download, for tests)
import fs from "node:fs";
import path from "node:path";
import { getFeed, robotsAllow } from "./news_fetch.mjs";
import { parseFeed } from "./feedparse.mjs";
import { rssItems, get, sleep } from "./dense_lib.mjs";
import { groupsFrom, NOTICE } from "./dense_attack.mjs";
import { secItems, SEC_UA } from "./dense_sec.mjs";
import { feedId } from "./feed_ids.mjs";
import { unreadable, readPaid } from "./tier_read.mjs";
import { COUNTRIES } from "./geo_cc.mjs";
import * as L from "./cyber_lib.mjs";
import { planted } from "./cyber_planted.mjs";

const DIR = process.env.CYBER_DIR || "data/live", OUT = path.join(DIR, "cyber/attacks.js"), IX = path.join(DIR, "cyber.js"), DAY = 864e5, NOW = Date.now();
const js = (f) => { const t = fs.readFileSync(f, "utf8"); return JSON.parse(t.slice(t.indexOf("=") + 1).trim().replace(/;$/, "")); };
const stop = (m) => { console.error("cyber: " + m + "; nothing written"); process.exit(1); };
const CFG = JSON.parse(fs.readFileSync("tools/cyber_sources.json", "utf8"));

L.setPlaces(L.placeNames(COUNTRIES));

const bad = planted(COUNTRIES); if (bad.length) stop("planted attacks not found (" + bad.join("; ") + ")");
if (!process.env.CYBER_FRESH && unreadable(path.join(DIR, "cyber")).length) stop("the earlier file is sealed and this step cannot open it (is OSAP_TIER_KEY set?)");
let old = null; if (!process.env.CYBER_FRESH && fs.existsSync(OUT)) try { const t = readPaid(OUT); old = JSON.parse(t.slice(t.indexOf("=") + 1).trim().replace(/;$/, "")); } catch (e) { stop("the earlier file could not be read (" + e.message + ")"); }

/* ---------- read the sources ---------- */
const cov = [], raw = [], since = NOW - L.KEEP_DAYS * DAY;
async function read(kind, name, fid, fn) {
  try { const r = await fn(); cov.push([kind, name, 1, r.length]); raw.push(...r); }
  catch (e) { cov.push([kind, name, 0, 0]); console.log("cyber: not read: " + fid + " (" + String(e.message).slice(0, 60) + ")"); }
}
const J = (u, opt) => get(u, "json", opt);
const feedRows = (kind, name, url) => async () => {
  if (!(await robotsAllow(url))) throw new Error("robots.txt does not allow it");
  const it = parseFeed(await getFeed(url)); if (!it.length) throw new Error("no items");
  return it.filter((i) => L.ATTACK.test(i.title + " " + i.summary) || /CVE-\d{4}-\d+/.test(i.title + i.summary)).map((i) => ({ kind, src: name, title: i.title, link: i.link, date: i.date, text: i.summary }));
};
const topic = JSON.parse(fs.readFileSync("tools/topics.json", "utf8")).topics.find((t) => t.id === "cyber");
const jobs = topic.feeds.map((f) => [/^CISA/.test(f.name) ? "official" : "press", f.name, f.url]).concat(CFG.feeds.map((f) => [f.kind, f.name, f.url]))
  .map(([k, n, u]) => read(k, n, feedId(u, "cyber"), feedRows(k, n, u)));
jobs.push(read("register", "California Attorney General", "ca-ag", async () => { const r = L.caRows(await getFeed("https://oag.ca.gov/privacy/databreach/list")); if (!r.length) throw new Error("no rows"); return r; }));
jobs.push(read("register", "Washington Attorney General", "wa-ag", async () => { const r = L.waRows(await J("https://data.wa.gov/resource/sb4j-ca4h.json?$order=datesubmitted%20DESC&$limit=150")); if (!r.length) throw new Error("no rows"); return r; }));
jobs.push(read("register", "Have I Been Pwned", "hibp", async () => { const r = L.hibpRows(await J("https://haveibeenpwned.com/api/v3/breaches")); if (!r.length) throw new Error("no rows"); return r.filter((x) => Date.parse(x.date) > since); }));
jobs.push(read("register", "SEC filings (Item 1.05)", "sec", async () => {
  const end = new Date(NOW).toISOString().slice(0, 10), start = new Date(since).toISOString().slice(0, 10), hits = [];
  for (let from = 0; from < 500; from += 100) {
    const j = await J("https://efts.sec.gov/LATEST/search-index?q=%22Item%201.05%22&forms=8-K&dateRange=custom&startdt=" + start + "&enddt=" + end + (from ? "&from=" + from : ""), { headers: { "user-agent": SEC_UA } });
    const page = (j.hits && j.hits.hits) || []; hits.push(...page); if (page.length < 100) break; await sleep(500);
  }
  return secItems(hits).map((x) => ({ kind: "register", src: "SEC EDGAR", title: x.title, victim: L.secName(x.title), link: x.url, date: x.date }));
}));
/* status pages: a few at a time, each a different company's own site */
const statusJob = (async () => {
  const q = CFG.status.slice(), one = async () => { for (let s; (s = q.shift());) await read("company", s[0], "status-" + s[0].toLowerCase(), async () => {
    const url = s[1] + "/history.rss"; if (!(await robotsAllow(url))) throw new Error("robots.txt does not allow it");
    const xml = await getFeed(url); if (!/<rss|<feed/i.test(xml)) throw new Error("not a feed");
    return L.statusRows(rssItems(xml).map((i) => ({ title: i.title, link: i.link, date: i.date, body: i.summary })), s[0]);
  }); };
  await Promise.all(Array.from({ length: 6 }, one));
})();
let groups = [], kev = null;
if (!process.env.CYBER_NO_ATTACK) jobs.push((async () => { try { groups = groupsFrom(await J("https://raw.githubusercontent.com/mitre-attack/attack-stix-data/master/enterprise-attack/enterprise-attack.json", { timeout: 180000 })); } catch (e) { console.log("cyber: MITRE groups not read (" + e.message + ")"); } })());
jobs.push((async () => { try { kev = (await J("https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json")).vulnerabilities; } catch (e) { console.log("cyber: CISA's exploited flaws list not read (" + e.message + ")"); } })());
await Promise.all([...jobs, statusJob]);
const got = (k) => cov.filter((c) => c[0] === k && c[2]).length, all = (k) => cov.filter((c) => c[0] === k).length;
if (!got("press")) stop("no press feed could be read");
if (!got("register")) stop("no breach register could be read");
if (got("company") < all("company") / 2) stop(`only ${got("company")} of ${all("company")} company status pages could be read`);

/* ---------- headlines OSAP already holds ---------- */
if (fs.existsSync(path.join(DIR, "topics.js"))) for (const i of js(path.join(DIR, "topics.js")).items || []) if ((i.topics || []).includes("cyber")) raw.push({ kind: /^CISA/.test(i.outlet) ? "official" : "press", src: i.outlet, title: i.title, link: i.link, date: i.date });

/* ---------- documents, traits, records ---------- */
const attackers = L.attackersFrom(CFG.groups, groups), names = attackers.map((a) => a.name), products = L.productWords(kev);
let known = { products, attackers };
/* a coined flaw name (NemesIIS) found once is then looked for in every document */
const seenFlaws = new Map(); for (const r of raw) for (const x of L.traitsOf(r.title, known)) if (x[0] === "flaw" && L.coined(x[2]) && !x[1].startsWith("in:")) seenFlaws.set(x[1], x[2]);
if (old) for (const d of old.docs) for (const x of d.x) if (x[0] === "flaw" && L.coined(x[2].split(" ")[0]) && !x[1].startsWith("in:") && !products.has(x[1])) seenFlaws.set(x[1], x[2].split(" ")[0]);
const nm = L.flawNames(raw.map((r) => r.title).concat(old ? old.docs.map((d) => d.t) : []), products);
known = { ...known, flaws: seenFlaws, ...nm };
const byLink = new Map(), add = (d) => { if (d && Date.parse(d.d) > since && Date.parse(d.d) <= NOW + DAY) { const w = byLink.get(d.u); if (!w || w.x.length <= d.x.length) byLink.set(d.u, w ? { ...d, d: w.d < d.d ? w.d : d.d } : d); } };
/* kept documents: the headline is read again with today's rules; what a feed's own text or a register's field showed is carried over */
if (old && old.rules === L.RULES) for (const d of old.docs) {
  const n = L.docOf({ kind: d.k, src: d.s, title: d.t, link: d.u, date: d.d, victim: d.k === "press" || d.k === "official" || d.k === "research" ? "" : (d.v[0] || [])[1], from: d.from, note: d.n }, known, names);
  if (n) { if (d.by) { n.v = d.v; n.by = 1; } for (const x of d.x) if (x[3] !== "h" && !n.x.some((y) => y[0] === x[0] && y[1] === x[1])) n.x.push(x); add(n); }
}
for (const r of raw) add(L.docOf(r, known, names));
let docs = [...byLink.values()];
/* other outlets' headlines naming a victim already on record, close in time (OSAP's news pool, 31 days) */
const days = fs.existsSync(path.join(DIR, "news-index")) ? fs.readdirSync(path.join(DIR, "news-index")).filter((f) => /^\d{4}-\d\d-\d\d\.js$/.test(f)).sort() : [], pool = [];
for (const f of days) { const t = fs.readFileSync(path.join(DIR, "news-index", f), "utf8"), a = t.indexOf("]="); if (a < 0) continue; let rows; try { rows = JSON.parse(t.slice(a + 2).trim().replace(/;$/, "")); } catch (e) { continue; }
  for (const r of rows) if (L.PLAIN_ATTACK.test(r[2] || "") && /^https:/.test(r[5] || "") && !byLink.has(r[5])) pool.push(r); }
docs.push(...L.corroborate(docs, L.buildCases(docs, null, NOW), pool, known, names));
docs = L.keepDocs(docs, NOW).sort((a, b) => (a.d < b.d ? 1 : a.d > b.d ? -1 : a.u < b.u ? -1 : 1));
const cases = L.buildCases(docs, COUNTRIES, NOW), loose = L.looseDocs(docs);
if (!cases.length) stop("no attack record came out of " + raw.length + " documents");

/* ---------- what is known about the flaws and groups named ---------- */
const used = new Set([...cases.flatMap((c) => c.tr), ...loose.flatMap((i) => docs[i].x)].map((t) => t[0] + ":" + t[1])), facts = {};
for (const v of kev || []) { const al = nm.alias.get(v.cveID.toLowerCase()), k = "flaw:" + (al ? al[0] : v.cveID.toLowerCase()); if (used.has(k)) facts[k] = { t: v.vulnerabilityName, d: v.dateAdded, r: v.knownRansomwareCampaignUse === "Known" ? 1 : 0, u: "https://nvd.nist.gov/vuln/detail/" + v.cveID }; }
for (const a of attackers) if (a.url && used.has("attacker:" + a.key)) facts["attacker:" + a.key] = { t: a.desc, u: a.url, m: 1 };
if (!kev && old) for (const k in old.facts || {}) if (used.has(k) && !facts[k]) facts[k] = old.facts[k];

const asof = new Date(NOW).toISOString().slice(0, 16).replace("T", " ") + "Z", safe = (o) => JSON.stringify(o).replace(/<\//g, "<\\/");
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, "window.OSAP_CYBER=" + safe({ schema: L.SCHEMA, rules: L.RULES, asof, days: L.KEEP_DAYS, gap: L.GAP_DAYS, docs, cases, loose, facts, cov, notice: NOTICE }) + ";\n");
const per = {}; for (const d of docs) per[d.k] = (per[d.k] || 0) + 1;
fs.writeFileSync(IX, "window.OSAP_CYBER_IX=" + safe({ schema: L.SCHEMA, rules: L.RULES, asof, n: cases.length, docs: docs.length, kinds: per, read: Object.fromEntries(Object.keys(L.KINDS).map((k) => [k, [got(k), all(k)]])), items: cases.length }) + ";\n");
console.log(`cyber: ${cases.length} attack records from ${docs.length} documents (${Object.entries(per).map(([k, n]) => n + " " + k).join(", ")}); ${loose.length} documents on a flaw or a group without a victim; ${cov.filter((c) => c[2]).length} of ${cov.length} sources read`);
