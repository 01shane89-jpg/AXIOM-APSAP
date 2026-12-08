// Headless check of the Team activity block on an admin's team screen (assets/osap-team-activity.js, assets/osap-tier.js)
// against the real teams, team watches and team activity functions: the admin opens the log and sees the team's decisions by
// call sign with reasons, downloads it as CSV, and a member gets no activity block at all (the server refuses them as well);
// phone width fits; no page errors. Netlify Identity and Netlify Blobs are stand-ins.
// Run from the repo root: node tests/team_activity_smoke.mjs   (needs the playwright package, Chromium and npm ci --prefix netlify)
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
  if (p === "api/osap-team-activity") return send(res, await TA(R));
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
const taFn = await import("../netlify/functions/osap-team-activity.mjs"), TA = taFn.default; taFn.useStores(() => ({ teams: TS, watches: WS, cases: CS }));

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
const act = (p) => p.evaluate(() => { const b = document.querySelector("#tierdlg .tmactivity"); return b ? b.textContent : null; });
const actHas = (p, re, ms = 15000) => p.waitForFunction((s) => new RegExp(s).test((document.querySelector("#tierdlg .tmactivity") || {}).textContent || ""), re.source, { timeout: ms }).then(() => true, () => false);
const post = (tok, path, b) => (path === "teams" ? TEAMS : TW)(new Request(base + "api/osap-" + (path === "teams" ? "teams" : "team-watches"), { method: "POST", headers: { authorization: "Bearer " + tok, "content-type": "application/json" }, body: JSON.stringify(b) }));
const team = (await (await post("tok-adm", "teams", { cmd: "create", op: "op-smoke-ta-team", name: "Lop Buri desk", plan: "team", interval: "month", seats: 3, call: "Lead", reason: "pilot desk" })).json()).team.id;
await post("tok-adm", "teams", { cmd: "invite", op: "op-smoke-ta-inv", team, email: "mem@test.org", reason: "new analyst" });
await post("tok-mem", "teams", { cmd: "accept", op: "op-smoke-ta-acc", team, call: "Two" });
await post("tok-adm", "watches", { cmd: "add", op: "op-smoke-ta-w", team, watch: { name: "Base perimeter", cc: "th" }, reason: "base security" });

const A = await open("tok-adm");
await teamPage(A.p);
ok(await actHas(A.p, /Team activity.*Show team activity/), "an admin's team screen has a Team activity block, loaded only when asked");
await A.p.click('#tierdlg .tmactivity [data-tact="load"]');
ok(await actHas(A.p, /Download CSV/), "the admin opens the activity log");
const t = await act(A.p); if (process.env.DEBUG) console.log(t);
ok(/Z · Team alert areasLead \(admin\) added the alert area Base perimeter\. Why: base security/.test(t), "an alert area decision reads as who did what, and why");
ok(/Two \(invitee\) joined\./.test(t) && /Lead \(admin\) invited someone by email\. Why: new analyst/.test(t) && !/@test\.org/.test(t), "people are shown by call sign with reasons; no emails");
const [dl] = await Promise.all([A.p.waitForEvent("download", { timeout: 15000 }).catch(() => null), A.p.click('#tierdlg .tmactivity [data-tact="csv"]')]);
const csv = dl ? await (await import("node:fs/promises")).readFile(await dl.path(), "utf8") : "";
ok(dl && /^team-activity-\d{4}-\d{2}-\d{2}\.csv$/.test(dl.suggestedFilename()) && csv.startsWith("time_utc,source,where,action,what,by") && /watch\.add/.test(csv), "Download CSV saves the log as a CSV file");
if (process.env.SHOT) await A.p.screenshot({ path: process.env.SHOT + "-desk.png" });

const M = await open("tok-mem");
await teamPage(M.p);
ok((await act(M.p)) === null, "a member's team screen has no activity block");
const deny = await TA(new Request(base + "api/osap-team-activity?team=" + team, { headers: { authorization: "Bearer tok-mem" } }));
ok(deny.status === 404, "and the server refuses a member's request, whatever the page shows");

const Ph = await open("tok-adm", { width: 375, height: 760 });
await teamPage(Ph.p);
await Ph.p.click('#tierdlg .tmactivity [data-tact="load"]');
await actHas(Ph.p, /Download CSV/);
if (process.env.SHOT) { await Ph.p.evaluate(() => document.querySelector("#tierdlg .tmactivity").scrollIntoView()); await Ph.p.screenshot({ path: process.env.SHOT + "-phone.png" }); }
ok(await Ph.p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1 && document.querySelector("#tierdlg .cbox").getBoundingClientRect().right <= window.innerWidth + 1), "phone width: the team screen with the activity log fits");
await Ph.ctx.close();
ok(A.errors.length === 0 && M.errors.length === 0, "no page errors " + A.errors.concat(M.errors).join(" | "));
await A.ctx.close(); await M.ctx.close();
await browser.close(); server.close();
console.log(fails ? fails + " FAILED" : "all passed");
process.exit(fails ? 1 : 0);
