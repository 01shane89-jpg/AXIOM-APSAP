// Headless check of the anonymous feature use counts (assets/osap-usage.js) against the real usage function
// (netlify/functions/osap-usage.mjs): a signed-in Free account presses toolbar tools and a Plans item, the page sends one
// batch when it is hidden, and the server stores it as an anonymous record with the plan and nothing else; the owner's page
// sends nothing; no page errors. Netlify Identity and Netlify Blobs are stand-ins.
// Run from the repo root: node tests/usage_smoke.mjs   (needs the playwright package, Chromium and npm ci --prefix netlify)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
import { TERMS_VERSION } from "../tools/terms.mjs";
import { answer as usageAnswer } from "../netlify/functions/osap-usage.mjs";

const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".webp": "image/webp", ".webmanifest": "application/manifest+json" };
const root = process.cwd();
const terms = { version: TERMS_VERSION, at: "2026-10-01T00:00:00Z" };
const users = {
  "tok-free": { id: "00000000-0000-4000-8000-0000000000f1", email: "free@test.org", app_metadata: { roles: [], osap_terms: terms } },
  "tok-own": { id: "00000000-0000-4000-8000-0000000000f2", email: "own@test.org", app_metadata: { roles: ["owner"], osap_terms: terms } },
};
const asUser = (w) => ({ ...w, created_at: "2026-10-01T00:00:00Z", confirmed_at: "2026-10-01T00:05:00Z" });
const recs = new Map(), store = { async setJSON(k, v) { recs.set(k, JSON.stringify(v)); } };
let base = "", posts = 0;
async function file(res, p) {
  try { const body = await readFile(join(root, p)); res.writeHead(200, { "Content-Type": TYPES[extname(p)] || "application/octet-stream" }); res.end(body); }
  catch { res.writeHead(404); res.end(); }
}
async function send(res, r) { const h = {}; r.headers.forEach((v, k) => { h[k] = v; }); res.writeHead(r.status, h); res.end(Buffer.from(await r.arrayBuffer())); }
const body = (req) => new Promise((r) => { let s = ""; req.on("data", (c) => (s += c)); req.on("end", () => r(s)); });
const whoami = async (R) => { const t = (R.headers.get("authorization") || "").replace(/^Bearer /, ""); return users[t] ? asUser(users[t]) : null; };
const server = createServer(async (req, res) => {
  const u = new URL(req.url, "http://x"), p = normalize(decodeURIComponent(u.pathname)).replace(/^([/\\])+/, "") || "index.html";
  if (p.startsWith("AXIOM-APSAP/")) return file(res, p.slice("AXIOM-APSAP/".length));
  const R = new Request(base + req.url.slice(1), { method: req.method, headers: req.headers, body: /GET|HEAD/.test(req.method) ? undefined : await body(req) });
  if (p === ".netlify/identity/user") {
    const who = users[(req.headers.authorization || "").replace(/^Bearer /, "")];
    if (!who) { res.writeHead(401); res.end("{}"); return; }
    res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify(asUser(who))); return;
  }
  if (p.startsWith(".netlify/identity/")) { res.writeHead(404); res.end("{}"); return; }
  if (p === "api/osap-account") return send(res, await ACCOUNT(R));
  if (p === "api/osap-usage") { posts++; return send(res, await usageAnswer(R, { whoami, store, get: (k) => env[k] })); }
  if (/^(data|source)\//.test(p)) { const r = await GATE(R); if (r) return send(res, r); return file(res, p); }
  return file(res, p);
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
base = `http://127.0.0.1:${server.address().port}/`;
const env = { OSAP_EARLY_ACCESS: "off", OSAP_DATA_ORIGIN: base + "AXIOM-APSAP", OSAP_OWNERS: "" };
globalThis.Netlify = { env: { get: (k) => env[k] } };
const GATE = (await import("../netlify/edge-functions/osap-data.js")).default;
const ACCOUNT = (await import("../netlify/functions/osap-account.mjs")).default;

const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
async function open(token) {
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 }, serviceWorkers: "block" });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  await ctx.addInitScript({ content: "if(!sessionStorage.getItem('t-seeded'))try{sessionStorage.setItem('t-seeded','1');localStorage.setItem('osap-auth',JSON.stringify({access_token:'" + token + "',refresh_token:'" + token + "',until:Date.now()+3600e3}));document.cookie='nf_jwt=" + token + "; path=/'}catch(e){}" });
  const p = await ctx.newPage(), errors = [], sent = [];
  p.on("pageerror", (e) => errors.push(String(e.stack || e.message).split("\n").slice(0, 2).join(" ")));
  p.on("request", (r) => { if (/api\/osap-usage/.test(r.url())) sent.push({ body: r.postData(), headers: r.headers() }); });
  await p.goto(base); await p.waitForFunction(() => window.OSAP_TIER && window.OSAP_TIER.on() && window.OSAP_TIER.signedIn(), null, { timeout: 30000 });
  await p.waitForSelector("#atk-tools [data-atk=measure]", { state: "attached", timeout: 30000 });
  await p.waitForTimeout(4500); // the view the page opens with is not counted
  return { ctx, p, errors, sent };
}
async function use(p) {
  await p.evaluate(() => { const b = document.querySelector('#atk-tools [data-atk="measure"]'); b.click(); b.click(); });
  await p.evaluate(() => document.querySelector('#atk-tools [data-atk="plans"]').click());
  const dive = await p.waitForSelector('#atk-pop [data-pk="dive"]', { state: "attached", timeout: 5000 }).catch(() => null);
  if (dive) await p.evaluate(() => document.querySelector('#atk-pop [data-pk="dive"]').click());
  const views = await p.evaluate(() => [document.documentElement.getAttribute("data-view"), Array.prototype.map.call(document.querySelectorAll("#view-seg button[data-view]"), (b) => b.getAttribute("data-view")).join(",")]);
  if (process.env.DEBUG) console.log(views);
  const to = views[1].split(",").filter((v) => v !== views[0] && v !== "route" && v !== "comms")[0];
  await p.evaluate((v) => document.querySelector('#view-seg button[data-view="' + v + '"]').click(), to);
  await p.waitForTimeout(400);
  const three = await stories(p);
  // the app going to the background sends the batch
  await p.evaluate(() => { Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true }); document.dispatchEvent(new Event("visibilitychange")); });
  await p.waitForTimeout(1500);
  return { dive: !!dive, to, three };
}
// two stories opened (the second drawn twice), one trail opened and moved on in, Go deeper opened, one story at its outlet, and a data set
// outside the plan pressed on its name and on its tick box
async function stories(p) {
  await p.waitForFunction(() => window.TSAP && window.TSAP.records.filter((r) => r.news).length > 1, null, { timeout: 60000 });
  return p.evaluate(async () => {
    const T = window.TSAP, two = T.records.filter((r) => r.news).slice(0, 2), wait = (ms) => new Promise((r) => setTimeout(r, ms));
    T.select(two[0].id); T.select(two[1].id); T.select(two[1].id);
    const other = T.records.find((r) => !r.news && !r.lf && r.layer !== "news" && r.layer !== "social"); if (other) T.select(other.id);
    const b = document.createElement("button"); b.setAttribute("data-follow", JSON.stringify({ u: "https://x.test/a", t: "A story", s: "Outlet", d: "2026-12-08", c: "th", own: 0 }));
    document.body.appendChild(b); b.click(); await wait(200);
    const box = document.getElementById("flwv"), trail = !!box;
    if (box) { const c = b.cloneNode(true); box.querySelector(".flwbody").appendChild(c); c.click(); await wait(100); const x = document.querySelector("#flwv .flwx"); if (x) x.click(); }
    b.remove();
    document.body.click(); window.OSAP_THREADSQ.open("us", "none"); const deep = window.OSAP_THREADSQ.isOpen(); window.OSAP_THREADSQ.close();
    const a = document.createElement("a"); a.className = "tdsth"; a.href = "#"; document.body.appendChild(a); a.addEventListener("click", (e) => e.preventDefault()); a.click(); a.remove();
    const row = document.querySelector("#ml-ds .dsrow[data-tier-need]"), id = row && row.querySelector("[data-dsopen]").getAttribute("data-dsopen");
    if (row) { row.querySelector(".dsname").click(); const t = row.querySelector(".dstick input"); if (t) t.click(); }
    return { trail, deep, id, presses: row ? (row.querySelector(".dstick input") ? 2 : 1) : 0, titles: two.map((r) => r.id) };
  });
}

