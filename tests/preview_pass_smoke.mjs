// Headless check of the preview pass (tools/preview_pass.mjs, assets/osap-tier.js, netlify/functions/osap-preview-pass.mjs)
// across the two real addresses: the live site and a deploy preview. Playwright answers both from this stand-in for Netlify
// (the real edge gate, account and preview-pass functions; Identity and GitHub are stand-ins), so the page runs with its own
// host checks unchanged. Checked: the owner opens a preview signed in with no typing and the live sign-in still works; the
// preview keeps no refresh token and its address no token; a Full account that is not the owner, a fork's pull request and
// a GitHub check that cannot run all leave the preview signed out with a plain reason, with no loop; the live site signed out
// asks for its own sign-in once and then passes it; a pass that ran out comes round again by itself; a crafted back path
// cannot leave the preview; and a signed-out visitor still gets 401 for every data file and 404 for locked files.
// Run from the repo root: node tests/preview_pass_smoke.mjs   (needs the playwright package and Chromium)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
import { lockedAsset } from "../tools/locked.mjs";
import { TERMS_VERSION } from "../tools/terms.mjs";
import { REPO } from "../tools/preview_pass.mjs";

const LIVE = "https://osap.axiom-intelligence-systems.com", PRV = (n) => "https://deploy-preview-" + n + "--axiom-osap.netlify.app";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".webmanifest": "application/manifest+json" };
const root = process.cwd();
const users = { "t.owner.s": { id: "u1", email: "owner@test", roles: ["owner"] }, "t.full.s": { id: "u2", email: "full@test", roles: ["full"] } };
const PW = { "owner@test": ["password1", "t.owner.s"], "full@test": ["password1", "t.full.s"] };
const ALIAS = {}; let mint = 0;
const asUser = (w) => ({ id: w.id, email: w.email, confirmed_at: "2026-10-01T00:05:00Z", app_metadata: { roles: w.roles, osap_terms: { version: TERMS_VERSION, at: "2026-10-01T00:00:00Z" } } });
const PRS = { 7: { head: { repo: { full_name: REPO, fork: false } }, base: { repo: { full_name: REPO } } },
  8: { head: { repo: { full_name: "stranger/AXIOM-APSAP", fork: true } }, base: { repo: { full_name: REPO } } } }; // 9: GitHub down
