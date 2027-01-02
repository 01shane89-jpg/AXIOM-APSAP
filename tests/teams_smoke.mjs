// Headless check of Team plans in Settings > Plan and sign-in (assets/osap-tier.js) against the real account, teams and cases
// functions. Without Stripe set up (as here; tests/teams.test.mjs covers the Stripe calls) the page shows the prices and says payment opens soon. A
// team set up through the function and marked paid by billing (tools/teams.mjs applyBilling) gives its admin Full; the admin
// links a team case and invites a member into the team and the case; the member joins and gets Full; the admin removes them
// and they lose the seat and the case. Also: the price shown while choosing, a phone-width team page without sideways
// scrolling, no outside payment script, and no page errors. Netlify Identity (and its admin API) and Netlify Blobs are stand-ins.
// Run from the repo root: node tests/teams_smoke.mjs   (needs the playwright package, Chromium and npm ci --prefix netlify)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
import { memoryStore } from "./codes_store.mjs";
import { run as caseRun, getCase } from "../tools/cases.mjs";
import { TERMS_VERSION } from "../tools/terms.mjs"; // every account here has agreed to the Terms, so OSAP opens without the Terms screen

const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".webp": "image/webp", ".webmanifest": "application/manifest+json" };
const root = process.cwd();
const users = { "tok-adm": { id: "00000000-0000-4000-8000-0000000000a1", email: "adm@test.org" }, "tok-mem": { id: "00000000-0000-4000-8000-0000000000a2", email: "mem@test.org" } };
const meta = {}; for (const t in users) meta[users[t].id] = { roles: [], osap_terms: { version: TERMS_VERSION, at: "2026-10-01T00:00:00Z" } };
const ALIAS = {}; let mint = 0;
const asUser = (w) => ({ id: w.id, email: w.email, created_at: "2026-10-01T00:00:00Z", confirmed_at: "2026-10-01T00:05:00Z", app_metadata: meta[w.id] });
let base = "";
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
    const what = p.slice(".netlify/identity/".length);
    if (what === "user") {
      const t = (req.headers.authorization || "").replace(/^Bearer /, ""), who = users[t] || users[ALIAS[t]];
      if (!who) { res.writeHead(401); res.end("{}"); return; }
      res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify(asUser(who))); return;
    }
    if (what === "token") {
      const f = new URLSearchParams(await R.text()), rt = f.get("refresh_token"), b0 = users[rt] ? rt : ALIAS[rt];
      if (!b0) { res.writeHead(400, { "content-type": "application/json" }); res.end(JSON.stringify({ error: "invalid_grant" })); return; }
      const t = b0 + "~" + ++mint; ALIAS[t] = b0;
      res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify({ access_token: t, refresh_token: t, expires_in: 3600 })); return;
    }
    res.writeHead(404); res.end("{}"); return;
  }
  if (p === "api/osap-account") return send(res, await ACCOUNT(R));
  if (p === "api/osap-teams") return send(res, await TEAMS(R));
  if (p === "api/osap-cases") return send(res, await CASES(R));
  if (/^(data|source)\//.test(p)) { const r = await GATE(R); if (r) return send(res, r); return file(res, p); }
  return file(res, p);
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
base = `http://127.0.0.1:${server.address().port}/`;
const env = { OSAP_EARLY_ACCESS: "off", OSAP_DATA_ORIGIN: base + "AXIOM-APSAP", OSAP_OWNERS: "" };
globalThis.Netlify = { env: { get: (k) => env[k] } };
const ID = { getUser: async (id) => ({ id, appMetadata: meta[id] }), updateUser: async (id, b) => { meta[id] = b.app_metadata; } };
const TS = memoryStore(), CS = memoryStore();
const GATE = (await import("../netlify/edge-functions/osap-data.js")).default;
const accountFn = await import("../netlify/functions/osap-account.mjs"), ACCOUNT = accountFn.default; accountFn.useIdentity(() => ID);
const teamsFn = await import("../netlify/functions/osap-teams.mjs"), TEAMS = teamsFn.default;
teamsFn.useStores(() => ({ teams: TS, cases: CS })); teamsFn.useIdentity(() => ID);
const casesFn = await import("../netlify/functions/osap-cases.mjs"), CASES = casesFn.default; casesFn.useStore(() => CS);
const { applyBilling, writeSeats } = await import("../tools/teams.mjs");

const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
async function open(token, viewport = { width: 1400, height: 900 }, path = "") {
  const ctx = await browser.newContext({ viewport, serviceWorkers: "block" });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  await ctx.addInitScript({ content: "window.OSAP_JOIN_TEST=true" });
  await ctx.addInitScript({ content: "if(!sessionStorage.getItem('t-seeded'))try{sessionStorage.setItem('t-seeded','1');localStorage.setItem('osap-auth',JSON.stringify({access_token:'" + token + "',refresh_token:'" + token + "',until:Date.now()+3600e3}));document.cookie='nf_jwt=" + token + "; path=/'}catch(e){}" });
  const p = await ctx.newPage(), errors = [];
  p.on("pageerror", (e) => errors.push(String(e.stack || e.message).split("\n").slice(0, 2).join(" ")));
  await p.goto(base + path); await p.waitForFunction(() => window.OSAP_TIER && window.OSAP_TIER.on(), null, { timeout: 30000 });
  return { ctx, p, errors };
}
const dlg = (p) => p.evaluate(() => { const d = document.getElementById("tierdlg"); return d && !d.hidden ? d.textContent : ""; });
const shot = (p, n) => p.screenshot({ path: process.env.SHOT_DIR ? process.env.SHOT_DIR + "/" + n + ".png" : "/dev/null" }).catch(() => {});
async function teamPage(p) {
  await p.evaluate(() => window.OSAP_TIER.open());
  await p.click('#tierdlg [data-tr="team"]');
  await p.waitForFunction(() => !/Loading your team/.test(document.getElementById("tierdlg").textContent), null, { timeout: 10000 });
}
const until = (p, re, ms = 15000) => p.waitForFunction((s) => new RegExp(s).test((document.getElementById("tierdlg") || {}).textContent || ""), re.source, { timeout: ms }).then(() => true, () => false);
// 1. a Free account sees team plans and sets up a Team with the launch offer
const A = await open("tok-adm");
ok((await A.p.evaluate(() => window.OSAP_TIER.tier())) === "free", "the admin starts on Free");
await A.p.evaluate(() => window.OSAP_TIER.open());
ok(/Teams and organizations/.test(await dlg(A.p)) && /US\$39 a seat a month/.test(await dlg(A.p)) && /US\$12,000 a year for 25 seats/.test(await dlg(A.p)), "Plan and sign-in lists Team, Organisation and pilot prices");
await A.p.click('#tierdlg [data-tr="team"]'); await until(A.p, /Set up a team/);
ok(/Team and organization plans open soon/.test(await dlg(A.p)) && /Opens soon/.test(await dlg(A.p)) && (await A.p.$eval('#tierdlg form[data-tr-form="tmnew"] button[type="submit"]', (b) => b.disabled)), "team checkout is not open: the page says so and the set-up button is off");
await A.p.selectOption('#tierdlg select[name="plan"]', "org");
ok((await A.p.getAttribute('#tierdlg input[name="seats"]', "min")) === "25" && /25 seats: US\$12,000 a year/.test(await dlg(A.p)), "choosing Organisation: 25 seats at least, US$12,000 a year");
await A.p.selectOption('#tierdlg select[name="plan"]', "pilot");
ok(/25 seats: US\$2,500 once, for 60 days/.test(await dlg(A.p)) && !(await A.p.$('#tierdlg input[name="seats"]')), "choosing the pilot: US$2,500 for 60 days, no seat count");
await A.p.selectOption('#tierdlg select[name="plan"]', "team");
await A.p.selectOption('#tierdlg select[name="interval"]', "month");
await A.p.fill('#tierdlg input[name="seats"]', "4");
await A.p.check('#tierdlg input[name="launch"]');
ok(/4 seats: US\$109\.20 a month \(US\$156 less the launch offer, for the first 12 months\)/.test(await dlg(A.p)), "Team, 4 monthly seats with the launch offer: US$109.20 a month for 12 months");
// 2. a team set up through the function waits for payment; billing marks it paid and the admin's seat gives Full
const mk = await TEAMS(new Request(base + "api/osap-teams", { method: "POST", headers: { authorization: "Bearer tok-adm", "content-type": "application/json" },
  body: JSON.stringify({ cmd: "create", op: "op-smoke-team-1", name: "Bangkok desk", plan: "team", interval: "month", seats: 4, launch: true }) }));
ok(mk.status === 200, "the team is set up through the function");
await teamPage(A.p);
ok(/Bangkok desk.*Team, monthly, 1 of 4 seats used, not paid yet/.test(await dlg(A.p)), "the team page shows plan, seats and that it is unpaid");
ok(/To pay: US\$109\.20/.test(await dlg(A.p)) && /Payment opens soon/.test(await dlg(A.p)) && !(await A.p.$('#tierdlg [data-tm="pay"]')), "the admin sees the price, and payment opens soon (no pay button)");
// the company website's Team buttons link to ?plans=team: OSAP opens straight on the team screen, and the address drops it once signed in
{ const L = await open("tok-adm", undefined, "?plans=team");
  ok(await until(L.p, /Team and organization.*Bangkok desk/), "?plans=team opens OSAP on the team screen");
  ok(!/plans=/.test(await L.p.evaluate(() => location.search)), "signed in, the address drops ?plans=team");
  ok(L.errors.length === 0, "no page errors on ?plans=team " + L.errors.join(" | "));
  await L.ctx.close(); }
// which link brought the team (as for Mid and Full): the tag goes from the address through the pay button to the payment at Stripe (a stand-in here)
{ Object.assign(env, { STRIPE_SECRET_KEY: "sk_test_smoke", STRIPE_PRICE_FULL: "price_f" });
  const sessions = [];
  teamsFn.useFetch(async (u, o = {}) => { if (/\/checkout\/sessions$/.test(String(u))) sessions.push(new URLSearchParams(o.body)); return Response.json({ id: "x_1", url: base + "favicon.ico#paid" }); });
  for (const [path, want] of [["?plan=team&src=CT05", "ct05"], ["?plans=team&src=site-team", "site-team"], ["?plans=team", null]]) {
    const L = await open("tok-adm", undefined, path);
    ok(await until(L.p, /Team and organization.*Bangkok desk/) && !/[?&](plans?|src)=/.test(await L.p.evaluate(() => location.search)), path + " opens the team screen and leaves the address");
    sessions.length = 0;
    await L.p.click('#tierdlg [data-tm="pay"]'); await L.p.waitForURL(/favicon\.ico/, { timeout: 15000 }).catch(() => {});
    const s = sessions[0];
    ok(sessions.length === 1 && s.get("subscription_data[metadata][osap_src]") === want && s.get("subscription_data[metadata][osap_team]"), path + ": the team's payment " + (want ? "carries " + want : "carries no source"));
    ok(L.errors.length === 0, path + ": no page errors " + L.errors.join(" | "));
    await L.ctx.close();
  }
  delete env.STRIPE_SECRET_KEY; delete env.STRIPE_PRICE_FULL; }
ok(!/Paddle|sandbox/i.test(await dlg(A.p)), "the team page names no other payment service");
ok(!(await A.p.evaluate(() => !!document.querySelector("script[src*='paddle']"))), "no outside payment script is loaded");
const team = (await TS.list({ prefix: "t/" })).blobs.map((b) => b.key)[0].slice(2);
const paid = await applyBilling(TS, { kind: "subscription", event: "evt_s1", at: new Date().toISOString(), team, subscription: "sub_s", status: "active", plan: "team", interval: "month", seats: 4,
  periodEnds: new Date(Date.now() + 30 * 86400e3).toISOString(), launch: true, credit: false });
await writeSeats(ID, paid.seats);
const errs1 = A.errors.slice(); await A.ctx.close();
const A2 = await open("tok-adm"); A2.errors.unshift(...errs1); Object.assign(A, A2);
ok((await A.p.evaluate(() => window.OSAP_TIER.tier())) === "full", "once paid, the admin's seat gives Full");

// 3. a team case, linked, and an invite into team and case
const admActor = { uid: users["tok-adm"].id, email: "adm@test.org" };
const K = (await caseRun(CS, admActor, { cmd: "create", op: "op-smoke-case-1", name: "Deep South cells" }, { plan: "full" })).view.id;
await teamPage(A.p);
ok(/You are an admin and have Full through this team/.test(await dlg(A.p)), "the team page shows the paid team");
await A.p.selectOption('#tierdlg form[data-tr-form="tmlink"] select', K);
await A.p.click('#tierdlg form[data-tr-form="tmlink"] button[type="submit"]');
ok(await until(A.p, /Case linked/), "the admin links a case they lead");
await A.p.fill('#tierdlg form[data-tr-form="tminvite"] input[name="email"]', "mem@test.org");
ok(await A.p.isChecked('#tierdlg form[data-tr-form="tminvite"] input[name="case"]'), "the invite offers the linked case");
await A.p.click('#tierdlg form[data-tr-form="tminvite"] button[type="submit"]');
ok(await until(A.p, /Invited\./) && /mem@test\.org.*invited/.test(await dlg(A.p)), "the invite shows in People");
ok(!/did not go through/.test(await dlg(A.p)), "the case invite went through as well");

// 4. the member joins and gets Full; the case invite is waiting for them
const M = await open("tok-mem");
ok((await M.p.evaluate(() => window.OSAP_TIER.tier())) === "free", "the member starts on Free");
// the waiting invite opens by itself on sign-in, as a popup with Join team (owner 2026-12-08)
ok(await until(M.p, /You are invited to a team.*Your team has added you to Bangkok desk.*nothing for you to pay/) && !!(await M.p.$('#tierdlg [data-tm="accept"]')), "on sign-in the waiting invite opens by itself, with Join team");
await shot(M.p, "invite-popup");
await M.p.setViewportSize({ width: 375, height: 760 }); await M.p.waitForTimeout(300); await shot(M.p, "invite-popup-phone");
ok(await M.p.evaluate(() => { const r = document.querySelector("#tierdlg .cbox").getBoundingClientRect(), b = document.querySelector('#tierdlg [data-tm="accept"]').getBoundingClientRect();
  return r.right <= innerWidth + 1 && b.bottom <= innerHeight && b.height >= 44; }), "phone width: the invite fits, Join team is on screen and at least 44 px tall");
await M.p.setViewportSize({ width: 1400, height: 900 });
await M.p.click('#tierdlg [data-tr="notnow"]');
ok(await M.p.evaluate(() => document.getElementById("tierdlg").hidden), "Not now closes it");
await teamPage(M.p);
ok(/You are invited to the team Bangkok desk/.test(await dlg(M.p)), "the member sees the team invite");
await Promise.all([M.p.waitForNavigation({ timeout: 30000 }).catch(() => null), M.p.click('#tierdlg [data-tm="accept"]')]);
await M.p.waitForFunction(() => window.OSAP_TIER && window.OSAP_TIER.on(), null, { timeout: 30000 });
ok((await M.p.evaluate(() => window.OSAP_TIER.tier())) === "full", "after joining, the member has Full");
// then the team tour, once: the plan, team alert areas, team cases, who runs the team
ok(await until(M.p, /Your team.*1 of 4.*Welcome to Bangkok desk.*Team plan/), "after joining, the team tour opens: the new plan");
await shot(M.p, "tour-1");
const seen = [];
for (let i = 0; i < 3; i++) { await M.p.click('#tierdlg [data-tr="tournext"]'); seen.push(await dlg(M.p)); }
ok(/Team alert areas/.test(seen[0]) && /Team cases.*My work/.test(seen[1]) && /Who runs the team.*admin.*support@axiom-intelligence-systems\.com.*Free plan/.test(seen[2]), "the tour: alert areas, team cases, the admin by call sign, support and leaving " + JSON.stringify(seen[2].slice(0, 300)));
await shot(M.p, "tour-4");
await M.p.setViewportSize({ width: 375, height: 760 }); await M.p.waitForTimeout(300); await shot(M.p, "tour-4-phone");
ok(await M.p.evaluate(() => { const r = document.querySelector("#tierdlg .cbox").getBoundingClientRect(), b = document.querySelector('#tierdlg [data-tr="tourdone"]').getBoundingClientRect();
  return r.right <= innerWidth + 1 && b.bottom <= innerHeight && document.documentElement.scrollWidth <= innerWidth + 1; }), "phone width: the tour card fits, its button on screen");
await M.p.setViewportSize({ width: 1400, height: 900 });
await M.p.click('#tierdlg [data-tr="tourdone"]');
ok(await M.p.evaluate(() => document.getElementById("tierdlg").hidden), "Start using OSAP closes the tour");
await M.p.reload(); await M.p.waitForFunction(() => window.OSAP_TIER && window.OSAP_TIER.on(), null, { timeout: 30000 }); await M.p.waitForTimeout(2500);
ok(await M.p.evaluate(() => { const d = document.getElementById("tierdlg"); return !d || d.hidden; }), "the tour does not come back on the next start");
// a paid plan billed to this email on another OSAP login (the seat found it): asked once, nothing canceled without a yes
meta[users["tok-mem"].id] = { ...meta[users["tok-mem"].id], osap_offer: { kind: "other_plans", plans: [{ subscription: "sub_oldlogin", tier: "mid" }], at: new Date().toISOString() } };
await M.p.reload(); await M.p.waitForFunction(() => window.OSAP_TIER && window.OSAP_TIER.on(), null, { timeout: 30000 });
ok(await until(M.p, /Another OSAP plan of yours.*Mid plan billed to.*mem@test\.org.*different OSAP login.*Cancel it now\?/), "the other-login plan is asked about once, by plan name and billing email");
await shot(M.p, "other-plan");
await M.p.click('#tierdlg [data-tr="offerkeep"]');
await M.p.waitForFunction(() => document.getElementById("tierdlg").hidden, null, { timeout: 10000 }).catch(() => {});
ok(!meta[users["tok-mem"].id].osap_offer && (await M.p.evaluate(() => document.getElementById("tierdlg").hidden)), "Keep it: the question is cleared on the server and the popup closes");
await M.p.reload(); await M.p.waitForFunction(() => window.OSAP_TIER && window.OSAP_TIER.on(), null, { timeout: 30000 }); await M.p.waitForTimeout(2500);
ok(await M.p.evaluate(() => { const d = document.getElementById("tierdlg"); return !d || d.hidden; }), "it is not asked again");
const memActor = { uid: users["tok-mem"].id, email: "mem@test.org" };
await caseRun(CS, memActor, { cmd: "accept", op: "op-smoke-acc-1", case: K });
ok((await getCase(CS, memActor, K)).role === "analyst", "the member joined the team case as analyst");
// phone width: the admin's team page fits without scrolling sideways
const Ph = await open("tok-adm", { width: 375, height: 760 });
await teamPage(Ph.p);
ok(await Ph.p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1 && document.querySelector("#tierdlg .cbox").getBoundingClientRect().right <= window.innerWidth + 1), "phone width: the team page fits the screen");
await Ph.ctx.close();

// 5. the admin removes the member: seat and case go
await A.p.evaluate(() => { window.confirm = () => true; });
await teamPage(A.p);
{ const t = await dlg(A.p); ok(/mem@test\.orgmember/.test(t), "the admin sees the member in People"); }
await A.p.click('#tierdlg [data-tm="remove"]');
ok(await until(A.p, /Removed\./), "the admin removes the member");
ok(meta[users["tok-mem"].id].osap_seat === null, "the member's seat is gone from their account");
ok(await getCase(CS, memActor, K).then(() => false, (e) => e.status === 404), "the member is out of the team case");
ok(A.errors.length === 0 && M.errors.length === 0, "no page errors " + A.errors.concat(M.errors).join(" | "));
await A.ctx.close(); await M.ctx.close();
await browser.close(); server.close();
console.log(fails ? fails + " FAILED" : "all passed");
process.exit(fails ? 1 : 0);
