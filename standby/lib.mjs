// The standby's sign-in and plan check (docs/STANDBY.md), with no Cloudflare code in it so tests run it in Node.
import { loadTierKey, openForTier } from "../tools/tier_open.mjs";
import { livePersonal, searchQuery, stripeCall } from "../tools/stripe.mjs";
const te = new TextEncoder(), S = globalThis.crypto.subtle;
const b64u = (b) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const same = (a, b) => { let d = a.length ^ b.length; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i % (b.length || 1)); return d === 0; };
export async function mac(secret, text) {
  if (String(secret || "").length < 32) throw new Error("the standby's sign-in secret is missing or short");
  return b64u(await S.sign("HMAC", await S.importKey("raw", te.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]), te.encode(text)));
}
export const COOKIE = "__Host-osap_standby", HOURS = 12;
export async function mint(secret, uid, now = Date.now()) { const b = uid + "." + (now + HOURS * 3600e3); return b + "." + (await mac(secret, "session:" + b)); }
/** the account id a session is for, or null */
export async function session(secret, v, now = Date.now()) {
  const m = /^([A-Za-z0-9-]{8,64})\.(\d{13})\.([\w-]{43})$/.exec(String(v || ""));
  return m && Number(m[2]) > now && same(m[3], await mac(secret, "session:" + m[1] + "." + m[2])) ? m[1] : null;
}
export const cookieOf = (req, name) => { const m = new RegExp("(?:^|;\\s*)" + name + "=([^;]+)").exec(req.headers.get("cookie") || ""); return m ? m[1] : ""; };

/** The newest account list, at most a week old: { at, byId, byEmail }. Throws when there is none: nobody can sign in then. */
export async function readList(bucket, privKey, now = Date.now()) {
  const key = await loadTierKey(privKey);
  for (let i = 0; i <= 7; i++) {
    const o = await bucket.get("accounts/" + new Date(now - i * 864e5).toISOString().slice(0, 10) + ".sealed");
    const plain = o && key ? await openForTier(await o.text(), key).catch(() => null) : null;
    if (!plain) continue;
    const j = JSON.parse(new TextDecoder().decode(plain));
    if (j.schema !== "osap-standby/1") continue;
    return { at: j.at, byId: new Map(j.accounts.map((a) => [a.id, a])), byEmail: new Map(j.accounts.filter((a) => a.email && a.confirmed_at).map((a) => [a.email, a])) };
  }
  throw new Error("no account list");
}
/** The account as the shared plan check reads it, its own Mid or Full checked with Stripe now. Stripe silent: the list's plan stands. */
export async function current(a, stripe, fetchFn = fetch) {
  let roles = a.app_metadata.roles;
  const q = stripe && stripe.key && searchQuery(a.id);
  if (q) try {
    const r = await stripeCall(stripe, "GET", "/subscriptions/search?limit=20&query=" + encodeURIComponent(q), null, fetchFn), live = livePersonal(r.data, stripe.all)[0];
    if (live) roles = [live.tier]; else if (a.paid) roles = []; // no Stripe record and never paid: a plan given by hand stays
  } catch (e) { /* the list's plan */ }
  return { id: a.id, email: a.email, confirmed_at: a.confirmed_at, app_metadata: { ...a.app_metadata, roles } };
}

/* The emailed code: one live code per address, 10 minutes, five tries, three codes in 15 minutes. s is one address's own strongly
   consistent storage (a Durable Object), so tries cannot be raced. Only a keyed hash of the code is kept. */
export async function newCode(s, secret, email, now = Date.now()) {
  const sent = ((await s.get("sent")) || []).filter((t) => now - t < 900e3);
  if (sent.length >= 3) return null;
  let n; do n = globalThis.crypto.getRandomValues(new Uint32Array(1))[0]; while (n >= 4200000000);
  const code = String(n % 1e8).padStart(8, "0");
  await s.put("sent", [...sent, now]); await s.put("code", { h: await mac(secret, "code:" + email + ":" + code), until: now + 600e3, left: 5 });
  return code;
}
export async function useCode(s, secret, email, typed, now = Date.now()) {
  const c = await s.get("code");
  if (!c || c.until < now || c.left < 1) return false;
  await s.put("code", { ...c, left: c.left - 1 });
  if (!same(c.h, await mac(secret, "code:" + email + ":" + String(typed || "").replace(/\s/g, "")))) return false;
  await s.delete("code"); return true;
}
/** One address on the internet may ask 20 times an hour, for codes and tries together. */
export async function mayAsk(s, now = Date.now()) {
  const a = ((await s.get("asks")) || []).filter((t) => now - t < 3600e3);
  if (a.length >= 20) return false;
  await s.put("asks", [...a, now]); return true;
}

/* The outside look at the main site, once a minute. Down: five bad minutes in a row. Steady again: an hour of good ones. */
export async function look(base, fetchFn = fetch) {
  const ask = (p) => fetchFn(base + p, { redirect: "manual", headers: { "cache-control": "no-cache" }, signal: AbortSignal.timeout(15e3) }).then((r) => r, () => ({ status: 0 }));
  const [page, acct, gate] = await Promise.all([ask("/?watch=1"), ask("/api/osap-account"), ask("/data/live/health.json?watch=1")]);
  const bad = []; if (page.status !== 200) bad.push("the page (" + (page.status || "no answer") + ")");
  if (acct.status !== 200) bad.push("the plan check (" + (acct.status || "no answer") + ")");
  if (gate.status !== 401) bad.push(gate.status === 200 ? "the data lock: a signed-out visitor was served" : "the data lock (" + (gate.status || "no answer") + ")");
  return bad;
}
export async function watch(s, bad, now = Date.now()) {
  const w = (await s.get("watch")) || { bad: 0, good: 0, down: false }, t = new Date(now).toISOString().slice(11, 16) + "Z";
  if (bad.length) { w.bad++; w.good = 0; } else { w.good++; w.bad = 0; }
  let say = null;
  if (!w.down && w.bad === 5) { w.down = true; w.since = now - 4 * 60e3; say = { subject: "OSAP is down", text: "Since about " + new Date(w.since).toISOString().slice(11, 16) + "Z these have not answered as they should: " + bad.join(", ") + ".\n\nPeople who have opened OSAP before still have their saved copies. Most outages end within two hours. If this one passes an hour with no fix in sight at https://www.netlifystatus.com, switch to the standby: docs/STANDBY.md, \"Switching\"." }; }
  else if (w.down && w.good === 60) { w.down = false; say = { subject: "OSAP has been steady for an hour", text: "The main site has answered every check for an hour, as of " + t + ". If you switched to the standby, it is safe to switch back: docs/STANDBY.md, \"Switching back\"." }; }
  await s.put("watch", w); return say;
}
