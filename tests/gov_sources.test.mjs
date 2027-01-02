// Government sources page (tools/build_gov_sources.mjs, Google Play Misleading Claims policy, 30 Dec 2026): the page names
// every government source the app uses, each with an official https link, and says plainly OSAP is not a government app.
// Run from the repo root: node tests/gov_sources.test.mjs
import fs from "node:fs";
import { collect, render, isGov, agencyName, warningLink, country } from "../tools/build_gov_sources.mjs";

let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }

// 1. which hosts count as government
for (const h of ["earthquake.usgs.gov", "msi.nga.mil", "www.who.int", "www.jma.go.jp", "www.hko.gov.hk", "smn.conagua.gob.mx", "www.bison-fute.gouv.fr", "www.nzta.govt.nz", "travel.gc.ca", "www.swisstopo.admin.ch", "data.europa.eu", "www.gov.uk"])
  ok(isGov(h), h + " is a government host");
for (const h of ["www.bbc.co.uk", "www.reuters.com", "github.com", "cap-sources.s3.amazonaws.com", "governing.com", "www.gdacs.org"])
  ok(!isGov(h), h + " is not");

// 2. warning feeds: readable names and official links
ok(agencyName("Belize National Meteorological Service (CAP, via the alert hub's public source bucket)") === "Belize National Meteorological Service", "drops how OSAP reaches a CAP feed");
ok(agencyName("Kuwait Meteorological Department (via WMO)") === "Kuwait Meteorological Department", "drops 'via WMO'");
ok(warningLink({ agency: "x", url: "https://cap-sources.s3.amazonaws.com/bz-nms-en/rss.xml" }, {}) === "https://alertingauthority.wmo.int/", "a shared-bucket feed links the WMO register, not the bucket");
ok(warningLink({ agency: "x", url: "https://api.weather.gov/alerts/active" }, {}) === "https://api.weather.gov/", "an agency's own feed links its site");
ok(warningLink({ agency: "x", url: "https://github.com/a/b", home: "https://example.gov.it/" }, {}) === "https://example.gov.it/", "a feed's own home wins");
ok(country("jp") === "Japan" && country("int") === "International", "country names");

// 3. the page, from the live lists
const d = collect();
const html = render(d);
const total = d.groups.reduce((s, g) => s + g.rows.length, 0) + d.warnings.length + d.news.length + d.other.length;
ok(/<b>Not a government app\.<\/b>/.test(html) && /does not represent, and is not endorsed by, any government entity/.test(html), "the disclaimer is at the top, in bold");
ok(total >= 300, "names every source: " + total);
const wf = JSON.parse(fs.readFileSync("tools/warning_feeds.json", "utf8")); const feeds = Array.isArray(wf) ? wf : wf.feeds || Object.values(wf);
ok(new Set(feeds.map((f) => agencyName(f.agency))).size === d.warnings.length, "every warning agency in warning_feeds.json is on the page");
for (const name of ["U.S. Geological Survey", "National Weather Service", "Japan Meteorological Agency", "Hong Kong Observatory", "Department of State", "CDC", "World Health Organization", "Joint Typhoon Warning Center", "NASA FIRMS", "Thai Meteorological Department", "MetService", "Ministry of National Defense"])
  ok(html.includes(name), "names " + name);
const links = [...html.matchAll(/href="([^"]+)"/g)].map((m) => m[1]).filter((u) => /^https?:/.test(u));
ok(links.length >= total && links.every((u) => u.startsWith("https://")), "every source has an https link (" + links.length + ")");
ok(!links.some((u) => /amazonaws\.com|githubusercontent|github\.io/.test(u)), "no link points at a storage bucket instead of an official site");
ok(!/<script/i.test(html), "a plain page, no scripts");
const names = d.other.map((o) => o.host);
ok(!names.some((h) => /\.usembassy\.gov$/.test(h) && h !== "www.usembassy.gov"), "embassy sites fold into one U.S. Embassies entry");
ok(new Set(names).size === names.length, "no host listed twice");

// 4. the app links it, and the deploy builds it
ok(/class="trlegal trgov"[^']*href="sources\.html"/.test(fs.readFileSync("assets/osap-tier.js", "utf8")), "the sign-in screen links the page");
ok(/href="sources\.html"/.test(fs.readFileSync("index.html", "utf8")), "Credits links the page");
ok(/build_gov_sources\.mjs/.test(fs.readFileSync("tools/netlify_build.mjs", "utf8")), "every deploy builds the page");

console.log(fails ? `\n${fails} failed` : "\nall passed");
process.exit(fails ? 1 : 0);
