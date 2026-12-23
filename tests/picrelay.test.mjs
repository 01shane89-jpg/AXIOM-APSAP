// Unit test for the outlet picture relay (netlify/edge-functions/osap-pic.js), no network: fetch is stubbed.
// What it must do: fetch only https pictures from real outside host names (never IP addresses, local names or OSAP itself),
// re-check every redirect, pass on only JPEG/PNG/WebP/GIF/AVIF by their first bytes (never SVG or HTML, whatever the outlet
// says), cap size, refuse other sites' pages, and pass nothing of the reader's (cookies, referrer) on to the outlet.
// Run: node tests/picrelay.test.mjs
import assert from "node:assert/strict";
import handler, { picAllowed, sniff, config } from "../netlify/edge-functions/osap-pic.js";

let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }

ok(config.path === "/api/pic", "answers /api/pic");

// addresses
for (const good of ["https://cdn.tass.com/x/1.jpg", "https://img.example-news.com/a.webp?w=640", "https://news.cgtn.com:443/p.png", "https://i.ytimg.com/vi/abcdefghijk/hqdefault.jpg"])
  ok(picAllowed(good), "allowed: " + good);
for (const bad of ["http://cdn.tass.com/x.jpg", "https://127.0.0.1/x.jpg", "https://10.0.0.5/x.jpg", "https://[::1]/x.jpg", "https://0x7f000001/x.jpg",
  "https://2130706433/x.jpg", "https://localhost/x.jpg", "https://printer.local/x.jpg", "https://db.internal/x.jpg", "https://intranet/x.jpg",
  "https://user:pw@cdn.tass.com/x.jpg", "https://cdn.tass.com:8443/x.jpg", "https://osap.axiom-intelligence-systems.com/assets/og-card.jpg",
  "https://deploy-preview-1--axiom-osap.netlify.app/x.jpg", "https://metadata.google.internal/x", "https://169.254.169.254/latest/meta-data/",
  "ftp://cdn.tass.com/x.jpg", "javascript:alert(1)", "data:image/png;base64,AAAA", "", "https://a.com/" + "x".repeat(2100), "https://foo.onion/x.jpg"])
  ok(!picAllowed(bad), "refused: " + (bad.length > 80 ? bad.slice(0, 60) + "…" : bad || "(empty)"));

// picture types by their first bytes
const JPG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1]);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d]);
const WEBP = new Uint8Array([0x52, 0x49, 0x46, 0x46, 1, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]);
const GIF = new TextEncoder().encode("GIF89a......");
const AVIF = new Uint8Array([0, 0, 0, 0x20, 0x66, 0x74, 0x79, 0x70, 0x61, 0x76, 0x69, 0x66]);
const SVG = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
const HTML = new TextEncoder().encode("<!doctype html><script>alert(1)</script>");
ok(sniff(JPG) === "image/jpeg" && sniff(PNG) === "image/png" && sniff(WEBP) === "image/webp" && sniff(GIF) === "image/gif" && sniff(AVIF) === "image/avif", "JPEG, PNG, WebP, GIF and AVIF are known by their bytes");
ok(sniff(SVG) === "" && sniff(HTML) === "" && sniff(new Uint8Array(3)) === "", "SVG, HTML and short files are not pictures");

// the handler, with fetch stubbed
const calls = [];
let answer = () => new Response(JPG, { headers: { "content-type": "image/jpeg" } });
globalThis.fetch = async (u, init) => { calls.push({ u: String(u), init }); return answer(String(u)); };
const req = (u, h = {}) => new Request("https://osap.axiom-intelligence-systems.com/api/pic?u=" + encodeURIComponent(u), { headers: { "sec-fetch-site": "same-origin", cookie: "nf_jwt=SECRET", referer: "https://osap.axiom-intelligence-systems.com/#ru/timeline", ...h } });

