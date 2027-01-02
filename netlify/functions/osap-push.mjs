// Push to phone watches, kept on OSAP's server instead of the public repository (owner 2026-10-20, user protection: a push
// watch's name, area, words and ntfy channel used to be readable by anyone in data/push/watches.json and in a GitHub issue).
// Every paid account keeps its own (2026-10-23, personal real-time alerts): as many as its plan allows (tools/tiers.mjs PUSH).
// Stored in Netlify Blobs ("osap-push"): the owner's under "watches" (as before), each other account's under "u/<account id>".
// Two kinds of caller:
//   - a signed-in page (assets/osap-push.js), with the Identity token: GET lists that account's own watches and its limit,
//     POST adds or replaces one, DELETE ?id= stops one. An account only ever reads or changes its own list.
//   - the refresh job's push step (.github/workflows/refresh-flood.yml, tools/push_watches.mjs), with a GitHub Actions OIDC
//     token for audience "osap-push" from this repository's main branch (tools/gh_oidc.mjs): GET only, every account's
//     watches, each tagged with the account's plan as it is now (read from Identity) and cut to that plan's limit. A watch id
//     is made unique per account there; no email or account id leaves the server. No shared secret.
// Here only the shape is checked (sizes, the ids and channel the app makes); the push job checks each watch fully with
// tools/push_lib.mjs before using it. Nothing is logged but the action and a watch id.
import { getStore } from "@netlify/blobs";
import { admin } from "@netlify/identity";
import { earlyAccess, isOwner, planOf } from "../../tools/owner.mjs";
import { ownerStep } from "../../tools/stepup.mjs";
import { tierOfRoles, PUSH, PUSH_TOTAL } from "../../tools/tiers.mjs";
import { verifyActionsToken } from "../../tools/gh_oidc.mjs";
import { goneKey, sendPush, subOk, vapidFrom } from "../../tools/webpush.mjs";
import { alertsFor } from "../../tools/team_watches.mjs";
import { jobRepos } from "../../tools/repo_home.mjs";

const AUD = "osap-push", OWNER_KEY = "watches", MAX_BYTES = 20000;
let storeFor = () => getStore({ name: "osap-push", consistency: "strong" });
// team alert areas (tools/team_watches.mjs): each member's copy of the team areas they switched alerts on for
let teamStores = () => ({ teams: getStore({ name: "osap-teams", consistency: "strong" }), watches: getStore({ name: "osap-team-watches", consistency: "strong" }) });
/** tests only: stand-ins for the team stores */
export function _testTeams(f) { teamStores = f; }
let jwksFor = undefined;
let listUsers = (o) => admin.listUsers(o);
// a real test notification: OSAP's signing key, the noted dead sign-ups, and how the push service is asked
let webStoreFor = () => getStore({ name: "osap-webpush", consistency: "strong" }), pushFetch = undefined;
/** tests only: stand-ins for the notification store and the browser makers' push services */
export function _testWeb(store, fetchImpl) { webStoreFor = () => store; pushFetch = fetchImpl; }
const TEST_GAP_MS = 20000, TEST_PER_DAY = 10;
/** tests only: swap the store, GitHub's keys and Identity's account list */
export function _test(store, jwks, users) { storeFor = () => store; jwksFor = jwks; if (users) listUsers = users; }

const out = (o, status = 200) => Response.json(o, { status, headers: { "cache-control": "no-store" } });
function shapeOk(w) {
  return !!(w && typeof w === "object" && !Array.isArray(w) && /^w[a-z0-9-]{3,40}$/.test(String(w.id || "")) &&
    /^osap-[a-z0-9]{16,40}$/.test(String(w.topic || "")) && /^[a-z]{2,3}$/.test(String(w.cc || "")));
}
const keyOf = (uid) => "u/" + uid;
const uidOk = (uid) => /^[A-Za-z0-9-]{8,64}$/.test(String(uid || ""));
async function read(store, key) { const o = await store.get(key, { type: "json" }).catch(() => null); return o && Array.isArray(o.watches) ? o : { v: 1, watches: [] }; }
async function hash8(s) { const d = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s))); return [...d.slice(0, 4)].map((b) => b.toString(16).padStart(2, "0")).join(""); }
const limitOf = (plan) => PUSH[plan] || 0;

