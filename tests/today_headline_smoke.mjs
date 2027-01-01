// Headless check that a Top story's headline, picture and reports are of the same event, and that breaking stories lead for ordinary
// accounts (owner 2026-12-28: "Israel kills Hezbollah leader" stood over a picture of Havana and the reports of the US strike on Cuba, and
// a phone showed the same story as "US warship off Cuba"; index.html evLines, assets/osap-today.js stories and covOf).
// Over 80 planted reports chain three events together by their wording, as that day's did. On Today no line may mix them: its headline,
// link, picture and coverage bar belong to one event, and one event is not listed twice. Then the real sign-in gate
// (netlify/edge-functions/osap-data.js) serves the page to a Free and an old Mid account, neither of them staff nor the owner: the story in
// data/live/breaking.js leads for both, on a country and on World. External hosts are blocked.
// Run from the repo root: node tests/today_headline_smoke.mjs   (needs playwright)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
import { TERMS_VERSION } from "../tools/terms.mjs";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml" };
const root = process.cwd(), iso = (ms) => new Date(ms).toISOString().slice(0, 16);
const users = { "tok-free": { id: "00000000-0000-4000-8000-000000000001", email: "free@test", roles: [] }, "tok-mid": { id: "00000000-0000-4000-8000-000000000002", email: "mid@test", roles: ["mid"] } };
const b = (cc) => ({ t: "Planted strike on a harbour", u: "https://breaking.test/1", s: "Outlet 1", mt: 0, st: 0, n: 17, d0: iso(Date.now() - 40 * 6e4), l: ["https://breaking.test/1"], ...(cc ? { cc } : {}) });
const breaking = "window.OSAP_BREAKING=" + JSON.stringify({ schema: "breaking-v2", asof: iso(Date.now()) + "Z", areas: { us: [b()], ww: [b("us")] } }) + ";";
let base = "", gate = false, GATE = null, ACCOUNT = null;
async function file(res, p) {
  if (p === "data/live/breaking.js") { res.writeHead(gate ? 200 : 404, { "Content-Type": "text/javascript" }); res.end(gate ? breaking : ""); return; }
  if (!gate && p === "data/live/stories/us.js") { res.writeHead(404); res.end(); return; } // planted below
  try { const body = await readFile(join(root, p)); res.writeHead(200, { "Content-Type": TYPES[extname(p)] || "application/octet-stream" }); res.end(body); }
  catch { res.writeHead(404); res.end(); }
}
// a page closing can leave a request half answered: its failed fetch ends that answer, not the run (28 Dec to 1 Jan it stopped three runs after every check had passed)
const server = createServer((req, res) => answer(req, res).catch((e) => { if (!res.headersSent) res.writeHead(502); res.end(); if (!closing) ok(false, "the test server answers " + req.url + ": " + e.message); })).listen(0, "127.0.0.1");
let closing = false;
async function answer(req, res) {
  const p = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^([/\\])+/, "") || "index.html";
  if (p.startsWith("AXIOM-APSAP/")) return file(res, p.slice("AXIOM-APSAP/".length)); // where the gate fetches the data from
  if (gate && p === ".netlify/identity/user") {
    const who = users[(req.headers.authorization || "").replace(/^Bearer /, "")];
    res.writeHead(who ? 200 : 401, { "content-type": "application/json" });
    res.end(JSON.stringify(who ? { id: who.id, email: who.email, confirmed_at: "2026-10-01T00:05:00Z", app_metadata: { roles: who.roles, osap_terms: { version: TERMS_VERSION, at: "2026-10-01T00:00:00Z" } } } : {})); return;
  }
  if (gate && p === "api/osap-account") {
    const r = await ACCOUNT(new Request(base + p, { method: req.method, headers: req.headers })); res.writeHead(r.status, Object.fromEntries(r.headers)); res.end(Buffer.from(await r.arrayBuffer())); return;
  }
  if (gate && /^(data|source)\//.test(p)) {
    const r = await GATE(new Request(base + req.url.slice(1), { headers: req.headers }));
    if (r) { res.writeHead(r.status, Object.fromEntries(r.headers)); res.end(Buffer.from(await r.arrayBuffer())); return; }
  }
  return file(res, p);
}
await new Promise((r) => server.once("listening", r));
base = `http://127.0.0.1:${server.address().port}/`;
const env = { OSAP_DATA_ORIGIN: base + "AXIOM-APSAP", OSAP_OWNERS: "boss@test", OSAP_EARLY_ACCESS: "off" };
globalThis.Netlify = { env: { get: (k) => env[k] } };
globalThis.netlifyIdentityContext = { url: base + ".netlify/identity", token: "op-token" };
GATE = (await import("../netlify/edge-functions/osap-data.js")).default;
const acct = await import("../netlify/functions/osap-account.mjs"); ACCOUNT = acct.default;
acct.useIdentity(() => ({ getUser: async (id) => { const u = Object.values(users).find((x) => x.id === id); return { id, email: u.email, app_metadata: { roles: u.roles, osap_terms: { version: TERMS_VERSION, at: "2026-10-01T00:00:00Z" } } }; }, updateUser: async () => {} }));
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }

