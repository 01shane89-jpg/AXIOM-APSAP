// Headless check of the paywall on a stand-in for the Netlify site (assets/osap-tier.js, netlify/): the page with no gate
// (GitHub Pages) is unchanged; signed out it shows a sign-in screen that cannot be closed and every data file is refused;
// signing in there with a paid plan (an old Mid account, which has Full) reloads with its tools and data; a Free account has locks on every paid tool
// tools, and a locked tool opens Plan and sign-in; a Full plan opens everything; only the owner's account has Settings > Users.
// Then each sign-in step: wrong password, used email, new account, Forgot password, the reset link (signed out, reloaded,
// expired), Change password, sign out, renewing with no connection or a refused token, and the move from GitHub Pages.
// The real edge gate, account and users functions run here; Netlify Identity (and its admin API) is a stand-in.
// Run from the repo root: node tests/tier_smoke.mjs   (needs the playwright package and Chromium)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
import { lockedAsset } from "../tools/locked.mjs";
import { PRICES, BUSINESS } from "../tools/tiers.mjs";
import { TERMS_VERSION } from "../tools/terms.mjs"; // every account here has agreed to the Terms, so OSAP opens without the Terms screen
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".webmanifest": "application/manifest+json" };
const root = process.cwd();
const uid = (n) => "00000000-0000-4000-8000-00000000000" + n;
const users = {
  "tok-free": { id: uid(1), email: "free@test", roles: [] }, "tok-mid": { id: uid(2), email: "mid@test", roles: ["mid"] },
  "tok-full": { id: uid(3), email: "full@test", roles: ["full"] }, "tok-owner": { id: uid(4), email: "owner@test", roles: ["owner"] },
  "tok-boss": { id: uid(5), email: "boss@test", roles: [] }, // the owner named in OSAP_OWNERS, with no role (as owner's account is)
  "tok-early": { id: uid(6), email: "early@test", roles: [] }, // a Free account, seen only while early access is on
};
const PASSWORDS = { "mid@test": "tok-mid", "full@test": "tok-full", "free@test": "tok-free" };
const PW = { "mid@test": "password1", "full@test": "password1", "free@test": "password1" }; // each account's password
const recovered = [], signups = [], signupTerms = [];
const ALIAS = {}; let mint = 0; // a renewed token is a new string for the same account, as Identity's are
const meta = {}; // app_metadata as the admin API holds it, by user id
for (const t in users) meta[users[t].id] = { roles: users[t].roles, osap_terms: { version: TERMS_VERSION, at: "2026-10-01T00:00:00Z" } };
const asAdmin = (who) => ({ id: who.id, email: who.email, created_at: "2026-10-01T00:00:00Z", confirmed_at: "2026-10-01T00:05:00Z", last_sign_in_at: "2026-10-18T00:00:00Z", app_metadata: meta[who.id] });
let gate = true, base = "";
async function file(res, p) {
  try { const body = await readFile(join(root, p)); res.writeHead(200, { "Content-Type": TYPES[extname(p)] || "application/octet-stream" }); res.end(body); }
  catch { res.writeHead(404); res.end(); }
}
async function send(res, r) {
  const h = {}; r.headers.forEach((v, k) => { h[k] = v; });
  res.writeHead(r.status, h); res.end(Buffer.from(await r.arrayBuffer()));
}
const body = (req) => new Promise((r) => { let s = ""; req.on("data", (c) => (s += c)); req.on("end", () => r(s)); });
// The live site's own browser protections (the "/*" block of netlify.toml), sent with every response here too
const SITE_HEADERS = [...(/for = "\/\*"\s+\[headers\.values\]\n([^[]*)/.exec(await readFile(join(root, "netlify.toml"), "utf8")) || ["", ""])[1].matchAll(/^\s*([\w-]+) = "(.*)"$/gm)].map((m) => [m[1], m[2]]);
const server = createServer(async (req, res) => {
  for (const [k, v] of SITE_HEADERS) res.setHeader(k, v);
  const u = new URL(req.url, "http://x"), p = normalize(decodeURIComponent(u.pathname)).replace(/^([/\\])+/, "") || "index.html";
  // GitHub Pages, where the gate fetches the data from
  if (p.startsWith("AXIOM-APSAP/")) return file(res, p.slice("AXIOM-APSAP/".length));
  if (!gate) return file(res, p);
  const R = new Request(base + req.url.slice(1), { method: req.method, headers: req.headers, body: /GET|HEAD/.test(req.method) ? undefined : await body(req) });
  if (p.startsWith(".netlify/identity/")) {
    const what = p.slice(".netlify/identity/".length);
    if (what === "user") {
      const t = (req.headers.authorization || "").replace(/^Bearer /, ""), who = users[t] || users[ALIAS[t]];
      if (!who) { res.writeHead(401); res.end("{}"); return; }
      if (req.method === "PUT") { const b = JSON.parse(await R.text()); if (b.password) PW[who.email] = b.password; }
      res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify(asAdmin(who))); return;
    }
    // the admin API the functions use (the operator token is Netlify's own, never the page's)
    if (what.startsWith("admin/users")) {
      if (req.headers.authorization !== "Bearer op-token") { res.writeHead(401); res.end("{}"); return; }
      const id = what.split("/")[2], who = Object.values(users).find((x) => x.id === id);
      res.writeHead(200, { "content-type": "application/json" });
      if (!id) { res.end(JSON.stringify({ users: Object.values(users).map(asAdmin) })); return; }
      if (req.method === "PUT") { const b = JSON.parse(await R.text()); if (b.app_metadata) meta[id] = b.app_metadata; }
      res.end(JSON.stringify(asAdmin(who))); return;
    }
    // the link in the confirmation or reset email: a one-time token that signs the account in
    if (what === "verify") {
      const b = JSON.parse(await R.text());
      if (!((b.token === "conf-free" && b.type === "signup") || (b.token === "rec-free" && b.type === "recovery"))) { res.writeHead(422, { "content-type": "application/json" }); res.end(JSON.stringify({ msg: "Invalid token" })); return; }
      res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify({ access_token: "tok-free", refresh_token: "tok-free", expires_in: 3600 })); return;
    }
    if (what === "recover") { recovered.push(JSON.parse(await R.text()).email); res.writeHead(200, { "content-type": "application/json" }); res.end("{}"); return; }
    if (what === "signup") {
      const b = JSON.parse(await R.text()); signups.push(b.email); signupTerms.push((b.data || {}).osap_terms || null);
      if (PW[b.email]) { res.writeHead(400, { "content-type": "application/json" }); res.end(JSON.stringify({ code: 400, msg: "A user with this email address has already been registered" })); return; }
      res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify({ id: uid(9), email: b.email })); return;
    }
    if (what === "token") {
      const f = new URLSearchParams(await R.text()), pw = f.get("grant_type") === "password";
      const rt = f.get("refresh_token"), base = users[rt] ? rt : ALIAS[rt];
      let t = pw ? (PW[f.get("username")] === f.get("password") ? PASSWORDS[f.get("username")] : null) : (base ? base : null);
      if (!pw && t) { t = base + "~" + ++mint; ALIAS[t] = base; }
      if (!t) { res.writeHead(400, { "content-type": "application/json" }); res.end(JSON.stringify({ error: "invalid_grant", error_description: pw ? "No user found with that email, or password invalid." : "Invalid Refresh Token" })); return; }
      res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify({ access_token: t, refresh_token: t, expires_in: 3600 })); return;
    }
    res.writeHead(404); res.end("{}"); return;
  }
  if (p === "api/osap-account") return send(res, await ACCOUNT(R));
  if (p === "api/osap-users") return send(res, await USERS(R));
  if (p === "api/osap-codes") return send(res, await CODES(R));
  if (p === "api/osap-reviews") return send(res, await REVIEWS(R));
  if (p === "api/osap-qa") return send(res, await QA(R));
  if (p === "api/osap-delete-account") return send(res, await DELETE(R));
  // the owner-only app files (netlify/edge-functions/osap-locked.js): 404 for every account but the owner's, as on the live site
  if (lockedAsset(p)) {
    const t = (/nf_jwt=([^;]+)/.exec(req.headers.cookie || "") || [])[1], who = users[t] || users[ALIAS[t]];
    if (!who || !(who.roles.includes("owner") || who.email === "boss@test")) { res.writeHead(404); res.end(); return; }
  }
  if (/^(data|source)\//.test(p)) {
    const r = await GATE(R);
    if (r) return send(res, r);
    return file(res, p); // the free proxy in netlify.toml
  }
  return file(res, p);
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
base = `http://127.0.0.1:${server.address().port}/`;
// early access (tools/owner.mjs) is off for every step but the last, which turns it on
const env = { OSAP_DATA_ORIGIN: base + "AXIOM-APSAP", OSAP_OWNERS: "boss@test", OSAP_EARLY_ACCESS: "off" };
globalThis.Netlify = { env: { get: (k) => env[k] } };
globalThis.netlifyIdentityContext = { url: base + ".netlify/identity", token: "op-token" };
const GATE = (await import("../netlify/edge-functions/osap-data.js")).default;
const ACCOUNT = (await import("../netlify/functions/osap-account.mjs")).default;
const USERS = (await import("../netlify/functions/osap-users.mjs")).default;
const codesFn = await import("../netlify/functions/osap-codes.mjs"), CODES = codesFn.default;
const codeStore = (await import("./codes_store.mjs")).memoryStore(); codesFn.useStore(() => codeStore);
const auditStore = (await import("./codes_store.mjs")).memoryStore(); codesFn.useAuditStore(() => auditStore); // the owner's code changes are audited (Blobs "osap-admin")
const reviewsFn = await import("../netlify/functions/osap-reviews.mjs"), REVIEWS = reviewsFn.default;
const reviewStore = (await import("./codes_store.mjs")).memoryStore(); reviewsFn.useStore(() => reviewStore);
const qaFn = await import("../netlify/functions/osap-qa.mjs"), QA = qaFn.default;
const qaStore = (await import("./codes_store.mjs")).memoryStore(); qaFn.useStore(() => qaStore);
const delFn = await import("../netlify/functions/osap-delete-account.mjs"), DELETE = delFn.default;
const delStores = { teams: (await import("./codes_store.mjs")).memoryStore(), cases: (await import("./codes_store.mjs")).memoryStore(), deletions: (await import("./codes_store.mjs")).memoryStore() };
const deletedIds = [];
delFn.useStores(() => delStores); delFn.useEnv((k) => env[k]);
delFn.useIdentity(() => ({ deleteUser: async (id) => { deletedIds.push(id); for (const t in users) if (users[t].id === id) delete users[t]; } }));
delFn.useWho(async (req) => { const t = (req.headers.get("authorization") || "").replace(/^Bearer /, ""); return users[t] || users[ALIAS[t]] || null; });

const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
ok(["X-Frame-Options", "Referrer-Policy", "X-Content-Type-Options", "Content-Security-Policy"].every((k) => SITE_HEADERS.some((h) => h[0] === k)), "every page here carries the live site's browser protections from netlify.toml");
async function open(token, path = "", until = 3600e3, rt, viewport = { width: 1400, height: 900 }) {
  const ctx = await browser.newContext({ viewport, serviceWorkers: "block" });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  const refused = [], errors = [];
  if (token) await ctx.addInitScript({ content: "if(!sessionStorage.getItem('t-seeded')&&window.name!=='t-seeded')try{sessionStorage.setItem('t-seeded','1');localStorage.setItem('osap-auth',JSON.stringify({access_token:'" + token + "',refresh_token:'" + (rt || token) + "',until:Date.now()+" + until + "}));document.cookie='nf_jwt=" + token + "; path=/'}catch(e){}" });
  const p = await ctx.newPage();
  p.on("pageerror", (e) => errors.push(String(e.stack || e.message).split("\n").slice(0, 2).join(" ")));
  p.on("response", (r) => { if (r.status() === 402 || r.status() === 401) refused.push(r.status() + " " + r.url().slice(base.length)); });
  await p.goto(base + path); await p.waitForTimeout(6000);
  return { ctx, p, refused, errors };
}
const state = (p) => p.evaluate(() => ({
  on: !!(window.OSAP_TIER && window.OSAP_TIER.on()), tier: document.documentElement.getAttribute("data-osap-tier"),
  locked: Array.prototype.map.call(document.querySelectorAll("#atk-tools [data-tier-need]"), (b) => (b.hasAttribute("data-o3d") ? "3d" : b.getAttribute("data-atk"))),
}));
const wall = (p) => p.evaluate(() => { const d = document.getElementById("tierdlg"); return d && !d.hidden ? { cls: d.className, text: d.textContent, x: !!d.querySelector(".x") } : null; });
const asked = (p) => p.evaluate(() => { const d = document.querySelector("#tierdlg .trasked"); return d ? { h: d.querySelector("h3").textContent, price: d.querySelector(".trprice").textContent, text: d.textContent, links: [...d.querySelectorAll("a")].map((a) => [a.href, a.target, a.rel].join("|")) } : null; });
const get = (p, path) => p.evaluate((u) => fetch(u, { credentials: "same-origin" }).then((r) => r.status), path);

