// The paid path, end to end, the way a customer walks it (Stripe live since 2026-12-03): a signed-in Free account opens a
// Full tool, sees the plans with a working buy button, chooses Full, goes through checkout, comes back, and the plan
// switches on by itself: the page reloads with nothing locked and the gate opens Full data. Leaving checkout charges nobody
// and changes nothing; a delivery not signed by Stripe changes nothing; a cancelled subscription drops back to Free.
// The real page (assets/osap-tier.js), edge gate, account, checkout and webhook functions run here. Stripe's API and its
// hosted checkout page, and Netlify Identity, are stand-ins; the webhook deliveries are signed as Stripe signs them.
// Run from the repo root: node tests/paid_path_smoke.mjs   (needs the playwright package and Chromium, and npm ci --prefix netlify)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
import { TERMS_VERSION } from "../tools/terms.mjs"; // every account here has agreed to the Terms, so OSAP opens without the Terms screen
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".webp": "image/webp", ".webmanifest": "application/manifest+json" };
const root = process.cwd();
const uid = (n) => "00000000-0000-4000-8000-00000000000" + n;
const users = {
  "tok-trial": { id: uid(8), email: "trial@test" }, // takes the 14-day free trial, buys Full during it
  "tok-buyer": { id: uid(1), email: "buyer@test" }, // buys Full, later cancels
  "tok-leaver": { id: uid(2), email: "leaver@test" }, // opens checkout, leaves it, then buys Full
  "tok-paused": { id: uid(7), email: "paused@test" }, // Free; tries to buy while checkout is paused
};
const meta = {}; // app_metadata as Identity's admin API holds it, by user id
for (const t in users) meta[users[t].id] = { roles: [], osap_terms: { version: TERMS_VERSION, at: "2026-10-01T00:00:00Z" } };
const asUser = (who) => ({ id: who.id, email: who.email, created_at: "2026-12-01T00:00:00Z", confirmed_at: "2026-12-01T00:05:00Z", app_metadata: meta[who.id] });

