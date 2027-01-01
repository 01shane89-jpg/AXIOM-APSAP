// Unit test for protected mode's relay (netlify/edge-functions/osap-px.js), no network: fetch is stubbed.
// What it must do: answer only signed-in requests made by OSAP's own pages, only for listed addresses, check every redirect
// before following it, pass nothing of the user's on, and send every answer as data that cannot run as a page.
// Run: node tests/px_relay.test.mjs
import handler, { config } from "../netlify/edge-functions/osap-px.js";

let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
const TILE = "https://tile.openstreetmap.org/3/4/5.png", SITE = "https://osap.example";
let asked = [], answer = () => new Response("tile", { headers: { "content-type": "image/png" } });
globalThis.fetch = async (u, o = {}) => {
  u = String(u);
  if (u.startsWith(SITE + "/.netlify/identity/user")) return new Response(null, { status: o.headers.authorization === "Bearer good" ? 200 : 401 });
  asked.push({ u, ...o }); return answer(u, o);
};
const call = (u, h = {}, o = {}) => { asked = []; return handler(new Request(SITE + "/px?u=" + encodeURIComponent(u), { ...o, headers: { cookie: "a=1; nf_jwt=good", referer: SITE + "/?case=secret", ...h } })); };
const to = (l, status = 302) => new Response(null, { status, headers: { location: l } });

ok(config.path === "/px", "answers /px");
let r = await call(TILE, { "sec-fetch-site": "same-origin", "sec-fetch-dest": "image" });
ok(r.status === 200 && (await r.text()) === "tile" && r.headers.get("content-type") === "image/png", "a listed tile for an OSAP page is passed on");
ok(!("cookie" in asked[0].headers) && !("referer" in asked[0].headers), "the user's cookie and page address are not passed on");
ok((await call(TILE)).status === 200, "a browser that sends no Sec-Fetch headers still works");
for (const d of ["empty", "image", ""]) ok((await call(TILE, { "sec-fetch-dest": d })).status === 200, "asked for as " + (d || "(blank)") + ": passed on");

for (const d of ["document", "iframe", "frame", "embed", "object", "script", "worker", "sharedworker", "serviceworker"]) {
  r = await call(TILE, { "sec-fetch-dest": d }); ok(r.status === 403 && !asked.length, "asked for as " + d + ": refused, nothing fetched");
}
for (const s of ["cross-site", "same-site", "none"]) { r = await call(TILE, { "sec-fetch-site": s }); ok(r.status === 403 && !asked.length, "from " + s + ": refused, nothing fetched"); }

for (const t of ["text/html", "image/svg+xml", "application/xhtml+xml", "text/xml", "image/png"]) {
  answer = () => new Response("x", { headers: { "content-type": t, "content-security-policy": "script-src *" } }); r = await call(TILE);
  const p = r.headers.get("content-security-policy") || "";
  ok(r.status === 200 && p === "default-src 'none'; sandbox" && r.headers.get("x-content-type-options") === "nosniff", t + ": sent as data that cannot run");
}
ok(/sandbox/.test((await call("https://example.org/x")).headers.get("content-security-policy")), "a refusal carries the same policy");

answer = (u) => (u === TILE ? to("https://tile.openstreetmap.org/other.png") : new Response("moved"));
r = await call(TILE); ok(r.status === 200 && (await r.text()) === "moved" && asked.length === 2, "a redirect to a listed address is followed");
ok(asked.every((a) => a.redirect === "manual"), "redirects are never followed unseen");
for (const l of ["https://example.org/x", "http://tile.openstreetmap.org/x", "https://169.254.169.254/", "https://localhost/", "//example.org/", "https://tile.openstreetmap.org:8443/", "http://["]) {
  answer = () => to(l); r = await call(TILE); ok(r.status === 502 && asked.length === 1, "redirect to " + l + ": refused before it is asked");
}
answer = () => to(TILE); r = await call(TILE); ok(r.status === 502 && asked.length <= 6, "a redirect loop ends (" + asked.length + " tries)");
answer = (u) => (u.includes("arcgis") ? to(TILE) : new Response("x")); r = await call("https://server.arcgisonline.com/x"); ok(r.status === 200, "a move between listed hosts works");
r = await call("https://static-map-tiles-api.arcgis.com/x"); ok(asked[0].headers.referer === SITE + "/" && !("referer" in asked[1].headers), "OSAP's address goes to Esri only, not to where Esri redirects");

const Q = "https://overpass-api.de/api/interpreter";
answer = () => new Response("{}"); r = await call(Q, { "content-type": "text/plain" }, { method: "POST", body: "q" }); ok(r.status === 200 && asked[0].method === "POST" && new TextDecoder().decode(asked[0].body) === "q", "a map query is posted");
answer = (u) => (u === Q ? to(Q + "2", 307) : new Response("{}")); await call(Q, {}, { method: "POST", body: "q" }); ok(asked[1].method === "POST" && asked[1].body, "a 307 keeps the query");
answer = (u) => (u === Q ? to(Q + "2", 303) : new Response("{}")); await call(Q, {}, { method: "POST", body: "q" }); ok(asked[1].method === "GET" && !asked[1].body, "a 303 becomes a plain read");
answer = () => new Response("part", { status: 206, headers: { "content-range": "bytes 0-3/9" } }); r = await call(TILE, { range: "bytes=0-3" }); ok(r.status === 206 && r.headers.get("content-range") === "bytes 0-3/9" && asked[0].headers.range === "bytes=0-3", "part of a file is passed on");

answer = () => new Response("x");
for (const c of ["", "nf_jwt=bad", "nf_jwt=%E0%A4%A"]) { r = await call(TILE, { cookie: c }); ok(r.status === 401 && !asked.length, "cookie " + (c || "(none)") + ": sign in first"); }
ok((await call(TILE, {}, { method: "DELETE" })).status === 405, "other methods are refused");
console.log(fails ? fails + " failed" : "ALL PASS"); process.exit(fails ? 1 : 0);