/* the refresh job's list: every account's watches, with its plan now; null when Identity cannot be read (the job then sends
   nothing this round and keeps what it has seen, rather than forgetting the watches it could not see) */
async function everyone(store) {
  const owners = Netlify.env.get("OSAP_OWNERS"), plans = new Map();
  try {
    for (let page = 1; page <= 100; page++) {
      const batch = await listUsers({ page, perPage: 100 });
      for (const u of batch) if (u && u.id) plans.set(String(u.id), planOf(u, owners, tierOfRoles, earlyAccess((k) => Netlify.env.get(k))));
      if (batch.length < 100) break;
    }
  } catch (e) { console.log("osap push: account list unreadable"); return null; }
  const all = (await read(store, OWNER_KEY)).watches.slice(0, PUSH.full).map((w) => ({ ...w, plan: "full" }));
  const { blobs } = await store.list({ prefix: "u/" });
  for (const b of blobs || []) {
    const uid = b.key.slice(2), plan = plans.get(uid);
    if (!uidOk(uid) || !plan || !limitOf(plan)) continue;   // a deleted account, or one whose plan has no push alerts now
    const h = await hash8(uid);
    for (const w of (await read(store, b.key)).watches.slice(0, limitOf(plan))) all.push({ ...w, id: "w" + h + "-" + String(w.id).slice(1, 32), plan });
  }
  all.sort((a, b) => String(a.added || "").localeCompare(String(b.added || "")));
  // team alert areas come after every personal watch and have their own cap (they never use a member's personal limit); a
  // team store that cannot be read only leaves team alerts out this round
  let team = [];
  try { const T = teamStores(); team = await alertsFor(T.teams, T.watches); } catch (e) { console.log("osap push: team alerts unreadable"); }
  return { v: 1, watches: all.slice(0, PUSH_TOTAL).concat(team.map(({ team: _t, ...w }) => w)) };
}

/* "Send a test alert": one fixed notice, sent the way a real alert is (OSAP's server, then the browser maker's push service), so a
   notice on the screen proves the whole path. Only to a device sign-up already kept in the caller's own list, never to one that is
   merely named in the call, and the caller cannot choose the words. At most one per TEST_GAP_MS and TEST_PER_DAY a day. */
async function test(store, me, owner, o, text) {
  let ask; try { ask = JSON.parse(text); } catch { return out({ error: "not a test request" }, 400); }
  const w = o.watches.find((x) => x.wp && ask && x.wp.endpoint === ask.endpoint);
  if (!w) return out({ error: "Send this watch to OSAP from this device first, then send the test." }, 409);
  const key = "t/" + (owner ? "owner" : me.id), now = Date.now(), was = await store.get(key, { type: "json" }).catch(() => null);
  const at = (was && Array.isArray(was.at) ? was.at : []).filter((t) => now - t < 864e5);
  if (at.length >= TEST_PER_DAY) return out({ error: `That is ${TEST_PER_DAY} tests in a day. Try again tomorrow.` }, 429);
  if (at.length && now - at[at.length - 1] < TEST_GAP_MS) return out({ error: "A test was sent a moment ago. Wait a few seconds." }, 429);
  await store.setJSON(key, { at: at.concat(now) });
  const web = webStoreFor();
  let r = { ok: false, status: 0, gone: false };
  try {
    r = await sendPush(w.wp, { title: "OSAP test alert", body: "Sent by OSAP's server through your device maker's notification service, the same way a real alert travels.", url: "./", tag: "test" },
      await vapidFrom(web), { ttl: 300, ...(pushFetch ? { fetchImpl: pushFetch } : {}) });
  } catch (e) {}
  if (r.gone && r.status) await web.setJSON(await goneKey(w.wp.endpoint), { at: new Date(now).toISOString().slice(0, 16) + "Z" }).catch(() => null);
  console.log("osap push test", r.ok ? "taken" : r.gone ? "gone" : "not taken " + r.status);
  return out({ ok: !!r.ok, gone: !!r.gone });
}

