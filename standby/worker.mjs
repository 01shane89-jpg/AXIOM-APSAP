// OSAP's read-only standby on Cloudflare (docs/STANDBY.md). NOT DEPLOYED; answers 503 to everything until STANDBY_OPEN is "on".
// The locks are not copied here: the same gate (netlify/edge-functions/osap-data.js), plan rules, embargo block and account answer
// run unchanged. Only where they ask Netlify Identity who someone is does this file answer instead (who()).
// Off for everyone, the owner included: owner-only features (no owner key, OSAP_OWNERS or OSAP_LOCKED_GRANTS here, 404), and
// everything that writes, sells, answers with AI, relays or alerts (503).
import { DurableObject } from "cloudflare:workers";
import nodemailer from "nodemailer";
import { embargoed, embargoResponse } from "../tools/embargo.mjs";
import { lockedAsset, lockedData } from "../tools/locked.mjs";
import { tierOfPath } from "../tools/tiers.mjs";
import { liveFile } from "../tools/live_files.mjs";
import { PAGES } from "../tools/repo_home.mjs";
import { mailEnv, smtpOptions } from "../tools/mail.mjs";
import { COOKIE, HOURS, cookieOf, current, look, mac, mayAsk, mint, newCode, readList, session, useCode, watch } from "./lib.mjs";
import { PAGE } from "./page.mjs";

// all the shared code may read here. Early access is said to be over whatever is set: unset would mean Full for every account.
const ALLOWED = ["OSAP_TIER_KEY", "OSAP_DATA_ORIGIN", "OSAP_LIVE_ORIGIN"], FIXED = { OSAP_EARLY_ACCESS: "off" };
let ENV = {}, list = null, plans = new Map(), gate = null, live = null, account = null;
globalThis.Netlify = { env: { get: (k) => (k in FIXED ? FIXED[k] : ALLOWED.includes(k) ? ENV[k] : undefined) } };
const realFetch = globalThis.fetch.bind(globalThis);
globalThis.fetch = async (input, init) => {
  const u = new URL(typeof input === "string" || input instanceof URL ? input : input.url);
  if (u.pathname !== "/.netlify/identity/user") return realFetch(input, init);
  const a = await who(/^Bearer (.+)$/.exec(new Headers(init && init.headers).get("authorization") || "")?.[1]);
  return a ? Response.json(a) : new Response("{}", { status: 401 });
};
async function accounts() {
  if (!list || Date.now() - list.read > 600e3) list = { read: Date.now(), ...(await readList(ENV.LIST, ENV.STANDBY_LIST_KEY)) };
  return list;
}
async function who(token) {
  const uid = await session(ENV.STANDBY_SECRET, token), a = uid && (await accounts()).byId.get(uid);
  if (!a) return null;
  const had = plans.get(uid); if (had && Date.now() - had.at < 300e3) return had.v;
  const ids = (k) => String(ENV[k] || "").split(",").map((x) => x.trim()).filter(Boolean), key = ENV.STRIPE_READ_KEY;
  const v = await current(a, /^rk_/.test(key || "") ? { key, managed: true, all: { mid: ids("STRIPE_PRICE_MID"), full: ids("STRIPE_PRICE_FULL") } } : null, realFetch);
  if (plans.size > 500) plans.clear(); plans.set(uid, { at: Date.now(), v }); return v;
}
const SAFE = { "x-frame-options": "SAMEORIGIN", "referrer-policy": "strict-origin-when-cross-origin", "x-content-type-options": "nosniff", "x-osap-standby": "1" };
const wear = (r, more = {}) => { const h = new Headers(r.headers); for (const [k, v] of Object.entries({ ...SAFE, ...more })) h.set(k, v); return new Response(r.body, { status: r.status, headers: h }); };
const json = (st, o, h = {}) => Response.json(o, { status: st, headers: { "cache-control": "no-store", ...h } });
const OFF = "OSAP is on its backup server, which is read-only. This works again when the main server is back.";
const gone = () => new Response("not found", { status: 404, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });
const down = () => new Response("/* osap: not available on the backup server */\n", { status: 503, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });
async function send(to, subject, text) {
  const m = mailEnv((k) => ENV[k]); if (!m.ok) throw new Error("mail is not set up");
  await nodemailer.createTransport(smtpOptions(m)).sendMail({ from: "AXIOM OSAP <" + m.from + ">", to, subject, text });
}
/** One address's own small storage: its code, or its count of asks, or the watch on the main site. */
export class Counter extends DurableObject {
  code(secret, email) { return newCode(this.ctx.storage, secret, email); }
  use(secret, email, typed) { return useCode(this.ctx.storage, secret, email, typed); }
  ask() { return mayAsk(this.ctx.storage); }
  watch(bad) { return watch(this.ctx.storage, bad); }
}
const counter = async (name) => ENV.COUNTER.get(ENV.COUNTER.idFromName(await mac(ENV.STANDBY_SECRET, name)));

