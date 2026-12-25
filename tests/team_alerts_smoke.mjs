// Headless check of Team alert areas on the team screen (assets/osap-team-alerts.js, assets/osap-tier.js, assets/osap-push.js
// OSAP_PUSH.channel) against the real teams, cases and team watches functions: a paid team's admin shares one of their saved
// watches with the team and switches its alerts on; a member who joins sees it, switches alerts on and adds it to their own
// Watch; both get a copy in the push job's list (tools/team_watches.mjs alertsFor); a member cannot remove it; once removed from
// the team the member's alerts stop; the block fits a phone; no page errors. Netlify Identity and Netlify Blobs are stand-ins.
// Run from the repo root: node tests/team_alerts_smoke.mjs   (needs the playwright package, Chromium and npm ci --prefix netlify)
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
  if (p === "api/osap-team-watches") return send(res, await TW(R));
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
async function open(token, viewport = { width: 1400, height: 900 }) {
  const ctx = await browser.newContext({ viewport, serviceWorkers: "block" });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  await ctx.addInitScript({ content: "if(!sessionStorage.getItem('t-seeded'))try{sessionStorage.setItem('t-seeded','1');localStorage.setItem('osap-auth',JSON.stringify({access_token:'" + token + "',refresh_token:'" + token + "',until:Date.now()+3600e3}));document.cookie='nf_jwt=" + token + "; path=/'}catch(e){}" });
  const p = await ctx.newPage(), errors = [];
  p.on("pageerror", (e) => errors.push(String(e.stack || e.message).split("\n").slice(0, 2).join(" ")));
  await p.goto(base); await p.waitForFunction(() => window.OSAP_TIER && window.OSAP_TIER.on(), null, { timeout: 30000 });
  return { ctx, p, errors };
}
const dlg = (p) => p.evaluate(() => { const d = document.getElementById("tierdlg"); return d && !d.hidden ? d.textContent : ""; });
async function teamPage(p) {
  await p.evaluate(() => window.OSAP_TIER.open());
  await p.click('#tierdlg [data-tr="team"]');
  await p.waitForFunction(() => !/Loading your team/.test(document.getElementById("tierdlg").textContent), null, { timeout: 10000 });
}
const until = (p, re, ms = 15000) => p.waitForFunction((s) => new RegExp(s).test((document.getElementById("tierdlg") || {}).textContent || ""), re.source, { timeout: ms }).then(() => true, () => false);
const block = (p) => p.evaluate(() => { const b = document.querySelector("#tierdlg .tmalerts"); return b ? b.textContent : ""; });
const blockHas = (p, re, ms = 15000) => p.waitForFunction((s) => new RegExp(s).test((document.querySelector("#tierdlg .tmalerts") || {}).textContent || ""), re.source, { timeout: ms }).then(() => true, () => false);
const AREA = [[14.8, 100.6], [14.8, 100.7], [14.9, 100.7], [14.9, 100.6]];

// 1. a paid team; the admin keeps one personal watch on this device
const mk = await TEAMS(new Request(base + "api/osap-teams", { method: "POST", headers: { authorization: "Bearer tok-adm", "content-type": "application/json" },
  body: JSON.stringify({ cmd: "create", op: "op-smoke-tw-team", name: "Lop Buri desk", plan: "team", interval: "month", seats: 3, call: "Lead" }) }));
const team = (await mk.json()).team.id;
await writeSeats(ID, (await applyBilling(TS, { kind: "subscription", event: "evt_tw1", at: new Date().toISOString(), team, subscription: "sub_tw", status: "active", plan: "team", interval: "month", seats: 3,
  periodEnds: new Date(Date.now() + 30 * 86400e3).toISOString() })).seats);
