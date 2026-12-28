// Is an archived report's original page still there? (tools/link_health.mjs, rules linkhealth-v1) and the archive function's
// ?check= mode: a live page, 404/410, a site that no longer exists, a redirect to the front page, a "page not found" page that
// answers 200, a blocked or slow site (unknown, never "gone"), and the safety rules: no private, loopback or link-local
// address (also after a redirect), no IP literals, no other ports, no user:password. The function asks for sign-in and the
// Full plan, like a search. No network.
// Run from the repo root (after npm ci --prefix netlify): node tests/link_health.test.mjs
import { linkHealth, checkable, privateAddr, MAX_HOPS } from "../tools/link_health.mjs";
import fn, { useDeps } from "../netlify/functions/osap-news-archive.mjs";

let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
const quiet = async (f) => { const l = console.log; console.log = () => {}; try { return await f(); } finally { console.log = l; } };

/* a stand-in web: host -> addresses; url -> response */
const DNS = { "news.example": ["93.184.216.34"], "moved.example": ["93.184.216.35"], "evil.example": ["10.0.0.5"], "v6.example": ["::1"], "mixed.example": ["93.184.216.36", "192.168.1.1"] };
const PAGES = {};
const fetched = [];
const deps = {
  lookup: async (h) => { if (!DNS[h]) { const e = new Error("nx"); e.code = "ENOTFOUND"; throw e; } return DNS[h].map((address) => ({ address })); },
  fetch: async (u, o) => {
    fetched.push(u);
    if (o.redirect !== "manual") throw new Error("redirects must be followed by hand");
    const p = PAGES[u]; if (!p) return new Response("nope", { status: 404 });
    if (p === "slow") throw new Error("timeout");
    return new Response(p.body ?? "<html><title>A story</title></html>", { status: p.status || 200, headers: p.loc ? { location: p.loc } : {} });
  },
};
const H = (u) => linkHealth(u, deps);

PAGES["https://news.example/2015/story"] = {};
let r = await H("https://news.example/2015/story");
ok(r.link === "ok" && r.code === 200, "a live page is ok");
r = await H("https://news.example/2015/missing");
ok(r.link === "gone" && r.code === 404, "404: gone");
PAGES["https://news.example/2015/removed"] = { status: 410 };
ok((await H("https://news.example/2015/removed")).link === "gone", "410: gone");
r = await H("https://no-such-site.example/2015/story");
ok(r.link === "gone" && /no longer exists/.test(r.why), "a site that no longer resolves: gone");
PAGES["https://moved.example/2015/story"] = { status: 301, loc: "https://moved.example/" };
r = await H("https://moved.example/2015/story");
ok(r.link === "gone" && /front page/.test(r.why), "an article that now lands on the front page: gone");
PAGES["https://moved.example/old"] = { status: 301, loc: "/new" };
PAGES["https://moved.example/new"] = {};
ok((await H("https://moved.example/old")).link === "ok", "a redirect to the article's new address is followed (relative too)");
PAGES["https://news.example/soft"] = { body: "<html><head><title>Oops! That page can’t be found. – InSerbia</title></head></html>" };
r = await H("https://news.example/soft");
ok(r.link === "gone" && r.code === 200, "a 'page can't be found' page that answers 200: gone");
PAGES["https://news.example/blocked"] = { status: 403 };
ok((await H("https://news.example/blocked")).link === "unknown", "a site that blocks checks: unknown, never gone");
PAGES["https://news.example/err"] = { status: 503 };
ok((await H("https://news.example/err")).link === "unknown", "a server error: unknown");
PAGES["https://news.example/slow"] = "slow";
ok((await H("https://news.example/slow")).link === "unknown", "a slow site: unknown");
for (let i = 0; i <= MAX_HOPS + 1; i++) PAGES["https://news.example/loop" + i] = { status: 302, loc: "https://news.example/loop" + (i + 1) };
ok(/Too many/.test((await H("https://news.example/loop0")).why), "a redirect loop stops after " + MAX_HOPS + " hops");

