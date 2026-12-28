// The owner's second step (docs/OWNER_PASSKEY.md): the owner's account opens the owner-only features, so a password alone must
// not be enough. After the password, a passkey (Face ID, Touch ID, Windows Hello, a security key) checked by
// netlify/functions/osap-passkey.mjs gives this browser a signed cookie. Every server file that asks "is this the owner?" passes
// the account through ownerStep() first. Without a good cookie the account comes back marked HELD: isOwner() (tools/owner.mjs)
// then says no, and planOf() still says Full, so the owner keeps an ordinary Full account and loses only what is the owner's.
// tests/stepup.test.mjs fails when a server file reads the owner without it.
//
//   OSAP_STEPUP           "on" turns it on. Not set, or "off": nothing changes. Any other value counts as on, so a typing slip
//                         locks the owner tools rather than leaving them open.
//   OSAP_OWNER_RECOVERY   a long random code only the owner holds. It allows adding a passkey (the first ones, and after losing
//                         every device), and the cookies are signed with a key made from it, so a new code ends every device's
//                         step at once. Not set, or under 24 characters: no cookie is ever good (closed, not open).
import { HELD, isOwner } from "./owner.mjs";

export const STEP_COOKIE = "__Host-osap_step", STEP_MS = 7 * 86400e3, PREVIEW_MS = 3600e3, CODE_MIN = 24;
const enc = new TextEncoder();
/** one environment variable, in an edge function, a function or a test */
export const envGet = (k) => (typeof Netlify !== "undefined" ? Netlify.env.get(k) : typeof process !== "undefined" ? process.env[k] : undefined);

export function stepOn(get = envGet) {
  const v = String(get("OSAP_STEPUP") || "").trim().toLowerCase();
  return v !== "" && v !== "off";
}
const codeOf = (get) => { const c = String(get("OSAP_OWNER_RECOVERY") || "").trim(); return c.length >= CODE_MIN ? c : null; };
export const stepReady = (get = envGet) => !!codeOf(get);

const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const hmac = async (raw, msg) => crypto.subtle.sign("HMAC", await crypto.subtle.importKey("raw", raw, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]), enc.encode(msg));
/** same length always (both are digests), and every character is looked at */
function same(a, b) {
  let d = a.length ^ b.length;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i % (b.length || 1));
  return d === 0;
}
async function sign(code, uid, host, until) {
  return b64u(await hmac(await hmac(enc.encode(code), "osap-step-key/v1"), JSON.stringify(["osap-step/v1", uid, host, until])));
}
/** Is this the recovery code? Compared as digests, so neither its length nor its start leaks through timing. */
export async function recoveryOk(typed, get = envGet) {
  const code = codeOf(get), t = String(typed == null ? "" : typed).trim();
  if (!code || t.length > 400) return false;
  const k = enc.encode("osap-recovery-compare/v1");
  return same(b64u(await hmac(k, t)), b64u(await hmac(k, code)));
}

/** The cookie's value for one account on one host. Bound to the host, so a deploy preview's is worthless on the live site. */
export async function mintStep({ uid, host, ms = STEP_MS }, get = envGet, now = Date.now()) {
  const code = codeOf(get);
  if (!code || !uid || !host) return null;
  const until = now + ms;
  return "v1." + until + "." + (await sign(code, uid, host, until));
}
export function stepValue(req) {
  const m = /(?:^|;\s*)__Host-osap_step=([^;]*)/.exec(req.headers.get("cookie") || "");
  return m ? m[1] : "";
}
/** What a server file that keeps a sign-in's answer for a minute adds to its key: the same sign-in is a different answer with and
    without the step, on another of the site's addresses, and before and after the switch. */
export const stepKey = (req, get = envGet) => "|" + (stepOn(get) ? "on" : "off") + "|" + new URL(req.url).host + "|" + stepValue(req);
export async function stepOk(req, uid, get = envGet, now = Date.now()) {
  const code = codeOf(get), m = /^v1\.(\d{13})\.([A-Za-z0-9_-]{43})$/.exec(stepValue(req));
  if (!code || !uid || !m) return false;
  const until = Number(m[1]);
  if (until <= now || until > now + STEP_MS) return false;
  return same(m[2], await sign(code, uid, new URL(req.url).host, until));
}
export const stepCookie = (value, ms = STEP_MS) => STEP_COOKIE + "=" + value + "; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=" + Math.floor(ms / 1000);

/** The signed-in account as the rest of the server should see it: unchanged, or HELD when it is the owner's without the step. */
export async function ownerStep(req, u, get = envGet) {
  if (!u || !stepOn(get) || !isOwner(u, get("OSAP_OWNERS"))) return u;
  return (await stepOk(req, u.id, get)) ? u : { ...u, [HELD]: true };
}
