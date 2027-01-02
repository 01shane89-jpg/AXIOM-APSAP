// What OSAP's jobs and relays call themselves to outside sites (tools/client_name.mjs): one plain name, OSAP's own name only
// where a service asks for it, never a browser's name, and no other file with a name of its own. No network.
// Run from the repo root: node tests/client_name.test.mjs
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { CLIENT, NAMED, NAMED_HOSTS, clientFor, isUs } from "../tools/client_name.mjs";
import { SEC_UA } from "../tools/sec_ua.mjs";

let fails = 0, n = 0;
const ok = (c, m) => { n++; if (!c) { fails++; console.log("FAIL", m); } };

const OURS = /axiom|osap|asap|01shane|@|https?:/i, BROWSER = /mozilla|chrome|safari|applewebkit|gecko|firefox|iphone|windows nt/i;
ok(!OURS.test(CLIENT) && !BROWSER.test(CLIENT) && /^[A-Za-z]+\/\d/.test(CLIENT), "the plain name says nothing about OSAP and does not pose as a browser");
for (const u of ["http://www.mod.gov.cn/gfbw/index.html", "https://www.chinadaily.com.cn/rss/world_rss.xml", "https://www.theguardian.com/world/rss", "https://t.me/s/x",
  "https://notwikipedia.org/", "https://wikipedia.org.example.cn/", "https://api.weather.gov.example/", "not a url", "", null]) ok(clientFor(u) === CLIENT, "plain name for " + u);
for (const u of ["https://en.wikipedia.org/w/api.php", "https://query.wikidata.org/sparql", "https://overpass-api.de/api/interpreter", "https://api.weather.gov/alerts/active", "https://api.met.no/weatherapi/x"])
  ok(clientFor(u) === NAMED, "OSAP's own name for " + u);
ok(Object.values(NAMED_HOSTS).every((why) => why.length > 15), "every named host says why");
ok(isUs("*") && isUs("OSAP") && isUs("AXIOM-OSAP") && isUs(CLIENT.split("/")[0]) && !isUs("Googlebot"), "robots.txt rules for everyone, for OSAP and for the plain name are ours");

/** Lines of a source file that send a client name of their own: a header or a UA constant whose text is ours or a browser's. */
export function ownNames(text) {
  const out = [], bad = (s) => OURS.test(s) || BROWSER.test(s);
  text.split("\n").forEach((l, i) => {
    if (/vnd\.github\+json|x-github-api-version/.test(l)) return;           // GitHub's API, under this repository's own token
    for (const m of l.matchAll(/(?:user-?agent["']?\s*[:=]\s*|\b\w*UA\w*\s*=\s*(?:\{\s*["']user-agent["']:\s*)?|\bua\s*=\s*|(?:-A|--user-agent)\s+|digitraffic-user["']?\s*:\s*)(["'`])(.*?)\1/gi)) if (bad(m[2])) out.push(i + 1);
    for (const m of l.matchAll(/[?&](?:appname|sourceapp|client|app|email|mailto|contact)=([^&"'`]+)/gi)) if (bad(m[1])) out.push(i + 1);
  });
  return out;
}
// the check can fire
ok(ownNames('const UA = "Mozilla/5.0 (AXIOM-OSAP x)";').length && ownNames('headers: { "user-agent": "OSAP-x/1" }').length && ownNames('UA = {"user-agent": "AXIOM-OSAP/1.0"}').length &&
  ownNames('curl -A "Mozilla/5.0 Chrome/1" x').length && ownNames('get("https://x.example/?sourceapp=axiom-osap&a=1")').length, "planted names are caught");
ok(!ownNames('headers: { "user-agent": clientFor(url) }').length && !ownNames('const UA = "";').length, "the shared name passes");

// Left as they are: pages opened in a real test browser by hand (probe_cams, probe_power), the two files that hold the names,
// and two calls to OSAP's own site and repository (health, preview pass).
const LEAVE = new Set(["tools/client_name.mjs", "tools/sec_ua.mjs", "tools/health.mjs", "tools/probe_cams.mjs", "tools/probe_power.sh"]);
const files = execFileSync("git", ["ls-files", "tools", "netlify", "hosts"], { encoding: "utf8", maxBuffer: 64 << 20 }).split("\n").filter((f) => /\.(mjs|js|py|sh)$/.test(f) && !/\/vendor\//.test(f) && !LEAVE.has(f));
ok(files.length > 300, "the files were listed (" + files.length + ")");
const hits = files.flatMap((f) => ownNames(readFileSync(f, "utf8")).map((l) => f + ":" + l));
ok(!hits.length, "these send a name of their own; use clientFor(url) from tools/client_name.mjs:\n  " + hits.join("\n  "));
ok(/@/.test(SEC_UA), "the SEC still gets the company and a contact, as it asks");

if (fails) { console.log(fails + " of " + n + " failed"); process.exit(1); }
console.log("client_name: ok (" + n + " checks, " + files.length + " files)");
