// Builds sources.html: every government and intergovernmental source OSAP uses, each with a link to its official site.
// Why: Google Play's Misleading Claims policy (rejection of 30 Dec 2026) asks an app that shows government information to
// name all of its sources, with working links, and to say plainly that it does not represent a government. The store
// listing links here, and so do the sign-in screen and Credits.
// The page is built, not hand-kept, so it cannot fall behind: the core list is tools/gov_sources.json, warning agencies
// come from tools/warning_feeds.json, government news releases from tools/news_feeds.json, and every other government
// site from a scan of the app's code. tools/netlify_build.mjs runs this into _site on every deploy.
// Run: node tools/build_gov_sources.mjs [out.html]   (default: print a summary, write nothing)
import fs from "node:fs";
import path from "node:path";
import { issuer } from "./warn_issuer.mjs";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const json = (f) => JSON.parse(read(f));

/** A government or intergovernmental host: .gov, .mil, .int, .gov.xx, .go.xx, .gob.xx, .gouv.xx, .govt.xx, and a few
 * national government domains that do not follow that shape. */
export const GOV_HOST = /(^|\.)(gov|mil|int)(\.[a-z]{2})?$|\.(go|gob|gouv|govt|gv|gub)\.[a-z]{2}$|(^|\.)(gc\.ca|admin\.ch|europa\.eu|gov\.uk|bund\.de|nat\.gov\.tw)$/;
export const isGov = (h) => GOV_HOST.test(h) && !/^(localhost|example)\b/.test(h);

/** Hosts the core list already covers as one entry (every U.S. embassy site, for one). */
const FOLD = [[/\.usembassy\.gov$/, "www.usembassy.gov"]];
const fold = (h) => { for (const [re, to] of FOLD) if (re.test(h)) return to; return h; };

const NAMES = new Intl.DisplayNames(["en"], { type: "region" });
export function country(cc) {
  if (!cc) return "";
  if (cc === "int") return "International";
  if (cc === "eu") return "European Union";
  if (cc === "oki") return "Japan";
  try { return NAMES.of(cc.toUpperCase()) || cc; } catch { return cc; }
}