const passCalls = [];
async function file(res, p) {
  try { const body = await readFile(join(root, p)); res.writeHead(200, { "Content-Type": TYPES[extname(p)] || "application/octet-stream" }); res.end(body); }
  catch { res.writeHead(404); res.end(); }
}
async function send(res, r) { const h = {}; r.headers.forEach((v, k) => { h[k] = v; }); res.writeHead(r.status, h); res.end(Buffer.from(await r.arrayBuffer())); }
const body = (req) => new Promise((r) => { let s = ""; req.on("data", (c) => (s += c)); req.on("end", () => r(s)); });
const json = (res, st, o) => { res.writeHead(st, { "content-type": "application/json" }); res.end(JSON.stringify(o)); };
const tokUser = (t) => users[t] || users[ALIAS[t]];
const server = createServer(async (req, res) => {
  const u = new URL(req.url, "http://x"), p = normalize(decodeURIComponent(u.pathname)).replace(/^([/\\])+/, "") || "index.html";
  const host = req.headers["x-site"] || base;
  if (p.startsWith("AXIOM-APSAP/")) return file(res, p.slice("AXIOM-APSAP/".length));
  const R = new Request(host + "/" + req.url.replace(/^\/+/, ""), { method: req.method, headers: req.headers, body: /GET|HEAD/.test(req.method) ? undefined : await body(req) });
  if (p.startsWith(".netlify/identity/")) { // one Identity for the site: the live site and its previews share it, as on Netlify
    const what = p.slice(".netlify/identity/".length);
    if (what === "user") { const w = tokUser(String(req.headers.authorization || "").replace(/^Bearer /, "")); return w ? json(res, 200, asUser(w)) : json(res, 401, {}); }
    if (what === "token") {
      const f = new URLSearchParams(await R.text());
      let t = null;
      if (f.get("grant_type") === "password") { const e = PW[f.get("username")]; t = e && e[0] === f.get("password") ? e[1] : null; }
      else { const rt = f.get("refresh_token"); const b = users[rt] ? rt : ALIAS[rt]; if (b && !ALIAS["used:" + rt]) { ALIAS["used:" + rt] = 1; t = b + "n" + ++mint; ALIAS[t] = b; } } // a refresh token works once
      return t ? json(res, 200, { access_token: t, refresh_token: t, expires_in: 3600 }) : json(res, 400, { error: "invalid_grant", error_description: "Invalid Refresh Token" });
    }
    return json(res, 404, {});
  }
  if (p === "api/osap-account") return send(res, await ACCOUNT(R));
  if (p === "api/osap-preview-pass") { passCalls.push(host); return send(res, await PASS(R)); }
  if (/^api\//.test(p)) return json(res, 404, {});
  if (lockedAsset(p)) { const w = tokUser((/nf_jwt=([^;]+)/.exec(req.headers.cookie || "") || [])[1]); if (!w || !w.roles.includes("owner")) { res.writeHead(404); res.end(); return; } }
  if (/^(data|source)\//.test(p)) { const r = await GATE(R); if (r) return send(res, r); return file(res, p); }
  return file(res, p);
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const base = `http://127.0.0.1:${server.address().port}`;
const env = { OSAP_DATA_ORIGIN: base + "/AXIOM-APSAP", OSAP_OWNERS: "", OSAP_EARLY_ACCESS: "off" };
globalThis.Netlify = { env: { get: (k) => env[k] } };
const GATE = (await import("../netlify/edge-functions/osap-data.js")).default;
const ACCOUNT = (await import("../netlify/functions/osap-account.mjs")).default;
const passFn = await import("../netlify/functions/osap-preview-pass.mjs"), PASS = passFn.default;
passFn.useFetch(async (url, opt) => {
  const m = /api\.github\.com\/repos\/[^/]+\/[^/]+\/pulls\/(\d+)$/.exec(String(url));
  if (m) { if (m[1] === "9") throw new Error("offline"); return PRS[m[1]] ? new Response(JSON.stringify(PRS[m[1]])) : new Response("{}", { status: 404 }); }
  return fetch(String(url).replace(/^https:\/\/[^/]+/, base), opt); // Identity, on this stand-in
});
// the account function asks Identity at the request's own address: send it here too
const realFetch = globalThis.fetch;
globalThis.fetch = (url, opt) => realFetch(typeof url === "string" || url instanceof URL ? String(url).replace(/^https:\/\/(osap\.axiom-intelligence-systems\.com|deploy-preview-\d+--axiom-osap\.netlify\.app)/, base) : url, opt);

const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
/** a phone: one browser with its own storage for each address; `seed` signs the live site in (or a preview, with a pass) */
async function phone(seed = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1200, height: 860 }, serviceWorkers: "block" });
  const navs = [];
  await ctx.route(/^https:\/\/(osap\.axiom-intelligence-systems\.com|deploy-preview-\d+--axiom-osap\.netlify\.app)\//, async (route) => {
    const rq = route.request(), u = new URL(rq.url());
    const r = await realFetch(base + u.pathname + u.search, { method: rq.method(), headers: { ...(await rq.allHeaders()), "x-site": u.origin }, body: rq.postDataBuffer() || undefined, redirect: "manual" });
    const h = {}; r.headers.forEach((v, k) => { if (k !== "content-encoding" && k !== "content-length") h[k] = v; });
    await route.fulfill({ status: r.status, headers: h, body: Buffer.from(await r.arrayBuffer()) });
  });
  await ctx.route(/^https?:\/\/(?!osap\.axiom-intelligence-systems\.com|deploy-preview-\d+--axiom-osap\.netlify\.app)/, (r) => r.abort());
  await ctx.addInitScript({ content: "(" + function (seed) {
    if (sessionStorage.getItem("t-seeded")) return; sessionStorage.setItem("t-seeded", "1");
    const s = seed[location.origin]; if (!s) return;
    localStorage.setItem("osap-auth", JSON.stringify({ access_token: s.tok, refresh_token: s.rt, until: Date.now() + s.left, pass: s.pass })); document.cookie = "nf_jwt=" + s.tok + "; path=/";
  }.toString() + ")(" + JSON.stringify(seed) + ")" });
  const p = await ctx.newPage(), errors = [];
  p.on("pageerror", (e) => errors.push(String(e.message).split("\n")[0]));
  p.on("framenavigated", (f) => { if (f === p.mainFrame()) navs.push(f.url()); });
  return { ctx, p, navs, errors };
}
const settle = (p, ms = 9000) => p.waitForTimeout(ms);
const wall = (p) => p.evaluate(() => { const d = document.getElementById("tierdlg"); return d && !d.hidden ? d.textContent : null; }).catch(() => null);
const auth = (p) => p.evaluate(() => JSON.parse(localStorage.getItem("osap-auth") || "null"));
const at = (p) => p.url().split("#")[0];
const st = (p, path) => p.evaluate((u) => fetch(u).then((r) => r.status), path);
const LIVE_OWNER = { [LIVE]: { tok: "t.owner.s", rt: "t.owner.s", left: 3000e3 } };