/* safety */
fetched.length = 0;
for (const u of ["http://127.0.0.1/", "http://[::1]/", "http://169.254.169.254/latest/meta-data", "http://localhost/x", "http://intranet/x", "http://printer.local/x",
  "ftp://news.example/x", "https://news.example:8443/x", "https://user:pw@news.example/x", "javascript:alert(1)", "https://" + "a".repeat(2100) + ".example/"]) {
  ok((await H(u)).link === "unknown", "not visited: " + u.slice(0, 60));
}
ok((await H("https://evil.example/x")).link === "unknown" && (await H("https://v6.example/x")).link === "unknown" && (await H("https://mixed.example/x")).link === "unknown", "a host name that resolves to a private address is not visited");
ok(fetched.length === 0, "none of those were fetched");
PAGES["https://news.example/to-inside"] = { status: 302, loc: "http://169.254.169.254/latest" };
PAGES["https://news.example/to-evil"] = { status: 302, loc: "https://evil.example/x" };
ok((await H("https://news.example/to-inside")).link === "unknown" && (await H("https://news.example/to-evil")).link === "unknown", "a redirect to a private address is not followed");
ok(!fetched.some((u) => /^https?:\/\/(169\.254|evil\.example)/.test(u)), "and never fetched");
ok(privateAddr("10.1.2.3") && privateAddr("172.20.0.1") && privateAddr("100.64.0.1") && privateAddr("::ffff:127.0.0.1") && privateAddr("fd00::1") && privateAddr("fe80::1") && !privateAddr("93.184.216.34") && !privateAddr("2606:4700::1111"), "private address ranges");
ok(privateAddr("192.0.0.8") && privateAddr("192.0.2.1") && !privateAddr("192.0.66.51") && !privateAddr("192.0.78.9"), "only 192.0.0.x and 192.0.2.x are reserved: whitehouse.gov answers from 192.0.66.51");
ok(checkable("https://news.example/a") && !checkable("http://8.8.8.8/"), "IP literals are not checked");

/* the function's ?check= mode */
const users = { full: { email: "f@x.test", app_metadata: { roles: ["full"] } }, mid: { email: "m@x.test", app_metadata: { roles: ["mid"] } } };
const env0 = { ...process.env };
const call = async (u, user = "full") => {
  process.env = { ...env0, OSAP_COMMERCIAL: "", OSAP_EARLY_ACCESS: "off", OSAP_OWNERS: "owner@x.test" };
  const asked = [];
  useDeps({ fetchFile: async () => new Response("{}", { status: 404 }), who: async () => (user ? users[user] : null), linkHealth: async (x) => { asked.push(x); return x.includes("missing") ? { link: "gone", why: "gone", code: 404 } : { link: "ok", code: 200 }; } });
  const res = await quiet(() => fn(new Request("https://osap.test/api/news-archive?check=" + encodeURIComponent(u))));
  return { s: res.status, j: await res.json(), asked, cache: res.headers.get("cache-control") };
};
r = await call("https://news.example/2015/missing", null);
ok(r.s === 401 && !r.asked.length, "signed out: told to sign in, nothing checked");
r = await call("https://news.example/2015/missing", "mid");
ok(r.s === 402 && !r.asked.length, "Mid plan: told it needs Full, nothing checked");
r = await call("https://news.example/2015/missing");
ok(r.s === 200 && r.j.link === "gone" && r.j.code === 404 && r.j.rules === "linkhealth-v1" && /T/.test(r.j.checked_at) && /^private/.test(r.cache), "Full plan: the answer, its rules and time, cached privately");
const logs = []; const l0 = console.log; console.log = (...a) => logs.push(a.join(" "));
process.env = { ...env0, OSAP_EARLY_ACCESS: "off" };
await fn(new Request("https://osap.test/api/news-archive?check=" + encodeURIComponent("https://news.example/secret-path")));
console.log = l0;
ok(logs.length && !logs.some((x) => /news\.example|secret/.test(x)), "the address checked is never logged");

process.env = env0;
console.log(fails ? `\n${fails} FAILED` : "\nall passed");
process.exit(fails ? 1 : 0);