async function signIn(req, path, ctx) {
  const url = new URL(req.url);
  if (req.method !== "POST" || req.headers.get("origin") !== url.origin || !/^application\/json/.test(req.headers.get("content-type") || "")) return json(400, { error: "Open OSAP and sign in there." });
  if (!(await (await counter("ip:" + (req.headers.get("cf-connecting-ip") || ""))).ask())) return json(429, { error: "Too many tries. Wait an hour, then try again." });
  const b = await req.json().catch(() => ({})), email = String((b && b.email) || "").trim().toLowerCase().slice(0, 254);
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return json(400, { error: "Type the email of your OSAP account." });
  const mine = await counter("email:" + email), a = (await accounts()).byEmail.get(email);
  if (path === "/standby/code") {
    // the same answer, as fast, whether or not the account exists
    ctx.waitUntil((async () => { const code = await mine.code(ENV.STANDBY_SECRET, email); if (code && a) await send(email, "Your OSAP sign-in code: " + code, "Your code is " + code + ". It works once, for 10 minutes.\n\nIf you did not ask for it, ignore this email. We never ask you to tell anyone this code."); })().catch((e) => console.error("standby: code email failed", (e && e.code) || "")));
    return json(200, { ok: true });
  }
  if (!(await mine.use(ENV.STANDBY_SECRET, email, b.code)) || !a) return json(401, { error: "That code is wrong or has run out. Ask for a new one." });
  return json(200, { ok: true }, { "set-cookie": COOKIE + "=" + (await mint(ENV.STANDBY_SECRET, a.id)) + "; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=" + HOURS * 3600 });
}

async function answer(req, ctx) {
  const url = new URL(req.url); let path; try { path = decodeURIComponent(url.pathname); } catch (e) { return gone(); }
  const rel = path.replace(/^\/+/, "");
  if (rel.split("/").includes("..") || path.includes("\\")) return gone();
  // owner-only, whoever asks: before anything else, and never the 401 or 402 that would say it is there
  if (/^\/locked(\/|$)/i.test(path) || lockedAsset(rel) || lockedAsset(rel.replace(/\/+/g, "/")) || lockedData(rel)) return gone();
  const geo = { country: { code: req.cf && req.cf.country }, subdivision: { code: req.cf && req.cf.regionCode } }, banned = embargoed(geo);
  const page = path === "/" || path === "/index.html", data = !!tierOfPath(rel);
  if (banned && (page || data || /^\/(api|standby|\.netlify)\//.test(path))) return embargoResponse(banned, page ? "page" : data ? "data" : "json");
  if (path === "/standby/code" || path === "/standby/enter") return signIn(req, path, ctx);
  const token = cookieOf(req, COOKIE), user = token ? await who(token) : null;
  // the shared code sees this sign-in only: whatever Netlify token the browser still holds is taken off
  const h = new Headers(req.headers); h.delete("authorization"); h.delete("cookie");
  if (user) { h.set("cookie", "nf_jwt=" + token); h.set("authorization", "Bearer " + token); }
  const as = new Request(req.url, { method: "GET", headers: h });
  if (path === "/api/osap-account" && req.method === "GET") {
    if (!user) return json(503, { error: OFF }); // not "signed out": the app then keeps the sign-in and saved copies it has
    account ||= (await import("../netlify/functions/osap-account.mjs")).default;
    return account(as, { geo });
  }
  if (/^\/(api|\.netlify|standby)(\/|$)/.test(path)) return json(503, { error: OFF, msg: OFF });
  if (path === "/px" || (req.method !== "GET" && req.method !== "HEAD")) return down(); // Protected mode's relay: fails, never goes direct
  // the live layers (aircraft, drones, radiation...): the main site's own handler, which lists the public files and answers 404 to the rest
  if (path.startsWith("/live/")) {
    if (!user && liveFile(path)) return down();
    live ||= (await import("../netlify/edge-functions/osap-live.js")).default;
    return live(as, { geo });
  }
  if (data) {
    if (!user) return down();
    gate ||= (await import("../netlify/edge-functions/osap-data.js")).default;
    const r = await gate(as, { geo }); if (r) return r;
    const up = await realFetch(String(ENV.OSAP_DATA_ORIGIN || PAGES).replace(/\/+$/, "") + url.pathname + url.search).catch(() => null);
    return up ? new Response(up.body, { status: up.status, headers: { "content-type": up.headers.get("content-type") || "application/octet-stream", "cache-control": "private, no-cache" } }) : down();
  }
  if (page && !user && cookieOf(req, "osap_standby_skip") !== "1") {
    const n = globalThis.crypto.randomUUID();
    return new Response(PAGE(n), { status: 401, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "content-security-policy": "default-src 'none'; connect-src 'self'; style-src 'nonce-" + n + "'; script-src 'nonce-" + n + "'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'" } });
  }
  return ENV.ASSETS.fetch(new Request(req.url, { method: req.method, headers: req.headers }));
}

export default {
  async fetch(req, env, ctx) {
    ENV = env;
    if (env.STANDBY_OPEN !== "on") return wear(down());
    try { return wear(await answer(req, ctx)); }
    catch (e) { console.error("standby: " + ((e && e.message) || "error")); return wear(down()); } // any fault: closed, never open
  },
  async scheduled(ev, env) {
    ENV = env; if (!env.WATCH_URL || !env.WATCH_TO) return;
    const say = await (await counter("watch")).watch(await look(env.WATCH_URL, realFetch));
    if (say) await send(env.WATCH_TO, say.subject, say.text);
  },
};
