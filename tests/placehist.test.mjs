// Unit test for the background on a place (netlify/edge-functions/osap-placehist.js), no network: Wikipedia and sign-in are
// stubbed. The places, articles and sources are made up. Usage: node tests/placehist.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import handler, { asked, article, sources, plain, config } from "../netlify/edge-functions/osap-placehist.js";

assert.equal(config.path, "/api/place-history");

// what may be asked
assert.deepEqual(asked({ lat: 14.80312, lon: 100.61449 }), { lat: 14.803, lon: 100.614 }, "the spot is rounded to about 100 m");
assert.ok(Object.is(asked({ lat: -0.0001, lon: 0 }).lat, 0), "no minus zero");
assert.deepEqual(asked({ page: 42 }), { page: 42 });
for (const bad of [null, [], {}, { lat: 91, lon: 0 }, { lat: 1, lon: 181 }, { lat: "1", lon: 2 }, { lat: NaN, lon: 1 }, { page: "42" }, { page: 0 }, { page: 1.5 }, { page: 4, lat: 1, lon: 1 }]) assert.equal(asked(bad), null, JSON.stringify(bad));

// one article
const P = (o) => ({ pageid: 7, ns: 0, title: "Old Fort", extract: "Old Fort is a fort.\nIt was built in 1750.", fullurl: "https://en.wikipedia.org/wiki/Old_Fort", coordinates: [{ lat: 10, lon: 20, primary: true, globe: "earth" }], pageprops: { "wikibase-shortdesc": "Fort" }, ...o });
assert.deepEqual(article(P()), { id: 7, title: "Old Fort", about: "Fort", text: "Old Fort is a fort. It was built in 1750.", lat: 10, lon: 20, url: "https://en.wikipedia.org/wiki/Old_Fort" });
assert.equal(article(P({ coordinates: undefined })), null, "no place of its own");
assert.equal(article(P({ coordinates: [{ lat: 1, lon: 1, primary: true, globe: "moon" }] })), null, "not on the Moon");
assert.equal(article(P({ extract: "" })), null);
assert.equal(article(P({ pageprops: { disambiguation: "" } })), null, "a list of same-named places is not an article");
assert.equal(article(P({ fullurl: "https://en.wikipedia.org.evil.example/wiki/X" })), null, "only Wikipedia's own pages");
assert.ok(article(P({ extract: "word ".repeat(400) })).text.length <= 701, "long openings are cut");

// the sources
const text = `Intro.<ref>{{cite web|url=https://a.example/1|title=First [[Link|Report]]|last=Doe|first=Jane|website=A News|date=1 May 1999|archive-url=https://web.archive.org/a}}</ref><!-- <ref>{{cite web|title=Hidden}}</ref> -->
== History ==
Text.<ref name="b/c">{{Cite book|title=The {{lang|fr|Siège}} of ''Fort''|author=A. Writer|last2=B|publisher=Press|year=1901}}</ref> More.<ref name="b/c" /><ref>Smith, J. (1950). ''Old maps''. [http://maps.example/x Map room]</ref>
=== Siege ===
<ref>{{sfn|Smith|1950}}</ref><ref>{{cite journal|title=Dig|doi=10.1234/abc.5|journal=Digs}}</ref><ref>{{cite web|url=https://a.example/1|title=Same page again}}</ref>
== Sources ==
* {{cite book|title=Shelf book|last=Kim}}
* {{citation|title=Bad link|url=javascript:alert(1)}}
<ref>{{cite web|title=Never closed`;
const S = sources(text);
assert.deepEqual(S.map((x) => [x.n, x.section, x.title]), [[1, "", "First Report"], [2, "History", "The Siège of Fort"], [3, "History", "Smith, J. (1950). Old maps. Map room"], [4, "History", "Dig"], [5, "Sources", "Shelf book"], [6, "Sources", "Bad link"]], "each source once, by section, hidden and unclosed ones left out");
assert.deepEqual([S[0].by, S[0].from, S[0].date, S[0].url, S[0].copy], ["Doe, Jane", "A News", "1 May 1999", "https://a.example/1", "https://web.archive.org/a"]);
assert.equal(S[1].by, "A. Writer and others"); assert.equal(S[2].url, "http://maps.example/x"); assert.equal(S[3].url, "https://doi.org/10.1234/abc.5");
assert.equal(S[5].url, "", "only web addresses become links");
assert.equal(plain("a&nbsp;b <b>c</b> {{x|{{y}}}} [[d]]"), "a b c d");
assert.deepEqual(sources(""), []);
{ const t0 = Date.now(); sources("{{cite web|".repeat(20000)); sources("<ref>".repeat(20000)); sources("==".repeat(50000)); sources("<ref " + '"'.repeat(50000)); assert.ok(Date.now() - t0 < 3000, "broken text does not hang the server"); }

