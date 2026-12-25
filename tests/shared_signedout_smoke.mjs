// Headless check of a shared story link opened by someone who is signed out (owner 23 Dec 2026: "I sent this link to [a teammate] and it
// doesn't work"). The server gives out no data without an account, so the page found no story and said it had "dropped out of OSAP's
// current feed" over the sign-in screen, which was not true. Now (assets/osap-shared.js, netlify/functions/osap-shared-story.mjs):
//  1. never signed in: the story's headline, outlet and a link to the original stand above the sign-in form, nothing says it is gone,
//     Create an account is not covered, and no data file is given out; signing in opens the story;
//  2. a sign-in that has run out (the full page starts, then the sign-in screen comes up): the same;
//  3. a new account confirmed from an email in another tab goes on to the story, once;
//  4. signed in, the story gone from the feed: a card with its headline and original;
//  5. an old event link with no hashes: no claim that the story is gone.
// The real gate, account function and shared-story function run here; Netlify Identity is a stand-in (as tests/signin_first_smoke.mjs).
// Run from the repo root: node tests/shared_signedout_smoke.mjs   (needs playwright, Chromium, and npm ci --prefix netlify)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium, devices } from "playwright";
import { titleKey, urlKey } from "../tools/shared_story_lib.mjs";
import { TERMS_VERSION } from "../tools/terms.mjs"; // every account here has agreed to the Terms, so OSAP opens without the Terms screen
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".webp": "image/webp", ".svg": "image/svg+xml", ".webmanifest": "application/manifest+json" };
const root = process.cwd();
const users = { "tok-free": { id: "u1", email: "free@test", roles: [] }, "tok-mid": { id: "u2", email: "mid@test", roles: ["mid"] }, "tok-full": { id: "u3", email: "full@test", roles: ["full"] } };
const PW = { "free@test": "tok-free" };
let gate = true, base = "";
const iso = (ms) => new Date(ms).toISOString().slice(0, 16), now = Date.now();
const T1 = "SLK harbour ferry service resumes after storm damage repairs", L1 = "https://example.com/slk/ferry";
const T2 = "SLK committee publishes hearing notes on port contract award", L2 = "https://example.com/slk/hearing", D2 = iso(now - 5 * 864e5);
const item = (title, link, date) => ({ title, title_en: title, date, link, outlet: "SLK Daily", lang: "en", via: "feed", state: false });
/* T1 is in the feed; T2 has left it and is only in the 30-day news index */
const made = {
  "data/live/news/oki.js": "window.ASAP_NEWS=" + JSON.stringify({ asof: iso(now).replace("T", " ") + "Z", sources: [], items: { oki: [item(T1, L1, iso(now - 2 * 3600e3))] } }) + ";",
  "data/history/oki.js": 'window.ASAP_HIST=window.ASAP_HIST||{};window.ASAP_HIST["oki"]=' + JSON.stringify({ updated: iso(now), news: [], social: [] }) + ";",
  ["data/live/news-index/" + D2.slice(0, 10) + ".js"]: 'window.OSAP_NEWSIX_DAY=window.OSAP_NEWSIX_DAY||{};window.OSAP_NEWSIX_DAY["' + D2.slice(0, 10) + '"]=' + JSON.stringify([["oki", D2, T2, T2, "SLK Daily", L2, "", "", "", ""]]) + ";",
};
const link = (t, u, d, extra = "") => "?wopen=nomatch0000&t=" + titleKey(t) + "&u=" + urlKey(u) + "&d=" + d.slice(0, 10) + extra + "&s=1#oki/timeline";
async function file(res, p) {
  try { const body = await readFile(join(root, p)); res.writeHead(200, { "Content-Type": TYPES[extname(p)] || "application/octet-stream", "Cache-Control": "max-age=600" }); res.end(body); }
  catch { res.writeHead(404); res.end(); }
}
async function send(res, r) { const h = {}; r.headers.forEach((v, k) => { h[k] = v; }); res.writeHead(r.status, h); res.end(Buffer.from(await r.arrayBuffer())); }
const body = (req) => new Promise((r) => { let s = ""; req.on("data", (c) => (s += c)); req.on("end", () => r(s)); });
const server = createServer(async (req, res) => {
  const p = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^([/\\])+/, "") || "index.html";
  if (made[p.replace("AXIOM-APSAP/", "")] && p.startsWith("AXIOM-APSAP/")) { res.writeHead(200, { "Content-Type": "text/javascript" }); res.end(made[p.replace("AXIOM-APSAP/", "")]); return; }
  if (p.startsWith("AXIOM-APSAP/")) return file(res, p.slice("AXIOM-APSAP/".length)); // GitHub Pages, where the gate reads
  if (!gate) return file(res, p);
  const R = new Request(base + req.url.slice(1), { method: req.method, headers: req.headers, body: /GET|HEAD/.test(req.method) ? undefined : await body(req) });
  if (p === ".netlify/identity/user") {
    const who = users[(req.headers.authorization || "").replace(/^Bearer /, "")];
    if (!who) { res.writeHead(401); res.end("{}"); return; }
    res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify({ id: who.id, email: who.email, app_metadata: { roles: who.roles, osap_seen: new Date().toISOString(), osap_terms: { version: TERMS_VERSION, at: "2026-10-01T00:00:00Z" } } })); return;
  }
  if (p === ".netlify/identity/token") {
    const f = new URLSearchParams(await R.text()), t = f.get("grant_type") === "password" ? (f.get("password") === "password1" ? PW[f.get("username")] : null) : f.get("refresh_token");
    if (!users[t]) { res.writeHead(400, { "content-type": "application/json" }); res.end(JSON.stringify({ error: "invalid_grant" })); return; }
    res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify({ access_token: t, refresh_token: t, expires_in: 3600 })); return;
  }
  if (p === "api/osap-account") return send(res, await ACCOUNT(R));
  if (p === "api/shared-story") return send(res, await SHARED(R));
  if (/^(data|source)\//.test(p)) { const r = await GATE(R); if (r) return send(res, r); if (made[p]) { res.writeHead(200, { "Content-Type": "text/javascript" }); res.end(made[p]); return; } }
  return file(res, p);
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
base = `http://127.0.0.1:${server.address().port}/`;
const env = { OSAP_DATA_ORIGIN: base + "AXIOM-APSAP", OSAP_EARLY_ACCESS: "off" }; // early access (tools/owner.mjs) off: these checks are about the paid plans
globalThis.Netlify = { env: { get: (k) => env[k] } };
const GATE = (await import("../netlify/edge-functions/osap-data.js")).default;
const SHARED = (await import("../netlify/functions/osap-shared-story.mjs")).default;
const ACCOUNT = (await import("../netlify/functions/osap-account.mjs")).default;

const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
async function context(init) {
  const ctx = await browser.newContext({ ...devices["iPhone 13"], serviceWorkers: "block" });
  if (init) await ctx.addInitScript({ content: init });
  const outside = [];
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => { outside.push(r.request().url()); r.abort(); });
  const p = await ctx.newPage(), log = { reqs: [], refused: [], errors: [], loads: 0, outside };
  p.on("pageerror", (e) => log.errors.push(String(e.message)));
  // a start is counted when the page asks for its document, not at its load event: a start that reloads before its own load event
  // fires (this one has no account service and reloads as soon as the account check fails) never fires one, so counting load
  // events saw 1 start where there were 2 (map-smoke shard 6, PR #955, 27 Nov 2026)
  p.on("request", (r) => { if (r.isNavigationRequest() && r.frame() === p.mainFrame()) log.loads++; });
  p.on("request", (r) => { if (r.url().startsWith(base)) log.reqs.push(r.url().slice(base.length)); });
  p.on("response", (r) => { if (r.status() === 402 || r.status() === 401) log.refused.push(r.status() + " " + r.url().slice(base.length)); });
  const reset = () => { log.reqs.length = 0; log.refused.length = 0; log.errors.length = 0; log.loads = 0; log.outside.length = 0; };
  return { ctx, p, log, reset };
}

