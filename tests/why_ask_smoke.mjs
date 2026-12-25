// Headless check of the one question (assets/osap-why.js) against the real function (netlify/functions/osap-why.mjs): switched off
// nothing is drawn; switched on it waits for open windows, shows once, takes an answer or a skip, never returns; a failed send
// keeps the words; the owner is not asked, reads the answers in Settings > Users and deletes one; it fits a phone.
// Netlify Identity and Netlify Blobs are stand-ins. SHOT_DIR=<folder> keeps pictures.
// Run from the repo root: node tests/why_ask_smoke.mjs   (needs the playwright package, Chromium and npm ci --prefix netlify)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
import { TERMS_VERSION } from "../tools/terms.mjs";
import { APPROVAL, SWITCH, WORDS } from "../tools/why_ask.mjs";
import { memoryStore } from "./codes_store.mjs";

const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".webp": "image/webp", ".webmanifest": "application/manifest+json" };
const root = process.cwd(), terms = { version: TERMS_VERSION, at: "2026-10-01T00:00:00Z" };
const mk = (n, email, roles = []) => ({ id: "00000000-0000-4000-8000-0000000000" + n, email, created_at: "2026-10-01T00:00:00Z", confirmed_at: "2026-10-01T00:05:00Z", app_metadata: { roles, osap_terms: terms } });
const users = { "tok-a": mk("a1", "reader@test.org"), "tok-b": mk("a2", "second@test.org"), "tok-own": mk("a3", "own@test.org", ["owner"]) };
let base = "", breakNext = false;
async function file(res, p) {
  try { const body = await readFile(join(root, p)); res.writeHead(200, { "Content-Type": TYPES[extname(p)] || "application/octet-stream" }); res.end(body); }
  catch { res.writeHead(404); res.end(); }
}
async function send(res, r) { const h = {}; r.headers.forEach((v, k) => { h[k] = v; }); res.writeHead(r.status, h); res.end(Buffer.from(await r.arrayBuffer())); }
const body = (req) => new Promise((r) => { let s = ""; req.on("data", (c) => (s += c)); req.on("end", () => r(s)); });
const server = createServer(async (req, res) => {
  const u = new URL(req.url, "http://x"), p = normalize(decodeURIComponent(u.pathname)).replace(/^([/\\])+/, "") || "index.html";
  if (p.startsWith("AXIOM-APSAP/")) return file(res, p.slice("AXIOM-APSAP/".length));
  const R = new Request(base + req.url.slice(1), { method: req.method, headers: req.headers, body: /GET|HEAD/.test(req.method) ? undefined : await body(req) });
  if (p.startsWith(".netlify/identity/")) {
    const who = p.endsWith("/user") && users[(req.headers.authorization || "").replace(/^Bearer /, "")];
    if (!who && p.endsWith("admin/users")) { res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify({ users: Object.values(users) })); return; }
    res.writeHead(who ? 200 : 401, { "content-type": "application/json" }); res.end(JSON.stringify(who || {})); return;
  }
  if (p === "api/osap-account") return send(res, await ACCOUNT(R));
  if (p === "api/osap-users") return send(res, await USERS(R));
  if (p === "api/osap-why") { if (breakNext && req.method === "POST") { breakNext = false; res.writeHead(500); res.end("{}"); return; } return send(res, await WHY(R)); }
  if (/^(data|source)\//.test(p)) { const r = await GATE(R); if (r) return send(res, r); return file(res, p); }
  return file(res, p);
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
base = `http://127.0.0.1:${server.address().port}/`;
const env = { OSAP_EARLY_ACCESS: "off", OSAP_DATA_ORIGIN: base + "AXIOM-APSAP", OSAP_OWNERS: "" };
globalThis.Netlify = { env: { get: (k) => env[k] } };
globalThis.netlifyIdentityContext = { url: base + ".netlify/identity", token: "op-token" };
const GATE = (await import("../netlify/edge-functions/osap-data.js")).default;
const ACCOUNT = (await import("../netlify/functions/osap-account.mjs")).default;
const USERS = (await import("../netlify/functions/osap-users.mjs")).default;
const whyFn = await import("../netlify/functions/osap-why.mjs"), WHY = whyFn.default, S = memoryStore(); whyFn.useStore(() => S);

const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
async function open(token, viewport = { width: 1400, height: 900 }) {
  const ctx = await browser.newContext({ viewport, serviceWorkers: "block", deviceScaleFactor: process.env.SHOT_DIR ? 2 : 1 });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  await ctx.addInitScript({ content: "if(!sessionStorage.getItem('t-seeded'))try{sessionStorage.setItem('t-seeded','1');localStorage.setItem('osap-auth',JSON.stringify({access_token:'" + token + "',refresh_token:'" + token + "',until:Date.now()+3600e3}));document.cookie='nf_jwt=" + token + "; path=/'}catch(e){}" });
  const p = await ctx.newPage(), errors = [];
  p.on("pageerror", (e) => errors.push(String(e.stack || e.message).split("\n").slice(0, 2).join(" ")));
  const asked = p.waitForResponse((r) => /api\/osap-why/.test(r.url()), { timeout: 60000 }).catch(() => null); // the page's own question to the server
  await p.goto(base); await p.waitForFunction(() => window.OSAP_TIER && window.OSAP_TIER.on() && window.OSAP_TIER.signedIn(), null, { timeout: 30000 });
  return { ctx, p, errors, asked };
}
const card = (p) => p.evaluate(() => { const c = document.getElementById("whyask"); return c ? c.textContent : null; });
const check = async (p) => { await p.evaluate(() => window.OSAP_WHY.check()); await p.waitForTimeout(700); };
const shot = (p, n) => (process.env.SHOT_DIR ? p.screenshot({ path: process.env.SHOT_DIR + "/" + n + ".png" }) : null);

// 1. switched off
{
  const { ctx, p, errors, asked } = await open("tok-a");
  const r = await asked; await check(p);
  ok(r && r.status() === 200 && (await card(p)) === null && S.m.size === 0, "switched off: no card, nothing stored");
  ok(errors.length === 0, "switched off: no page errors " + errors.join(" | "));
  await ctx.close();
}
env[SWITCH] = APPROVAL;
// 2. switched on: waits for an open window, then an answer, a failed send first
{
  const { ctx, p, errors, asked } = await open("tok-a");
  await asked; await p.waitForTimeout(300);
  await p.evaluate(() => window.OSAP_TIER.open()); await p.waitForTimeout(400); await check(p);
  ok((await card(p)) === null && S.m.size === 0, "not shown over an open window");
  await p.click("#tierdlg .x"); await p.waitForTimeout(200); await p.evaluate(() => document.activeElement && document.activeElement.blur());
  await check(p);
  const t = await card(p);
  ok(t && [WORDS.title, WORDS.intro, WORDS.note, WORDS.send, WORDS.skip].every((w) => t.includes(w)), "shown with the approved words");
  await shot(p, "desktop");
  await p.click('#whyask [type="submit"]'); await p.waitForTimeout(200);
  ok((await card(p)).includes(WORDS.empty), "sending nothing asks for a few words");
  await p.fill("#whyask textarea", "Follow the news from <b>Sudan</b>"); breakNext = true;
  await p.click('#whyask [type="submit"]'); await p.waitForTimeout(600);
  ok((await card(p)).includes(WORDS.failed) && (await p.inputValue("#whyask textarea")).includes("Sudan"), "a failed send says so and keeps the words");
  await p.click('#whyask [type="submit"]'); await p.waitForTimeout(600);
  ok((await card(p)) === WORDS.thanks, "sent: thank you");
  await shot(p, "thanks");
  await p.waitForTimeout(4200);
  ok((await card(p)) === null, "the card goes away by itself");
  ok(errors.length === 0, "answer: no page errors " + errors.join(" | "));
  await ctx.close();
}
{
  const { ctx, p, asked } = await open("tok-a"); // another device
  await asked; await p.waitForTimeout(300); await check(p);
  ok((await card(p)) === null, "the same account on another device is not asked again");
  await ctx.close();
}
// 3. a phone: fits, and skip
{
  const { ctx, p, errors, asked } = await open("tok-b", { width: 390, height: 700 });
  await asked; await p.waitForTimeout(300); await check(p);
  const m = await p.evaluate(() => { const c = document.getElementById("whyask"); if (!c) return null; const b = c.getBoundingClientRect(), x = c.querySelector('[data-why="skip"]').getBoundingClientRect(); return { l: b.left, r: b.right, t: b.top, b: b.bottom, w: innerWidth, h: innerHeight, skipH: x.height, top: document.elementFromPoint(x.left + 5, x.top + 5).closest("#whyask") !== null }; });
  ok(m && m.l >= 0 && m.r <= m.w && m.t >= 0 && m.b <= m.h && m.skipH >= 44 && m.top, "phone: fits, Skip is a full-size button with nothing over it " + JSON.stringify(m));
  await shot(p, "phone");
  await p.click('#whyask [data-why="skip"]'); await p.waitForTimeout(600);
  ok((await card(p)) === null && [...S.m.values()].some((v) => /"skipped"/.test(v.body)), "Skip closes it and is noted");
  ok(errors.length === 0, "phone: no page errors " + errors.join(" | "));
  await ctx.close();
}
// 4. the owner: not asked, reads and deletes in Settings > Users
{
  const { ctx, p, errors } = await open("tok-own");
  await check(p);
  ok((await card(p)) === null, "the owner is not asked");
  await p.evaluate(() => window.OSAP_TIER.users()); await p.waitForTimeout(1500);
  const h = await p.evaluate(() => (document.getElementById("tr-why") || {}).innerHTML || "");
  ok(/Asked: 2\. Answered: 1\. Skipped: 1\./.test(h) && /Follow the news from &lt;b&gt;Sudan/.test(h) && /reader@test\.org/.test(h), "the owner reads the answer in Users, as text not markup");
  await p.evaluate(() => document.getElementById("tr-why").scrollIntoView()); await shot(p, "owner");
  await p.evaluate(() => { window.OSAP_HOLD = { ask: () => Promise.resolve(true) }; document.querySelector("[data-why-del]").click(); }); await p.waitForTimeout(1000);
  ok(/No answers yet/.test(await p.evaluate(() => document.getElementById("tr-why").textContent)) && !/Sudan/.test(JSON.stringify([...S.m.values()])), "the owner deletes it: gone from the list and the server");
  ok(errors.length === 0, "owner: no page errors " + errors.join(" | "));
  await ctx.close();
}
await browser.close(); server.close();
console.log(fails ? fails + " failed" : "all passed");
process.exit(fails ? 1 : 0);