// 1. GitHub Pages (no gate): nothing changes
gate = false;
{
  const { ctx, p, errors } = await open();
  const s = await state(p);
  ok(!s.on && !s.tier && !s.locked.length, "Pages: no paywall, no locks " + JSON.stringify(s));
  ok(errors.length === 0, "Pages: no page errors " + errors.join(" | "));
  await ctx.close();
}
gate = true;
// 2. signed out on the Netlify site: the sign-in screen, and nothing loads
{
  const { ctx, p, refused, errors } = await open();
  const w = await wall(p);
  ok(w && /trwall/.test(w.cls) && /Sign in to OSAP/.test(w.text) && /beyond the headlines/.test(w.text) && /create a free account/.test(w.text) && !/Early access/.test(w.text) && !w.x, "signed out: the sign-in screen shows, with no close button " + JSON.stringify(w && { cls: w.cls, x: w.x, text: w.text.slice(0, 80) }));
  await p.mouse.click(5, 5); await p.keyboard.press("Escape"); await p.waitForTimeout(300);
  ok(!!(await wall(p)), "signed out: clicking outside or Escape does not close it");
  ok(await p.evaluate(() => { const d = document.getElementById("tierdlg"), b = d.querySelector(".cbox").getBoundingClientRect(); return !!d.querySelector(".trbrand img") && b.top > 16 && getComputedStyle(d).backgroundColor !== "rgb(11, 18, 32)"; }), "the sign-in screen shows the logo, in the middle, on the theme's page colour");
  ok(refused.some((u) => /^401 data\//.test(u)) && (await get(p, "data/live/news.js")) === 401 && (await get(p, "data/basemap/world-countries.js")) === 401, "signed out: free data (news, base map) refused with 401");
  ok((await p.evaluate(() => Array.prototype.map.call(document.querySelectorAll("#tierdlg .trlegal:not(.trgov) a"), (a) => a.getAttribute("href")).join())) === "terms.html,privacy.html,refunds.html", "the sign-in screen links the terms, privacy and refund pages");
  ok(await p.evaluate(() => { const g = document.querySelector("#tierdlg .trgov"); return !!g && /not a government app/.test(g.textContent) && !!g.querySelector('a[href="sources.html"]'); }), "the sign-in screen says it is not a government app and links the Government sources page (Google Play policy)");
  ok(errors.length === 0, "signed out: no page errors " + errors.join(" | "));
  errors.length = 0;
  await p.screenshot({ path: process.env.SHOT_DIR ? process.env.SHOT_DIR + "/tier-signin.png" : "/dev/null" }).catch(() => {});
  await p.click('#tierdlg [data-tr="signup"]');
  ok(/Create account/.test((await wall(p) || {}).text || ""), "the sign-in screen offers a new account");
  await p.click('#tierdlg [data-tr="signin"]');
  // sign in with a paid plan (an old Mid account: all of Full, tools/tiers.mjs LEGACY) on the sign-in screen: the page starts again, signed in
  await p.fill('#tierdlg input[name="email"]', "mid@test"); await p.fill('#tierdlg input[name="password"]', "password1");
  await Promise.all([p.waitForEvent("load", { timeout: 15000 }).catch(() => null), p.click('#tierdlg button[type="submit"]')]);
  await p.waitForTimeout(6000);
  const s2 = await state(p);
  ok(!(await wall(p)), "after sign-in: the sign-in screen is gone");
  ok(s2.tier === "full" && !s2.locked.length, "after sign-in (old Mid): Full, nothing locked " + JSON.stringify(s2));
  ok((await get(p, "data/live/news.js")) === 200 && (await get(p, "data/live/ucdp.js")) === 200 && (await get(p, "data/live/evsum.js")) === 200, "old Mid: news, conflict events and event summaries 200");
  ok(!(await p.evaluate(() => window.OSAP_TIER.owner())), "Mid: not the owner");
  ok(meta[uid(2)].osap_seen && meta[uid(2)].roles.join() === "mid", "Mid: last seen recorded, plan kept " + JSON.stringify(meta[uid(2)]));
  ok(Date.now() - Date.parse(meta[uid(2)].osap_signin || 0) < 120e3, "Mid: the sign-in on the sign-in screen is recorded as the last sign-in " + JSON.stringify(meta[uid(2)].osap_signin));
  await p.evaluate(() => window.OSAP_TIER.open()); await p.waitForTimeout(400);
  const dlg = await wall(p);
  ok(dlg && /Plan and sign-in/.test(dlg.text) && !/\bMid\b/.test(dlg.text) && dlg.x, "an old Mid account's Plan and sign-in shows Full, never Mid, and can be closed: " + (dlg ? dlg.text.slice(0, 90) : ""));
  await p.click("#tierdlg .x");
  ok(!(await wall(p)), "Plan and sign-in closes");
  ok(errors.length === 0, "Mid: no page errors " + errors.join(" | "));
  await ctx.close();
}
// 2b. the confirmation email's link signs the new account in, though the page's own scripts rewrite the address at start
{
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 }, serviceWorkers: "block" });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  const p = await ctx.newPage(), errors = [];
  p.on("pageerror", (e) => errors.push(String(e.message)));
  await p.goto(base + "#confirmation_token=conf-free"); await p.waitForTimeout(9000);
  const s = await state(p);
  ok(!(await wall(p)) && s.tier === "free" && (await get(p, "data/live/news.js")) === 200, "confirmation link: signed in, no sign-in screen, data loads " + JSON.stringify(s));
  ok(!/confirmation_token/.test(await p.evaluate(() => location.href)), "confirmation link: the token is taken out of the address");
  await ctx.close();
}
// 2c. the link opened where another account was signed in (owner 2026-12-23: a new Free account confirmed in a browser where
// the owner was signed in kept the owner's QA button): the page starts again for the new account, nothing of the first stays
{
  const { ctx, p, errors } = await open("tok-owner", "#confirmation_token=conf-free");
  await p.waitForTimeout(6000);
  const s = await state(p), d = await wall(p);
  const r = await p.evaluate(() => ({ fab: !!document.getElementById("osap-qa-fab"), owner: !!(window.OSAP_TIER && window.OSAP_TIER.owner && window.OSAP_TIER.owner()),
    qa: window.OSAP_TIER && window.OSAP_TIER.qa(), staff: window.OSAP_TIER && window.OSAP_TIER.staff(), acct: window.OSAP_TIER && window.OSAP_TIER.account() }));
  ok(s.tier === "free" && !r.fab && !r.owner && !r.qa && !r.staff, "confirmation link over the owner's sign-in: Free, no QA button, no owner or staff tools " + JSON.stringify({ s, r }));
  ok(!!d && /Email confirmed\. You are signed in\./.test(d.text), "confirmation link over another sign-in: says the email is confirmed after the restart");
  ok(errors.length === 0, "confirmation link over another sign-in: no page errors " + errors.join(" | "));
  await ctx.close();
}
// 3. a Free account
{
  const { ctx, p, errors } = await open("tok-free");
  const s = await state(p);
  ok(!(await wall(p)) && s.on && s.tier === "free", "Free account: no sign-in screen, Free plan " + JSON.stringify(s));
  ok(["overlays", "route", "area", "evac", "comms", "3d", "mine"].every((k) => s.locked.includes(k)) && !s.locked.includes("today") && !s.locked.includes("weather") && !s.locked.includes("search"),
    "Free: paid tools locked, Today, Search and Weather open: " + s.locked.join(","));
  ok((await get(p, "data/live/news.js")) === 200 && (await get(p, "data/live/ucdp.js")) === 402, "Free: news 200, conflict events 402");
  await p.evaluate(() => document.querySelector('#atk-tools [data-atk="overlays"]').click()); await p.waitForTimeout(400);
  const dlg = await wall(p);
  ok(dlg && /needs the Full plan/.test(dlg.text) && /US\$100 a year/.test(dlg.text) && !/\bMid\b/.test(dlg.text) && /Paid plans open soon/.test(dlg.text) && /nobody is charged/.test(dlg.text) && !/14 days free/.test(dlg.text),
    "Free, no payments set up: a locked tool opens the plans with prices and says paid plans open soon, with no trial offered");
  const btns = await p.evaluate(() => [...document.querySelectorAll("#tierdlg .trplan button")].map((b) => b.textContent + (b.disabled ? ":off" : "") + (b.hasAttribute("data-tr-buy") ? ":buy" : "")));
  ok(btns.length === 1 && btns.every((b) => b === "Opens soon:off"), "Free, no payments set up: Full shows a turned-off Opens soon button, not a buy button " + JSON.stringify(btns));
  ok(await p.evaluate(() => !!document.querySelector('#tierdlg .trsoon a[href^="mailto:support@axiom-intelligence-systems.com"]')), "Free, no payments set up: an email link to hear when paid plans open");
  ok(!(await p.evaluate(() => !!document.querySelector("script[src*='paddle']"))), "Free, no payments set up: no outside checkout script is loaded");
  const om = await p.evaluate(() => { const o = document.getElementById("atk-om"); return !!(o && !o.hidden && o.offsetParent); });
  ok(!om, "the locked Overlays panel did not open");
  await p.screenshot({ path: process.env.SHOT_DIR ? process.env.SHOT_DIR + "/tier-plans.png" : "/dev/null" }).catch(() => {});
  ok(errors.length === 0, "Free: no page errors " + errors.join(" | "));
  await ctx.close();
}
// 3b. Today, signed in (owner 2026-12-06): the name and plan at the top, a tap opens the plans; a Settings gear opens the
// same Settings panel as the map's, over Today; Escape closes the panel, not Today. On a phone both fit the header.
for (const [tok, vp, tag] of [["tok-free", { width: 1400, height: 900 }, "desktop"], ["tok-free", { width: 390, height: 844 }, "phone"], ["tok-full", { width: 1400, height: 900 }, "Full"]]) {
  const { ctx, p, errors } = await open(tok, "", 3600e3, undefined, vp);
  /* Today opens on start (show() again is harmless); the header chip and gear are checked over it */
  await p.evaluate(() => window.OSAP_TODAY && window.OSAP_TODAY.show()); await p.waitForTimeout(400);
  const top = await p.evaluate(() => {
    const T = document.getElementById("today"), a = T && T.querySelector("[data-acct]"), g = T && T.querySelector("[data-tdset]");
    const box = (el) => { if (!el) return null; const r = el.getBoundingClientRect(); return { l: Math.round(r.left), r: Math.round(r.right), t: Math.round(r.top), h: Math.round(r.height) }; };
    const hd = T && T.querySelector("#td-head"), hb = hd ? hd.getBoundingClientRect() : null;
    return { today: !!(T && !T.hidden), acct: a ? a.textContent : null, up: !!(a && a.querySelector(".tdup")), a: box(a), g: box(g), gl: g ? g.getAttribute("aria-label") || g.textContent : null, sw: document.documentElement.scrollWidth, tw: T ? T.scrollWidth : 0, w: innerWidth,
      hd: hb ? { t: Math.round(hb.top), b: Math.round(hb.bottom) } : null, inHead: !!(hd && a && g && hd.contains(a) && hd.contains(g)), vh: innerHeight };
  });
  const free = tok === "tok-free";
  ok(top.today && top.acct === (free ? "freeFreeUpgrade" : "fullFull") && top.up === free, tag + " Today: the name and plan at the top" + (free ? ", with Upgrade" : ", no Upgrade on the top plan") + " " + JSON.stringify(top));
  // measured against the header itself, not a fixed pixel line: the rows above the chip come out taller on some machines
  // (CI on 12 Dec 2026 put both at 181 px on a 390 px phone, a cloud machine at 159 px, the old limit 160), so a fixed line failed
  // while the chip was still in the header. In the header, side by side, inside the screen, in the top third, 40 px tall or more.
  ok(top.a && top.g && top.inHead && top.hd && top.a.t >= top.hd.t && top.a.t + top.a.h <= top.hd.b + 1 && top.g.t + top.g.h <= top.hd.b + 1 && Math.abs(top.a.t - top.g.t) <= 4 &&
    top.a.t < top.vh / 3 && top.a.r <= top.w && top.g.r <= top.w && top.a.h >= 40 && top.g.h >= 40 && top.tw <= top.w,
    tag + " Today: the chip and the Settings gear sit in the header, inside the screen, 40 px tall or more " + JSON.stringify({ a: top.a, g: top.g, hd: top.hd }));
  if (process.env.SHOT_DIR) await p.screenshot({ path: process.env.SHOT_DIR + "/today-acct-" + tag + ".png" });
  await p.click("#today [data-acct]"); await p.waitForTimeout(300);
  const dlg = await wall(p);
  ok(dlg && /Plan and sign-in/.test(dlg.text) && (free ? !/\bMid\b/.test(dlg.text) && /Full/.test(dlg.text) : true), tag + " Today: tapping the chip opens Plan and sign-in with the plans");
  await p.click("#tierdlg .x"); await p.waitForTimeout(200);
  ok(!(await wall(p)) && (await p.evaluate(() => !document.getElementById("today").hidden)), tag + " Today: closing the plans leaves Today open");
  await p.click("#today [data-tdset]"); await p.waitForTimeout(300);
  const pop = await p.evaluate(() => {
    const P = document.getElementById("tidy-pop"); if (!P || P.hidden) return null;
    const r = P.getBoundingClientRect(), hit = document.elementFromPoint(r.left + r.width / 2, r.top + Math.min(r.height / 2, 60));
    const plan = P.querySelector('[data-tp="@plan"]');
    return { over: P.contains(hit), guide: !!P.querySelector('[data-tp="@guide"]'), plan: plan ? plan.textContent : null, exp: document.querySelector("#today [data-tdset]").getAttribute("aria-expanded"), r: Math.round(r.right), w: innerWidth };
  });
  ok(pop && pop.over && pop.guide && pop.exp === "true" && pop.r <= pop.w, tag + " Today: the gear opens Settings over Today, with the user guide " + JSON.stringify(pop));
  ok(pop && pop.plan === (free ? "Plan and sign-infree · Free plan. Upgrade" : "Plan and sign-infull · Full plan"), tag + " Settings: Plan and sign-in names the account and plan " + JSON.stringify(pop && pop.plan));
  if (process.env.SHOT_DIR) await p.screenshot({ path: process.env.SHOT_DIR + "/today-settings-" + tag + ".png" });
  await p.keyboard.press("Escape"); await p.waitForTimeout(300);
  ok(await p.evaluate(() => document.getElementById("tidy-pop").hidden && !document.getElementById("today").hidden), tag + " Today: Escape closes Settings and stays on Today");
  await p.click("#today [data-tdset]"); await p.waitForTimeout(200); await p.click("#today [data-tdset]"); await p.waitForTimeout(200);
  ok(await p.evaluate(() => document.getElementById("tidy-pop").hidden), tag + " Today: a second tap on the gear closes Settings");
  ok(errors.length === 0, tag + " Today account: no page errors " + errors.join(" | "));
  await ctx.close();
}
// 3c. the map's top bar, signed in (owner 2026-12-07: "i need the top bar to say the user signed in and what plan they are on"):
// the name and plan beside the gear, Upgrade below the top plan, a tap opens the plans. On laptops the header stays one row
// with nothing overlapping (under 1440 px the Upgrade pill folds into an orange plan pill); on a phone the chip sits in the
// picker row beside the gear and nothing scrolls sideways.
for (const [tok, vp, tag, mob] of [["tok-free", { width: 1280, height: 800 }, "1280", false], ["tok-free", { width: 1440, height: 900 }, "1440", false], ["tok-free", { width: 390, height: 844 }, "phone", true], ["tok-full", { width: 1280, height: 800 }, "Full 1280", false]]) {
  const { ctx, p, errors } = await open(tok, "", 3600e3, undefined, vp);
  await p.evaluate(() => { if (window.OSAP_TODAY && window.OSAP_TODAY.isOpen()) window.OSAP_TODAY.hide(); }); await p.waitForTimeout(400);
  /* the widest common fallback font: the CI runner's own was wider than a laptop's and wrapped the header there (a layout must
     fit with it; tests/header_row_smoke.mjs lesson, 3 Dec) */
  await p.addStyleTag({ content: '*{font-family:"DejaVu Sans",sans-serif!important}' }); await p.waitForTimeout(300);
  const g = await p.evaluate(() => {
    const h = document.querySelector("header"), a = document.getElementById("tidy-acct"), items = [];
    for (const c of h.children) { const r = c.getBoundingClientRect(); if (getComputedStyle(c).display === "none" || !r.width || !r.height) continue; items.push({ id: c.id || c.className, l: r.left, r: r.right, t: r.top, b: r.bottom, mid: (r.top + r.bottom) / 2 }); }
    const ar = a && a.getBoundingClientRect(), gr = document.getElementById("tidy-set").getBoundingClientRect();
    return { text: a && !a.hidden ? a.innerText.replace(/\s+/g, " ").trim() : null, inHdr: !!(a && h.contains(a)), a: ar && { l: ar.left, r: ar.right, mid: (ar.top + ar.bottom) / 2, h: ar.height }, gmid: (gr.top + gr.bottom) / 2,
      hh: h.getBoundingClientRect().height, items, sx: document.documentElement.scrollWidth - document.documentElement.clientWidth, w: innerWidth };
  });
  const free = tok === "tok-free";
  const want = free ? (vp.width < 1440 ? "free Free" : "free Free Upgrade") : "full Full";
  ok(g.text === want && g.inHdr, tag + " top bar: the name and plan show (" + JSON.stringify(g.text) + ")");
  ok(g.a && g.a.r <= g.w && g.a.h >= 36 && g.sx <= 0, tag + " top bar: the chip is inside the screen, 36 px tall or more, nothing scrolls sideways " + JSON.stringify(g.a));
  if (mob) ok(g.a && Math.abs(g.a.mid - g.gmid) < 12 && g.hh < 140, tag + " top bar: on a phone the chip sits beside the gear and the header stays two rows (" + Math.round(g.hh) + " px)");
  else {
    const mids = g.items.map((i) => i.mid), s2 = [...g.items].sort((x, y) => x.l - y.l); let lap = "";
    for (let i = 1; i < s2.length; i++) for (let j = 0; j < i; j++) if (s2[i].l < s2[j].r - 1 && s2[i].t < s2[j].b - 1 && s2[j].t < s2[i].b - 1) lap += s2[j].id + "/" + s2[i].id + " ";
    ok(Math.max(...mids) - Math.min(...mids) < 12 && g.hh < 70 && !lap, tag + " top bar: still one row, nothing overlaps (" + Math.round(g.hh) + " px" + (lap ? "; " + lap : "") + ")");
  }
  if (process.env.SHOT_DIR) await p.screenshot({ path: process.env.SHOT_DIR + "/topbar-" + tag.replace(/ /g, "-") + ".png", clip: { x: 0, y: 0, width: vp.width, height: mob ? 160 : 70 } });
  await p.click("#tidy-acct"); await p.waitForTimeout(300);
  const dlg = await wall(p);
  ok(dlg && /Plan and sign-in/.test(dlg.text), tag + " top bar: tapping the chip opens Plan and sign-in");
  ok(errors.length === 0, tag + " top bar: no page errors " + errors.join(" | "));
  await ctx.close();
}
// 4. Full plan
{
  const { ctx, p, errors } = await open("tok-full");
  const s = await state(p);
  ok(s.tier === "full" && !s.locked.length, "Full: nothing locked " + JSON.stringify(s));
  ok((await get(p, "data/live/evsum.js")) === 200, "Full: AI summaries 200");
  ok((await p.evaluate(() => fetch("api/osap-users", { headers: { authorization: "Bearer tok-full" } }).then((r) => r.status))) === 403, "Full: the Users list is refused (403)");
  ok(!(await p.evaluate(() => window.OSAP_TIER.owner())), "Full: not the owner");
  ok(!(await p.evaluate(() => !!document.querySelector("#atk-tools [data-an-btn]"))), "Full: no Analyst workspace (owner only)");
  ok(!(await p.evaluate(() => { const b = document.querySelector('[data-tidy="set"]'); if (b) b.click(); return !!document.querySelector('[data-tp="@users"]') || !document.querySelector('[data-tp="@plan"]'); })), "Full: Settings has Plan and sign-in but no Users");
  ok(errors.length === 0, "Full: no page errors " + errors.join(" | "));
  await ctx.close();
}
// 5. the owner: everything, and Settings > Users
{
  const { ctx, p, errors } = await open("tok-owner");
  const s = await state(p);
  ok(s.tier === "full" && !s.locked.length && (await p.evaluate(() => window.OSAP_TIER.owner())), "owner: everything open, owner " + JSON.stringify(s));
  const item = await p.evaluate(() => { const b = document.querySelector('[data-tidy="set"]'); if (b) b.click(); return !!document.querySelector('[data-tp="@users"]'); });
  ok(item, "owner: Settings has Users");
  await p.evaluate(() => document.querySelector('[data-tp="@users"]').click()); await p.waitForTimeout(800);
  const u = await p.evaluate(() => { const d = document.getElementById("tierdlg"); return d && !d.hidden ? { h: d.querySelector("h2").textContent, rows: d.querySelectorAll("tbody tr").length, text: d.textContent } : null; });
  ok(u && u.h === "Users" && u.rows === 6 && /6 accounts/.test(u.text) && /boss@test owner/.test(u.text) && /mid@test/.test(u.text) && /owner@test owner/.test(u.text), "owner: Users lists every account " + JSON.stringify(u && { h: u.h, rows: u.rows }));
  ok(u && !/0000-4000/.test(u.text) && !/tok-/.test(u.text), "owner: the list shows no ids or tokens");
  // every column sorts by its heading: first click A to Z (text) or newest/highest first, second click the other way
  const col = (i) => p.evaluate((i) => [...document.querySelectorAll("#tierdlg .trusers")[0].querySelectorAll("tbody tr")].map((tr) => tr.children[i].textContent), i);
  await p.click('#tierdlg [data-tr-sort="users:email"]'); await p.waitForTimeout(150);
  let em = await col(0);
  const asc = [...em].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  ok(JSON.stringify(em) === JSON.stringify(asc) && (await p.getAttribute('#tierdlg th:has([data-tr-sort="users:email"])', "aria-sort")) === "ascending", "owner: Email heading sorts A to Z " + JSON.stringify(em));
  await p.click('#tierdlg [data-tr-sort="users:email"]'); await p.waitForTimeout(150);
  em = await col(0);
  ok(JSON.stringify(em) === JSON.stringify([...asc].reverse()) && (await p.getAttribute('#tierdlg th:has([data-tr-sort="users:email"])', "aria-sort")) === "descending", "owner: a second click sorts Z to A");
  await p.click('#tierdlg [data-tr-sort="users:plan"]'); await p.waitForTimeout(150);
  const plans = await col(1);
  ok(plans.indexOf("Free") > plans.lastIndexOf("Full") && /owner/.test((await col(0))[0]), "owner: Plan heading puts the owner and Full first " + JSON.stringify(plans));
  ok(JSON.parse(await p.evaluate(() => localStorage.getItem("osap.users.sort"))).users.k === "plan", "owner: the sort is kept on this device");
  ok((await p.$$('#tierdlg [data-tr-sort^="users:"]')).length === 7, "owner: all seven Users columns sort");
  await p.screenshot({ path: process.env.SHOT_DIR ? process.env.SHOT_DIR + "/tier-users.png" : "/dev/null" }).catch(() => {});
  ok(errors.length === 0, "owner: no page errors " + errors.join(" | "));
  await ctx.close();
}
const msg = (p) => p.evaluate(() => { const m = document.querySelector("#tierdlg .trmsg"); return m && !m.hidden ? m.textContent : ""; });
const auth = (p) => p.evaluate(() => localStorage.getItem("osap-auth"));
// 6. the sign-in screen's own messages: a wrong password, an email that already has an account, a new account, Forgot password
{
  const { ctx, p, errors } = await open();
  await p.fill('#tierdlg input[name="email"]', "mid@test"); await p.fill('#tierdlg input[name="password"]', "wrongpass");
  await p.click('#tierdlg button[type="submit"]'); await p.waitForTimeout(600);
  ok(/do not match/.test(await msg(p)) && /Forgot password/.test(await msg(p)) && !!(await wall(p)), "wrong password: a plain message, still on the sign-in screen: " + (await msg(p)));
  ok((await p.inputValue('#tierdlg input[name="email"]')) === "mid@test", "wrong password: the email stays typed");
  const fs = await p.evaluate(() => getComputedStyle(document.querySelector('#tierdlg input[name="email"]')).fontSize);
  ok(fs === "16px", "the boxes are 16px, so iPhone does not zoom in on them: " + fs);
  ok((await p.getAttribute('#tierdlg input[name="email"]', "autocomplete")) === "username", "the email box is the password manager's username");
  ok(await p.evaluate(() => /primary/.test(document.querySelector('#tierdlg button[type="submit"]').className)), "Sign in is the main button");
  await p.click('#tierdlg [data-tr="forgot"]'); await p.waitForTimeout(600);
  ok(recovered.includes("mid@test") && /reset link is on its way/.test(await msg(p)), "Forgot password sends the reset email: " + (await msg(p)));
  await p.click('#tierdlg [data-tr="signup"]');
  ok((await p.inputValue('#tierdlg input[name="email"]')) === "mid@test", "Create an account keeps the typed email");
  await p.fill('#tierdlg input[name="password"]', "password9"); await p.click('#tierdlg button[type="submit"]'); await p.waitForTimeout(600);
  ok(!signups.includes("mid@test") && !!(await p.$('#tierdlg input[name="agree"]:invalid')), "sign-up waits for the Terms box to be ticked");
  ok(await p.evaluate(() => ["terms.html", "privacy.html", "refunds.html"].every((h) => document.querySelector('#tierdlg label.trterms a[href="' + h + '"]'))), "the Terms box links the Terms, Privacy and Refund policies");
  await p.check('#tierdlg input[name="agree"]'); await p.click('#tierdlg button[type="submit"]'); await p.waitForTimeout(600);
  ok(/already has an account/.test(await msg(p)), "sign-up with a used email: says to sign in instead: " + (await msg(p)));
  await p.fill('#tierdlg input[name="email"]', "new@test"); await p.fill('#tierdlg input[name="password"]', "password9");
  await p.check('#tierdlg input[name="agree"]'); await p.click('#tierdlg button[type="submit"]'); await p.waitForTimeout(600);
  ok(signupTerms.length && signupTerms.every((t) => t && t.version === TERMS_VERSION && t.at), "sign-up sends the ticked Terms version and time with the new account");
  ok(signups.includes("new@test") && /confirmation email/.test(await msg(p)) && !!(await wall(p)), "new account: asks to open the confirmation email: " + (await msg(p)));
  ok(errors.length === 0, "sign-in screen messages: no page errors " + errors.join(" | "));
  await ctx.close();
}
// 7. the reset email's link, opened signed out: it asks for a new password and cannot be skipped; a reload asks again;
//    once saved the page starts again signed in, and the new password signs in
{
  const { ctx, p, errors } = await open(null, "#recovery_token=rec-free");
  let w = await wall(p);
  ok(w && /Choose a new password/.test(w.text) && /free@test/.test(w.text) && !w.x && !(await p.$('#tierdlg input[name="current"]')), "reset link: asks for a new password, no close button, no current password " + JSON.stringify(w && w.text.slice(0, 90)));
  ok(!/recovery_token/.test(await p.evaluate(() => location.href)), "reset link: the token is taken out of the address");
  await p.mouse.click(5, 5); await p.keyboard.press("Escape"); await p.waitForTimeout(300);
  ok(/Choose a new password/.test((await wall(p) || {}).text || ""), "reset link: clicking outside or Escape does not skip it");
  await p.reload(); await p.waitForTimeout(6000);
  ok(/Choose a new password/.test((await wall(p) || {}).text || ""), "reset link: a reload before saving asks again");
  await p.fill('#tierdlg input[name="password"]', "newpass123");
  await Promise.all([p.waitForEvent("load", { timeout: 15000 }).catch(() => null), p.click('#tierdlg button[type="submit"]')]);
  await p.waitForTimeout(6000);
  ok(PW["free@test"] === "newpass123", "reset link: the new password is saved");
  // this tab was reloaded while signed in from the link, so the data is already there: no second start, just the message
  w = await wall(p);
  ok(w && w.x && /Password saved/.test(w.text) && (await state(p)).tier === "free" && (await get(p, "data/live/news.js")) === 200, "reset link: saved, signed in, the data loads " + JSON.stringify(w && w.text.slice(0, 80)));
  await p.click("#tierdlg .x");
  await p.reload(); await p.waitForTimeout(6000);
  ok(!(await wall(p)), "reset link: done; the next open does not ask again");
  ok(errors.length === 0, "reset link: no page errors " + errors.join(" | "));
  await ctx.close();
}
// 7a. the same, saved without a reload in between: the page opened signed out, so it starts again signed in
{
  PW["free@test"] = "password1";
  const { ctx, p, errors } = await open(null, "#recovery_token=rec-free");
  await p.fill('#tierdlg input[name="password"]', "newpass789");
  await Promise.all([p.waitForEvent("load", { timeout: 15000 }).catch(() => null), p.click('#tierdlg button[type="submit"]')]);
  await p.waitForTimeout(6000);
  ok(PW["free@test"] === "newpass789" && !(await wall(p)) && (await state(p)).tier === "free" && (await get(p, "data/live/news.js")) === 200, "reset link from signed out: the page starts again signed in and the data loads");
  ok(errors.length === 0, "reset link from signed out: no page errors " + errors.join(" | "));
  await ctx.close();
}
// 7b. a used or expired reset link says so, on the sign-in screen
{
  const { ctx, p } = await open(null, "#recovery_token=old-one");
  const w = await wall(p);
  ok(w && /Sign in to OSAP/.test(w.text) && /expired or was already used/.test(await msg(p)), "old reset link: the sign-in screen says to ask for a new one: " + (await msg(p)));
  await ctx.close();
}
// 8. signed in: Change password asks for the current one, and keeps the page as it is
{
  const { ctx, p, errors } = await open("tok-mid");
  await p.evaluate(() => window.OSAP_TIER.open()); await p.waitForTimeout(300);
  await p.click('#tierdlg [data-tr="newpw"]');
  let w = await wall(p);
  ok(w && /Change password/.test(w.text) && w.x && !!(await p.$('#tierdlg input[name="current"]')), "Change password: asks for the current and new password, and can be closed");
  await p.fill('#tierdlg input[name="current"]', "nope1234"); await p.fill('#tierdlg input[name="password"]', "midpass456");
  await p.click('#tierdlg button[type="submit"]'); await p.waitForTimeout(600);
  ok(/current password is not right/.test(await msg(p)) && PW["mid@test"] === "password1" && !!(await auth(p)), "Change password: a wrong current password changes nothing and stays signed in: " + (await msg(p)));
  let loads = 0; p.on("load", () => loads++);
  await p.fill('#tierdlg input[name="current"]', "password1"); await p.fill('#tierdlg input[name="password"]', "midpass456");
  await p.click('#tierdlg button[type="submit"]'); await p.waitForTimeout(1500);
  ok(PW["mid@test"] === "midpass456" && /Password changed/.test(await msg(p)) && loads === 0, "Change password: saved, without reloading the page: " + (await msg(p)));
  // sign out: back to the sign-in screen, nothing kept on the device
  // Sign out asks to save first (assets/osap-wipe.js signOut), then signs out and erases this device
  await p.click('#tierdlg [data-tr="signout"]');
  await p.waitForSelector('#sodlg [data-so="go"]', { timeout: 10000 });
  ok(!!(await auth(p)), "sign out: the save-first screen comes up before anything is signed out");
  await p.evaluate(() => { window.name = "t-seeded"; }); /* the erase clears sessionStorage: keep the test's token seeding from signing in again */
  await Promise.all([p.waitForEvent("load", { timeout: 20000 }).catch(() => null), p.click('#sodlg [data-so="go"]', { delay: 1300 })]); /* hold to confirm (assets/osap-hold.js) */
  await p.waitForTimeout(6000);
  ok(/Sign in to OSAP/.test((await wall(p) || {}).text || "") && !(await auth(p)) && !(await p.evaluate(() => /nf_jwt=/.test(document.cookie))), "sign out: the sign-in screen, and no token left on the device");
  await p.fill('#tierdlg input[name="email"]', "mid@test"); await p.fill('#tierdlg input[name="password"]', "midpass456");
  await Promise.all([p.waitForEvent("load", { timeout: 15000 }).catch(() => null), p.click('#tierdlg button[type="submit"]')]);
  await p.waitForTimeout(6000);
  ok(!(await wall(p)) && (await state(p)).tier === "full", "the changed password signs in");
  ok(errors.length === 0, "Change password and sign out: no page errors " + errors.join(" | "));
  await ctx.close();
}
// 9. renewing the sign-in: no connection keeps the account; a refused renewal signs out
{
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 }, serviceWorkers: "block" });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  await ctx.route(/\/\.netlify\/identity\/token$/, (r) => r.abort());
  await ctx.addInitScript({ content: "if(!sessionStorage.getItem('t-seeded')){sessionStorage.setItem('t-seeded','1');localStorage.setItem('osap-auth',JSON.stringify({access_token:'tok-full',refresh_token:'tok-full',until:Date.now()+120e3}));document.cookie='nf_jwt=tok-full; path=/'}" });
  const p = await ctx.newPage(); await p.goto(base); await p.waitForTimeout(6000);
  ok(!(await wall(p)) && (await state(p)).tier === "full" && !!(await auth(p)), "renewal with no connection: still signed in, token kept");
  await ctx.close();
}
{
  const { ctx, p } = await open("tok-gone", "", 60e3);
  ok(/Sign in to OSAP/.test((await wall(p) || {}).text || "") && !(await auth(p)), "a renewal Identity refuses: signed out, to the sign-in screen");
  await ctx.close();
}
// 9b. opened after the sign-in ran out (an hour after last use): it is renewed behind the loading cover first, then the page loads
// once more and the data comes through (owner 2026-10-22: "data 30 h old"). Since 28 Dec 2026 the app no longer starts, and asks for
// its files, with the run-out sign-in (index.html, tests/renew_first_smoke.mjs)
{
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 }, serviceWorkers: "block" });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  await ctx.addInitScript({ content: "if(!sessionStorage.getItem('t-seeded')){sessionStorage.setItem('t-seeded','1');localStorage.setItem('osap-auth',JSON.stringify({access_token:'tok-full',refresh_token:'tok-full',until:Date.now()-7200e3}))}" });
  const p = await ctx.newPage(), loads = [], health = [];
  /* counted as the page is asked for, not on "load": a renewal quicker than the cover's load event moves on before it fires (28 Dec 2026) */
  p.on("request", (r) => { if (r.isNavigationRequest() && r.frame() === p.mainFrame()) loads.push(Date.now()); });
  p.on("response", (r) => { if (/\/data\/live\/health\.json/.test(r.url())) health.push(r.status()); });
  await p.goto(base); await p.waitForTimeout(9000);
  ok(loads.length === 2, "sign-in ran out while closed: the page loads once more after renewing (" + loads.length + " loads)");
  ok(health.length > 0 && !health.includes(401) && health[health.length - 1] === 200, "sign-in ran out while closed: the app never asks with the run-out sign-in, and the data is served (" + health.join(",") + ")");
  ok(!(await wall(p)) && (await state(p)).tier === "full", "sign-in ran out while closed: still signed in on Full");
  await p.reload(); await p.waitForTimeout(6000);
  ok(loads.length === 3, "a fresh sign-in: no extra load (" + loads.length + " loads)");
  await ctx.close();
}
// 10. moved from the old address: the sign-in screen says to add OSAP to the home screen again, and the marker goes
{
  const { ctx, p } = await open(null, "?from=pages");
  ok(/new address/.test(await msg(p)) && /Add to Home Screen/.test(await msg(p)), "moved from GitHub Pages: says to add the home-screen icon again: " + (await msg(p)).slice(0, 60));
  ok(!/from=pages/.test(await p.evaluate(() => location.href)), "moved from GitHub Pages: the marker is taken off the address");
  await ctx.close();
}
// 11. the owner named only in OSAP_OWNERS (no role): Full everywhere, in the page and at the gate
{
  const { ctx, p, errors } = await open("tok-boss");
  const s = await state(p);
  ok(s.tier === "full" && !s.locked.length && (await p.evaluate(() => window.OSAP_TIER.owner())), "OSAP_OWNERS owner: Full plan, nothing locked " + JSON.stringify(s));
  ok((await get(p, "data/live/ucdp.js")) === 200 && (await get(p, "data/claims/th.json")) !== 402 && (await get(p, "data/live/evsum.js")) === 200, "OSAP_OWNERS owner: Mid and Full data open at the gate");
  // Face ID passkeys belong to the old github.io address, so on the Netlify site the owner's account opens the workspace
  ok(await p.evaluate(() => !!document.querySelector("#atk-tools [data-an-btn]")), "OSAP_OWNERS owner: the Analyst workspace button is on the toolbar");
  ok(errors.length === 0, "OSAP_OWNERS owner: no page errors " + errors.join(" | "));
  await ctx.close();
}
// 12. beta tester codes: the owner makes one in Users; a Free account uses it and has Full; turned off, it is Free again
{
  const { ctx, p, errors } = await open("tok-boss");
  p.on("dialog", (d) => d.accept());
  await p.evaluate(() => window.OSAP_TIER.users()); await p.waitForTimeout(1200);
  const forIds = await p.evaluate(() => [...document.querySelectorAll('#tierdlg select[name="for"] option')].map((o) => o.textContent));
  ok(forIds.includes("free@test") && !forIds.some((t) => /boss/.test(t)) && !(await p.$('#tierdlg form[data-tr-form="mkcode"] input[name="for"]')), "owner: the code's account is picked from the existing accounts, not typed: " + forIds.join(", "));
  await p.selectOption('#tierdlg select[name="for"]', "free@test");
  ok((await p.inputValue('#tierdlg select[name="kind"]')) === "tester", "owner: a new code is a beta tester's unless Full only is picked");
  await p.selectOption('#tierdlg select[name="kind"]', "full");
  await p.fill('#tierdlg input[name="note"]', "Tester A"); await p.click('#tierdlg form[data-tr-form="mkcode"] button[type="submit"]'); await p.waitForTimeout(800);
  const code = await p.evaluate(() => { const c = document.querySelector("#tierdlg .trnewcode code"); return c && c.textContent; });
  ok(/^OSAP-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(code || "") && /Tester A/.test(await p.evaluate(() => document.getElementById("tierdlg").textContent)), "owner: makes a code, shown once, listed with its note: " + code);
  users["tok-two"] = { id: uid(9), email: "two@test", roles: [] }; meta[uid(9)] = { roles: [], osap_terms: meta[uid(1)].osap_terms }; // a second Free account: Full shows no code box
  const t3 = await open("tok-two");
  await t3.p.evaluate(() => window.OSAP_TIER.open()); await t3.p.waitForTimeout(300);
  await t3.p.fill('#tierdlg input[name="code"]', code); await t3.p.click('#tierdlg form[data-tr-form="code"] button[type="submit"]'); await t3.p.waitForTimeout(800);
  ok(/not valid/.test(await msg(t3.p)), "another account using the code first: refused, the code stays for its account");
  await t3.ctx.close();
  const t = await open("tok-free");
  await t.p.evaluate(() => window.OSAP_TIER.open()); await t.p.waitForTimeout(300);
  await t.p.fill('#tierdlg input[name="code"]', "osap-aaaa-bbbb-cccc"); await t.p.click('#tierdlg form[data-tr-form="code"] button[type="submit"]'); await t.p.waitForTimeout(600);
  ok(/not valid/.test(await msg(t.p)), "a made-up code is refused: " + (await msg(t.p)));
  await t.p.fill('#tierdlg input[name="code"]', code.toLowerCase());
  await Promise.all([t.p.waitForEvent("load", { timeout: 15000 }).catch(() => null), t.p.click('#tierdlg form[data-tr-form="code"] button[type="submit"]')]);
  await t.p.waitForTimeout(6000);
  const s = await state(t.p);
  ok(s.tier === "full" && !s.locked.length && (await get(t.p, "data/live/evsum.js")) === 200, "beta tester: Full after the code " + JSON.stringify(s));
  await t.p.evaluate(() => window.OSAP_TIER.open()); await t.p.waitForTimeout(300);
  ok(/beta tester code/.test((await wall(t.p)).text) && !(await t.p.$('#tierdlg input[name="code"]')), "beta tester: the plan says beta tester code, and no code box");
  const t2 = await open("tok-two");
  await t2.p.evaluate(() => window.OSAP_TIER.open()); await t2.p.waitForTimeout(300);
  await t2.p.fill('#tierdlg input[name="code"]', code); await t2.p.click('#tierdlg form[data-tr-form="code"] button[type="submit"]'); await t2.p.waitForTimeout(800);
  ok(/not valid/.test(await msg(t2.p)), "the same code a second time: refused");
  await t2.ctx.close();
  await p.click('#tierdlg [data-tr="users"]'); await p.waitForTimeout(1500);
  ok(/free@test/.test(await p.evaluate(() => document.getElementById("tierdlg").textContent)), "owner: the list shows who used the code");
  await p.click("#tierdlg [data-tr-off]"); await p.waitForTimeout(1000);
  const tierNow = await t.p.evaluate(() => fetch("api/osap-account", { headers: { authorization: "Bearer tok-free" } }).then((r) => r.json()).then((j) => j.tier));
  await p.waitForTimeout(1200);
  ok(tierNow === "free" && /off/.test(await p.evaluate(() => document.getElementById("tierdlg").textContent)), "owner turns the code off: the tester is back on Free (" + tierNow + ")");
  // the Users table reloads with the codes (owner's 8 Dec screenshot still showed Full until Refresh)
  const freeRow = await p.evaluate(() => { const tr = [...document.querySelectorAll("#tierdlg .trusers")[0].querySelectorAll("tbody tr")].find((r) => /^free@test/.test(r.children[0].textContent)); return tr && tr.children[1].textContent; });
  ok(freeRow === "Free", "owner turns the code off: the Users table shows the tester on Free without Refresh (" + freeRow + ")");
  ok((await t.p.evaluate(() => fetch("api/osap-codes", { headers: { authorization: "Bearer tok-free" } }).then((r) => r.status))) === 403, "only the owner can list codes");
  ok(errors.length === 0 && t.errors.length === 0, "beta codes: no page errors " + errors.concat(t.errors).join(" | "));
  await t.ctx.close(); await ctx.close();
}
// 12b. a beta tester's own code (owner 2026-12-28): Full and the QA button, told when it runs out, gone after 7 days without a note
{
  const { ctx, p, errors } = await open("tok-boss");
  await p.evaluate(() => window.OSAP_TIER.users()); await p.waitForTimeout(1200);
  await p.selectOption('#tierdlg select[name="for"]', "free@test"); await p.click('#tierdlg form[data-tr-form="mkcode"] button[type="submit"]'); await p.waitForTimeout(800);
  const code = await p.evaluate(() => (document.querySelector("#tierdlg .trnewcode code") || {}).textContent);
  ok(/^BETA-/.test(code || ""), "tester: the owner's code starts BETA-: " + code);
  const t = await open("tok-free");
  ok(!(await t.p.$("#osap-qa-fab")), "tester: no QA button before the code");
  await t.p.evaluate(() => window.OSAP_TIER.open()); await t.p.waitForTimeout(300);
  await t.p.fill('#tierdlg input[name="code"]', code);
  await Promise.all([t.p.waitForEvent("load", { timeout: 15000 }).catch(() => null), t.p.click('#tierdlg form[data-tr-form="code"] button[type="submit"]')]);
  await t.p.waitForSelector("#osap-qa-fab", { timeout: 15000 }).catch(() => {});
  ok((await t.p.textContent("#osap-qa-fab").catch(() => null)) === "QA" && (await state(t.p)).tier === "full", "tester: Full and the QA button after the code");
  meta[uid(1)].osap_beta.at = new Date(Date.now() - 5.5 * 864e5).toISOString();
  await t.p.reload(); await t.p.waitForSelector("#osap-qa-fab", { timeout: 15000 }).catch(() => {});
  ok((await t.p.textContent("#osap-qa-fab").catch(() => null)) === "QA 2d", "tester: the button counts down through the last two days");
  await t.p.evaluate(() => window.OSAP_TIER.qaNote()); await t.p.waitForSelector('#tierdlg form[data-tr-form="qanote"]', { timeout: 15000 }).catch(() => {});
  ok(/Send one by/.test((await wall(t.p)).text), "tester: the note form says by when");
  if (process.env.SHOT_DIR) await t.p.screenshot({ path: process.env.SHOT_DIR + "/tier-tester-note.png" });
  await t.p.fill('#tierdlg textarea[name="text"]', "checked the map, it works"); await t.p.click('#tierdlg form[data-tr-form="qanote"] button[type="submit"]');
  await t.p.waitForFunction(() => (document.getElementById("osap-qa-fab") || {}).textContent === "QA" && document.getElementById("osap-qa-toast"), null, { timeout: 8000 }).catch(() => {});
  ok((await t.p.textContent("#osap-qa-fab")) === "QA" && !!meta[uid(1)].osap_beta.qaAt, "tester: a note starts the 7 days again");
  await p.evaluate(() => window.OSAP_TIER.users()); await p.waitForTimeout(1500);
  if (process.env.SHOT_DIR) { await p.evaluate(() => document.querySelector('#tierdlg form[data-tr-form="mkcode"]').scrollIntoView()); await p.screenshot({ path: process.env.SHOT_DIR + "/tier-tester-owner.png" }); }
  meta[uid(1)].osap_beta.qaAt = new Date(Date.now() - 7.1 * 864e5).toISOString();
  await t.p.reload(); await t.p.waitForTimeout(5000);
  await t.p.evaluate(() => window.OSAP_TIER.open()); await t.p.waitForTimeout(400);
  ok(!(await t.p.$("#osap-qa-fab")) && (await state(t.p)).tier === "free" && /code ended on/.test((await wall(t.p)).text) && !!(await t.p.$('#tierdlg input[name="code"]')), "tester: 7 days without a note, back on Free, told why, and can type a new code");
  if (process.env.SHOT_DIR) await t.p.screenshot({ path: process.env.SHOT_DIR + "/tier-tester-ended.png" });
  ok(errors.length === 0 && t.errors.length === 0, "tester: no page errors " + errors.concat(t.errors).join(" | "));
  delete meta[uid(1)].osap_beta;
  qaStore.m.clear(); // the QA steps below count their own notes
  await t.ctx.close(); await ctx.close();
}
// 13. Settings stays on the screen and scrolls down to Plan and sign-in and Users: a short phone screen (iPhone Safari with its
// bars, 390x600) and a short desktop window (an installed app on a laptop, 1500x760)
for (const [label, viewport] of [["phone", { width: 390, height: 600 }], ["desktop", { width: 1500, height: 760 }]]) {
  const { ctx, p, errors } = await open("tok-boss", "", 3600e3, undefined, viewport);
  await p.evaluate(() => { if (window.OSAP_TODAY && window.OSAP_TODAY.isOpen()) window.OSAP_TODAY.hide(); }); /* the map (the app opens there since 2026-12-07) */ await p.waitForTimeout(1500);
  await p.evaluate(() => document.querySelector('[data-tidy="set"]').click()); await p.waitForTimeout(500);
  const m = await p.evaluate(() => { const d = document.getElementById("tidy-pop"), r = d.getBoundingClientRect(); d.scrollTop = 1e5; const u = d.querySelector('[data-tp="@users"]').getBoundingClientRect(); return { l: r.left, r: r.right, b: r.bottom, h: innerHeight, w: innerWidth, uTop: u.top, uBot: u.bottom, top: r.top }; });
  ok(m.l >= 0 && m.r <= m.w && m.b <= m.h, label + ": Settings fits the screen " + JSON.stringify(m));
  ok(m.uTop >= m.top && m.uBot <= m.b, label + ": Settings scrolls down to Users " + JSON.stringify(m));
  ok(errors.length === 0, label + ": no page errors " + errors.join(" | "));
  await ctx.close();
}
// 14. Reviews (assets/osap-reviews.js): User guide > Reviews, the owner shows a review, the sign-in screen shows it, and the ask
{
  const { ctx, p, errors } = await open("tok-mid");
  const rv = () => p.evaluate(() => { const d = document.getElementById("revdlg"); return d && !d.hidden ? d.textContent : ""; });
  await p.evaluate(() => { if (window.OSAP_TODAY && window.OSAP_TODAY.isOpen()) window.OSAP_TODAY.hide(); }); /* the map (the app opens there since 2026-12-07) */ await p.waitForTimeout(1200);
  await p.evaluate(() => document.querySelector('[data-tidy="set"]').click()); await p.waitForTimeout(400);
  await p.click('#tidy-pop [data-tp="@guide"]'); await p.waitForSelector('#guidedlg [data-gdoor="reviews"]', { timeout: 15000 }).catch(() => {});
  ok(!!(await p.$('#guidedlg [data-gdoor="reviews"]')), "the User guide lists Reviews at its top");
  await p.click('#guidedlg [data-gdoor="reviews"]'); await p.waitForTimeout(1200);
  ok(/No reviews shown yet/.test(await rv()) && /Rate OSAP/.test(await rv()), "Reviews: none shown yet, a signed-in account can rate");
  await p.click('#revdlg button[type="submit"]'); await p.waitForTimeout(300);
  ok(/Pick 1 to 5 stars/.test(await rv()), "Reviews: sending with no stars asks for stars");
  await p.click('#revdlg [data-rv-star="4"]'); await p.fill("#revdlg textarea", "Call me on 0812 345 678");
  await p.click('#revdlg button[type="submit"]'); await p.waitForTimeout(800);
  ok(/phone numbers/.test(await rv()), "Reviews: a phone number is refused");
  await p.fill("#revdlg textarea", "Fast <b>maps</b>, clear news."); await p.click('#revdlg button[type="submit"]'); await p.waitForTimeout(1200);
  ok(/waiting for the owner/.test(await rv()) && (await p.$$eval('#revdlg [data-rv-star][aria-checked="true"]', (b) => b.map((x) => x.getAttribute("data-rv-star")).join())) === "4", "Reviews: sent, waiting for the owner, 4 stars kept");
  ok(!(await p.$("#revdlg [data-rv-to]")), "Reviews: an account that is not the owner has no Show or Hide");
  await p.screenshot({ path: process.env.SHOT_DIR ? process.env.SHOT_DIR + "/reviews-mine.png" : "/dev/null" }).catch(() => {});
  await p.keyboard.press("Escape"); await p.waitForTimeout(200);
  ok(!(await rv()), "Reviews closes with Escape");
  // the ask: this device has used OSAP on 6 days, the first 30 days ago
  await p.evaluate(() => { const d = (n) => { const t = new Date(Date.now() - n * 864e5); return t.getFullYear() + "-" + ("0" + (t.getMonth() + 1)).slice(-2) + "-" + ("0" + t.getDate()).slice(-2); };
    localStorage.setItem("osap-review-ask", JSON.stringify({ days: [30, 20, 10, 5, 2, 0].map(d), first: d(30), n: 6, laterN: 0 })); });
  await p.evaluate(() => window.OSAP_REVIEWS.check()); await p.waitForTimeout(800);
  ok(!(await p.$("#rvask")), "the ask: an account that has reviewed is not asked " + (await p.evaluate(() => localStorage.getItem("osap-review-ask"))));
  errors.length || ok(true, "Reviews: no page errors");
  if (errors.length) ok(false, "Reviews: page errors " + errors.join(" | "));
  await ctx.close();
}
{
  const { ctx, p, errors } = await open("tok-boss");
  await p.evaluate(() => window.OSAP_REVIEWS.open()); await p.waitForTimeout(1200);
  const t = await p.evaluate(() => document.getElementById("revdlg").textContent);
  ok(/All reviews \(owner\).*1 waiting/.test(t) && /mid@test/.test(t), "owner: sees the waiting review with its email");
  await p.screenshot({ path: process.env.SHOT_DIR ? process.env.SHOT_DIR + "/reviews-owner.png" : "/dev/null" }).catch(() => {});
  await p.click('#revdlg [data-rv-to="shown"]'); await p.waitForTimeout(1200);
  const t2 = await p.evaluate(() => document.getElementById("revdlg").textContent);
  ok(/4\.0/.test(t2) && /1 review/.test(t2) && /What people say/.test(t2) && (await p.$eval("#revdlg .rvlist:not(.rvown) p", (e) => e.innerHTML)) === "Fast &lt;b&gt;maps&lt;/b&gt;, clear news.", "owner shows it: the average and the words appear, as text not markup");
  await p.keyboard.press("Escape");
  // the ask for an account with no review, after weeks of use: shown, but never over an open window
  await p.evaluate(() => { const d = (n) => { const t = new Date(Date.now() - n * 864e5); return t.getFullYear() + "-" + ("0" + (t.getMonth() + 1)).slice(-2) + "-" + ("0" + t.getDate()).slice(-2); };
    localStorage.setItem("osap-review-ask", JSON.stringify({ days: [30, 20, 10, 5, 2, 0].map(d), first: d(30), n: 6, laterN: 0 })); });
  await p.evaluate(() => window.OSAP_TIER.open()); await p.waitForTimeout(300);
  await p.evaluate(() => window.OSAP_REVIEWS.check()); await p.waitForTimeout(800);
  ok(!(await p.$("#rvask")), "the ask: not shown while a window is open");
  await p.click("#tierdlg .x"); await p.waitForTimeout(200);
  await p.evaluate(() => window.OSAP_REVIEWS.check()); await p.waitForTimeout(800);
  ok(!!(await p.$("#rvask")) && /Rate OSAP/.test(await p.$eval("#rvask", (e) => e.textContent)), "the ask: shown once nothing is open");
  await p.screenshot({ path: process.env.SHOT_DIR ? process.env.SHOT_DIR + "/reviews-ask.png" : "/dev/null" }).catch(() => {});
  await p.click('#rvask [data-ask="later"]'); await p.waitForTimeout(200);
  const st = JSON.parse(await p.evaluate(() => localStorage.getItem("osap-review-ask")));
  ok(!(await p.$("#rvask")) && st.laterN === 1 && st.later, "the ask: Later hides it and asks again later " + JSON.stringify(st));
  ok(errors.length === 0, "owner reviews: no page errors " + errors.join(" | "));
  await ctx.close();
}
{
  // signed out: the sign-in screen shows the shown review under the form
  const { ctx, p, errors } = await open();
  const w = await p.evaluate(() => { const d = document.querySelector("#tierdlg #tr-reviews"); return d ? d.textContent : null; });
  ok(w && /4\.0/.test(w) && /Fast <b>maps<\/b>/.test(w), "the sign-in screen shows shown reviews: " + w);
  ok(!/mid@test/.test(await p.evaluate(() => document.body.textContent)), "the sign-in screen never shows a reviewer's email");
  await p.screenshot({ path: process.env.SHOT_DIR ? process.env.SHOT_DIR + "/reviews-wall.png" : "/dev/null" }).catch(() => {});
  ok(errors.length === 0, "sign-in screen reviews: no page errors " + errors.join(" | "));
  await ctx.close();
}
for (const [label, viewport] of [["phone", { width: 390, height: 700 }]]) {
  const { ctx, p } = await open("tok-boss", "", 3600e3, undefined, viewport);
  await p.evaluate(() => window.OSAP_REVIEWS.open()); await p.waitForTimeout(1200);
  const m = await p.evaluate(() => ({ sw: document.documentElement.scrollWidth, w: innerWidth, box: document.querySelector("#revdlg .cbox").getBoundingClientRect().right }));
  ok(m.sw <= m.w && m.box <= m.w, label + ": Reviews fits the width " + JSON.stringify(m));
  await p.screenshot({ path: process.env.SHOT_DIR ? process.env.SHOT_DIR + "/reviews-phone.png" : "/dev/null" }).catch(() => {});
  await ctx.close();
}
// early access on (no live payments): a Free account has Full in the page and at the gate, with the early access note;
// signed out, nothing more opens; OSAP_EARLY_ACCESS=off ends it
// 14. QA notes (assets/osap-tier.js, netlify/functions/osap-qa.mjs): a customer never sees the QA button or menu item, and the
// server refuses their notes; a staff tester (Identity role "qa") gets the button, picks a feature and saves a note, which
// keeps the page path without its query or hash
{
  const { ctx, p } = await open("tok-full", "?x=1");
  ok(!(await p.evaluate(() => !!document.getElementById("osap-qa-fab"))), "QA: a Full customer has no QA button");
  ok(!(await p.evaluate(() => { const b = document.querySelector('[data-tidy="set"]'); if (b) b.click(); return !!document.querySelector('[data-tp="@qa"]'); })), "QA: a Full customer has no QA note in Settings");
  ok((await p.evaluate(() => fetch("api/osap-qa", { method: "POST", headers: { authorization: "Bearer tok-full", "content-type": "application/json" }, body: JSON.stringify({ cmd: "add", op: "op-cust-123456", text: "customer note try" }) }).then((r) => r.status))) === 403, "QA: the server refuses a customer's note (403)");
  await ctx.close();
}
users["tok-qa"] = { id: uid(7), email: "qa@test", roles: ["qa"] }; meta[uid(7)] = { roles: ["qa"], osap_terms: { version: TERMS_VERSION, at: "2026-10-01T00:00:00Z" } };
{
  const { ctx, p, errors } = await open("tok-qa", "?recovery_token=secret#access_token=secret", 3600e3, undefined, { width: 390, height: 844 });
  ok(await p.evaluate(() => !!document.getElementById("osap-qa-fab")), "QA: a staff tester has the QA button");
  ok(await p.evaluate(() => { const b = document.querySelector('[data-tidy="set"]'); if (b) b.click(); const q = !!document.querySelector('[data-tp="@qa"]'); if (b) b.click(); return q; }), "QA: a staff tester has QA note in Settings");
  /* on Today too, not under it (owner 2026-12-10: "the QA button isn't showing on the today screen"; it sat at z-index 1200
     under Today's 5000) */
  await p.evaluate(() => { if (window.OSAP_TODAY && !window.OSAP_TODAY.isOpen()) window.OSAP_TODAY.show(); }); await p.waitForTimeout(300);
  ok(await p.evaluate(() => { const b = document.getElementById("osap-qa-fab"), r = b.getBoundingClientRect(), e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return !!(window.OSAP_TODAY && window.OSAP_TODAY.isOpen()) && e === b; }), "QA: the QA button shows on top of Today");
  {
    /* the bubble can be dragged out of the way (owner 2026-12-07): it snaps to the nearest side, a drag does not open the note */
    await p.evaluate(() => { if (window.OSAP_TODAY && window.OSAP_TODAY.isOpen()) window.OSAP_TODAY.hide(); }); await p.waitForTimeout(300);
    const r0 = await p.evaluate(() => { const r = document.getElementById("osap-qa-fab").getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2, e = document.elementFromPoint(x, y);
      return { x, y, at: e ? (e.id || e.className || e.tagName).toString().slice(0, 60) : null }; });
    await p.mouse.move(r0.x, r0.y); await p.mouse.down(); await p.mouse.move(r0.x + 120, 330, { steps: 6 }); await p.mouse.move(300, 300, { steps: 6 }); await p.mouse.up();
    await p.waitForTimeout(700);
    const d1 = await p.evaluate(() => { const b = document.getElementById("osap-qa-fab"), r = b.getBoundingClientRect(), d = document.getElementById("tierdlg");
      return { left: Math.round(r.left), right: Math.round(innerWidth - r.right), top: Math.round(r.top), side: b.getAttribute("data-side"), open: !!(d && !d.hidden), saved: localStorage.getItem("osap.qa.fab"), ta: getComputedStyle(b).touchAction }; });
    ok(d1.side === "right" && d1.right >= 8 && d1.right <= 12 && Math.abs(d1.top - 278) <= 6 && !d1.open && /"side":"right"/.test(d1.saved || "") && d1.ta === "none",
      "QA: dragging the bubble moves it, snaps it to the nearest side, remembers it on this device and does not open the note " + JSON.stringify(d1));
    await p.reload(); await p.waitForFunction(() => !!document.getElementById("osap-qa-fab"), null, { timeout: 20000 }).catch(() => {});
    await p.waitForTimeout(500);
    const d2 = await p.evaluate(() => { const b = document.getElementById("osap-qa-fab"); if (!b) return null; const r = b.getBoundingClientRect(); return { right: Math.round(innerWidth - r.right), top: Math.round(r.top) }; });
    ok(d2 && d2.right <= 12 && Math.abs(d2.top - d1.top) <= 2, "QA: the bubble comes back where it was left after a reload " + JSON.stringify(d2));
    await p.evaluate(() => { if (window.OSAP_TODAY && window.OSAP_TODAY.isOpen()) window.OSAP_TODAY.hide(); });
  }
  await p.evaluate(() => document.getElementById("osap-qa-fab").click());
  await p.waitForFunction(() => { const d = document.getElementById("tierdlg"); return d && !d.hidden && !/Taking the screenshot/.test(d.textContent); }, null, { timeout: 15000 }).catch(() => {});
  await p.waitForTimeout(800);
  const shotUi = await p.evaluate(() => { const i = document.querySelector("#tierdlg .trshot img"); return i ? { jpeg: /^data:image\/jpeg;base64,/.test(i.src), len: i.src.length, w: i.naturalWidth, lockedOut: /Owner-only layers/.test(document.querySelector("#tierdlg .trshot").textContent) } : null; });
  ok(shotUi && shotUi.jpeg && shotUi.w > 100 && shotUi.len < 1400000 && !shotUi.lockedOut, "QA: tapping QA takes the screenshot by itself and shows it in the form " + JSON.stringify(shotUi && { len: shotUi.len, w: shotUi.w }));
  const f = await p.evaluate(() => { const d = document.getElementById("tierdlg"); const s = d && d.querySelector('select[name="feature"]'); return d && !d.hidden ? { h: d.querySelector("#tr-h").textContent, opts: s ? s.options.length : 0, groups: s ? s.querySelectorAll("optgroup").length : 0 } : null; });
  ok(f && f.h === "QA note" && f.opts > 100 && f.groups >= 8, "QA: the note form lists the checklist by area " + JSON.stringify(f));
  await p.selectOption('#tierdlg select[name="feature"]', "tool-route");
  await p.selectOption('#tierdlg select[name="kind"]', "ux");
  await p.fill('#tierdlg textarea[name="text"]', "Route button zooms the map all the way out");
  await p.click('#tierdlg form[data-tr-form="qanote"] button[type="submit"]'); await p.waitForTimeout(1200);
  /* owner 2026-12-17: a sent note closes the form and says so ("the QA submission needs to give a confirmation") */
  const sent = await p.evaluate(() => { const d = document.getElementById("tierdlg"), t = document.getElementById("osap-qa-toast");
    return { open: !!(d && !d.hidden), toast: t ? t.textContent : null, role: t ? t.getAttribute("role") : null }; });
  const notes = [...qaStore.m.entries()].filter(([k]) => k.startsWith("n/")).map(([, v]) => JSON.parse(v.body));
  ok(!sent.open && /QA note sent/.test(sent.toast || "") && sent.role === "status" && notes.length === 1, "QA: the note saves, the form closes and a confirmation shows " + JSON.stringify({ sent, n: notes.length }));
  await p.screenshot({ path: process.env.SHOT_DIR ? process.env.SHOT_DIR + "/tier-qa-sent.png" : "/dev/null" }).catch(() => {});
  await p.waitForTimeout(5300);
  ok(!(await p.evaluate(() => !!document.getElementById("osap-qa-toast"))), "QA: the confirmation goes away by itself");
  const n0 = notes[0] || {};
  if (process.env.SHOT_DIR && qaStore.m.get("s/" + n0.id)) (await import("node:fs")).writeFileSync(process.env.SHOT_DIR + "/tier-qa-capture.jpg", qaStore.m.get("s/" + n0.id).raw);
  ok(n0.shot && n0.shot.type === "image/jpeg" && n0.shot.bytes > 1000 && qaStore.m.has("s/" + n0.id) && n0.shot.lockedLeftOut === false, "QA: the screenshot is saved with the note " + JSON.stringify(n0.shot || null));
  ok(n0.feature === "tool-route" && n0.kind === "ux" && n0.by && n0.by.email === "qa@test" && n0.path === "/" && /390x844/.test(n0.device) && !/secret/.test(JSON.stringify(n0)),
    "QA: the note keeps the feature, kind, tester, device and a path with no query or hash " + JSON.stringify({ f: n0.feature, path: n0.path, dev: n0.device, screen: n0.screen, view: n0.view }));
  {
    /* a send that fails keeps the form open, says "Not sent" next to the button and keeps the text; the retry saves it once */
    await p.evaluate(() => document.getElementById("osap-qa-fab").click());
    await p.waitForFunction(() => !!document.querySelector('#tierdlg form[data-tr-form="qanote"]') && !/Taking the screenshot/.test(document.getElementById("tierdlg").textContent), null, { timeout: 15000 }).catch(() => {});
    let fails = 1; await p.route(/\/api\/osap-qa$/, (r) => r.request().postData()?.includes('"cmd":"add"') && fails-- > 0 ? r.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "The QA log is down." }) }) : r.fallback());
    await p.fill('#tierdlg textarea[name="text"]', "Second note survives a failed send");
    await p.click('#tierdlg form[data-tr-form="qanote"] button[type="submit"]'); await p.waitForTimeout(800);
    const bad = await p.evaluate(() => { const d = document.getElementById("tierdlg"), e = d && d.querySelector(".trqaerr");
      return { open: !!(d && !d.hidden), err: e ? e.textContent : null, role: e ? e.getAttribute("role") : null, text: (d.querySelector('textarea[name="text"]') || {}).value, toast: !!document.getElementById("osap-qa-toast") }; });
    ok(bad.open && /Not sent\. The QA log is down\./.test(bad.err || "") && bad.role === "alert" && bad.text === "Second note survives a failed send" && !bad.toast,
      "QA: a failed send says Not sent, keeps the form and the text " + JSON.stringify(bad));
    await p.screenshot({ path: process.env.SHOT_DIR ? process.env.SHOT_DIR + "/tier-qa-notsent.png" : "/dev/null" }).catch(() => {});
    await p.click('#tierdlg form[data-tr-form="qanote"] button[type="submit"]'); await p.waitForTimeout(1200);
    const n2 = [...qaStore.m.entries()].filter(([k]) => k.startsWith("n/")).length;
    const ok2 = await p.evaluate(() => { const d = document.getElementById("tierdlg"); return { open: !!(d && !d.hidden), toast: (document.getElementById("osap-qa-toast") || {}).textContent || null }; });
    ok(!ok2.open && /QA note sent/.test(ok2.toast || "") && n2 === 2, "QA: the retry sends it once and confirms " + JSON.stringify({ ok2, n2 }));
    await p.unroute(/\/api\/osap-qa$/);
  }
  {
    await p.evaluate(() => { if (window.OSAP_TIER && window.OSAP_TIER.qaNote) window.OSAP_TIER.qaNote(); });
    await p.waitForFunction(() => !!document.querySelector('#tierdlg [data-tr="qahide"]'), null, { timeout: 15000 }).catch(() => {});
    await p.evaluate(() => { const b = document.querySelector('#tierdlg [data-tr="qahide"]'); if (b) b.click(); });
    await p.waitForTimeout(400);
    const h = await p.evaluate(() => ({ fab: !!document.getElementById("osap-qa-fab"), ss: sessionStorage.getItem("osap.qa.fab.hidden"), msg: !document.querySelector('#tierdlg [data-tr="qahide"]') && !!document.querySelector('#tierdlg [data-tr-form="qanote"]') }));
    ok(!h.fab && h.ss === "1" && h.msg, "QA: the note form can hide the bubble until the app is opened again " + JSON.stringify(h));
  }
  ok(errors.length === 0, "QA: no page errors " + errors.join(" | "));
  await ctx.close();
}
{
  /* over an open report on a phone too (owner 2026-12-30: "My QA button was not visible when I viewed the report"): the button, the
     note form and the "sent" line all show in front of it, and the note says which report it is about */
  const { ctx, p, errors } = await open("tok-qa", "#cu/map", 3600e3, undefined, { width: 390, height: 844 });
  await p.evaluate(() => { if (window.OSAP_TODAY && window.OSAP_TODAY.isOpen()) window.OSAP_TODAY.hide(); document.getElementById("report-btn").click(); });
  await p.waitForSelector("#brief #report", { timeout: 20000 }).catch(() => {}); await p.waitForTimeout(500);
  const front = (sel) => p.evaluate((sel) => { const b = document.querySelector(sel), r = b && b.getBoundingClientRect(), e = r && r.width && document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!e && (e === b || b.contains(e)); }, sel);
  ok(await p.evaluate(() => !!document.querySelector("#brief #report")) && await front("#osap-qa-fab"), "QA: the QA button shows on top of the open country report");
  if (process.env.SHOT_DIR) await p.screenshot({ path: process.env.SHOT_DIR + "/tier-qa-report.png" }).catch(() => {});
  await p.click("#osap-qa-fab", { timeout: 5000 }).catch(() => {});
  await p.waitForFunction(() => { const d = document.getElementById("tierdlg"); return d && !d.hidden && !/Taking the screenshot/.test(d.textContent); }, null, { timeout: 15000 }).catch(() => {});
  await p.waitForTimeout(500);
  ok(await front('#tierdlg textarea[name="text"]') && /Where: Country report/.test(await p.evaluate(() => document.getElementById("tierdlg").textContent)), "QA: the note form opens over the report and names it");
  ok(await p.evaluate(() => !!document.querySelector("#tierdlg .trshot img")), "QA: the note has a picture of the report");
  if (process.env.SHOT_DIR) await p.screenshot({ path: process.env.SHOT_DIR + "/tier-qa-report-form.png" }).catch(() => {});
  await p.fill('#tierdlg textarea[name="text"]', "Table runs off the side", { timeout: 5000 }).catch(() => {});
  await p.click('#tierdlg form[data-tr-form="qanote"] button[type="submit"]', { timeout: 5000 }).catch(() => {}); await p.waitForTimeout(1200);
  ok(await front("#osap-qa-toast"), "QA: the sent line shows over the report");
  ok(errors.length === 0, "QA over a report: no page errors " + errors.join(" | "));
  await ctx.close();
}
/* over Follow the trail and every other pop-up window too, on a laptop, a small window and a phone (owner 2027-01-01: "QA button is
   stuck behind this banner"): in front, pressable, clear of Help and Go to map, and the note form opens over the window and names it */
