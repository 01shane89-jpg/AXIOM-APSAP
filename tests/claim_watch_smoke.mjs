// Headless check of Team claim watch (2026-12-07; assets/osap-ledger.js "Follow this claim with my team", assets/osap-team-alerts.js
// Team claim watch block) against the real teams and team watches functions: a signed-in account with no team is told it needs a
// Team seat; a paid team's admin follows a real claim ledger from the ledger itself; the team screen lists it; Alert me puts a
// claim watch copy in the push job's list (tools/team_watches.mjs alertsFor) that passes the push job's check; the alert's link
// (?ldopen=) opens that ledger; Unpin stops it; phone width fits; no page errors. Netlify Identity and Netlify Blobs are stand-ins.
// Run from the repo root: node tests/claim_watch_smoke.mjs   (needs the playwright package, Chromium and npm ci --prefix netlify)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
import { memoryStore } from "./codes_store.mjs";
import { readFileSync, readdirSync } from "node:fs";
import { validate } from "../tools/push_lib.mjs";
import { TERMS_VERSION } from "../tools/terms.mjs"; // every account here has agreed to the Terms, so OSAP opens without the Terms screen

const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".webp": "image/webp", ".webmanifest": "application/manifest+json" };
const root = process.cwd();
const users = { "tok-adm": { id: "00000000-0000-4000-8000-0000000000b1", email: "adm@test.org" }, "tok-solo": { id: "00000000-0000-4000-8000-0000000000b2", email: "solo@test.org" } };
const meta = {}; for (const t in users) meta[users[t].id] = { roles: [], osap_terms: { version: TERMS_VERSION, at: "2026-10-01T00:00:00Z" } };
meta[users["tok-solo"].id] = { roles: ["full"], osap_terms: { version: TERMS_VERSION, at: "2026-10-01T00:00:00Z" } };   // a Full account with no team: the claim ledger opens, a team pin does not
const ALIAS = {}; let mint = 0;
const asUser = (w) => ({ id: w.id, email: w.email, created_at: "2026-10-01T00:00:00Z", confirmed_at: "2026-10-01T00:05:00Z", app_metadata: meta[w.id] });
let base = "", PROOF = { schema: "osap-claim-proof/1", at: "2026-12-22T23:02:00.000Z", ok: true, last_ok: "2026-12-22T23:02:00.000Z", checks: [] };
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
  if (p === "api/osap-team-watches") return send(res, await TW(R));
  if (p === "data/live/claim-proof.json") { res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify(PROOF)); return; }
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
const ACCOUNT = (await import("../netlify/functions/osap-account.mjs")).default;
const teamsFn = await import("../netlify/functions/osap-teams.mjs"), TEAMS = teamsFn.default;
teamsFn.useStores(() => ({ teams: TS, cases: CS })); teamsFn.useIdentity(() => ID);
const casesFn = await import("../netlify/functions/osap-cases.mjs"), CASES = casesFn.default; casesFn.useStore(() => CS);
const { applyBilling, writeSeats } = await import("../tools/teams.mjs");
const WS = memoryStore();
const twFn = await import("../netlify/functions/osap-team-watches.mjs"), TW = twFn.default; twFn.useStores(() => ({ teams: TS, watches: WS }));
const { alertsFor } = await import("../tools/team_watches.mjs");

