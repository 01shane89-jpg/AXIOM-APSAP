// Headless check of the owner's passkey step (assets/osap-stepup.js, netlify/functions/osap-passkey.mjs, tools/stepup.mjs) at the
// live address, with Chromium's virtual authenticator making and using real passkeys against the real server code (Identity and
// Netlify Blobs are stand-ins). Checked: off, nothing changes and nobody is asked; a passkey needs the recovery code; two devices
// are set up before it goes on; on, the password alone keeps the owner tools shut (a stolen password on another computer too) and
// the app still opens as Full; the passkey opens them; a wrong device cannot; every device lost, the recovery code lets a new
// one in; a preview carries the step for that preview only; another account never loads the file.
// Run from the repo root: node tests/stepup_smoke.mjs   (needs the playwright package and Chromium; SHOTS=<folder> keeps pictures)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
import { lockedAsset } from "../tools/locked.mjs";
import { TERMS_VERSION } from "../tools/terms.mjs";
import { REPO } from "../tools/preview_pass.mjs";

const LIVE = "https://osap.axiom-intelligence-systems.com", PRV = "https://deploy-preview-7--axiom-osap.netlify.app";
const SITES = /^https:\/\/(osap\.axiom-intelligence-systems\.com|deploy-preview-7--axiom-osap\.netlify\.app)/;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".webmanifest": "application/manifest+json" };
const CODE = "smoke-recovery-code-0123456789abcdef", root = process.cwd();
const users = { "t.owner.s": { id: "u1", email: "owner@test", roles: ["owner"] }, "t.full.s": { id: "u2", email: "full@test", roles: ["full"] } };
const asUser = (w) => ({ id: w.id, email: w.email, confirmed_at: "2026-10-01T00:05:00Z", app_metadata: { roles: w.roles, osap_terms: { version: TERMS_VERSION, at: "2026-10-01T00:00:00Z" } } });
let fails = 0; const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
const body = (req) => new Promise((r) => { let s = ""; req.on("data", (c) => (s += c)); req.on("end", () => r(s)); });
const json = (res, st, o) => { res.writeHead(st, { "content-type": "application/json" }); res.end(JSON.stringify(o)); };
async function file(res, p) { try { const b = await readFile(join(root, p)); res.writeHead(200, { "Content-Type": TYPES[extname(p)] || "application/octet-stream" }); res.end(b); } catch { res.writeHead(404); res.end(); } }
async function send(res, r) { const h = {}; r.headers.forEach((v, k) => { h[k] = v; }); res.writeHead(r.status, h); res.end(Buffer.from(await r.arrayBuffer())); }
const asked = [];
const server = createServer(async (req, res) => {
  const u = new URL(req.url, "http://x"), p = normalize(decodeURIComponent(u.pathname)).replace(/^([/\\])+/, "") || "index.html", host = req.headers["x-site"] || base;
  if (p.startsWith("AXIOM-APSAP/")) return file(res, p.slice(12));
  if (p === ".netlify/identity/user") { const w = users[String(req.headers.authorization || "").replace(/^Bearer /, "")]; return w ? json(res, 200, asUser(w)) : json(res, 401, {}); }
  if (p.startsWith(".netlify/")) return json(res, 404, {});
  if (/stepup|osap-passkey/.test(p)) asked.push(p);
  const R = new Request(host + req.url, { method: req.method, headers: req.headers, body: /GET|HEAD/.test(req.method) ? undefined : await body(req) });
  if (p === "api/osap-account") return send(res, await ACCOUNT(R));
  if (p === "api/osap-preview-pass") return send(res, await PASS(R));
  if (p === "api/osap-passkey") return send(res, await PK(R));
  if (/^api\//.test(p)) return json(res, 404, {});
  if (lockedAsset(p)) return send(res, await LOCKED(R, { next: async () => new Response(await readFile(join(root, p))) }));
  if (/^(data|source)\//.test(p)) { const r = await GATE(R); if (r) return send(res, r); }
  return file(res, p);
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const base = `http://127.0.0.1:${server.address().port}`;
const env = { OSAP_DATA_ORIGIN: base + "/AXIOM-APSAP", OSAP_OWNERS: "", OSAP_EARLY_ACCESS: "off", OSAP_OWNER_RECOVERY: CODE };
globalThis.Netlify = { env: { get: (k) => env[k] } };
const realFetch = globalThis.fetch;
globalThis.fetch = (url, opt) => realFetch(typeof url === "string" || url instanceof URL ? String(url).replace(SITES, base) : url, opt);
const GATE = (await import("../netlify/edge-functions/osap-data.js")).default, LOCKED = (await import("../netlify/edge-functions/osap-locked.js")).default;
const ACCOUNT = (await import("../netlify/functions/osap-account.mjs")).default;
const passFn = await import("../netlify/functions/osap-preview-pass.mjs"), PASS = passFn.default;
const same = { head: { repo: { full_name: REPO, fork: false } }, base: { repo: { full_name: REPO } } };
passFn.useFetch(async (url, opt) => (/api\.github\.com/.test(String(url)) ? new Response(JSON.stringify(same)) : fetch(url, opt)));
const pk = await import("../netlify/functions/osap-passkey.mjs"), PK = pk.default, m = new Map();
pk.useTest({ store: { get: async (k) => (m.has(k) ? structuredClone(m.get(k)) : null), setJSON: async (k, v) => { m.set(k, structuredClone(v)); }, delete: async (k) => { m.delete(k); },
  list: async ({ prefix }) => ({ blobs: [...m.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })) }) } });

const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
/** one device: its own storage and its own authenticator */
async function device(tok = "t.owner.s", viewport = { width: 1200, height: 860 }) {
  const ctx = await browser.newContext({ viewport, serviceWorkers: "block" });
  await ctx.route(SITES, async (route) => {
    const rq = route.request(), u = new URL(rq.url());
    const r = await realFetch(base + u.pathname + u.search, { method: rq.method(), headers: { ...(await rq.allHeaders()), "x-site": u.origin }, body: rq.postDataBuffer() || undefined, redirect: "manual" });
    const h = {}; r.headers.forEach((v, k) => { if (k !== "content-encoding" && k !== "content-length") h[k] = v; });
    await route.fulfill({ status: r.status, headers: h, body: Buffer.from(await r.arrayBuffer()) });
  });
  await ctx.route(/^https?:\/\/(?!osap\.axiom-intelligence-systems\.com|deploy-preview-7--axiom-osap\.netlify\.app)/, (r) => r.abort());
  await ctx.addInitScript({ content: "(" + function (tok, live) {
    if (location.origin !== live || localStorage.getItem("osap-auth")) return;
    localStorage.setItem("osap-auth", JSON.stringify({ access_token: tok, refresh_token: tok, until: Date.now() + 3000e3 })); document.cookie = "nf_jwt=" + tok + "; path=/; secure";
  }.toString() + ")(" + JSON.stringify(tok) + "," + JSON.stringify(LIVE) + ")" });
  const p = await ctx.newPage(), errors = []; p.on("pageerror", (e) => errors.push(String(e.message).split("\n")[0]));
  const cdp = await ctx.newCDPSession(p); await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", { options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
  return { ctx, p, errors };
}
const ready = (p) => p.waitForFunction(() => window.OSAP_TIER && window.OSAP_TIER.on(), null, { timeout: 40000 });
const go = async (p, u = LIVE + "/") => { await p.goto(u); await ready(p); await p.waitForTimeout(1500); };
const rfi = (p) => p.evaluate(() => fetch("/assets/osap-rfi.js").then((r) => r.status));
const isOwner = (p) => p.evaluate(() => window.OSAP_TIER.owner());
const shot = async (p, n) => { if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + "/" + n + ".png" }); };
const saved = (p, n) => p.waitForFunction((n) => document.querySelectorAll("#osap-stepbox li").length === n, n, { timeout: 15000 });
async function addHere(p, name, code) {
  await p.evaluate(() => window.OSAP_TIER.open()); await p.click('#tierdlg [data-tr="passkeys"]');
  await p.waitForSelector('#osap-stepbox input[name="name"]'); await p.waitForFunction(() => !document.querySelector("#osap-stepbox button[disabled]"));
  await p.fill('#osap-stepbox input[name="name"]', name); await p.fill('#osap-stepbox input[name="code"]', code); await p.click('#osap-stepbox button[type="submit"]');
}
const reloaded = async (p, act) => { await Promise.all([p.waitForNavigation({ timeout: 20000 }), act()]); await ready(p); await p.waitForTimeout(1500); };