const card = (p) => p.evaluate(() => {
  const c = document.querySelector("#tierdlg.trwall .shcard"), a = c && c.querySelector("a.shgo"), b = document.querySelector('#tierdlg button[data-tr="signup"]');
  let clear = false;
  if (b) { b.scrollIntoView({ block: "center" }); const r = b.getBoundingClientRect(); clear = b.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)); }
  return { text: c ? c.innerText : "", href: a ? a.href : "", h: a ? a.getBoundingClientRect().height : 0, clear, wide: document.documentElement.scrollWidth > innerWidth, gone: /dropped out|not in the current feed/i.test(document.body.innerText) };
});
const signIn = async (p) => { await p.fill('#tierdlg input[name="email"]', "free@test"); await p.fill('#tierdlg input[name="password"]', "password1"); await p.click('#tierdlg button[type="submit"]'); };
const opened = (p, t) => p.waitForFunction((x) => [...document.querySelectorAll(".pkgt")].some((e) => e.textContent.trim() === x), t, { timeout: 45000 }).then(() => true, () => false);
const GATED = "try{localStorage.setItem('osap-gated','1')}catch(e){}";
const HOME = GATED + "try{localStorage.setItem('osap-home','map');localStorage.setItem('asap-period',JSON.stringify({p:'all'}))}catch(e){}";