for (const [w, h] of [[1440, 760], [820, 600], [390, 844]]) {
  const { ctx, p, errors } = await open("tok-qa", "#us/timeline", 3600e3, undefined, { width: w, height: h });
  const at = w + "x" + h, front = (sel) => p.evaluate((sel) => { const b = document.querySelector(sel), r = b && b.getBoundingClientRect(); if (!r || !r.width || r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > innerHeight) return false;
    return [[.5, .5], [.5, .1], [.5, .9], [.1, .5], [.9, .5]].every(([x, y]) => { const e = document.elementFromPoint(r.left + r.width * x, r.top + r.height * y); return !!e && (e === b || b.contains(e)); }); }, sel);
  await p.waitForFunction(() => window.OSAP_FOLLOW && window.OSAP_TODAY && document.getElementById("osap-qa-fab"), null, { timeout: 20000 }).catch(() => {});
  await p.evaluate(() => { if (!window.OSAP_TODAY.isOpen()) window.OSAP_TODAY.show(); }); await p.waitForTimeout(400);
  const hit = await p.evaluate(() => { const q = document.getElementById("osap-qa-fab").getBoundingClientRect(); return [".hc-fab", "#hc-topq", "#td-gofloat"].filter((s) => { const e = document.querySelector(s), r = e && e.getBoundingClientRect(); return r && r.width && r.left < q.right && r.right > q.left && r.top < q.bottom && r.bottom > q.top; }); });
  ok(!hit.length, "QA " + at + ": the button is clear of Help and Go to map " + JSON.stringify(hit));
  /* on Today's search results it never covers the words of a button under a headline, wherever the page is scrolled (owner 2027-01-01) */
  await p.fill("#td-news input", "trump"); await p.keyboard.press("Enter");
  await p.waitForFunction(() => document.querySelectorAll("#td-news .flwb").length > 3, null, { timeout: 15000 }).catch(() => {});
  const over = await p.evaluate(() => { const t = document.getElementById("today"), q = document.getElementById("osap-qa-fab").getBoundingClientRect(), bad = new Set(); let seen = 0;
    for (let y = 0; y < 2400; y += 20) { t.scrollTop = y; for (const b of document.querySelectorAll("#td-news .flwb")) { const r = b.getBoundingClientRect(); if (!r.width) continue; if (r.top < q.bottom && r.bottom > q.top) { seen++;
      const g = document.createRange(); g.selectNodeContents(b); const x = g.getBoundingClientRect(); if (x.left < q.right && x.right > q.left) bad.add(b.textContent + " " + Math.round(x.left)); } } }
    t.scrollTop = 500; return { seen, bad: [...bad] }; });
  ok(over.seen > 0 && !over.bad.length, "QA " + at + ": on search results the button never covers the words Follow the trail " + JSON.stringify(over));
  if (process.env.SHOT_DIR) await p.screenshot({ path: process.env.SHOT_DIR + "/tier-qa-results-" + w + ".png" }).catch(() => {});
  await p.evaluate(() => window.OSAP_FOLLOW.open({ u: "https://news.example.com/1", t: "A report with no trail yet", s: "Outlet", d: new Date().toISOString().slice(0, 10), c: "us" }));
  await p.waitForSelector("#flwv", { timeout: 8000 }).catch(() => {});
  ok(await front("#osap-qa-fab"), "QA " + at + ": the whole button is in front of Follow the trail");
  if (process.env.SHOT_DIR) await p.screenshot({ path: process.env.SHOT_DIR + "/tier-qa-trail-" + w + ".png" }).catch(() => {});
  await p.click("#osap-qa-fab", { timeout: 5000 }).catch(() => {});
  await p.waitForFunction(() => { const d = document.getElementById("tierdlg"); return d && !d.hidden && !/Taking the screenshot/.test(d.textContent); }, null, { timeout: 15000 }).catch(() => {});
  ok(await front('#tierdlg textarea[name="text"]') && /Where: Follow the trail/.test(await p.evaluate(() => document.getElementById("tierdlg").textContent)) && !(await front("#osap-qa-fab")), "QA " + at + ": the note form opens over the trail, names it, and the button steps aside");
  if (process.env.SHOT_DIR) await p.screenshot({ path: process.env.SHOT_DIR + "/tier-qa-trail-form-" + w + ".png" }).catch(() => {});
  await p.fill('#tierdlg textarea[name="text"]', "No trail on this one", { timeout: 5000 }).catch(() => {});
  await p.click('#tierdlg form[data-tr-form="qanote"] button[type="submit"]', { timeout: 5000 }).catch(() => {}); await p.waitForTimeout(1000);
  ok(await front("#osap-qa-toast") && await front("#osap-qa-fab") && await p.evaluate(() => !!document.getElementById("flwv")), "QA " + at + ": the sent line and the button show over the trail, which stays open");
  ok(errors.length === 0, "QA over the trail " + at + ": no page errors " + errors.join(" | "));
  await ctx.close();
}
delete users["tok-qa"];
{
  // the owner's account can show owner-only locked layers: the screenshot keeps the map but none of them (owner 2026-12-06:
  // "Mine don't include the map?"). Magenta stands in for every kind of locked drawing (a canvas layer and a marker in locked
  // panes, the orbit pane, a locked panel, legend line, tagged rows and a pop-up); green is a public layer on the same map.
  const { ctx, p, errors } = await open("tok-owner");
  ok(await p.evaluate(() => !!document.getElementById("osap-qa-fab")), "QA: the owner has the QA button");
  await p.evaluate(() => { if (window.OSAP_TODAY && window.OSAP_TODAY.isOpen()) window.OSAP_TODAY.hide(); });
  await p.waitForTimeout(500);
  await p.evaluate(() => {
    const L = window.L, map = window.__asapMap, M = "#ff00ff"; map.invalidateSize(); const c = map.containerPointToLatLng([400, 450]);
    const pane = (n) => { if (!map.getPane(n)) map.createPane(n); map.getPane(n).style.zIndex = 650; return n; };
    /* a locked layer's pop-up: OSAP moves it into the Report panel (#rv-pkg), which is then left out of the picture too */
    L.circleMarker(c, { pane: pane("rfipane"), radius: 26, stroke: false, fillColor: M, fillOpacity: 1 }).addTo(map)
      .bindPopup('<div style="width:80px;height:40px;background:' + M + '">LOCKEDTEST layer pop-up</div>').openPopup();
    L.marker(map.containerPointToLatLng([60, 200]), { pane: pane("darkpane"), icon: L.divIcon({ className: "", html: '<div style="width:30px;height:30px;background:' + M + '">LOCKEDTEST</div>', iconSize: [30, 30] }) }).addTo(map);
    L.circle(map.containerPointToLatLng([300, 260]), { pane: pane("orbpane"), radius: 40000, color: M, weight: 8, fill: false }).addTo(map);
    L.circleMarker(map.containerPointToLatLng([90, 420]), { pane: pane("pubqatest"), radius: 26, stroke: false, fillColor: "#00ff00", fillOpacity: 1 }).addTo(map);
    const box = (id, attr, top) => { const d = document.createElement("div"); if (id) d.id = id; if (attr) d.setAttribute(attr[0], attr[1]);
      d.textContent = "LOCKEDTEST"; d.setAttribute("data-qatest", ""); d.style.cssText = "position:fixed;left:10px;top:" + top + "px;width:120px;height:24px;background:" + M + ";z-index:2000"; document.body.appendChild(d); };
    box("ml-rfi", null, 120); box(null, ["data-lg", "radarcov"], 160); box(null, ["data-osap-locked", ""], 200); box(null, ["class", "osap-locked-orbit"], 240);
  });
  await p.waitForTimeout(300);
  /* count magenta and green pixels in a picture, drawn into a canvas in the page */
  const count = (src) => p.evaluate((src) => new Promise((res) => { const im = new Image(); im.onload = () => {
    const cv = document.createElement("canvas"); cv.width = im.naturalWidth; cv.height = im.naturalHeight; const x = cv.getContext("2d"); x.drawImage(im, 0, 0);
    const d = x.getImageData(0, 0, cv.width, cv.height).data; let mag = 0, grn = 0;
    for (let i = 0; i < d.length; i += 4) { if (d[i] > 190 && d[i + 1] < 90 && d[i + 2] > 190) mag++; if (d[i] < 90 && d[i + 1] > 190 && d[i + 2] < 90) grn++; }
    res({ mag, grn, w: cv.width }); }; im.onerror = () => res(null); im.src = src; }), src);
  const png0 = await p.screenshot(); if (process.env.SHOT_DIR) (await import("node:fs")).writeFileSync(process.env.SHOT_DIR + "/tier-qa-owner-before.png", png0);
  const before = await count("data:image/png;base64," + png0.toString("base64"));
  ok(before && before.mag > 2000 && before.grn > 500, "QA owner: the stand-in locked drawings and the public layer are on screen " + JSON.stringify(before));
  await p.evaluate(() => document.getElementById("osap-qa-fab").click());
  await p.waitForFunction(() => { const d = document.getElementById("tierdlg"); return d && !d.hidden && !/Taking the screenshot/.test(d.textContent); }, null, { timeout: 15000 }).catch(() => {});
  const ui = await p.evaluate(() => { const f = document.querySelector("#tierdlg .trshot"), i = f && f.querySelector("img"); return { cap: f ? f.textContent : "", src: i ? i.src : "" }; });
  ok(/Owner-only layers and panels are left out/.test(ui.cap) && !/map is left out/.test(ui.cap), "QA: the owner's screenshot says owner-only layers are left out " + JSON.stringify(ui.cap.slice(0, 100)));
  const after = ui.src ? await count(ui.src) : null;
  if (process.env.SHOT_DIR && ui.src) (await import("node:fs")).writeFileSync(process.env.SHOT_DIR + "/tier-qa-owner-capture.jpg", Buffer.from(ui.src.split(",")[1], "base64"));
  ok(after && after.grn > 100, "QA: the owner's screenshot includes the map and its public layers " + JSON.stringify(after));
  ok(await p.evaluate(() => !!document.querySelector(".leaflet-rvlockpane-pane canvas, .leaflet-rvlockpane-pane path")), "QA: the ring round the owner-only item is drawn in its own pane");
  ok(after && after.mag === 0, "QA: no locked layer, panel, legend line or pop-up reaches the owner's screenshot " + JSON.stringify(after));
  const kept = await p.evaluate(() => { const pk = document.getElementById("rv-pkg");
    return { pane: !!document.querySelector(".leaflet-rfipane-pane canvas, .leaflet-rfipane-pane path"), panel: [...document.querySelectorAll("[data-qatest]")].filter((e) => e.getClientRects().length).length,
      pop: !!(pk && !pk.hidden && pk.hasAttribute("data-osap-locked") && /LOCKEDTEST/.test(pk.textContent)) || !!document.querySelector(".leaflet-popup-pane .leaflet-popup") }; });
  ok(kept.pane && kept.panel === 4 && kept.pop, "QA: the page itself is not changed by the capture (locked layers stay on the owner's screen) " + JSON.stringify(kept));
  ok(errors.length === 0, "QA owner: no page errors " + errors.join(" | "));
  await ctx.close();
}