const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
async function open(token, viewport = { width: 1400, height: 900 }, path = "") {
  const ctx = await browser.newContext({ viewport, serviceWorkers: "block" });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  await ctx.addInitScript({ content: "if(!sessionStorage.getItem('t-seeded'))try{sessionStorage.setItem('t-seeded','1');localStorage.setItem('osap-auth',JSON.stringify({access_token:'" + token + "',refresh_token:'" + token + "',until:Date.now()+3600e3}));document.cookie='nf_jwt=" + token + "; path=/'}catch(e){}" });
  const p = await ctx.newPage(), errors = [];
  p.on("pageerror", (e) => errors.push(String(e.stack || e.message).split("\n").slice(0, 2).join(" ")));
  await p.goto(base + path); await p.waitForFunction(() => window.OSAP_TIER && window.OSAP_TIER.on(), null, { timeout: 30000 });
  return { ctx, p, errors };
}
const dlg = (p) => p.evaluate(() => { const d = document.getElementById("tierdlg"); return d && !d.hidden ? d.textContent : ""; });
async function teamPage(p) {
  await p.evaluate(() => window.OSAP_TIER.open());
  await p.click('#tierdlg [data-tr="team"]');
  await p.waitForFunction(() => !/Loading your team/.test(document.getElementById("tierdlg").textContent), null, { timeout: 10000 });
}
const block = (p) => p.evaluate(() => { const b = document.querySelector("#tierdlg .tmalerts"); return b ? b.textContent : ""; });
const blockHas = (p, re, ms = 15000) => p.waitForFunction((s) => new RegExp(s).test((document.querySelector("#tierdlg .tmalerts") || {}).textContent || ""), re.source, { timeout: ms }).then(() => true, () => false);
const ldHas = (p, re, ms = 15000) => p.waitForFunction((s) => new RegExp(s).test((document.getElementById("ldv") || {}).textContent || ""), re.source, { timeout: ms }).then(() => true, () => false);

// a real claim ledger from the repo's data
let CC = "", LID = "", TITLE = "";
for (const f of readdirSync("data/live/ledger").filter((x) => x.endsWith(".js")).sort()) {
  const t = readFileSync("data/live/ledger/" + f, "utf8"), o = JSON.parse(t.slice(t.indexOf("=") + 1).trim().replace(/;\s*$/, ""));
  if (o.ledgers && o.ledgers.length) { CC = f.slice(0, -3); LID = o.ledgers[0].id; TITLE = o.ledgers[0].t; break; }
}
ok(!!LID, "a real claim ledger to follow: " + CC + " " + LID);

// 1. signed in, no team: the button says a Team seat is needed; nothing is pinned
const S = await open("tok-solo");
await S.p.evaluate((a) => window.OSAP_LEDGERQ.open(a[0], a[1]), [CC, LID]);
ok(await ldHas(S.p, /Follow this claim with my team/), "a signed-in account sees Follow this claim with my team in the ledger");
await S.p.click("#ldv [data-ldpin]");
ok(await ldHas(S.p, /comes with a Team seat/), "with no team, it says a Team seat is needed");
await S.ctx.close();

// 2. a paid team's admin follows the claim from the ledger
const mk = await TEAMS(new Request(base + "api/osap-teams", { method: "POST", headers: { authorization: "Bearer tok-adm", "content-type": "application/json" },
  body: JSON.stringify({ cmd: "create", op: "op-smoke-cw-team", name: "Shipping desk", plan: "team", interval: "month", seats: 3, call: "Lead" }) }));
const team = (await mk.json()).team.id;
await writeSeats(ID, (await applyBilling(TS, { kind: "subscription", event: "evt_cw1", at: new Date().toISOString(), team, subscription: "sub_cw", status: "active", plan: "team", interval: "month", seats: 3,
  periodEnds: new Date(Date.now() + 30 * 86400e3).toISOString() })).seats);
const A = await open("tok-adm");
await A.p.evaluate((a) => window.OSAP_LEDGERQ.open(a[0], a[1]), [CC, LID]);
await ldHas(A.p, /Follow this claim with my team/);
await A.p.click("#ldv [data-ldpin]");
ok(await ldHas(A.p, /Your team now follows this claim/), "the admin follows the claim from the ledger");
if (process.env.SHOT) { await A.p.evaluate(() => document.querySelector("#ldv .ldpin").scrollIntoView()); await A.p.screenshot({ path: process.env.SHOT + "-ledger.png" }); }
await A.p.click("#ldv [data-ldpin]");
ok(await ldHas(A.p, /already follows this claim/), "pressing it again says the team already follows it");
await A.p.evaluate(() => window.OSAP_LEDGERQ.close());