const F = await open("tok-free");
const { dive, to, three } = await use(F.p);
ok(F.sent.length === 1, "one batch is sent when the page is hidden: " + F.sent.length);
const batch = F.sent[0] ? JSON.parse(F.sent[0].body) : {};
ok(batch.c && batch.c["tool.measure"] && batch.c["tool.measure"][0] === 2 && batch.c["tool.plans"][0] === 1, "toolbar opens are counted: " + JSON.stringify(batch.c));
ok(!dive || (batch.c["plans.dive"] && batch.c["plans.dive"][1] === 1), "a Plans item counts as a use");
ok(batch.c["set." + to] && batch.c["set." + to][0] === 1, "a data set switched to is counted (" + to + "), the one it opened with is not");
ok(batch.c["use.story"] && batch.c["use.story"][1] === 3, "stories opened are counted, one drawn again and a sensor report are not: " + JSON.stringify(batch.c["use.story"]));
ok(three.trail && three.deep && batch.c["use.trail"] && batch.c["use.trail"][1] === 2, "Follow the trail and Go deeper each count once, moving on inside it is not: " + JSON.stringify(batch.c["use.trail"]));
ok(three.id && batch.c["use.lockset"] && batch.c["use.lockset"][1] === three.presses, "presses on a data set outside the plan are counted: " + JSON.stringify(batch.c["use.lockset"]));
ok(!three.titles.some((t) => F.sent[0].body.includes(t)) && !batch.c["set." + three.id], "and not which story or data set it was");
ok(Object.keys(batch).join() === "c" && !/free@|0000000000f1/.test(F.sent[0] ? F.sent[0].body : ""), "the batch carries only counts, no id or email");
ok(F.sent[0] && !F.sent[0].headers.cookie, "no cookie is sent with it");
const stored = [...recs.values()].map((x) => JSON.parse(x));
ok(stored.length === 1 && stored[0].t === "free" && stored[0].c["tool.measure"][0] === 2 && Object.keys(stored[0]).join() === "t,c", "the server keeps one anonymous record: the plan and the counts");
ok([...recs.keys()].every((k) => /^d\/\d{4}-\d{2}-\d{2}\/[0-9a-f]{18}$/.test(k)), "under the UTC day with a random name: " + [...recs.keys()].join());

const O = await open("tok-own");
await use(O.p);
ok(O.sent.length === 0 && recs.size === 1, "the owner's page sends nothing and adds nothing");
ok(F.errors.length === 0 && O.errors.length === 0, "no page errors " + F.errors.concat(O.errors).join(" | "));
await F.ctx.close(); await O.ctx.close();
await browser.close(); server.close();
console.log(fails ? fails + " FAILED" : "all passed");
process.exit(fails ? 1 : 0);