const WMO_REGISTER = "https://alertingauthority.wmo.int/";
/** Cleans a warning agency's label for a reader: drops how OSAP reaches the feed. */
export const agencyName = (a) => issuer(a).replace(/ \(CAP, via the alert hub's public source bucket\)$/, "").replace(/ \(via WMO\)$/, "").trim();

/** The official page to link for a warning feed: its own "home", a hand-set page, the feed's site when that site is a
 * government one, the WMO register for national services whose alerts OSAP reads through a shared bucket, else the feed. */
export function warningLink(f, homes) {
  if (f.home) return f.home;
  if (homes[f.agency]) return homes[f.agency];
  const u = new URL(f.url);
  if (/cap-sources\.s3\.amazonaws\.com$/.test(u.hostname)) return WMO_REGISTER;
  if (/severeweather\.wmo\.int$/.test(u.hostname)) return "https://severeweather.wmo.int/";
  return u.origin + "/";
}

/** Every government host named in the app's own code (not the news it collects), with the files that name it. */
export function scanCode() {
  const files = [];
  const add = (dir, re) => { const d = path.join(ROOT, dir); if (fs.existsSync(d)) for (const f of fs.readdirSync(d)) if (re.test(f)) files.push(path.join(dir, f)); };
  files.push("index.html");
  add("assets", /\.js$/); add("netlify/functions", /\.m?js$/); add("netlify/edge-functions", /\.m?js$/); add("tools", /\.(mjs|json)$/); add("tools/sources", /\.json$/);
  const hosts = new Map();
  for (const f of files) {
    const t = read(f);
    for (const m of t.matchAll(/https?:\/\/([a-z0-9][a-z0-9.-]*[a-z0-9])(?=[/"'`\s?#:)]|$)/gi)) {
      const h = fold(m[1].toLowerCase());
      if (isGov(h)) hosts.set(h, true);
    }
  }
  return [...hosts.keys()].sort();
}

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Everything on the page, as plain data (tests read this). */
export function collect() {
  const G = json("tools/gov_sources.json");
  const groups = G.core.map(([title, rows]) => ({ title, rows: rows.map(([name, cc, shows, url]) => ({ name, cc, shows, url })) }));
  const covered = new Set(groups.flatMap((g) => g.rows.map((r) => new URL(r.url).hostname)));
  const wf = json("tools/warning_feeds.json"); const feeds = Array.isArray(wf) ? wf : wf.feeds || Object.values(wf);
  const byAgency = new Map();
  for (const f of feeds) {
    const k = agencyName(f.agency);
    const e = byAgency.get(k) || { name: k, ccs: new Set(), url: warningLink(f, G.homes || {}) };
    if (f.cc) e.ccs.add(f.cc);
    byAgency.set(k, e);
  }
  const warnings = [...byAgency.values()].map((e) => ({ name: e.name, where: [...e.ccs].map(country).filter(Boolean).sort().join(", "), url: e.url }))
    .sort((a, b) => a.where.localeCompare(b.where) || a.name.localeCompare(b.name));
  for (const w of warnings) covered.add(new URL(w.url).hostname);
  const nf = json("tools/news_feeds.json"); const news0 = Array.isArray(nf) ? nf : nf.feeds || Object.values(nf);
  const byHost = new Map();
  for (const f of news0) {
    let u; try { u = new URL(f.url); } catch { continue; }
    if (!isGov(u.hostname)) continue;
    const e = byHost.get(u.hostname) || { names: new Set(), cc: f.cc, url: "https://" + u.hostname + "/" };
    e.names.add(f.outlet); byHost.set(u.hostname, e);
  }
  const news = [...byHost.entries()].map(([h, e]) => ({ name: [...e.names].join("; "), where: country(e.cc), url: e.url, host: h }))
    .sort((a, b) => a.where.localeCompare(b.where) || a.name.localeCompare(b.name));
  for (const n of news) covered.add(n.host);
  const links = G.links || {};
  const other = scanCode().filter((h) => !covered.has(h) && links[h] !== null).map((h) => ({ host: h, url: links[h] || "https://" + h + "/" }));
  return { groups, warnings, news, other };
}

export function render(d = collect()) {
  const n = d.groups.reduce((s, g) => s + g.rows.length, 0) + d.warnings.length + d.news.length + d.other.length;
  const a = (u, t) => `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${esc(t)}</a>`;
  const host = (u) => new URL(u).hostname.replace(/^www\./, "");
  let h = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Government sources · AXIOM OSAP</title>
<meta name="description" content="Every government and intergovernmental source AXIOM OSAP uses, with a link to each official site. OSAP is not a government app.">
<style>
:root{--bg:#0f1419;--fg:#e6e9ed;--mut:#9aa4af;--acc:#5aa9ff;--line:#2a323c;--note:#2b2410;--notefg:#f3d27a}
@media (prefers-color-scheme:light){:root{--bg:#fff;--fg:#1b232b;--mut:#5b6672;--acc:#0b63c4;--line:#dde3ea;--note:#fff6dc;--notefg:#6b4e00}}
html{background:var(--bg)}body{margin:0 auto;max-width:860px;padding:24px 16px 64px;font:16px/1.55 "IBM Plex Sans",system-ui,sans-serif;color:var(--fg);background:var(--bg)}
h1{font-size:28px;margin:8px 0 4px}h2{font-size:19px;margin:32px 0 8px;border-top:1px solid var(--line);padding-top:20px}
p{margin:6px 0}a{color:var(--acc);overflow-wrap:anywhere}.meta{color:var(--mut);font-size:14px}
.box{background:var(--note);color:var(--notefg);border-radius:6px;padding:12px 14px;font-size:16px;margin:16px 0}
table{border-collapse:collapse;width:100%;font-size:14px}td,th{border-bottom:1px solid var(--line);padding:6px 8px;text-align:left;vertical-align:top}
th{color:var(--mut);font-weight:600}ul.hosts{columns:2 260px;font-size:14px;padding-left:18px}
nav{font-size:14px;color:var(--mut)}nav a{margin-right:12px}
@media (max-width:640px){table,tbody,tr,td{display:block;width:auto}tr:first-child{display:none}tr{border-bottom:1px solid var(--line);padding:8px 0}td{border:0;padding:1px 0}td:first-child{font-weight:600}a{overflow-wrap:normal;word-break:normal}}
</style>
</head>
<body>
<nav><a href="./">Back to OSAP</a><a href="terms.html">Terms</a><a href="privacy.html">Privacy</a></nav>
<h1>Government sources</h1>
<p class="meta">AXIOM OSAP (Open Source Awareness Platform) · ${n} government and intergovernmental sources</p>
<div class="box"><b>Not a government app.</b> AXIOM OSAP is an independent app from Axiom Intelligence Systems LLC. It does not represent, and is not endorsed by, any government entity. OSAP shows information that the government bodies below publish, and items in the app link back to the official source they came from.</div>
<p>This page lists every government and intergovernmental source OSAP uses, each with a link to its official site. It is built from the same source lists the app runs on, so it changes when they do. Sources that are not government bodies (news outlets, universities, open data projects) are credited in the app under Credits.</p>
`;
  for (const g of d.groups) {
    h += `<h2>${esc(g.title)}</h2>\n<table><tr><th>Source</th><th>Country</th><th>What OSAP shows</th><th>Official site</th></tr>\n`;
    for (const r of g.rows) h += `<tr><td>${esc(r.name)}</td><td>${esc(country(r.cc))}</td><td>${esc(r.shows)}</td><td>${a(r.url, host(r.url))}</td></tr>\n`;
    h += `</table>\n`;
  }
  h += `<h2>Official weather and hazard warnings</h2>\n<p>OSAP shows the warnings these national weather services and civil protection agencies publish, as they published them. Services whose alerts OSAP reads through a shared feed link to the WMO Register of Alerting Authorities, which lists each one and its official alert feed.</p>\n<table><tr><th>Agency</th><th>Country</th><th>Official site</th></tr>\n`;
  for (const w of d.warnings) h += `<tr><td>${esc(w.name)}</td><td>${esc(w.where)}</td><td>${a(w.url, host(w.url))}</td></tr>\n`;
  h += `</table>\n<h2>Government news releases and statements</h2>\n<p>OSAP shows the headline and a short extract of releases from these government offices, labeled as official statements, with a link to the release on the office's own site.</p>\n<table><tr><th>Office</th><th>Country</th><th>Official site</th></tr>\n`;
  for (const w of d.news) h += `<tr><td>${esc(w.name)}</td><td>${esc(w.where)}</td><td>${a(w.url, host(w.url))}</td></tr>\n`;
  h += `</table>\n<h2>Other official government sites OSAP reads or links to</h2>\n<p>Further government sites that OSAP's features read from or link to, such as road agencies, legislatures, regulators and public records.</p>\n<ul class="hosts">\n`;
  for (const o of d.other) h += `<li>${a(o.url, o.host)}</li>\n`;
  h += `</ul>\n<h2>News that quotes a government</h2>\n<p>News items in OSAP belong to the outlets named on each item. When a report quotes a government, the item names the outlet that carried it and links to the original report.</p>\n<p class="meta">Questions or a missing source: <a href="mailto:support@axiom-intelligence-systems.com">support@axiom-intelligence-systems.com</a></p>\n</body>\n</html>\n`;
  return h;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const d = collect();
  const out = process.argv[2];
  if (out) { fs.writeFileSync(out, render(d)); console.log("build_gov_sources: wrote " + out); }
  console.log(`build_gov_sources: core ${d.groups.reduce((s, g) => s + g.rows.length, 0)}, warning agencies ${d.warnings.length}, government news ${d.news.length}, other government sites ${d.other.length}`);
}