let r = await handler(req("https://cdn.tass.com/a.jpg"));
const body = new Uint8Array(await r.arrayBuffer());
ok(r.status === 200 && r.headers.get("content-type") === "image/jpeg" && body.length === JPG.length, "a JPEG comes back as a JPEG");
ok(/^public\b/.test(r.headers.get("netlify-cdn-cache-control") || "") && /(^|,)\s*query=([^,]*\|)?u(\||,|$)/.test(r.headers.get("netlify-vary") || ""),
  "the CDN keeps each picture under its own address (Netlify-Vary query=u), never one copy for every story (owner 19 Dec 2026)");
ok(r.headers.get("x-content-type-options") === "nosniff" && /sandbox/.test(r.headers.get("content-security-policy") || ""), "the answer is nosniff and sandboxed");
const sent = calls[0].init.headers;
ok(!Object.keys(sent).some((k) => /cookie|referer|authorization|x-forwarded|x-real-ip/i.test(k)), "no cookie, referrer or reader address goes to the outlet (" + Object.keys(sent).join(", ") + ")");
ok(calls[0].init.redirect === "manual", "redirects are followed by hand, each one checked");

// the outlet says image/jpeg but sends HTML or SVG: refused
for (const [name, bytes, type] of [["HTML", HTML, "image/jpeg"], ["SVG", SVG, "image/svg+xml"]]) {
  answer = () => new Response(bytes, { headers: { "content-type": type } });
  r = await handler(req("https://cdn.tass.com/b.jpg"));
  ok(r.status === 502 && !/^image\//.test(r.headers.get("content-type") || ""), name + " is never passed on (" + r.status + ")");
}
// a redirect to a local address: refused; to another outlet host: followed
answer = (u) => (/first/.test(u) ? new Response(null, { status: 302, headers: { location: "http://169.254.169.254/latest/meta-data/" } }) : new Response(JPG));
r = await handler(req("https://cdn.tass.com/first.jpg"));
ok(r.status === 502, "a redirect to a local address is refused");
answer = (u) => (/first/.test(u) ? new Response(null, { status: 301, headers: { location: "https://img2.tass.com/second.jpg" } }) : new Response(PNG));
r = await handler(req("https://cdn.tass.com/first.jpg"));
ok(r.status === 200 && r.headers.get("content-type") === "image/png", "a redirect to another outside host is followed");
// endless redirects
answer = (u) => new Response(null, { status: 302, headers: { location: u + "x" } });
r = await handler(req("https://cdn.tass.com/loop.jpg"));
ok(r.status === 502, "a redirect loop stops after 3 hops");
// too large, by header and by stream
answer = () => new Response(JPG, { headers: { "content-length": String(5 * 1024 * 1024) } });
r = await handler(req("https://cdn.tass.com/big.jpg"));
ok(r.status === 502, "a picture said to be over 3 MB is refused");
answer = () => new Response(new ReadableStream({ start(c) { c.enqueue(JPG); for (let i = 0; i < 4; i++) c.enqueue(new Uint8Array(1024 * 1024)); c.close(); } }));
r = await handler(req("https://cdn.tass.com/big2.jpg"));
ok(r.status === 502, "a picture that streams past 3 MB is refused");
// outlet down or erroring
answer = () => { throw new Error("down"); };
r = await handler(req("https://cdn.tass.com/down.jpg"));
ok(r.status === 502, "an unreachable outlet gives 502, not an error page");
answer = () => new Response("nope", { status: 404 });
r = await handler(req("https://cdn.tass.com/gone.jpg"));
ok(r.status === 502, "an outlet 404 gives 502");
// other sites, bad addresses, other methods
calls.length = 0;
r = await handler(req("https://cdn.tass.com/a.jpg", { "sec-fetch-site": "cross-site" }));
ok(r.status === 403 && calls.length === 0, "another site's page cannot use the relay");
r = await handler(req("https://127.0.0.1/a.jpg"));
ok(r.status === 403 && calls.length === 0, "a local address is refused before any fetch");
r = await handler(new Request("https://osap.axiom-intelligence-systems.com/api/pic?u=https%3A%2F%2Fcdn.tass.com%2Fa.jpg", { method: "POST", body: "x" }));
ok(r.status === 405, "only GET");

console.log(fails ? fails + " FAILED" : "ALL PASS");
process.exit(fails ? 1 : 0);