try {
  // 1. off, with the recovery code set: the owner works as before and sets up two devices
  const lap = await device(); await go(lap.p);
  ok((await isOwner(lap.p)) && (await rfi(lap.p)) === 200 && !(await lap.p.$("#osap-stepbar")), "off: the owner tools open on the password, nothing is asked");
  await addHere(lap.p, "Laptop", "not-the-code-0123456789abcdef"); await lap.p.waitForFunction(() => /not the recovery code/.test(document.querySelector("#osap-stepbox .m")?.textContent || ""));
  ok(!m.has("keys/u1"), "a wrong recovery code saves no passkey");
  await lap.p.fill('#osap-stepbox input[name="name"]', "Laptop"); await lap.p.fill('#osap-stepbox input[name="code"]', CODE); await lap.p.click('#osap-stepbox button[type="submit"]'); await saved(lap.p, 1);
  ok(/second device/.test(await lap.p.textContent("#osap-stepbox .m")), "the first passkey is saved, and it says to add a second device"); await shot(lap.p, "list");
  const phone = await device("t.owner.s", { width: 390, height: 844 }); await go(phone.p); await addHere(phone.p, "Phone", CODE); await saved(phone.p, 2);
  ok(m.get("keys/u1").keys.length === 2 && !JSON.stringify(m.get("keys/u1")).includes("private"), "two devices saved, public keys only");

  // 2. on: the devices that hold a passkey, then a stolen password on another computer
  env.OSAP_STEPUP = "on";
  await lap.ctx.clearCookies({ name: "__Host-osap_step" }); await go(lap.p); await lap.p.waitForSelector("#osap-stepbar");
  ok(!(await isOwner(lap.p)) && (await rfi(lap.p)) === 404, "on: the password alone keeps the owner tools shut (404)");
  ok((await lap.p.evaluate(() => window.OSAP_TIER.tier())) === "full" && (await lap.p.evaluate(() => fetch("/data/live/news.js").then((r) => r.status))) === 200, "and OSAP itself still opens, on Full"); await shot(lap.p, "bar");
  await reloaded(lap.p, () => lap.p.click('#osap-stepbar [data-s="go"]'));
  ok((await isOwner(lap.p)) && (await rfi(lap.p)) === 200 && !(await lap.p.$("#osap-stepbar")), "the passkey opens them, and the bar is gone");
  const jsSees = await lap.p.evaluate(() => document.cookie); ok(!/osap_step/.test(jsSees), "page scripts cannot read the step's cookie");
  const thief = await device(); await go(thief.p); await thief.p.waitForSelector("#osap-stepbar");
  await thief.p.click('#osap-stepbar [data-s="go"]'); await thief.p.waitForFunction(() => /closed or timed out|not accepted/.test(document.querySelector("#osap-stepbar p")?.textContent || ""), null, { timeout: 90000 });
  ok(!(await isOwner(thief.p)) && (await rfi(thief.p)) === 404, "a stolen password on another computer: no passkey, no owner tools");
  await addHere(thief.p, "Mine now", "guess-guess-guess-guess-guess"); await thief.p.waitForFunction(() => /not the recovery code/.test(document.querySelector("#osap-stepbox .m")?.textContent || ""));
  ok(m.get("keys/u1").keys.length === 2 && (await rfi(thief.p)) === 404, "and cannot add its own passkey");

  // 3. a preview carries the step for itself only
  await go(lap.p, PRV + "/"); await lap.p.waitForFunction((h) => location.origin === h && window.OSAP_TIER && window.OSAP_TIER.on() && window.OSAP_TIER.signedIn(), PRV, { timeout: 40000 }); await lap.p.waitForTimeout(1500);
  ok((await isOwner(lap.p)) && (await rfi(lap.p)) === 200 && !/osap-step/.test(lap.p.url()), "a preview opens as the owner, with nothing left in its address");
  const c = (await lap.ctx.cookies(PRV)).find((x) => x.name === "__Host-osap_step");
  const r = await LOCKED(new Request(LIVE + "/assets/osap-rfi.js", { headers: { cookie: "nf_jwt=t.owner.s; __Host-osap_step=" + (c && c.value) } }), { next: async () => new Response("x") });
  ok(c && r.status === 404, "and what the preview holds is refused at the live site");

  // 4. every device lost: a new one with the password and the recovery code
  const fresh = await device(); await go(fresh.p); await fresh.p.waitForSelector("#osap-stepbar"); await addHere(fresh.p, "New laptop", CODE); await saved(fresh.p, 3);
  await reloaded(fresh.p, () => fresh.p.click('#osap-stepbox [data-s="close"]'));
  ok((await isOwner(fresh.p)) && (await rfi(fresh.p)) === 200, "every device lost: the password and the recovery code let a new one in");
  // 5. the way out: the switch off in Netlify gives the old behavior back
  env.OSAP_STEPUP = "off"; await go(thief.p); ok((await rfi(thief.p)) === 200, "switched off: as before this change"); env.OSAP_STEPUP = "on";
  // 6. another account
  asked.length = 0; const full = await device("t.full.s"); await go(full.p);
  ok(!asked.length && !(await full.p.$("#osap-stepbar")) && (await full.p.evaluate(() => window.OSAP_TIER.tier())) === "full", "another account: never asked, and the file is never loaded");
  for (const [n, d] of Object.entries({ lap, phone, thief, fresh, full })) ok(!d.errors.length, n + ": no page errors " + d.errors.join(" | "));
} catch (e) { ok(false, "stopped: " + String(e.stack || e).slice(0, 600)); }
await browser.close(); server.close();
console.log(fails ? fails + " FAILED" : "all passed"); process.exit(fails ? 1 : 0);
