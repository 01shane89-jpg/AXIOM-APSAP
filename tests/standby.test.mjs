// The read-only standby (standby/worker.mjs, docs/STANDBY.md), the whole worker run in Node with stand-ins for Cloudflare, GitHub,
// Stripe and email. Every account must get the answer the live gate gives, or a stricter one: signed out, Free, paid, canceled, a
// seat, the owner, places under embargo, owner-only features; nothing writes; a fault closes it.
// Run from the repo root: node tests/standby.test.mjs
import { register } from "node:module";
import { LOCKED_ASSETS, LOCKED } from "../tools/locked.mjs";
import { seal } from "../tools/seal_lib.mjs";
import { standbyAccount } from "../tools/backup.mjs";
import { TERMS_VERSION } from "../tools/terms.mjs";
import * as L from "../standby/lib.mjs";
globalThis.__mails = [];
const root = new URL("..", import.meta.url).href, js = (t) => "data:text/javascript," + encodeURIComponent(t);
register(js(`const M = { "cloudflare:workers": ${JSON.stringify(js("export class DurableObject { constructor(ctx, env) { this.ctx = ctx; this.env = env; } }"))}, "@netlify/identity": ${JSON.stringify(root + "standby/identity-stub.mjs")},
  "nodemailer": ${JSON.stringify(js("export default { createTransport: () => ({ sendMail: async (m) => { globalThis.__mails.push(m); } }) };"))} };
  export async function resolve(s, c, n) { return M[s] ? { url: M[s], shortCircuit: true } : n(s, c); }`));
let fails = 0;
const ok = (c, m, x) => { console.log((c ? "PASS " : "FAIL ") + m + (c || x === undefined ? "" : " " + JSON.stringify(x))); if (!c) fails++; };
const S = globalThis.crypto.subtle, b64u = (b) => Buffer.from(b).toString("base64url");
const pair = async () => { const k = await S.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]); return { priv: b64u(await S.exportKey("pkcs8", k.privateKey)), pub: b64u(await S.exportKey("spki", k.publicKey)) }; };
const LIST = await pair(), TIER = await pair(), SECRET = "x".repeat(40), H = "https://osap.axiom-intelligence-systems.com";

// the accounts as Netlify Identity lists them, cut down by the backup job
const terms = { version: TERMS_VERSION, at: "2026-12-08T00:00:00Z" }, soon = new Date(Date.now() + 864e5).toISOString(), past = new Date(Date.now() - 864e5).toISOString();
const U = (n, m, more = {}) => ({ id: "00000000-0000-4000-8000-00000000000" + n, email: "p" + n + "@test.example", confirmedAt: past, appMetadata: { osap_terms: terms, ...m }, ...more });
const people = { free: U(1, {}), mid: U(2, { roles: ["mid"], osap_plan: { subscription: "sub_mid" } }), full: U(3, { roles: ["full"], osap_plan: { subscription: "sub_full" } }), canceled: U(4, { roles: ["full"], osap_plan: { subscription: "sub_gone" } }),
  seat: U(5, { osap_seat: { team: "t1", until: soon } }), oldseat: U(6, { osap_seat: { team: "t1", until: past } }), owner: U(7, { roles: ["owner", "support", "locked:rfi"] }), staff: U(8, { roles: ["support", "qa", "locked:rfi"], osap_notice: { x: 1 } }), unconfirmed: U(9, { roles: ["full"] }, { confirmedAt: null }) };
const accounts = Object.values(people).map((u) => standbyAccount(u, u === people.owner));
ok(!/owner|support|"qa"|locked:|sub_|notice/.test(JSON.stringify(accounts)), "the list holds no staff or owner role, named access, Stripe id or note");
const today = "accounts/" + new Date().toISOString().slice(0, 10) + ".sealed", sealedList = await seal(JSON.stringify({ schema: "osap-standby/1", at: past, accounts }), [LIST.pub]);
let listed = { [today]: sealedList };