/* ---------- Stripe stand-in: the API the checkout function calls, its hosted page, and its webhook deliveries ---------- */
const WHSEC = "whsec_test_" + Math.random().toString(36).slice(2);
const sessions = {}, deliveries = [], updates = []; let nSession = 0;
const enc = new TextEncoder();
async function signed(ev, secret = WHSEC) {
  const raw = JSON.stringify(ev), t = Math.floor(Date.now() / 1000);
  const k = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const v1 = Array.from(new Uint8Array(await crypto.subtle.sign("HMAC", k, enc.encode(t + "." + raw))), (x) => x.toString(16).padStart(2, "0")).join("");
  return { raw, sig: `t=${t},v1=${v1}` };
}
let evAt = Math.floor(Date.now() / 1000) - 120; // each event a second after the one before, as Stripe's are
const subEvent = (type, status, price, who) => ({ id: "evt_" + (++evAt), type, created: evAt, data: { object: { id: "sub_" + who, status, metadata: { osap_uid: who }, items: { data: [{ id: "si_" + who, price: { id: price } }] } } } });
const stripeSubs = {}; // what Stripe holds: each subscription as its last event carried it
async function deliver(ev, secret) {
  if (!secret || secret === WHSEC) { const o = ev.data.object; stripeSubs[o.id] = JSON.parse(JSON.stringify({ ...o, status: ev.type.endsWith("deleted") ? "canceled" : o.status })); }
  const { raw, sig } = await signed(ev, secret);
  const r = await WEBHOOK(new Request(base + "api/stripe-webhook", { method: "POST", headers: { "stripe-signature": sig, "content-type": "application/json" }, body: raw }));
  const out = { type: ev.type, status: r.status, text: await r.text() };
  deliveries.push(out); return out;
}
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, init = {}) => {
  const u = String(url instanceof Request ? url.url : url);
  if (!u.startsWith("https://api.stripe.com/")) return realFetch(url, init);
  if ((init.headers || {}).authorization !== "Bearer sk_test_standin") return Response.json({ error: { code: "api_key_invalid" } }, { status: 401 });
  // the account's subscriptions: read one, search by account id, change one's price (Stripe then sends the updated event)
  if (u.startsWith("https://api.stripe.com/v1/subscriptions/search")) {
    const who = /osap_uid'\]:'([^']+)'/.exec(new URL(u).searchParams.get("query") || "");
    return Response.json({ data: Object.values(stripeSubs).filter((x) => who && x.metadata.osap_uid === who[1]) });
  }
  const sm = /^https:\/\/api\.stripe\.com\/v1\/subscriptions\/([^/?]+)$/.exec(u);
  if (sm && (init.method || "GET") === "GET") return stripeSubs[sm[1]] ? Response.json(stripeSubs[sm[1]]) : Response.json({ error: {} }, { status: 404 });
  if (sm && init.method === "POST") {
    const o = stripeSubs[sm[1]], f = new URLSearchParams(String(init.body));
    if (!o || f.get("items[0][id]") !== o.items.data[0].id) return Response.json({ error: { code: "resource_missing" } }, { status: 400 });
    updates.push({ sub: o.id, price: f.get("items[0][price]"), proration: f.get("proration_behavior"), behavior: f.get("payment_behavior") });
    const ev = subEvent("customer.subscription.updated", "active", f.get("items[0][price]"), o.metadata.osap_uid);
    await deliver(ev);
    return Response.json(ev.data.object);
  }
  if (u !== "https://api.stripe.com/v1/checkout/sessions" || init.method !== "POST") return new Response("{}", { status: 404 });
  const f = new URLSearchParams(String(init.body)), id = "cs_test_" + ++nSession;
  sessions[id] = { price: f.get("line_items[0][price]"), uid: f.get("subscription_data[metadata][osap_uid]"), mode: f.get("mode"), managed: f.get("managed_payments[enabled]"), success: f.get("success_url"), cancel: f.get("cancel_url") };
  return Response.json({ id, url: base + "pay.stripe.standin/" + id });
};

/* ---------- the site ---------- */
async function file(res, p) {
  try { const body = await readFile(join(root, p)); res.writeHead(200, { "Content-Type": TYPES[extname(p)] || "application/octet-stream" }); res.end(body); }
  catch { res.writeHead(404); res.end(); }
}
async function send(res, r) {
  const h = {}; r.headers.forEach((v, k) => { h[k] = v; });
  res.writeHead(r.status, h); res.end(Buffer.from(await r.arrayBuffer()));
}
const body = (req) => new Promise((r) => { let s = ""; req.on("data", (c) => (s += c)); req.on("end", () => r(s)); });
let base = "";
const server = createServer(async (req, res) => {
  const u = new URL(req.url, "http://x"), p = normalize(decodeURIComponent(u.pathname)).replace(/^([/\\])+/, "") || "index.html";
  if (p.startsWith("AXIOM-APSAP/")) return file(res, p.slice("AXIOM-APSAP/".length)); // GitHub Pages, where the gate reads from
  // Stripe's hosted checkout page: "pay" sends the subscription event (as Stripe does before the customer is sent back), "back" leaves
  if (p.startsWith("pay.stripe.standin/")) {
    const s = sessions[p.split("/")[1]];
    if (!s) { res.writeHead(404); res.end(); return; }
    if (u.searchParams.get("do") === "pay") {
      await deliver(subEvent("customer.subscription.created", "active", s.price, s.uid));
      res.writeHead(303, { location: s.success }); res.end(); return;
    }
    // the webhook often lands a moment after the customer is back on the site, which has already loaded as Free
    if (u.searchParams.get("do") === "paylate") {
      setTimeout(() => deliver(subEvent("customer.subscription.created", "active", s.price, s.uid)), 2500);
      res.writeHead(303, { location: s.success }); res.end(); return;
    }
    if (u.searchParams.get("do") === "back") { res.writeHead(303, { location: s.cancel }); res.end(); return; }
    res.writeHead(200, { "content-type": "text/html" });
    res.end('<!doctype html><title>Checkout stand-in</title><a id="pay" href="?do=pay">Pay</a> <a id="paylate" href="?do=paylate">Pay (slow webhook)</a> <a id="back" href="?do=back">Back</a>'); return;
  }
  const R = new Request(base + req.url.slice(1), { method: req.method, headers: req.headers, body: /GET|HEAD/.test(req.method) ? undefined : await body(req) });
  if (p.startsWith(".netlify/identity/")) {
    const what = p.slice(".netlify/identity/".length);
    if (what === "user") {
      const who = users[(req.headers.authorization || "").replace(/^Bearer /, "")];
      if (!who) { res.writeHead(401); res.end("{}"); return; }
      res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify(asUser(who))); return;
    }
    if (what.startsWith("admin/users")) { // the operator token is Netlify's own, never the page's
      if (req.headers.authorization !== "Bearer op-token") { res.writeHead(401); res.end("{}"); return; }
      const id = what.split("/")[2], who = Object.values(users).find((x) => x.id === id);
      if (!who) { res.writeHead(404, { "content-type": "application/json" }); res.end("{}"); return; }
      if (req.method === "PUT") { const b = JSON.parse(await R.text()); if (b.app_metadata) meta[id] = b.app_metadata; }
      res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify(asUser(who))); return;
    }
    if (what === "token") { // renewing keeps the same token here
      const rt = new URLSearchParams(await R.text()).get("refresh_token");
      if (!users[rt]) { res.writeHead(400, { "content-type": "application/json" }); res.end(JSON.stringify({ error: "invalid_grant" })); return; }
      res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify({ access_token: rt, refresh_token: rt, expires_in: 3600 })); return;
    }
    res.writeHead(404); res.end("{}"); return;
  }
  if (p === "api/osap-account") return send(res, await ACCOUNT(R));
  if (p === "api/stripe-checkout") return send(res, await CHECKOUT(R));
  if (p === "api/stripe-webhook") return send(res, await WEBHOOK(R));
  if (/^(data|source)\//.test(p)) {
    const r = await GATE(R);
    if (r) return send(res, r);
    return file(res, p); // the free proxy in netlify.toml
  }
  return file(res, p);
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
base = `http://127.0.0.1:${server.address().port}/`;
// live payments on (sandbox key), early access off: what the live site runs since 2026-12-04
const env = {
  OSAP_DATA_ORIGIN: base + "AXIOM-APSAP", OSAP_OWNERS: "boss@test", OSAP_EARLY_ACCESS: "off", STRIPE_SECRET_KEY: "sk_test_standin",
  STRIPE_PRICE_MID: "price_mid_m,price_mid_y", STRIPE_PRICE_FULL: "price_full_m,price_full_y", STRIPE_WEBHOOK_SECRET: WHSEC, STRIPE_MANAGED: "on",
};
globalThis.Netlify = { env: { get: (k) => env[k] } };
globalThis.netlifyIdentityContext = { url: base + ".netlify/identity", token: "op-token" };
const GATE = (await import("../netlify/edge-functions/osap-data.js")).default;
const ACCOUNT = (await import("../netlify/functions/osap-account.mjs")).default;
const CHECKOUT = (await import("../netlify/functions/stripe-checkout.mjs")).default;
const WEBHOOK = (await import("../netlify/functions/stripe-webhook.mjs")).default;

const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
async function open(token, viewport = { width: 1400, height: 900 }) {
  const ctx = await browser.newContext({ viewport, serviceWorkers: "block" });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  const errors = [];
  await ctx.addInitScript({ content: "window.OSAP_JOIN_TEST=true" }); // the team join flow and its notes (assets/osap-tier.js joinFlow)
  await ctx.addInitScript({ content: "if(!sessionStorage.getItem('t-seeded'))try{sessionStorage.setItem('t-seeded','1');localStorage.setItem('osap-auth',JSON.stringify({access_token:'" + token + "',refresh_token:'" + token + "',until:Date.now()+3600e3}));document.cookie='nf_jwt=" + token + "; path=/'}catch(e){}" });
  const p = await ctx.newPage();
  p.on("pageerror", (e) => errors.push(String(e.stack || e.message).split("\n").slice(0, 2).join(" ")));
  await p.goto(base); await p.waitForTimeout(6000);
  return { ctx, p, errors };
}
const state = (p) => p.evaluate(() => ({
  tier: document.documentElement.getAttribute("data-osap-tier"),
  locked: Array.prototype.map.call(document.querySelectorAll("#atk-tools [data-tier-need]"), (b) => (b.hasAttribute("data-o3d") ? "3d" : b.getAttribute("data-atk"))),
}));
const dialog = (p) => p.evaluate(() => { const d = document.getElementById("tierdlg"); return d && !d.hidden ? d.textContent : null; });
const get = (p, path) => p.evaluate((u) => fetch(u, { credentials: "same-origin" }).then((r) => r.status), path);
const buyButtons = (p) => p.evaluate(() => [...document.querySelectorAll("#tierdlg [data-tr-buy]")].map((b) => b.getAttribute("data-tr-buy") + ":" + b.textContent + (b.disabled ? ":off" : "")));
const shot = (p, n) => p.screenshot({ path: process.env.SHOT_DIR ? process.env.SHOT_DIR + "/" + n + ".png" : "/dev/null" }).catch(() => {});

// 1. a Free account opens a Full tool: the plans show, each with a buy button that works (no "opens soon", no trial)
{
  const { ctx, p, errors } = await open("tok-buyer");
  let s = await state(p);
  ok(s.tier === "free" && s.locked.includes("comms") && s.locked.includes("overlays"), "Free: the paid tools are locked " + JSON.stringify(s));
  ok((await get(p, "data/live/evsum.js")) === 402 && (await get(p, "data/live/ucdp.js")) === 402 && (await get(p, "data/live/news.js")) === 200, "Free: paid data refused at the gate, news opens");
  await p.evaluate(() => document.querySelector('#atk-tools [data-atk="comms"]').click()); await p.waitForTimeout(500);
  const text = await dialog(p), btns = await buyButtons(p);
  ok(text && /needs the Full plan/.test(text) && /US\$100 a year or US\$10 a month/.test(text) && !/\bMid\b|US\$50 a year/.test(text), "Free: a locked Full tool opens the plans with one paid plan and its price; Mid is not offered");
  // yearly first (2026-12-17): each plan with a yearly price shows "Choose <plan>, yearly" first, then Monthly
  ok(JSON.stringify(btns) === JSON.stringify(["full:Yearly", "full:Monthly"]), "payments live: Full has working yearly and monthly buttons, yearly first " + JSON.stringify(btns));
  ok(text && !/open soon/i.test(text) && !/days free/.test(text), "payments live: no 'opens soon' note and no free trial offered (Stripe charges at checkout)");
  const renew = await p.evaluate(() => { const e = document.querySelector("#tierdlg .trrenew"); return e ? { t: e.textContent, links: [...e.querySelectorAll("a")].map((a) => a.getAttribute("href")).join() } : null; });
  ok(renew && /renews automatically/.test(renew.t) && /until you cancel/.test(renew.t) && /Cancel online at any time/.test(renew.t) && /14 days/.test(renew.t) && renew.links === "terms.html,refunds.html",
    "payments live: the auto-renewal terms and how to cancel sit beside the Choose buttons, with the Terms and Refund links " + JSON.stringify(renew));
  // the plan the locked tool needs is marked (and on a phone sorted first), the plan already held is not (2026-12-19)
  const marked = await p.evaluate(() => [...document.querySelectorAll("#tierdlg .trplan.need h3")].map((e) => e.textContent).join("|"));
  ok(marked === "Full unlocks that tool", "the Full card is marked as the plan that unlocks the tool, and only it " + JSON.stringify(marked));
  await shot(p, "paid-plans");

  // 2. choose Full: Stripe's checkout opens for this account and the Full monthly price
  await Promise.all([p.waitForURL(/pay\.stripe\.standin/, { timeout: 15000 }), p.evaluate(() => document.querySelector('#tierdlg [data-tr-buy="full"]:not([data-tr-period])').click())]).catch(() => {});
  const sid = Object.keys(sessions).pop(), ses = sessions[sid] || {};
  ok(/pay\.stripe\.standin/.test(p.url()), "Choose Full: the browser goes to Stripe's checkout page " + p.url().slice(base.length));
  ok(ses.price === "price_full_m" && ses.uid === users["tok-buyer"].id && ses.mode === "subscription" && ses.managed === "true", "the checkout is a Full subscription carrying this account's id, Managed Payments on " + JSON.stringify(ses));
  ok(ses.success === base + "?checkout=done#settings" && ses.cancel === base + "?checkout=cancel#settings", "checkout comes back to this site");

  // 3. pay: Stripe tells the webhook, sends the customer back, and the plan switches on without a manual reload
  await p.click("#pay"); await p.waitForTimeout(1500);
  const d = deliveries[deliveries.length - 1] || {};
  ok(d.type === "customer.subscription.created" && d.status === 200 && d.text === "ok", "the signed subscription event is accepted " + JSON.stringify(d));
  ok((meta[users["tok-buyer"].id].roles || []).includes("full") && meta[users["tok-buyer"].id].osap_plan.status === "active", "Identity now holds the Full role " + JSON.stringify(meta[users["tok-buyer"].id].roles));
  await p.waitForFunction(() => document.documentElement.getAttribute("data-osap-tier") === "full", null, { timeout: 30000 }).catch(() => {});
  await p.waitForTimeout(6000);
  s = await state(p);
  ok(s.tier === "full" && !s.locked.length, "back from checkout: Full, nothing locked " + JSON.stringify(s));
  ok(!/checkout=/.test(p.url()), "back from checkout: the checkout mark is taken out of the address " + p.url().slice(base.length));
  ok((await get(p, "data/live/evsum.js")) === 200 && (await get(p, "data/live/ucdp.js")) === 200, "back from checkout: paid data opens at the gate");
  const acct = await p.evaluate(() => fetch("api/osap-account", { headers: { authorization: "Bearer tok-buyer" } }).then((r) => r.json()));
  ok(acct.tier === "full" && acct.early === false && acct.owner === false, "the account answer says Full, paid (not early access, not owner) " + JSON.stringify({ t: acct.tier, e: acct.early, o: acct.owner }));
  await shot(p, "paid-full");
  ok(errors.length === 0, "buyer: no page errors " + errors.join(" | "));
  await ctx.close();
}

// 4. another Free account opens checkout for Full and leaves it: nobody is charged, nothing changes
{
  const { ctx, p, errors } = await open("tok-leaver");
  await p.evaluate(() => document.querySelector('#atk-tools [data-atk="overlays"]').click()); await p.waitForTimeout(500);
  const before = deliveries.length;
  await Promise.all([p.waitForURL(/pay\.stripe\.standin/, { timeout: 15000 }), p.evaluate(() => document.querySelector('#tierdlg [data-tr-buy="full"]:not([data-tr-period])').click())]).catch(() => {});
  ok(sessions[Object.keys(sessions).pop()].price === "price_full_m", "Choose Full: checkout opens for the monthly price");
  await p.click("#back"); await p.waitForTimeout(6000);
  // yearly first (2026-12-17): the yearly button opens checkout at the yearly price; leaving it charges nothing either
  await p.evaluate(() => document.querySelector('#atk-tools [data-atk="overlays"]').click()); await p.waitForTimeout(500);
  await Promise.all([p.waitForURL(/pay\.stripe\.standin/, { timeout: 15000 }), p.evaluate(() => document.querySelector('#tierdlg [data-tr-buy="full"][data-tr-period="year"]').click())]).catch(() => {});
  ok(sessions[Object.keys(sessions).pop()].price === "price_full_y", "Choose Full, yearly: checkout opens for the yearly price");
  await p.click("#back"); await p.waitForTimeout(6000);
  const text = await dialog(p), s = await state(p);
  ok(text && /Checkout closed\. Nobody was charged\./.test(text), "leaving checkout: the plans say nobody was charged");
  ok(s.tier === "free" && s.locked.includes("overlays") && deliveries.length === before && !(meta[users["tok-leaver"].id].roles || []).length, "leaving checkout: still Free, no event, no role " + JSON.stringify(s));
  ok(!/checkout=/.test(p.url()), "leaving checkout: the checkout mark is taken out of the address");
  ok(errors.length === 0, "leaver: no page errors " + errors.join(" | "));
  await ctx.close();
}

// 5. deliveries Stripe did not sign change nothing
{
  const leaver = users["tok-leaver"].id;
  const forged = await deliver(subEvent("customer.subscription.created", "active", "price_full_m", leaver), "whsec_someone_else");
  const unsigned = await WEBHOOK(new Request(base + "api/stripe-webhook", { method: "POST", body: JSON.stringify(subEvent("customer.subscription.created", "active", "price_full_m", leaver)) }));
  ok(forged.status === 401 && unsigned.status === 401 && !(meta[leaver].roles || []).includes("full"), "a delivery signed with another secret, or not signed, is refused and gives no plan");
  ok((await CHECKOUT(new Request(base + "api/stripe-checkout", { method: "POST", body: '{"tier":"full"}' }))).status === 401, "checkout without a sign-in is refused");
  ok((await CHECKOUT(new Request(base + "api/stripe-checkout", { method: "POST", headers: { authorization: "Bearer tok-leaver" }, body: '{"tier":"team"}' }))).status === 400, "checkout for a plan that is not sold here is refused");
}

// 6. the same account then buys Full, and Stripe's event arrives after the site has loaded again as Free: Full switches on
{
  const { ctx, p, errors } = await open("tok-leaver");
  await p.evaluate(() => document.querySelector('#atk-tools [data-atk="overlays"]').click()); await p.waitForTimeout(500);
  await Promise.all([p.waitForURL(/pay\.stripe\.standin/, { timeout: 15000 }), p.evaluate(() => document.querySelector('#tierdlg [data-tr-buy="full"]:not([data-tr-period])').click())]).catch(() => {});
  await p.click("#paylate");
  await p.waitForFunction(() => document.documentElement.getAttribute("data-osap-tier") === "full", null, { timeout: 40000 }).catch(() => {});
  await p.waitForTimeout(6000);
  const s = await state(p);
  ok(s.tier === "full" && !s.locked.length, "slow webhook: Full switches on by itself, nothing locked " + JSON.stringify(s));
  ok((await get(p, "data/live/ucdp.js")) === 200 && (await get(p, "data/live/evsum.js")) === 200, "slow webhook: paid data opens at once");
  ok(errors.length === 0, "slow webhook: no page errors " + errors.join(" | "));
  await ctx.close();
}

// 6b. an account still paying the old Mid price (no longer sold since 2026-12-30) has everything in Full: nothing is locked, no plan is
//     pushed at it, a second Mid cannot be bought, and Stripe's events for that price keep it on, never drop it to Free
{
  const id = users["tok-leaver"].id, nSessions = Object.keys(sessions).length;
  const d = await deliver(subEvent("customer.subscription.updated", "active", "price_mid_m", id));
  ok(d.status === 200 && meta[id].roles.join() === "mid", "old Mid: Stripe's event keeps the subscription known " + JSON.stringify(meta[id].roles));
  const { ctx, p, errors } = await open("tok-leaver"), s = await state(p);
  ok(s.tier === "full" && !s.locked.length && (await get(p, "data/live/evsum.js")) === 200, "old Mid: everything in Full is open " + JSON.stringify(s));
  await p.evaluate(() => window.OSAP_TIER.open()); await p.waitForTimeout(500);
  ok(!(await buyButtons(p)).length, "old Mid: the plans offer nothing to buy " + JSON.stringify(await buyButtons(p)));
  const mid = await CHECKOUT(new Request(base + "api/stripe-checkout", { method: "POST", headers: { authorization: "Bearer tok-leaver" }, body: '{"tier":"mid"}' }));
  ok(mid.status === 410 && Object.keys(sessions).length === nSessions && !updates.length, "a request for Mid sent by hand: refused, no checkout, nothing changed at Stripe " + mid.status);
  ok(errors.length === 0, "old Mid: no page errors " + errors.join(" | "));
  await ctx.close();
}

// 6c. a team seat replaced that account's own plan (tools/stripe.mjs seatReplacesPlan, unit-tested in tests/stripe.test.mjs):
//     the page tells them once, plainly, what happened and what was refunded, and not again on the next start
{
  const id = users["tok-leaver"].id;
  meta[id] = { ...meta[id], osap_notice: { kind: "seat_replaced_plan", tier: "full", refunded: 300, currency: "usd", team: "team-" + "c".repeat(32), at: new Date().toISOString() } };
  const { ctx, p, errors } = await open("tok-leaver");
  const text = await dialog(p);
  ok(/You joined a team/.test(text || "") && /Your own Full plan has been canceled and will not bill again/.test(text || "") && /\$3\.00/.test(text || ""), "seat notice: shown once on start, names the old plan and the refund " + JSON.stringify((text || "").slice(0, 300)));
  await shot(p, "seat-notice");
  await p.reload(); await p.waitForTimeout(5000);
  ok(!/You joined a team/.test((await dialog(p)) || ""), "seat notice: not shown again on the next start");
  ok(errors.length === 0, "seat notice: no page errors " + errors.join(" | "));
  await ctx.close();
}

// 7. the buyer cancels (or is refunded): Stripe deletes the subscription and the account drops back to Free
{
  const d = await deliver(subEvent("customer.subscription.deleted", "canceled", "price_full_m", users["tok-buyer"].id));
  ok(d.status === 200 && !(meta[users["tok-buyer"].id].roles || []).includes("full"), "subscription deleted: the Full role is taken off " + JSON.stringify(meta[users["tok-buyer"].id].roles));
  const { ctx, p, errors } = await open("tok-buyer");
  const s = await state(p);
  ok(s.tier === "free" && s.locked.includes("comms") && (await get(p, "data/live/evsum.js")) === 402, "after cancelling: Free again, Full tools locked, Full data refused " + JSON.stringify(s));
  ok(errors.length === 0, "after cancelling: no page errors " + errors.join(" | "));
  await ctx.close();
}

// 8. the 14-day free trial of Full (docs/FREE_TRIAL.md): offered on Today and in the plans, started without checkout, Full at once,
//    owner-only data still not there, a paid plan can be bought during it, the reminder at day 11, and Free again after day 14
{
  const id = users["tok-trial"].id, note = (p) => p.evaluate(() => { const e = document.getElementById("td-trial"); return e && !e.hidden && e.offsetParent !== null ? e.textContent : null; });
  const today = (p) => p.evaluate(() => { document.getElementById("tierdlg") && (document.getElementById("tierdlg").hidden = true); if (window.OSAP_TODAY && !window.OSAP_TODAY.isOpen()) window.OSAP_TODAY.show(); }).then(() => p.waitForTimeout(800));
  const { ctx, p, errors } = await open("tok-trial");
  await today(p);
  ok(/Try Full free for 14 days/.test((await note(p)) || "") && /No card needed/.test((await note(p)) || ""), "trial: Today offers it to a Free account " + (await note(p)));
  await shot(p, "trial-today-offer");
  await p.click("#td-trial [data-acct]"); await p.waitForTimeout(500);
  const nSessions = Object.keys(sessions).length;
  ok(/Try Full free for 14 days/.test(await dialog(p)) && /One trial for each account/.test(await dialog(p)) && (await buyButtons(p)).length === 2, "trial: the plans open with the offer on top and the plans still on sale");
  await shot(p, "trial-offer");
  ok((await get(p, "data/live/evsum.js")) === 402 && !meta[id].osap_trial, "trial: looking at the offer starts nothing");
  await Promise.all([p.waitForEvent("load", { timeout: 20000 }).catch(() => null), p.click('#tierdlg [data-tr="trial"]')]);
  await p.waitForTimeout(6000);
  let s = await state(p);
  ok(s.tier === "full" && !s.locked.length && (await get(p, "data/live/evsum.js")) === 200 && Object.keys(sessions).length === nSessions, "trial: started, Full opens at once and Stripe was never asked " + JSON.stringify(s));
  ok((await get(p, "data/cnpresence/ae.json")) === 404, "trial: owner-only data is still not there");
  const again = await p.evaluate(() => fetch("api/osap-account", { method: "POST", headers: { authorization: "Bearer tok-trial", "content-type": "application/json" }, body: '{"trial":"start"}' }).then((r) => r.status));
  ok(again === 409, "trial: a second start is refused " + again);
  await today(p);
  ok(!(await note(p)) && /Full trial/.test(await p.evaluate(() => (document.querySelector(".tdacct") || {}).textContent || "")), "trial: Today says nothing more until day 11; the plan chip reads Full trial");
  await p.evaluate(() => window.OSAP_TIER.open()); await p.waitForTimeout(400);
  ok(/Full \(free trial, ends /.test(await dialog(p)) && /goes back to Free by itself/.test(await dialog(p)) && JSON.stringify(await buyButtons(p)) === JSON.stringify(["full:Yearly", "full:Monthly"]), "trial: the plans show the end date, and Full can be bought");
  await shot(p, "trial-on");
  // day 11
  const from = (d) => ({ at: new Date(Date.now() - d * 864e5).toISOString(), until: new Date(Date.now() + (14 - d) * 864e5).toISOString() });
  meta[id].osap_trial = from(10.5); await p.reload(); await p.waitForTimeout(5000); await today(p);
  const n11 = (await note(p)) || "";
  ok(/Your free trial of Full ends on/.test(n11) && /Nothing is charged/.test(n11) && n11.indexOf("a year") > 0 && n11.indexOf("a year") < n11.indexOf("a month"), "trial, day 11: Today says it ends soon, with the yearly price first: " + n11);
  await shot(p, "trial-today-day11");
  // checkout paused (docs/FREE_TRIAL.md): kept on with no end date shown; then the seven days' notice, also to someone who closed the day 11 note
  await p.click("#td-trial [data-tdtrx]"); await p.waitForTimeout(300);
  meta[id].osap_trial = { at: from(14).at, was: from(14).until, held: new Date().toISOString(), until: new Date(Date.now() + 6.5 * 864e5).toISOString() };
  await p.reload(); await p.waitForTimeout(5000); await today(p);
  ok((await state(p)).tier === "full" && !(await note(p)), "trial kept on: still Full, and Today gives no end date");
  await p.evaluate(() => window.OSAP_TIER.open()); await p.waitForTimeout(400);
  const kept = (await dialog(p)) || "";
  ok(/Your free trial of Full runs on for now/.test(kept) && /seven more days/.test(kept) && !/ends on|ends soon|free trial, ends/.test(kept), "trial kept on: the plans say so, with no date that will not hold");
  await shot(p, "trial-kept-on");
  meta[id].osap_trial = { at: from(14).at, was: from(14).until, released: new Date().toISOString(), until: new Date(Date.now() + 7 * 864e5).toISOString() };
  await p.reload(); await p.waitForTimeout(5000); await today(p);
  ok(/Your free trial of Full ends on/.test((await note(p)) || ""), "trial, checkout open again: Today shows the notice, though the day 11 one was closed " + (await note(p)));
  await shot(p, "trial-notice-today");
  await p.evaluate(() => window.OSAP_TIER.open()); await p.waitForTimeout(400);
  ok(/its last seven days/.test((await dialog(p)) || ""), "trial, checkout open again: the plans give the reason");
  await shot(p, "trial-notice-plans");
  meta[id].osap_trial = from(10.5); await p.evaluate(() => localStorage.removeItem("osap-trial-closed")); await p.reload(); await p.waitForTimeout(5000); await today(p);
  // buys Full with three days left: the page sees the payment, and no trial notice is left
  await p.click("#td-trial [data-acct]"); await p.waitForTimeout(500);
  await shot(p, "trial-day11-plans");
  await Promise.all([p.waitForURL(/pay\.stripe\.standin/, { timeout: 15000 }), p.click('#tierdlg [data-tr-buy="full"][data-tr-period="year"]')]).catch(() => {});
  await p.click("#paylate"); await p.waitForFunction(() => /Your Full plan is on/.test((document.getElementById("tierdlg") || {}).textContent || ""), null, { timeout: 30000 }).then(() => ok(true, "trial: Full bought during it is seen by the page"), () => ok(false, "trial: Full bought during it is seen by the page"));
  await p.waitForTimeout(7000); s = await state(p);
  await p.evaluate(() => window.OSAP_TIER.open()); await p.waitForTimeout(400);
  ok(s.tier === "full" && !/free trial/i.test(await dialog(p)), "trial: Full paid, and the plans no longer speak of a trial");
  await shot(p, "trial-paid-full");
  // over: the gate gives the plan paid for, and Free to someone who bought nothing
  meta[id].osap_trial = from(14.01); await p.reload(); await p.waitForTimeout(5000);
  ok((await state(p)).tier === "full" && (await dialog(p)) === null, "trial over, Full paid: Full, and nothing pops up");
  await deliver(subEvent("customer.subscription.deleted", "canceled", "price_full_y", id)); await p.reload(); await p.waitForTimeout(5000); await today(p);
  ok((await state(p)).tier === "free" && !(await note(p)), "trial over, nothing paid: Free, and it is not offered again");
  await p.evaluate(() => window.OSAP_TIER.open()); await p.waitForTimeout(400);
  ok(/Your free trial of Full ended on/.test(await dialog(p)) && !(await p.$('#tierdlg [data-tr="trial"]')), "trial over: the plans say when it ended, with no second start");
  await shot(p, "trial-over");
  ok(errors.length === 0, "trial: no page errors " + errors.join(" | "));
  await ctx.close();
}

// 9. STRIPE_CHECKOUT=off: nothing new can be bought, before Stripe is called; a plan already paid for keeps working
{
  env.STRIPE_CHECKOUT = "off";
  const calls = nSession + updates.length;
  const r = await CHECKOUT(new Request(base + "api/stripe-checkout", { method: "POST", headers: { authorization: "Bearer tok-paused" }, body: '{"tier":"full"}' }));
  const j = await r.json();
  ok(r.status === 503 && j.paused === true && /not open right now/.test(j.error) && !j.url && nSession + updates.length === calls, "paused: checkout and a move up are refused before Stripe is asked " + JSON.stringify(j));
  const live = await deliver(subEvent("customer.subscription.created", "active", "price_full_m", users["tok-buyer"].id));
  ok(live.status === 200 && (meta[users["tok-buyer"].id].roles || []).includes("full"), "paused: Stripe's events for people who pay still switch their plan");
  const { ctx, p, errors } = await open("tok-paused");
  await p.evaluate(() => window.OSAP_TIER.open()); await p.waitForTimeout(400);
  const t = await p.evaluate(() => document.getElementById("tierdlg").textContent);
  ok(/not open right now/.test(t) && !(await p.$('#tierdlg [data-tr-buy]')), "paused: Plan and sign-in says plans are not open right now, with no buy button " + JSON.stringify(t.slice(0, 300)));
  ok(errors.length === 0, "paused: no page errors " + errors.join(" | "));
  await ctx.close();
  delete env.STRIPE_CHECKOUT;
}

await browser.close(); server.close();
if (fails) { console.error(fails + " failed"); process.exit(1); }
console.log("all passed");