// 1. the owner, signed in on the live site, opens a preview: it opens signed in, with no typing
{
  const { ctx, p, navs, errors } = await phone(LIVE_OWNER);
  await p.goto(PRV(7) + "/?tab=th"); await settle(p);
  const a = await auth(p), w = await wall(p);
  ok(at(p) === PRV(7) + "/?tab=th" && !/osap-pass/.test(p.url()), "owner: back on the preview, on the page asked for, token gone from the address: " + p.url());
  ok(!w, "owner: no sign-in screen on the preview " + (w || "").slice(0, 80));
  ok(await p.evaluate(() => window.OSAP_TIER.signedIn() && window.OSAP_TIER.owner() && window.OSAP_TIER.tier() === "full"), "owner: the preview is signed in as the owner, Full");
  ok(a && a.pass === 1 && !a.refresh_token && a.until - Date.now() > 2400e3, "owner: the preview keeps the access token only (no refresh token), for most of an hour " + JSON.stringify(a && { ...a, access_token: a.access_token.slice(0, 9), left: a.until - Date.now() }));
  { const s1 = await st(p, "data/live/news.js"), s2 = await st(p, "data/live/ucdp.js"); ok(s1 === 200 && s2 === 200, "owner: free and Full data open on the preview " + s1 + " " + s2); }
  ok((await st(p, "assets/osap-rfi.js")) === 200, "owner: an owner-only locked file opens on the preview for the owner");
  ok(navs.filter((u) => u.startsWith(LIVE + "/?osap-preview=")).length === 1, "owner: one trip to the live site " + JSON.stringify(navs.map((u) => u.slice(0, 60))));
  ok(errors.length === 0, "owner: no page errors " + errors.join(" | "));
  // the live site's own sign-in is untouched: its refresh token still works
  const lp = await ctx.newPage(); await lp.goto(LIVE + "/"); await settle(lp, 6000);
  const la = await auth(lp);
  const renewed = await lp.evaluate((rt) => fetch("/.netlify/identity/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: "grant_type=refresh_token&refresh_token=" + encodeURIComponent(rt) }).then((r) => r.status), la.refresh_token);
  ok(la && la.refresh_token && renewed === 200, "owner: the live site's refresh token was never used by the preview and still renews");
  ok(!(await wall(lp)) && !/osap-preview/.test(lp.url()), "owner: the live site stays signed in, with no preview request left over");
  await ctx.close();
}
// 2. a Full account that is not the owner: refused, the preview signs in as usual, no loop
{
  const { ctx, p, navs } = await phone({ [LIVE]: { tok: "t.full.s", rt: "t.full.s", left: 3000e3 } });
  await p.goto(PRV(7) + "/"); await settle(p);
  const w = await wall(p);
  ok(p.url().startsWith(PRV(7)) && w && /only for the owner's account/.test(w), "not the owner: back on the preview's sign-in screen with the reason " + (w || "").slice(0, 120));
  ok(!(await auth(p)), "not the owner: no token reached the preview");
  { const pp = await ctx.newPage(); await pp.goto(PRV(7) + "/terms.html").catch(() => {}); const s0 = await st(pp, "data/live/news.js"); ok(s0 === 401, "not the owner: the preview's data stays refused at the gate (401) " + s0); await pp.close(); }
  await settle(p, 3000);
  ok(navs.filter((u) => u.startsWith(LIVE + "/?osap-preview=")).length === 1, "not the owner: no loop (one trip)");
  await ctx.close();
}
// 3. the owner on a fork's pull request, and when GitHub cannot be asked: no token goes to the preview
for (const [n, re, what] of [[8, /not from a pull request on the OSAP repository/, "a fork's PR"], [9, /Could not check this preview/, "GitHub unreachable"]]) {
  const { ctx, p } = await phone(LIVE_OWNER);
  await p.goto(PRV(n) + "/"); await settle(p);
  const w = await wall(p);
  ok(p.url().startsWith(PRV(n)) && w && re.test(w) && !(await auth(p)), "owner, " + what + ": refused with the reason, no token on the preview " + (w || "").slice(0, 100));
  await ctx.close();
}
// 4. the live site signed out: it asks for its own sign-in once, then passes it on
{
  const { ctx, p } = await phone({});
  await p.goto(PRV(7) + "/?x=1"); await settle(p);
  const w = await wall(p);
  ok(p.url().startsWith(LIVE + "/") && !/osap-preview/.test(p.url()) && w && /preview 7 opens signed in as you/.test(w), "live signed out: the live sign-in screen says why " + p.url() + " " + (w || "").slice(0, 80));
  await p.fill('#tierdlg input[name="email"]', "owner@test"); await p.fill('#tierdlg input[name="password"]', "password1");
  await p.click('#tierdlg button[type="submit"]');
  await settle(p, 14000);
  ok(at(p) === PRV(7) + "/?x=1" && !(await wall(p)) && (await p.evaluate(() => window.OSAP_TIER.owner())), "live signed out: after signing in there once, the preview opens signed in " + p.url());
  // a second preview needs nothing typed at all
  await p.goto(PRV(77777).replace("77777", "7") + "/?y=2"); await settle(p, 6000);
  ok(!(await wall(p)), "the same preview again: already signed in");
  await ctx.close();
}
// 5. a pass that runs out comes round again by itself
{
  const { ctx, p, navs } = await phone({ ...LIVE_OWNER, [PRV(7)]: { tok: "t.owner.s", rt: undefined, left: 30e3, pass: 1 } });
  await p.goto(PRV(7) + "/"); await settle(p, 12000);
  const a = await auth(p);
  ok(navs.some((u) => u.startsWith(LIVE)) && at(p) === PRV(7) + "/" && a && a.pass === 1 && a.until - Date.now() > 2400e3 && !(await wall(p)), "a pass about to run out: fetched again from the live site, still signed in " + JSON.stringify({ navs: navs.map((u) => u.slice(0, 70)), a: a && { ...a, left: a.until - Date.now() }, url: p.url() }));
  await ctx.close();
}
// 6. a crafted request cannot send the token anywhere but the preview's own pages
{
  const { ctx, p } = await phone(LIVE_OWNER);
  await p.goto(LIVE + "/?osap-preview=7&osap-back=" + encodeURIComponent("//evil.test/x")); await settle(p);
  ok(at(p) === PRV(7) + "/", "a // back path lands on the preview's start page, not another host: " + p.url());
  await ctx.close();
  const b = await phone(LIVE_OWNER);
  await b.p.goto(LIVE + "/?osap-preview=" + encodeURIComponent("7.evil.test") + "&osap-back=/"); await settle(b.p, 6000);
  ok(b.p.url().startsWith(LIVE + "/") && !/osap-pass/.test(b.navs.join(" ")), "a preview number that is not a number: ignored, nothing sent");
  await b.ctx.close();
}
// 7. a signed-out visitor to a preview (no live sign-in, nothing typed) still gets nothing
{
  const { ctx, p } = await phone({});
  await p.goto(PRV(7) + "/"); await settle(p, 4000);
  const pp = await ctx.newPage(); await pp.goto(PRV(7) + "/terms.html").catch(() => {});
  ok((await st(pp, "data/live/news.js")) === 401 && (await st(pp, "assets/osap-rfi.js")) === 404 && (await st(pp, "data/live/ucdp.js")) === 401, "signed out on a preview: data 401, locked file 404");
  await ctx.close();
}
ok(passCalls.every((h) => h === LIVE), "the pass is only ever asked for from the live site " + JSON.stringify([...new Set(passCalls)]));
await browser.close(); server.close();
console.log(fails ? fails + " failed" : "all passed");
process.exit(fails ? 1 : 0);