export default async (req) => {
  const auth = req.headers.get("authorization") || "";
  const tok = /^Bearer\s+(\S+)$/.exec(auth);
  if (!tok) return out({ error: "sign in" }, 401);
  const store = storeFor();

  /* the refresh job: a GitHub-signed token, never an Identity one */
  if (tok[1].split(".").length === 3 && /^ey/.test(tok[1]) && req.headers.get("x-osap-caller") === "actions") {
    if (req.method !== "GET") return out({ error: "read only" }, 405);
    try { await verifyActionsToken(tok[1], { aud: AUD, repo: jobRepos(Netlify.env.get("OSAP_ALSO_REPO")), ref: "refs/heads/main", fetchJwks: jwksFor }); }
    catch (e) { return out({ error: "not this repository's job" }, 403); }
    const o = await everyone(store);
    return o ? out(o) : out({ error: "accounts unreadable, try the next round" }, 503);
  }

  const r = await fetch(new URL("/.netlify/identity/user", req.url), { headers: { authorization: auth } }).catch(() => null);
  const me = await ownerStep(req, r && r.ok ? await r.json().catch(() => null) : null);
  if (!me) return out({ error: "sign in" }, 401);
  const owners = Netlify.env.get("OSAP_OWNERS"), owner = isOwner(me, owners), plan = planOf(me, owners, tierOfRoles, earlyAccess((k) => Netlify.env.get(k))), max = limitOf(plan);
  if (!owner && !uidOk(me.id)) return out({ error: "sign in" }, 401);
  const key = owner ? OWNER_KEY : keyOf(me.id);

  const o = await read(store, key);
  /* which of this account's own watches point at a device sign-up the push service has withdrawn (osap-webpush.mjs notes them) */
  const answer = async () => {
    const eps = [...new Set(o.watches.map((w) => w.wp && w.wp.endpoint).filter(Boolean))], dead = new Set();
    try { const ws = webStoreFor(); for (const e of eps) if (await ws.get(await goneKey(e), { type: "json" }).catch(() => null)) dead.add(e); } catch (e) {}
    return out({ ...o, watches: o.watches.map((w) => (w.wp && dead.has(w.wp.endpoint) ? { ...w, gone: true } : w)), plan, max });
  };
  if (req.method === "GET") return answer();
  if (req.method === "DELETE") {
    const id = new URL(req.url).searchParams.get("id") || "";
    const n = o.watches.length; o.watches = o.watches.filter((w) => w.id !== id);
    if (o.watches.length !== n) {
      if (o.watches.length || owner) await store.setJSON(key, o); else await store.delete(key);
      console.log("osap push stop", id.slice(0, 12));
    }
    return answer();
  }
  if (req.method === "POST") {
    if (!max) return out({ error: "Push alerts come with the Full plan.", plan, max }, 402);
    const text = await req.text();
    if (text.length > MAX_BYTES) return out({ error: "too large" }, 413);
    if (new URL(req.url).searchParams.get("test") === "1") return test(store, me, owner, o, text);
    let w; try { w = JSON.parse(text); } catch { return out({ error: "not a watch" }, 400); }
    if (!shapeOk(w)) return out({ error: "not a watch the app makes" }, 400);
    // OSAP's own notifications (2026-11-08): the device's push subscription, only at a browser maker's push service
    if (w.wp != null) { const s = subOk(w.wp); if (!s) return out({ error: "this device's notification subscription does not check" }, 400); w.wp = s; }
    if (w.ntfy !== false) delete w.ntfy;
    delete w.gone;   // the push service's word, never the page's
    delete w.plan;   // the plan is the server's to say, never the page's
    delete w.kind; delete w.ledger; delete w.title;   // a claim watch is a Team seat's, made only from the team's list
    const i = o.watches.findIndex((x) => x.id === w.id);
    if (i < 0 && o.watches.length >= max) return out({ error: `Your plan keeps up to ${max} push watch${max === 1 ? "" : "es"}; stop one first.`, plan, max }, 409);
    w.added = new Date().toISOString().slice(0, 16) + "Z";
    if (i >= 0) o.watches[i] = w; else o.watches.push(w);
    // sent again from the device itself: an earlier "gone" note about this sign-up no longer stands (a dead one is noted again)
    if (w.wp) { try { await webStoreFor().delete(await goneKey(w.wp.endpoint)); } catch (e) {} }
    await store.setJSON(key, o); console.log("osap push add", w.id.slice(0, 12));
    return answer();
  }
  return out({ error: "method" }, 405);
};

export const config = { path: "/api/osap-push" };