async function open(hash, token, viewport) {
  const ctx = await browser.newContext({ serviceWorkers: "block", viewport });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  await ctx.route(/^https:\/\/pic\.test\//, (r) => r.fulfill({ status: 200, contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360"/>' }));
  await ctx.addInitScript((t) => { try { localStorage.setItem("osap-home", "today");
    if (t) { localStorage.setItem("osap-auth", JSON.stringify({ access_token: t, refresh_token: t, until: Date.now() + 36e5 })); document.cookie = "nf_jwt=" + t + "; path=/"; } } catch (e) {} }, token || "");
  const p = await ctx.newPage(), errors = []; p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(base + hash, { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => window.OSAP_TODAY && window.TSAP && window.OSAP_EVENTS, null, { timeout: 90000 });
  await p.evaluate(() => { if (!window.OSAP_TODAY.isOpen()) window.OSAP_TODAY.show(); });
  await p.waitForFunction(() => document.querySelectorAll(".tdnews .tdst").length >= 3, null, { timeout: 60000 }).catch(() => {});
  return { ctx, p, errors };
}
const PHONE = { width: 390, height: 844 };

// ---------- one line, one event ----------
{
  const { ctx, p, errors } = await open("#us/timeline", "", { width: 1400, height: 900 });
  await p.waitForTimeout(5000); // the last of the page's own files are in: each one rebuilds the record list
  const got = await p.evaluate(async () => {
    const T = { // each list is one event; the chain runs through "strike", "military", "Cuba", "warns" and "Trump"
      leb: ["Israel kills Hezbollah leader with strike in Lebanon", "Israel kills Hezbollah military chief in major attack in Lebanon", "Israel kills Hezbollah commander as Mideast tensions flare", "Hezbollah confirms death of its chief of staff in Israeli strike", "Israel launches wave of strikes on eastern Lebanon after killing Hezbollah military commander", "Israel launches military strike on Hezbollah leader, Trump says"],
      ship: ["US warship off Cuba as fears of military strike mount", "US warship spotted off Cuba coast sparks military strike fears", "U.S. warship spotted near Cuba as Trump weighs military action", "US Navy warship spotted near Cuba", "U.S. Navy warship spotted off Cuba as fears of a strike grow"],
      cuba: ["US launches 'precision strike against Cuba,' Trump says", "Trump says U.S. launched a 'precision strike' against Cuba", "U.S. launches military strike on Cuba", "US hit military targets in Cuba, says Trump", "U.S. launches strikes against Cuba, Trump announces"] };
    const seed = window.TSAP.records.find((r) => r.news && r.src), now = Date.now(), iso = (ms) => new Date(ms).toISOString().slice(0, 16), rows = [];
    const plant = (k, n, from, to) => { for (let i = 0; i < n; i++) { const ms = now - (from + (to - from) * i / n) * 36e5, u = "https://o" + rows.length + ".test/" + k;
      rows.push({ ...seed, id: "plant-" + rows.length, __rk: "plant-" + rows.length, __t: undefined, __wi: undefined, title: T[k][i % T[k].length], detail: "", orig: "", own: undefined, untr: false, notext: false, url: u, img: "https://pic.test/" + k + "/" + i + ".jpg",
        ts: iso(ms), issued: iso(ms), place: "", prov: "", lat: null, lon: null, prec: "", type: "report", src: { ...seed.src, name: "Outlet " + rows.length, url: u }, news: true, social: false }); } };
    plant("cuba", 45, 5, 1); plant("ship", 25, 36, 12); plant("leb", 25, 34, 17);
    const planted = rows.slice(); // then older records of no shared words, so that "Cuba" is no commoner here than on the real page
    for (let i = 0; i < 4500; i++) rows.push({ ...rows[0], id: "fill-" + i, __rk: "fill-" + i, title: `fillera${i} fillerb${i} fillerc${i}`, url: "https://fill.test/" + i, img: "", news: false, ts: iso(now - 20 * 864e5), issued: iso(now - 20 * 864e5) });
    for (let i = 0; i < 20; i++) { const R = window.TSAP.records; R.length = 0; rows.forEach((r) => R.push(r)); if (window.OSAP_EVENTS.list().some((e) => /^https:\/\/o\d+\.test\//.test(e.reports[0].url))) break; await new Promise((r) => setTimeout(r, 400)); }
    const chained = window.OSAP_EVENTS.list().filter((e) => e.reports.length >= 2), kinds = (e) => new Set(e.reports.map((r) => r.url.split("/").pop())).size;
    const st = (k, n) => { const L = planted.filter((r) => r.url.endsWith("/" + k)); return { id: k, t: T[k][0], u: L[0].url, s: "x", d0: L[L.length - 1].ts, d: L[0].ts, n, v: n, vs: 0, k: { state: 0, public: 0, other: n }, o: { dom: n, out: 0, unk: 0 }, src: L.map((r) => [r.src.name, "other", "dom", "us", r.ts, r.url, r.title, 0, 0]) }; };
    const out = [];
    for (const cover of [false, true]) { // without Story coverage's file (a Free account) and with it
      window.OSAP_STORIES = cover ? { schema: "osap-stories/1", cc: "us", hours: 72, stories: [st("cuba", 45), st("ship", 25), st("leb", 25)] } : null;
      window.OSAP_TODAY.hide(); window.OSAP_TODAY.show(); await new Promise((r) => setTimeout(r, 1500));
      out.push([...document.querySelectorAll(".tdnews .tdst")].map((a) => ({ t: a.querySelector(".tdsth").textContent, u: (a.querySelector("a.tdsrcl") || {}).href || "", pic: (/pic\.test\/(\w+)/.exec(a.innerHTML) || [])[1] || "", bar: (/^(\d+) outlets/.exec((a.querySelector(".tdcovt") || {}).textContent || "") || [])[1] || "" })).filter((x) => /\.test\//.test(x.u))); // the feeds that fill a short list are not planted
    }
    return { T, big: Math.max(...chained.map((e) => e.reports.length)), mixed: Math.max(...chained.map(kinds)), out };
  });
  const kind = (t) => Object.keys(got.T).find((k) => got.T[k].includes(t)) || "?", N = { cuba: "45", ship: "25", leb: "25" };
  ok(got.big > 80 && got.mixed > 1, `the planted reports do chain into one event over 80 reports long (${got.big} reports, ${got.mixed} events)`);
  got.out.forEach((L, i) => {
    const tag = i ? "with Story coverage" : "without Story coverage";
    ok(L.length >= 2 && L.every((x) => kind(x.t) !== "?" && x.u.endsWith("/" + kind(x.t)) && (!x.pic || x.pic === kind(x.t))), `${tag}: each headline, link and picture are of one event (${L.map((x) => kind(x.t) + "/" + x.u.split("/").pop() + "/" + x.pic).join(" ")})`);
    if (i) ok(L[0] && kind(L[0].t) === "cuba", `${tag}: the most reported event leads under its own headline ("${L[0] && L[0].t}")`);
    if (i) ok(L.every((x) => x.bar === N[kind(x.t)]) && new Set(L.map((x) => kind(x.t))).size === L.length, `${tag}: the outlet count is that event's, and each event is listed once (${L.map((x) => kind(x.t) + ":" + x.bar).join(" ")})`);
  });
  ok(errors.length === 0, "no page errors" + (errors.length ? ": " + errors.join(" | ") : ""));
  await ctx.close();
}

// ---------- ordinary accounts, through the real gate ----------
gate = true;
await Promise.all([["free", "#us/timeline"], ["free", "#ww/timeline"], ["mid", "#us/timeline"]].map(async ([plan, hash]) => {
  const { ctx, p, errors } = await open(hash, "tok-" + plan, PHONE), tag = `${plan} account, ${hash.slice(1, 3)}`;
  await p.waitForFunction(() => document.querySelector(".tdnews .tdtag.brk"), null, { timeout: 30000 }).catch(() => {});
  await p.waitForFunction(() => document.documentElement.getAttribute("data-osap-tier"), null, { timeout: 15000 }).catch(() => {});
  const s = await p.evaluate(() => ({ tier: document.documentElement.getAttribute("data-osap-tier"), staff: !!(window.OSAP_TIER && (window.OSAP_TIER.staff() || window.OSAP_TIER.owner())),
    first: (document.querySelector(".tdnews .tdst .tdsth") || {}).textContent, brk: (document.querySelector(".tdnews .tdst .tdtag.brk") || {}).textContent }));
  ok(s.tier === (plan === "mid" ? "full" : plan) && !s.staff && s.first === "Planted strike on a harbour" && /^Breaking/.test(s.brk || ""), `${tag}: the breaking story leads with its tag ${JSON.stringify(s)}`);
  ok(errors.length === 0, `${tag}: no page errors` + (errors.length ? ": " + errors.join(" | ") : ""));
  await ctx.close();
}));
closing = true; await browser.close(); server.close();
if (fails) { console.log(fails + " FAILED"); process.exit(1); }
console.log("all passed");