// outside: GitHub holds the data (one paid file sealed for the tier key), Stripe answers searches
let stripeUp = true; const asked = [], sealedPaid = await seal("window.PAID=1;", [TIER.pub]);
const real = async (input, init) => { const u = String(input.url || input); asked.push([(init && init.method) || "GET", u]);
  if (u.startsWith("https://api.stripe.com/")) { if (!stripeUp) return new Response("{}", { status: 500 });
    const q = decodeURIComponent(u), has = q.includes(people.mid.id) ? "price_mid" : q.includes(people.full.id) ? "price_full" : null;
    return Response.json({ data: has ? [{ id: "sub_x", status: "active", items: { data: [{ id: "si", price: { id: has } }] } }] : [] }); }
  if (u.startsWith("https://data.test/")) return new Response(/\/source\/sof\//.test(u) ? sealedPaid : "window.D=1;", { headers: { "content-type": "text/javascript" } });
  if (u.startsWith("https://live.test/")) return new Response('{"live":1}');
  return new Response("no", { status: 404 }); };
globalThis.fetch = real;
const W = await import("../standby/worker.mjs"), worker = W.default;
const mem = () => { const m = new Map(); return { get: async (k) => m.get(k), put: async (k, v) => { m.set(k, v); }, delete: async (k) => m.delete(k) }; };
const objs = new Map(), COUNTER = { idFromName: (n) => n, get: (n) => { if (!objs.has(n)) objs.set(n, new W.Counter({ storage: mem() }, {})); return objs.get(n); } };
const env = { STANDBY_OPEN: "on", STANDBY_SECRET: SECRET, STANDBY_LIST_KEY: LIST.priv, OSAP_TIER_KEY: TIER.priv, OSAP_DATA_ORIGIN: "https://data.test", OSAP_LIVE_ORIGIN: "https://live.test", STRIPE_READ_KEY: "rk_live_x", STRIPE_PRICE_MID: "price_mid", STRIPE_PRICE_FULL: "price_full",
  OSAP_MAIL_USER: "owner@test.example", OSAP_MAIL_PASS: "x", OSAP_MAIL_FROM: "support@test.example", OSAP_OWNERS: "p7@test.example", OSAP_LOCKED_GRANTS: "p8@test.example: radar", COUNTER, LIST: { get: async (k) => (listed[k] ? { text: async () => listed[k] } : null) },
  ASSETS: { fetch: async (r) => new Response("ASSET " + new URL(r.url).pathname) } };
let later = []; const ctx = { waitUntil: (p) => later.push(p) };
const go = (path, { cookie, geo = { country: "US" }, ...o } = {}, e = env) => { const r = new Request(H + path, { ...o, headers: { ...(o.headers || {}) } }); if (cookie) r.headers.set("cookie", cookie); Object.defineProperty(r, "cf", { value: geo }); return worker.fetch(r, e, ctx); };
const as = async (u) => L.COOKIE + "=" + (await L.mint(SECRET, u.id));
const FREE = "/data/live/health.json", PAID = "/source/sof/x.js";

ok((await go("/", {}, { ...env, STANDBY_OPEN: "off" })).status === 503 && (await go(FREE, { cookie: await as(people.full) }, { ...env, STANDBY_OPEN: "off" })).status === 503, "switched off: 503 to everything");

// signed out
let r = await go("/"), t = await r.text();
ok(r.status === 401 && /backup server/.test(t) && !/ASSET/.test(t) && /default-src 'none'/.test(r.headers.get("content-security-policy")), "signed out: the sign-in screen, with a status the service worker never saves");
ok((await go(FREE)).status === 503 && (await go(PAID)).status === 503 && (await go("/api/osap-account")).status === 503, "signed out: no data and no account answer, in a way that keeps the device's own sign-in");
ok((await go(FREE, { cookie: "nf_jwt=" + (await L.mint(SECRET, people.full.id)) })).status === 503 && (await go(FREE, { headers: { authorization: "Bearer " + (await L.mint(SECRET, people.full.id)) } })).status === 503, "only the standby's own cookie signs in");
ok((await go("/", { cookie: "osap_standby_skip=1" })).status === 200 && (await go(PAID, { cookie: "osap_standby_skip=1" })).status === 503, "\"use what this device has saved\" opens the app's files, never data");
const good = await L.mint(SECRET, people.full.id), forged = good.slice(0, -2) + (good.endsWith("AA") ? "BB" : "AA");
ok((await go(FREE, { cookie: L.COOKIE + "=" + forged })).status === 503 && (await go(FREE, { cookie: L.COOKIE + "=" + (await L.mint(SECRET, people.full.id, Date.now() - 13 * 3600e3)) })).status === 503 && (await go(FREE, { cookie: L.COOKIE + "=" + (await L.mint("y".repeat(40), people.full.id)) })).status === 503, "a changed, run-out or foreign session is no session");

// each plan
const plan = async (u) => { const c = await as(u); return [(await go(FREE, { cookie: c })).status, (await go(PAID, { cookie: c })).status, (await (await go("/api/osap-account", { cookie: c })).json())]; };
const got = {}; for (const k in people) got[k] = await plan(people[k]);
ok(got.free[0] === 200 && got.free[1] === 402 && got.free[2].tier === "free" && got.free[2].signedIn, "Free: free data, 402 for paid", got.free.slice(0, 2));
ok(got.full[1] === 200 && got.mid[1] === 200 && got.mid[2].tier === "full", "Full opens a Full file, and so does a subscription still paid at the old Mid price", [got.full[1], got.mid[1]]);
ok((await (await go(PAID, { cookie: await as(people.full) })).text()) === "window.PAID=1;", "a sealed paid file is opened by the server");
ok(got.canceled[1] === 402 && got.canceled[2].tier === "free", "canceled at Stripe since the backup: back to Free");
ok(got.seat[1] === 200 && got.oldseat[1] === 402, "a team seat works until its paid date and not after");
ok(got.owner[2].owner === false && got.owner[2].staff === null && got.staff[2].staff === null && got.staff[2].qa === null && got.owner[2].tier === "full", "the owner is an ordinary Full account here, staff ordinary ones, though the settings name them");
ok(Object.values(got).every((g) => g[2].stripe === null), "no plan is offered for sale");

// the live layers, by the main site's own handler
const LIVE = ["/live/live-rad/rad.json", "/live/live-drones/drones.json", "/live/live-shake/shake.json"], SEALED = ["/live/live-air/dark.json", "/live/live-drones/orbits.json", "/live/live-rfi/rfi.json", "/live/live-rad/state.json"];
const liveAs = async (ps, c) => { const out = []; for (const p of ps) out.push((await go(p, { cookie: c })).status); return out; }, every = (a, n) => a.every((s) => s === n);
const open = await liveAs(LIVE, await as(people.free)), closed = await liveAs(LIVE), sealed = [...await liveAs(SEALED, await as(people.owner)), ...await liveAs(SEALED, await as(people.staff)), ...await liveAs(SEALED)];
ok(every(open, 200) && every(closed, 503), "live layers open when signed in, and say nothing of signing out when not", [open, closed]);
ok(every(sealed, 404) && !asked.some(([, u]) => SEALED.some((p) => u.endsWith(p.slice(5)))), "an owner-only or working live file is 404 for everyone, the owner included, and never fetched", sealed);

// owner-only
const paths = [...LOCKED_ASSETS.map((a) => "/" + a.replace(/^\//, "")), "/locked/live-air/dark.json", "/locked/live-rfi/rfi.json", "/data/live/gnss/index.json", "/data/cnpresence/hand/ph.json", "/assets//osap-rfi.js", "/%6cocked/live-air/dark.json"];
const seen = []; for (const p of paths) for (const u of [null, people.owner, people.staff]) { const s = (await go(p, u ? { cookie: await as(u) } : {})).status; if (s !== 404) seen.push([p, u && u.email, s]); }
ok(LOCKED.length > 10 && !seen.length, "owner-only features are 404 for everyone, the owner included (" + paths.length + " addresses)", seen);

// embargo, writes, everything else
const blocked = []; for (const geo of [{ country: "IR" }, { country: "CU" }, { country: "KP" }, { country: "SY" }, { country: "UA", regionCode: "43" }, { country: "UA", regionCode: "14" }]) for (const p of ["/", FREE, "/api/osap-account", "/standby/code"]) blocked.push((await go(p, { geo, cookie: await as(people.full) })).status);
ok(blocked.every((s) => s === 451) && (await go(FREE, { geo: { country: "UA", regionCode: "30" }, cookie: await as(people.full) })).status === 200, "places under embargo are refused as on the main site; Kyiv is not", blocked);
const c3 = await as(people.full), shut = []; for (const [p, m] of [["/api/stripe-checkout", "POST"], ["/api/stripe-webhook", "POST"], ["/api/osap-account", "POST"], ["/api/osap-ask", "POST"], ["/api/osap-teams", "GET"], ["/api/osap-qa", "POST"], ["/api/osap-delete-account", "POST"], ["/.netlify/identity/token", "POST"], ["/.netlify/identity/signup", "POST"], ["/.netlify/functions/osap-backup-run-background", "POST"], ["/px?u=https://x.test/1/2/3.png", "GET"], [FREE, "PUT"]]) shut.push((await go(p, { method: m, cookie: c3, body: m === "GET" ? undefined : "{}" })).status);
ok(shut.every((s) => s === 503), "checkout, webhook, Terms, AI, teams, QA, deletion, Identity and the relay are off, never a 400 or 401 that would sign a device out", shut);
ok((await go("/data/%2e%2e%2fx", { cookie: c3 })).status === 404, "no climbing out of the data folder");
ok(asked.every(([m]) => m === "GET"), "nothing outside was ever written to");

// the emailed code
const post = (p, b, h = {}) => go(p, { method: "POST", headers: { origin: H, "content-type": "application/json", "cf-connecting-ip": h.ip || "1.1.1.1", ...h }, body: JSON.stringify(b) });
const settle = async () => { await Promise.all(later); later = []; }, lastCode = () => /\b(\d{8})\b/.exec(__mails.at(-1).text)[1];
r = await post("/standby/code", { email: " P3@test.example" }); const known = await r.text(); await settle();
ok(r.status === 200 && __mails.length === 1 && __mails[0].to === "p3@test.example" && __mails[0].from === "AXIOM OSAP <support@test.example>", "a code goes to the account's address, from support@");
r = await post("/standby/code", { email: "nobody@test.example" }); await settle(); const r2 = await post("/standby/code", { email: "p9@test.example" }); await settle();
ok((await r.text()) === known && r2.status === 200 && __mails.length === 1, "no account, or an unconfirmed one: the same answer and no email");
r = await post("/standby/enter", { email: "p3@test.example", code: lastCode() }); const sc = r.headers.get("set-cookie") || "";
ok(r.status === 200 && /^__Host-osap_standby=.*; Path=\/; Secure; HttpOnly; SameSite=Lax/.test(sc) && (await go(PAID, { cookie: sc.split(";")[0] })).status === 200, "the code signs in");
ok((await post("/standby/enter", { email: "p3@test.example", code: lastCode() })).status === 401, "a code works once");
await post("/standby/code", { email: "p2@test.example" }, { ip: "2.2.2.2" }); await settle(); const right = lastCode();
for (let i = 0; i < 5; i++) await post("/standby/enter", { email: "p2@test.example", code: "00000000" }, { ip: "2.2.2.2" });
ok((await post("/standby/enter", { email: "p2@test.example", code: right }, { ip: "3.3.3.3" })).status === 401, "five wrong tries end a code, from any address");
const n0 = __mails.length; for (let i = 0; i < 5; i++) await post("/standby/code", { email: "p1@test.example" }, { ip: "4.4.4." + i }); await settle();
ok(__mails.length - n0 === 3, "three codes in 15 minutes at most", __mails.length - n0);
const many = []; for (let i = 0; i < 22; i++) many.push((await post("/standby/code", { email: "z" + i + "@test.example" }, { ip: "5.5.5.5" })).status);
ok(many.filter((s) => s === 429).length === 2, "one internet address: 20 asks an hour");
ok((await post("/standby/code", { email: "p1@test.example" }, { origin: "https://evil.test", ip: "6.6.6.6" })).status === 400, "another site cannot ask");
const s1 = mem(), code1 = await L.newCode(s1, SECRET, "a", 1e12); ok(!(await L.useCode(s1, SECRET, "a", code1, 1e12 + 601e3)), "a code runs out after 10 minutes");

// faults
stripeUp = false; const a4 = accounts.find((a) => a.id === people.canceled.id), stripe = { key: "rk_live_x", all: { mid: ["price_mid"], full: ["price_full"] } };
ok((await L.current(a4, stripe, real)).app_metadata.roles[0] === "full", "Stripe silent: the plan in the backup stands");
stripeUp = true; const gift = { ...a4, paid: false }; ok((await L.current(gift, stripe, real)).app_metadata.roles[0] === "full", "a plan given by hand, with no Stripe record, stays");
let threw = 0; for (const [b, k] of [[{}, LIST.priv], [listed, TIER.priv], [{ [today]: "junk" }, LIST.priv]]) await L.readList({ get: async (x) => (b[x] ? { text: async () => b[x] } : null) }, k).catch(() => threw++);
ok(threw === 3, "no list, the wrong key or a damaged list: nobody signs in");
ok((await go(FREE, { cookie: c3 }, { ...env, STANDBY_SECRET: "short" })).status === 503, "a missing or short secret closes it");

// the watch on the main site
const site = (st) => async (u) => new Response("", { status: st[new URL(u).pathname] }), UP = { "/": 200, "/api/osap-account": 200, "/data/live/health.json": 401 };
ok(!(await L.look(H, site(UP))).length && (await L.look(H, site({ ...UP, "/": 503 }))).length === 1 && /was served/.test((await L.look(H, site({ ...UP, "/data/live/health.json": 200 })))[0]) && (await L.look(H, async () => { throw 0; })).length === 3, "the watch sees an error page, no answer, and an open data lock");
const w = mem(), says = []; for (let i = 0; i < 4; i++) says.push(await L.watch(w, ["x"])); says.push(await L.watch(w, [])); for (let i = 0; i < 12; i++) says.push(await L.watch(w, ["x"])); for (let i = 0; i < 90; i++) says.push(await L.watch(w, []));
ok(says.filter(Boolean).map((s) => s.subject).join("|") === "OSAP is down|OSAP has been steady for an hour", "five bad minutes in a row send one email, an hour of good ones another", says.filter(Boolean));
console.log(fails ? fails + " failed" : "all passed"); process.exit(fails ? 1 : 0);