// 3. the team screen lists it; Alert me puts a claim watch in the push job's list
await teamPage(A.p);
ok(await blockHas(A.p, /Team claim watch.*Pinned by Lead/), "the team screen lists the followed claim and who pinned it");
ok(await blockHas(A.p, /Claim alerts last proved on 22 Dec 2026/), "the block says when claim alerts last proved able to fire (tools/claim_proof.mjs)");
await A.p.check('#tierdlg .tmalerts input[data-ta="alert"][data-id^="tc"]');
ok(await blockHas(A.p, /Changes around this claim will alert this device/), "Alert me switches the claim's alerts on for this device");
let job = (await alertsFor(TS, WS)).filter((w) => w.kind === "claim");
const v = validate(job[0] || {});
ok(job.length === 1 && job[0].ledger === LID && job[0].cc === CC && v.watch && v.watch.kind === "claim", "the push job's list has a claim watch for it that passes the job's check");
await A.p.click('#tierdlg .tmalerts [data-ta="ldopen"]');
ok(await ldHas(A.p, /claim ledger/i), "Open ledger opens the claim ledger");
if (process.env.SHOT) await A.p.screenshot({ path: process.env.SHOT + "-open.png" });
ok(await A.p.evaluate(() => { const l = document.getElementById("ldv"), r = l && l.getBoundingClientRect(), e = r && document.elementFromPoint(r.left + r.width / 2, r.top + 40); return !!(e && l.contains(e)); }), "the opened ledger sits on top of the team screen");
await A.ctx.close();

// 4. the alert's link opens the ledger
const L = await open("tok-adm", { width: 1400, height: 900 }, "?ldopen=" + encodeURIComponent(CC + ":" + LID) + "#" + (CC === "th" ? "" : CC + "/") + "timeline");
ok(await ldHas(L.p, /claim ledger/i, 30000), "an alert's ?ldopen= link opens the claim ledger");
ok(!/ldopen=/.test(await L.p.evaluate(() => location.search)), "the link's parameter is used once and dropped");

// 5. phone width, then unpin
await L.p.evaluate(() => window.OSAP_LEDGERQ.close());
await L.ctx.close();
PROOF = { ...PROOF, at: "2026-12-23T23:02:00.000Z", ok: false };
const Ph = await open("tok-adm", { width: 375, height: 760 });
await teamPage(Ph.p);
await blockHas(Ph.p, /Team claim watch/);
ok(await blockHas(Ph.p, /self-test failed on 23 Dec 2026.*Last proved on 22 Dec 2026/), "a failed self-test is said plainly, with the last day it worked");
if (process.env.SHOT) { await Ph.p.evaluate(() => document.querySelector("#tierdlg .tmalerts").scrollIntoView()); await Ph.p.screenshot({ path: process.env.SHOT + "-phone.png" }); }
ok(await Ph.p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1 && document.querySelector("#tierdlg .cbox").getBoundingClientRect().right <= window.innerWidth + 1), "phone width: the team screen with Team claim watch fits");
await Ph.p.evaluate(() => { window.confirm = () => true; });
await Ph.p.click('#tierdlg .tmalerts [data-ta="unpin"]');
ok(await blockHas(Ph.p, /no longer follows that claim/) && (await alertsFor(TS, WS)).filter((w) => w.kind === "claim").length === 0, "Unpin stops following it and its alerts");
ok(S.errors.length === 0 && A.errors.length === 0 && L.errors.length === 0 && Ph.errors.length === 0, "no page errors " + S.errors.concat(A.errors, L.errors, Ph.errors).join(" | "));
await Ph.ctx.close();
await browser.close(); server.close();
console.log(fails ? fails + " FAILED" : "all passed");
process.exit(fails ? 1 : 0);