const A = await open("tok-adm");
// the plans screen says what a team seat adds to Full (assets/osap-tier.js), and the Team choice lists it
await A.p.evaluate(() => window.OSAP_TIER.open());
ok(/What a team seat adds to Full: team alert areas that reach every member who turns them on, a team activity log, and an admin who decides who is in/.test(await dlg(A.p)), "the plans screen says what a team seat adds to Full");
await A.p.evaluate((a) => localStorage.setItem("asap-watches", JSON.stringify([{ id: "wsmoke1", name: "Lop Buri base", cc: "th", area: a, layers: [], kw: ["drone"], minSev: 1, on: true, created: Date.now() }])), AREA);
await teamPage(A.p);
ok(await blockHas(A.p, /Team alert areas.*No team alert area is set up yet, so nothing is being looked for/), "the team screen has a Team alert areas block, empty at first");
ok(/Share one of my watches/.test(await block(A.p)) && /Lop Buri base \(/.test(await block(A.p)), "the admin is offered their own saved watch to share");

// 2. the admin shares it and switches its alerts on
await A.p.click('#tierdlg .tmalerts [data-ta="share"]');
ok(await blockHas(A.p, /Shared\. Each person/), "the admin shares the watch with the team");
ok(/Lop Buri base.*drawn area.*words: drone.*Added by Lead/.test(await block(A.p)), "the area shows what it watches and who added it");
await A.p.check('#tierdlg .tmalerts input[data-ta="alert"]');
ok(await blockHas(A.p, /will alert this device/), "the admin switches its alerts on for this device");
ok(await A.p.evaluate(() => /will alert this device/.test((document.querySelector("#tierdlg .tmalist > li .tmamsg") || {}).textContent || "")), "the alerts message shows in the area's own row, where the tap was");
ok(/Alerts on for 1 person/.test(await block(A.p)), "the admin sees how many people have its alerts on");
ok(!(await A.p.$('#tierdlg .tmalerts [data-ta="share"]')) && /All your saved watches are shared/.test(await block(A.p)), "a watch already shared is not offered again");
let job = await alertsFor(TS, WS);
ok(job.length === 1 && job[0].name === "Team: Lop Buri base" && /^osap-[a-z0-9]{16,40}$/.test(job[0].topic), "the push job's list has the admin's copy, to this device's channel");

// 3. a member joins, sees the area, switches alerts on and adds it to their own Watch; cannot remove it
await TEAMS(new Request(base + "api/osap-teams", { method: "POST", headers: { authorization: "Bearer tok-adm", "content-type": "application/json" },
  body: JSON.stringify({ cmd: "invite", op: "op-smoke-tw-inv", team, email: "mem@test.org" }) }));
await TEAMS(new Request(base + "api/osap-teams", { method: "POST", headers: { authorization: "Bearer tok-mem", "content-type": "application/json" },
  body: JSON.stringify({ cmd: "accept", op: "op-smoke-tw-acc", team, call: "Two" }) }));
const M = await open("tok-mem");
await teamPage(M.p);
ok(await blockHas(M.p, /Lop Buri base/), "the member sees the team's area");
ok(!(await M.p.$('#tierdlg .tmalerts [data-ta="remove"]')) && !(await M.p.$('#tierdlg .tmalerts [data-ta="share"]')) && !/Alerts on for/.test(await block(M.p)), "a member gets no Remove or Share, and not who has alerts on");
await M.p.check('#tierdlg .tmalerts input[data-ta="alert"]');
ok(await blockHas(M.p, /will alert this device/), "the member switches alerts on");
await M.p.click('#tierdlg .tmalerts [data-ta="local"]');
ok(await blockHas(M.p, /In your Watch on this device/), "the member adds the area to their own Watch");
const mine = await M.p.evaluate(() => JSON.parse(localStorage.getItem("asap-watches") || "[]"));
ok(mine.length === 1 && mine[0].name === "Team: Lop Buri base" && mine[0].area.length === 4 && mine[0].kw[0] === "drone", "the copy in the member's Watch has the team area's rules");
job = await alertsFor(TS, WS);
ok(job.length === 2 && new Set(job.map((w) => w.topic)).size === 2, "both members get their own copy in the push job's list");
const memTopic = await M.p.evaluate(() => JSON.parse(localStorage.getItem("asap-push-topic") || "null"));
const wid = (await TW(new Request(base + "api/osap-team-watches?team=" + team, { headers: { authorization: "Bearer tok-mem" } })).then((r) => r.json())).watches[0].id;
const rm = await TW(new Request(base + "api/osap-team-watches", { method: "POST", headers: { authorization: "Bearer tok-mem" }, body: JSON.stringify({ cmd: "remove", op: "op-smoke-tw-rm", team, id: wid }) }));
ok(rm.status === 403, "the server refuses a member's remove, whatever the page shows");

// 4. phone width
const Ph = await open("tok-adm", { width: 375, height: 760 });
await teamPage(Ph.p);
await blockHas(Ph.p, /Lop Buri base/);
if (process.env.SHOT) { await Ph.p.evaluate(() => document.querySelector("#tierdlg .tmalerts").scrollIntoView()); await Ph.p.screenshot({ path: process.env.SHOT + "-phone.png" }); await A.p.evaluate(() => document.querySelector("#tierdlg .tmalerts").scrollIntoView()); await A.p.screenshot({ path: process.env.SHOT + "-desk.png" }); }
ok(await Ph.p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1 && document.querySelector("#tierdlg .cbox").getBoundingClientRect().right <= window.innerWidth + 1), "phone width: the team screen with its alert areas fits");
// each area is a row: its buttons are touch size, and Remove for the team is the row's last button, apart from Add to my Watch
const row = await Ph.p.evaluate(() => { const li = document.querySelector("#tierdlg .tmalist > li"); if (!li) return null; const bs = [...li.querySelectorAll(".tmarow .refresh")], a = li.querySelector('[data-ta="local"]').getBoundingClientRect(), r = li.querySelector('[data-ta="remove"]'), rr = r && r.getBoundingClientRect();
  return { list: getComputedStyle(li).listStyleType, minH: Math.min(...bs.map((b) => b.getBoundingClientRect().height)), last: bs[bs.length - 1] === r, gap: rr ? (rr.top >= a.bottom - 1 || rr.left - a.right >= 12) : false }; });
ok(row && row.list === "none" && row.minH >= 44 && row.last && row.gap, "phone width: each area is a row with 44 px buttons and Remove for the team set apart " + JSON.stringify(row));
await Ph.ctx.close();

// 5. removed from the team: the member's alerts stop
await A.p.evaluate(() => { window.confirm = () => true; });
await teamPage(A.p);
await A.p.click('#tierdlg [data-tm="remove"]');
await until(A.p, /Removed\./);
job = await alertsFor(TS, WS);
ok(!!memTopic && job.length === 1 && job[0].topic !== memTopic, "once removed from the team, the member's team alerts stop");
// the admin removes the area for everyone
await blockHas(A.p, /Lop Buri base/);
await A.p.click('#tierdlg .tmalerts [data-ta="remove"]');
ok(await blockHas(A.p, /Removed for the whole team/) && (await alertsFor(TS, WS)).length === 0, "the admin removes the area and every alert for it stops");
ok(A.errors.length === 0 && M.errors.length === 0, "no page errors " + A.errors.concat(M.errors).join(" | "));
await A.ctx.close(); await M.ctx.close();
await browser.close(); server.close();
console.log(fails ? fails + " FAILED" : "all passed");
process.exit(fails ? 1 : 0);