delete env.OSAP_EARLY_ACCESS;
{
  const { ctx, p, errors } = await open("tok-early");
  const s = await state(p);
  ok(!(await wall(p)) && s.tier === "full" && !s.locked.length, "early access: a Free account has Full, nothing locked " + JSON.stringify(s));
  ok((await get(p, "data/live/ucdp.js")) === 200 && (await get(p, "data/live/evsum.js")) === 200, "early access: Mid and Full data open at the gate");
  await p.evaluate(() => window.OSAP_TIER.open && window.OSAP_TIER.open()); await p.waitForTimeout(600);
  const ed = await wall(p);
  ok(ed && /Early access: Full is free for every account until paid plans open/.test(ed.text) && /\(early access\)/.test(ed.text) && !/Paddle/.test(ed.text), "early access: Plan and sign-in says so, and names no Paddle");
  await p.screenshot({ path: process.env.SHOT_DIR ? process.env.SHOT_DIR + "/tier-early.png" : "/dev/null" }).catch(() => {});
  const acct = await p.evaluate(() => fetch("api/osap-account", { headers: { authorization: "Bearer tok-early" } }).then((r) => r.json()));
  ok(acct.tier === "full" && acct.early === true && acct.owner === false, "early access: the account answer says Full, early, not owner " + JSON.stringify({ t: acct.tier, e: acct.early }));
  ok(errors.length === 0, "early access: no page errors " + errors.join(" | "));
  await ctx.close();
}
{
  const { ctx, p } = await open();
  ok(!!(await wall(p)) && (await get(p, "data/live/ucdp.js")) !== 200 && (await get(p, "data/live/news.js")) !== 200, "early access: signed out, the sign-in screen still comes first and data is refused");
  ok(/Early access: Full is free for every account until paid plans open/.test((await wall(p) || {}).text || ""), "early access: the sign-in screen says new accounts get Full free");
  await p.screenshot({ path: process.env.SHOT_DIR ? process.env.SHOT_DIR + "/tier-wall-early.png" : "/dev/null" }).catch(() => {});
  await ctx.close();
}
// last sign-in (tools/owner.mjs signInPatch): only a page that has just signed in says so; a kept or renewed token never does
{
  ok(!meta[uid(6)].osap_signin, "a page opened with a kept token records no sign-in " + JSON.stringify(meta[uid(6)].osap_signin));
  const ask = (tok, mark) => ACCOUNT(new Request(base + "api/osap-account", { headers: { authorization: "Bearer " + tok, ...(mark ? { "x-osap-signin": "1" } : {}) } }));
  await ask("tok-early", false);
  ok(!meta[uid(6)].osap_signin, "a plan check without the sign-in mark writes no sign-in time");
  await ask("tok-early", true);
  const t1 = meta[uid(6)].osap_signin;
  ok(Date.now() - Date.parse(t1 || 0) < 10e3, "a plan check with the sign-in mark records the server's time " + t1);
  await ask("tok-early", true);
  ok(meta[uid(6)].osap_signin === t1 && meta[uid(6)].roles.join() === "", "asked again within a minute: nothing new is written, the rest of the account is kept");
  const before = JSON.stringify(meta);
  ok((await (await ask("forged", true)).json()).signedIn === false && JSON.stringify(meta) === before, "a forged token with the mark writes nothing to any account");
}
env.OSAP_EARLY_ACCESS = "off";
{
  const r = await (await ACCOUNT(new Request(base + "api/osap-account", { headers: { authorization: "Bearer tok-early" } }))).json();
  ok(r.tier === "free" && r.early === false && !("paddle" in r), "early access ends with OSAP_EARLY_ACCESS=off, and the account answer has no Paddle settings " + JSON.stringify({ t: r.tier, e: r.early }));
}
// the Terms (tools/terms.mjs): an account that has not agreed is held on the Terms screen until it ticks the box
users["tok-terms"] = { id: uid(8), email: "terms@test", roles: ["mid"] }; meta[uid(8)] = { roles: ["mid"] };
{
  const ask = (m, b) => ACCOUNT(new Request(base + "api/osap-account", { method: m, headers: { authorization: "Bearer tok-terms", "content-type": "application/json" }, body: b ? JSON.stringify(b) : undefined }));
  const r0 = await (await ask("GET")).json();
  ok(r0.terms && r0.terms.version === TERMS_VERSION && r0.terms.accepted === false, "Terms: an account that has not agreed is told so");
  ok((await ask("POST", { accept: "2000-01-01" })).status === 409 && !meta[uid(8)].osap_terms, "Terms: agreeing to an old version is refused, and nothing is written");
  const { ctx, p, errors } = await open("tok-terms");
  const tw = await wall(p);
  ok(tw && !tw.x && /Terms of Service/.test(tw.text) && !!(await p.$('#tierdlg form[data-tr-form="terms"] input[name="agree"]')), "Terms: the account is held on the Terms screen, with no close button");
  await p.evaluate(() => window.OSAP_TIER.open && window.OSAP_TIER.open("plans")); await p.waitForTimeout(300);
  ok(/Terms of Service/.test(((await wall(p)) || {}).text || ""), "Terms: opening Plan and sign-in still shows the Terms first");
  await p.click('#tierdlg form[data-tr-form="terms"] button[type="submit"]'); await p.waitForTimeout(600);
  ok(!meta[uid(8)].osap_terms && !!(await wall(p)), "Terms: without the tick nothing is saved and the screen stays");
  await p.check('#tierdlg input[name="agree"]'); await p.click('#tierdlg form[data-tr-form="terms"] button[type="submit"]'); await p.waitForTimeout(1500);
  const t = meta[uid(8)].osap_terms;
  ok(t && t.version === TERMS_VERSION && t.via === "prompt" && Date.parse(t.at) > Date.now() - 600e3 && meta[uid(8)].roles.join() === "mid", "Terms: ticking the box writes the version and time to the account, keeping its plan " + JSON.stringify(t));
  ok(!(await wall(p)), "Terms: once agreed, the Terms screen closes");
  ok(errors.length === 0, "Terms: no page errors " + errors.join(" | "));
  await ctx.close();
  const r1 = await (await ask("GET")).json();
  ok(r1.terms.accepted === true && r1.terms.at === new Date(Date.parse(t.at)).toISOString(), "Terms: the account answer now says agreed, with the time");
}
// Plan links (2026-12-17): ?plan=full&src=<tag> from a post, issue or page opens the plans with Full ready, once signed in and
// agreed, kept through the sign-in screen; the tag goes with the checkout; nothing is bought without the button.
env.STRIPE_SECRET_KEY = "sk_test_planlink"; env.STRIPE_PRICE_FULL = "price_full_m,price_full_y"; env.STRIPE_PRICE_MID = "price_mid_m";
{
  const { ctx, p, errors } = await open("tok-free", "?plan=full&src=CT02");
  const asked = [];
  await ctx.route(/\/api\/stripe-checkout$/, (r) => { asked.push(r.request().postDataJSON()); r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ url: base + "#stripe-stand-in" }) }); });
  const w = await wall(p);
  ok(w && /Plan and sign-in/.test(w.text) && /followed a link to the Full plan/.test(w.text) && /Nothing is charged until/.test(w.text), "plan link: a Free account sees the plans with the Full link's note: " + (w ? w.text.slice(0, 120) : ""));
  ok(!/[?&](plan|src)=/.test(await p.evaluate(() => location.href)) && (await p.evaluate(() => localStorage.getItem("osap-plan-link"))) === null, "plan link: taken off the address and forgotten once shown");
  ok(asked.length === 0, "plan link: nothing is bought until the button is pressed");
  const btns = await p.evaluate(() => ({ full: Array.prototype.map.call(document.querySelectorAll('#tierdlg [data-tr-buy="full"]'), (b) => b.textContent + "|" + (b.getAttribute("data-tr-period") || "")), mid: Array.prototype.map.call(document.querySelectorAll('#tierdlg [data-tr-buy="mid"]'), (b) => b.textContent) }));
  ok(btns.full.join() === "Yearly|year,Monthly|" && !btns.mid.length, "yearly first: Full shows yearly then monthly, and Mid has no button though its old price is still set " + JSON.stringify(btns));
  await p.click('#tierdlg [data-tr-buy="full"][data-tr-period="year"]'); await p.waitForTimeout(1500);
  ok(asked.length === 1 && asked[0].tier === "full" && asked[0].period === "year" && asked[0].src === "ct02", "plan link: the yearly Full button opens checkout with the link's tag " + JSON.stringify(asked));
  ok(errors.length === 0, "plan link: no page errors " + errors.join(" | "));
  await ctx.close();
}
{
  const { ctx, p, errors } = await open("tok-full", "?plan=full&src=ct02");
  ok(!(await wall(p)) && (await p.evaluate(() => localStorage.getItem("osap-plan-link"))) === null, "plan link: an account that already has Full opens OSAP as usual and the link is forgotten");
  ok(errors.length === 0, "plan link (Full): no page errors " + errors.join(" | "));
  await ctx.close();
}
{
  const { ctx, p, errors } = await open("", "?plan=full&src=li-1");
  ok(/Sign in to OSAP/.test(((await wall(p)) || {}).text || "") && JSON.parse(await p.evaluate(() => localStorage.getItem("osap-plan-link")) || "{}").src === "li-1", "plan link signed out: the sign-in screen, with the link kept on the device");
  const sign = await asked(p);
  ok(sign && sign.h === "OSAP Full" && sign.price === PRICES.full && /news archive back to April 2013/.test(sign.text), "plan link signed out: the sign-in screen names the plan, its price from tools/tiers.mjs and what it opens " + JSON.stringify(sign));
  ok(sign && sign.links.length === 1 && sign.links[0] === "https://axiom-intelligence-systems.com/claim-trail/issue-01.html|_blank|noopener noreferrer", "plan link signed out: one sample trail to read without an account, in a new tab");
  await p.click('#tierdlg [data-tr="signup"]'); ok((await asked(p) || {}).h === "OSAP Full", "plan link signed out: the plan stays named while making an account");
  await p.click('#tierdlg [data-tr="signin"]');
  await p.fill('#tierdlg input[name="email"]', "free@test"); await p.fill('#tierdlg input[name="password"]', PW["free@test"]);
  await Promise.all([p.waitForEvent("load", { timeout: 15000 }).catch(() => null), p.click('#tierdlg button[type="submit"]')]);
  await p.waitForTimeout(6000);
  ok(/followed a link to the Full plan/.test(((await wall(p)) || {}).text || ""), "plan link signed out: after signing in, the plans open with Full ready");
  await p.evaluate(() => localStorage.setItem("osap-plan-link", JSON.stringify({ t: "full", src: "old", at: Date.now() - 4 * 86400000 })));
  await p.reload(); await p.waitForTimeout(6000);
  ok(!/followed a link/.test(((await wall(p)) || {}).text || "") && (await p.evaluate(() => localStorage.getItem("osap-plan-link"))) === null, "plan link: a link kept more than 3 days is dropped");
  ok(errors.length === 0, "plan link signed out: no page errors " + errors.join(" | "));
  await ctx.close();
}
// A link published while Mid was sold (Claim Trail issues): it opens Full, says why, and keeps its tag for the checkout
{
  const { ctx, p, errors } = await open("tok-free", "?plan=mid&src=CT01");
  const sent = [];
  await ctx.route(/\/api\/stripe-checkout$/, (r) => { sent.push(r.request().postDataJSON()); r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ url: base + "#stripe-stand-in" }) }); });
  const w = ((await wall(p)) || {}).text || "";
  ok(/Your link was for the Mid plan, which is no longer sold\. The trail behind a story and key dates are now free\. Full has everything else Mid had/.test(w) && !sent.length, "old Mid link: the plans open on Full and say why " + w.slice(0, 200));
  await p.click('#tierdlg [data-tr-buy="full"][data-tr-period="year"]'); await p.waitForTimeout(1500);
  ok(sent.length === 1 && sent[0].tier === "full" && sent[0].src === "ct01", "old Mid link: the tag goes with the Full checkout " + JSON.stringify(sent));
  ok(errors.length === 0, "old Mid link: no page errors " + errors.join(" | "));
  await ctx.close();
}
// The other plan links on the sign-in screen (2026-12-22): an old Mid link names Full and says so, Team names its own price; no link (or an unknown plan) keeps the usual screen
for (const [q, h, price] of [["?plan=mid&src=ct01", "OSAP Full", PRICES.full], ["?plan=team&src=t1", "OSAP Team", `US$${BUSINESS.team.seat.year} a seat a year or US$${BUSINESS.team.seat.month} a seat a month, ${BUSINESS.team.minSeats} seats or more`], ["", null], ["?plan=gold", null]]) {
  const { ctx, p, errors } = await open("", q);
  const s = await asked(p), t = ((await wall(p)) || {}).text || "";
  ok(h ? s && s.h === h && s.price === price && !/See beyond the headlines/.test(t) : !s && /See beyond the headlines/.test(t), "sign-in screen for " + (q || "no link") + ": " + (h ? "names " + h + " and its price " : "the usual screen ") + JSON.stringify(s));
  if (h === "OSAP Team") {
    await p.fill('#tierdlg input[name="email"]', "free@test"); await p.fill('#tierdlg input[name="password"]', PW["free@test"]);
    await Promise.all([p.waitForEvent("load", { timeout: 15000 }).catch(() => null), p.click('#tierdlg button[type="submit"]')]);
    await p.waitForTimeout(6000);
    ok(/Team and organization/.test(((await wall(p)) || {}).text || ""), "team link: after signing in, the team plans open");
  }
  ok(errors.length === 0, "sign-in screen for " + (q || "no link") + ": no page errors " + errors.join(" | "));
  await ctx.close();
}
// Store app (Google Play, 2026-12-20): the Android app opens /index.html?osap_app=play. Inside it nothing can be bought:
// no buy buttons, no prices, no billing or team plan links, no Upgrade pill, no paid report form. The mark lives for the tab only.
{
  const { ctx, p, errors } = await open("tok-free", "?osap_app=play&plan=full&src=ct02");
  const asked = [];
  await ctx.route(/\/api\/(stripe-checkout|osap-commission)/, (r) => { asked.push(r.request().url()); r.fulfill({ status: 500, body: "{}" }); });
  const w = await wall(p);
  ok(!w || !/followed a link to the Full plan/.test(w.text), "store app: a plan link does not open the plans to buy");
  await p.evaluate(() => window.OSAP_TIER.open()); await p.waitForTimeout(400);
  const s = await p.evaluate(() => {
    const d = document.getElementById("tierdlg");
    return { url: location.href, mark: sessionStorage.getItem("osap-store-app"), local: localStorage.getItem("osap-store-app"), store: window.OSAP_TIER.store(), top: window.OSAP_TIER.account().top,
      commission: !!(window.OSAP_COMMISSION && window.OSAP_COMMISSION.on()), buy: d.querySelectorAll("[data-tr-buy]").length, team: d.querySelectorAll('[data-tr="team"]').length,
      billing: /billing\.stripe\.com/.test(d.innerHTML), price: /US\$|\$\d/.test(d.textContent), note: !!d.querySelector(".trstore"), text: d.textContent };
  });
  ok(!/osap_app=/.test(s.url) && s.mark === "play" && s.local === null && s.store === "play", "store app: marked for this tab only and taken off the address " + JSON.stringify({ url: s.url.slice(base.length), mark: s.mark, local: s.local }));
  ok(s.note && /Plans can't be bought in this app/.test(s.text) && s.buy === 0 && s.team === 0 && !s.billing && !s.price, "store app: plans shown without prices, buy, team or billing links " + JSON.stringify({ buy: s.buy, team: s.team, billing: s.billing, price: s.price }));
  ok(/Free/.test(s.text) && /Full/.test(s.text), "store app: the plan names and what each gives are still listed");
  ok(s.top === true && s.commission === false, "store app: no Upgrade pill and no paid report form " + JSON.stringify({ top: s.top, commission: s.commission }));
  await p.screenshot({ path: process.env.SHOT_DIR ? process.env.SHOT_DIR + "/store-plans.png" : "/dev/null" }).catch(() => null);
  await p.reload(); await p.waitForTimeout(6000);
  ok((await p.evaluate(() => window.OSAP_TIER.store())) === "play", "store app: still marked after moving within the app");
  ok(asked.length === 0, "store app: checkout never asked " + JSON.stringify(asked));
  ok(errors.length === 0, "store app: no page errors " + errors.join(" | "));
  await ctx.close();
}
{
  // the same account in a normal browser tab is not marked and keeps its buy buttons (Chrome shares storage with the app)
  const { ctx, p, errors } = await open("tok-free");
  await p.evaluate(() => localStorage.setItem("osap-store-app", "play"));
  await p.evaluate(() => window.OSAP_TIER.open()); await p.waitForTimeout(400);
  const s = await p.evaluate(() => ({ store: window.OSAP_TIER.store(), buy: document.querySelectorAll("#tierdlg [data-tr-buy]").length, top: window.OSAP_TIER.account().top }));
  ok(s.store === "" && s.buy > 0 && s.top === false, "website: not the store app, buy buttons and Upgrade pill stay " + JSON.stringify(s));
  ok(errors.length === 0, "website: no page errors " + errors.join(" | "));
  await ctx.close();
}
// 20. Delete my account (app stores, 2026-12-19): the person's own email and DELETE, then the account is gone and the device signed out
{
  users["tok-del"] = { id: uid(7), email: "del@test", roles: [] }; // a Free account, added here so the Users step counts stay as they were
  meta[uid(7)] = { roles: [], osap_terms: { version: TERMS_VERSION, at: "2026-10-01T00:00:00Z" } };
  const { ctx, p, errors } = await open("tok-del");
  await p.evaluate(() => window.OSAP_TIER.open()); await p.waitForTimeout(300);
  await p.click('#tierdlg [data-tr="delete"]'); await p.waitForTimeout(300);
  let w = await wall(p);
  ok(w && /Delete my account/.test(w.text) && /cannot be undone/.test(w.text) && !!(await p.$('#tierdlg input[name="confirm"]')), "delete: its own screen, which says it cannot be undone");
  await p.screenshot({ path: process.env.SHOT_DIR ? process.env.SHOT_DIR + "/delete-account.png" : "/dev/null" }).catch(() => null);
  await p.fill('#tierdlg input[name="email"]', "del@test"); await p.fill('#tierdlg input[name="confirm"]', "delete");
  await p.click('#tierdlg form[data-tr-form="delete"] button[type="submit"]'); await p.waitForTimeout(600);
  ok(/Type DELETE/.test(await msg(p)) && deletedIds.length === 0, "delete: lower-case delete is refused on the page: " + (await msg(p)));
  await p.fill('#tierdlg input[name="email"]', "free@test"); await p.fill('#tierdlg input[name="confirm"]', "DELETE");
  await p.click('#tierdlg form[data-tr-form="delete"] button[type="submit"]'); await p.waitForTimeout(1200);
  ok(deletedIds.length === 0 && !!(await auth(p)), "delete: another account's email deletes nothing and stays signed in: " + (await msg(p)));
  await p.fill('#tierdlg input[name="email"]', "Del@Test "); await p.fill('#tierdlg input[name="confirm"]', "DELETE");
  await p.click('#tierdlg form[data-tr-form="delete"] button[type="submit"]'); await p.waitForTimeout(1200);
  ok(deletedIds.length === 1 && deletedIds[0] === uid(7) && /account is deleted/.test(await msg(p)), "delete: own email and DELETE delete this account only: " + (await msg(p)));
  ok(!(await auth(p)), "delete: the token is gone from the device at once");
  await p.waitForSelector('#sodlg [data-so="go"]', { timeout: 10000 });
  await p.evaluate(() => { window.name = "t-seeded"; });
  await Promise.all([p.waitForEvent("load", { timeout: 20000 }).catch(() => null), p.click('#sodlg [data-so="go"]', { delay: 1300 })]);
  await p.waitForTimeout(6000);
  ok(/Sign in to OSAP/.test((await wall(p) || {}).text || "") && !(await p.evaluate(() => /nf_jwt=/.test(document.cookie))), "delete: then the device is erased and shows the sign-in screen");
  const rec = [...delStores.deletions.m.values()].map((v) => v.body).join(" ");
  ok(delStores.deletions.m.size === 1 && !/del@test/.test(rec), "delete: one deletion record, without the email in it");
  ok(errors.length === 0, "delete: no page errors " + errors.join(" | "));
  await ctx.close();
}
delete env.STRIPE_SECRET_KEY; delete env.STRIPE_PRICE_FULL; delete env.STRIPE_PRICE_MID;
await browser.close(); server.close();
console.log(fails ? fails + " FAILED" : "all passed");
process.exit(fails ? 1 : 0);