// the handler
let calls = [], answer = null;
globalThis.fetch = async (u, o) => {
  u = String(u);
  if (u.includes("/.netlify/identity/user")) return new Response("{}", { status: o.headers.authorization.startsWith("Bearer good") ? 200 : 401 });
  assert.ok(u.startsWith("https://en.wikipedia.org/w/api.php?"), "only Wikipedia is asked: " + u);
  assert.deepEqual(Object.keys(o.headers).sort(), ["accept", "user-agent"], "nothing about the user is passed on");
  assert.match(o.headers["user-agent"], /AXIOM-OSAP/);
  const q = new URL(u).searchParams; calls.push(q);
  return answer(q);
};
const J = (o, s = 200, h) => new Response(JSON.stringify(o), { status: s, headers: h });
const ask = (body, { tok = "good", method = "POST", h = {} } = {}) => handler(new Request("https://osap.test/api/place-history", { method, headers: { ...(tok ? { cookie: "nf_jwt=" + tok } : {}), ...h }, body: method === "GET" ? undefined : typeof body === "string" ? body : JSON.stringify(body) }));
answer = () => J({ query: { pages: [P(), P({ pageid: 8, title: "No place", coordinates: [] })] } });
assert.equal((await ask({}, { method: "GET" })).status, 405);
assert.equal((await ask("nope")).status, 400);
assert.equal((await ask({ lat: 1, lon: 2 }, { tok: "" })).status, 401, "signed out");
assert.equal((await ask({ lat: 1, lon: 2 }, { tok: "bad" })).status, 401);
assert.equal((await ask({ lat: 1, lon: 2 }, { h: { "sec-fetch-site": "cross-site" } })).status, 403, "other sites cannot use it");
assert.equal(calls.length, 0, "none of those reached Wikipedia");
let r = await ask({ lat: 1, lon: 2 }), j = await r.json();
assert.equal(r.status, 200); assert.equal(r.headers.get("cache-control"), "no-store");
assert.deepEqual([j.km, j.articles.map((a) => a.id)], [10, [7]]); assert.equal(calls[0].get("ggscoord"), "1|2");
await ask({ lat: 1.0001, lon: 2 }, { tok: "good2" }); assert.equal(calls.length, 1, "the same spot is asked once");
// nothing within 10 km: the wider circle, and "none" when that is empty too
answer = (q) => J(q.get("generator") === "search" ? { query: { pages: [P()] } } : { batchcomplete: true });
j = await (await ask({ lat: 3, lon: 4 })).json(); assert.deepEqual([j.km, j.articles.length, calls.at(-1).get("gsrsearch")], [100, 1, "nearcoord:100km,3,4"]);
answer = () => J({ batchcomplete: true });
j = await (await ask({ lat: 5, lon: 6 })).json(); assert.deepEqual([j.km, j.articles], [100, []]);
// an article's sources
answer = () => J({ query: { pages: [{ pageid: 7, ns: 0, title: "Old Fort", revisions: [{ revid: 99, timestamp: "2026-12-01T00:00:00Z", slots: { main: { content: text } } }] }] } });
j = await (await ask({ page: 7 })).json();
assert.deepEqual([j.total, j.version, j.versionUrl], [6, 99, "https://en.wikipedia.org/w/index.php?oldid=99"]);
answer = () => J({ query: { pages: [{ pageid: 9, missing: true }] } }); assert.equal((await ask({ page: 9 })).status, 404);
// a failure is a failure, never "nothing here", and is not kept
answer = () => J({}, 500); assert.equal((await ask({ lat: 7, lon: 7 })).status, 502);
answer = () => J({ query: { pages: [P()] } }); assert.equal((await ask({ lat: 7, lon: 7 })).status, 200);
// one sign-in cannot use up everyone's share
{ let last; for (let i = 0; i < 31; i++) last = await ask({ lat: 20, lon: i }, { tok: "good3" }); assert.equal(last.status, 429); assert.ok((await last.json()).wait > 0); assert.equal((await ask({ lat: 21, lon: 1 }, { tok: "good4" })).status, 200, "others carry on"); }
// Wikipedia says too many: everyone waits, nobody asks again, kept answers still come
answer = () => new Response("slow down", { status: 429, headers: { "retry-after": "42" } });
r = await ask({ lat: 8, lon: 8 }, { tok: "good5" }); assert.equal(r.status, 503); assert.deepEqual(await r.json(), { error: "busy", wait: 42 });
const n = calls.length; r = await ask({ lat: 9, lon: 9 }, { tok: "good5" }); assert.equal(r.status, 503); assert.equal(calls.length, n, "Wikipedia is left alone until the wait is over");
assert.equal((await ask({ lat: 1, lon: 2 }, { tok: "good5" })).status, 200);

// the page's side: no direct call to Wikipedia, in the page and the offline list
const page = readFileSync("assets/osap-placehist.js", "utf8");
assert.ok(!/fetch\(\s*["'`]?https?:/.test(page) && page.includes('fetch(API'), "the browser asks OSAP, never Wikipedia");
assert.ok(readFileSync("sw.js", "utf8").includes('"assets/osap-placehist.js"') && readFileSync("index.html", "utf8").includes('src="assets/osap-placehist.js"'));
console.log("placehist: all passed");