async function signedOut(name, init, t, u, d) {
  const { ctx, p, log } = await context(init);
  await p.goto(base + link(t, u, d));
  await p.waitForSelector("#tierdlg.trwall:not([hidden]) .shcard .shst", { timeout: 30000 }).catch(() => {});
  await p.waitForTimeout(6000); /* past the moment the old notice came up */
  const seen = await p.evaluate(() => { const a = document.querySelector("#tierdlg a.shgo"); if (!a) return false; const r = a.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; });
  ok(seen, name + ": the original's button is on the screen without scrolling");
  const c = await card(p);
  ok(c.text.includes(t) && c.text.includes("SLK Daily") && /Reported, not verified/.test(c.text), name + ": the story's headline and outlet show above the sign-in form " + JSON.stringify(c.text));
  ok(c.href === u && c.h >= 44, name + ": the original is one tap away (" + c.href + ")");
  const order = await p.evaluate(() => { const y = (q) => document.querySelector("#tierdlg " + q).getBoundingClientRect(); return { gap: y("#tr-h").top - y(".shcard").bottom, form: y('input[name="email"]').top - y("#tr-h").bottom }; });
  ok(order.gap >= 12 && order.form > 0, name + ": the story comes first, then the sign-in heading above its own form " + JSON.stringify(order));
  ok(!c.gone, name + ": nothing says the story is gone");
  ok(c.clear && !c.wide, name + ": Create an account is not covered and the page is not too wide");
  ok(!log.errors.length, name + ": no page errors " + log.errors.join(" | "));
  await p.click('#tierdlg button[data-tr="signup"]'); await p.waitForSelector('#tierdlg input[name="agree"]');
  const up = await p.evaluate(() => { const l = document.querySelector("#tierdlg .trterms"), t = l.querySelector("span"); return { title: document.querySelector("#tr-h").textContent, text: t ? t.innerText : "", side: l.clientWidth - (t ? t.getBoundingClientRect().width : 0), inline: t ? getComputedStyle(t.querySelector("a")).display : "" }; });
  ok(up.title === "Create your OSAP account" && /^I have read and agree to the Terms of Service, Privacy Policy and Refund Policy$/.test(up.text) && up.side < 48 && up.inline === "inline", name + ": the account form has its own heading and the agreement reads as one sentence " + JSON.stringify(up));
  await p.click('#tierdlg button[data-tr="signin"]'); await p.waitForSelector('#tierdlg button[data-tr="signup"]');
  await p.evaluate(() => document.querySelector("#tierdlg").scrollTo(0, 0)); await p.screenshot({ path: "/tmp/shared_" + name.replace(/\W+/g, "_") + ".png" }).catch(() => {});
  return { ctx, p, log };
}
{
  const { ctx, p } = await signedOut("signed out", HOME, T1, L1, iso(now));
  await signIn(p);
  ok(await opened(p, T1), "signing in opens the shared story");
  ok(await p.evaluate(() => !localStorage.getItem("osap-shared-link")), "and the kept link is cleared");
  await ctx.close();
}
{
  const { ctx } = await signedOut("sign-in run out", HOME + "if(!sessionStorage.getItem('x')){sessionStorage.setItem('x','1');localStorage.setItem('osap-auth',JSON.stringify({access_token:'dead',refresh_token:'dead',until:1}))}", T2, L2, D2);
  await ctx.close();
}
{
  /* the link was opened signed out; then the account is confirmed in a new tab at the plain address */
  const { ctx, p } = await context(HOME);
  await p.goto(base + link(T1, L1, iso(now))); await p.waitForSelector("#tierdlg .shcard .shst", { timeout: 30000 });
  await p.evaluate(() => localStorage.setItem("osap-auth", JSON.stringify({ access_token: "tok-free", refresh_token: "tok-free", until: Date.now() + 36e5 })));
  await p.context().addCookies([{ name: "nf_jwt", value: "tok-free", url: base }]);
  const p2 = await ctx.newPage(); await p.close();
  await p2.goto(base).catch(() => {});
  ok(await opened(p2, T1), "a sign-in finished in another tab goes on to the story");
  await p2.goto("about:blank"); await p2.goto(base); await p2.waitForTimeout(2500);
  ok(!/wopen/.test(p2.url()) && !(await p2.evaluate(() => localStorage.getItem("osap-shared-link"))), "only once");
  /* signed in, a story that has left the feed */
  await p2.goto("about:blank"); await p2.goto(base + link(T2, L2, D2));
  await p2.waitForSelector(".oshgone .shst", { timeout: 45000 }).catch(() => {});
  const g = await p2.evaluate(() => { const n = document.querySelector(".oshgone"); return { text: n ? n.innerText : "", href: n && n.querySelector("a") ? n.querySelector("a").href : "" }; });
  ok(g.text.includes(T2) && g.href === L2, "signed in, gone from the feed: the headline and its original " + JSON.stringify(g));
  await p2.screenshot({ path: "/tmp/shared_gone.png" }).catch(() => {});
  await ctx.close();
}
{
  const { ctx, p } = await context(HOME);
  await p.goto(base + "?wopen=nomatch0000&s=1#oki/timeline");
  await p.waitForSelector("#tierdlg .shcard", { timeout: 30000 }); await p.waitForTimeout(2500);
  const c = await card(p);
  ok(/A story was shared with you/.test(c.text) && /Sign in or create a free account to open it/.test(c.text) && !c.gone, "a link with no hashes: says to sign in, claims nothing " + JSON.stringify(c.text));
  await p.goto("about:blank"); await p.evaluate(() => {}); await p.goto(base + "#oki/map"); await p.waitForSelector("#tierdlg.trwall:not([hidden])"); await p.waitForTimeout(1000);
  ok(!(await p.evaluate(() => document.querySelector(".shcard"))), "an ordinary visit: no card");
  await ctx.close();
}
await browser.close(); server.close();
if (fails) { console.log(fails + " failed"); process.exit(1); }
console.log("all passed");
