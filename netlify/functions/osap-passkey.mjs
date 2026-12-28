// The owner's passkeys (tools/stepup.mjs has the rule, docs/OWNER_PASSKEY.md the setup and the way back in). POST { cmd } with
// the account's own sign-in token. Only the owner's account gets an answer; everyone else gets 404, as for every owner-only thing.
//   state                      { on, ready, passed, count, keys (only once passed) }
//   add-begin  { recovery? }   options for a new passkey: needs the step passed here, or the recovery code
//   add-finish { response, name }
//   begin / finish { response } the second step itself: a good answer sets the signed cookie for this browser
//   remove { id }              needs the step passed here; the last passkey stays while the step is on
//   end                        clears this browser's cookie (sign-out)
// A challenge is random, kept server-side for five minutes, tied to the account and the act, and deleted before it is checked,
// so an answer works once. Only public keys are stored; the private half never leaves the owner's device.
import { getStore } from "@netlify/blobs";
import { generateAuthenticationOptions, generateRegistrationOptions, verifyAuthenticationResponse, verifyRegistrationResponse } from "@simplewebauthn/server";
import { isOwner } from "../../tools/owner.mjs";
import { mintStep, recoveryOk, stepCookie, stepOk, stepOn, stepReady } from "../../tools/stepup.mjs";
import { LIVE } from "../../tools/preview_pass.mjs";

const MAX_BODY = 16384, MAX_KEYS = 10, CHAL_MS = 5 * 60e3;
let storeFor = () => getStore({ name: "osap-owner-passkeys", consistency: "strong" });
let getEnv = (k) => Netlify.env.get(k), clock = () => Date.now(), origin = LIVE;
let whoFor = async (req) => {
  const auth = req.headers.get("authorization");
  if (!auth || !/^Bearer\s+\S+$/.test(auth)) return null;
  const r = await fetch(new URL("/.netlify/identity/user", req.url), { headers: { authorization: auth } }).catch(() => null);
  return r && r.ok ? await r.json().catch(() => null) : null;
};
/** tests only: stand-ins for Netlify Blobs, the environment, who is signed in, the clock and the site's address */
export function useTest(o) {
  if (o.store) storeFor = () => o.store; if (o.env) getEnv = o.env; if (o.who) whoFor = o.who; if (o.now) clock = o.now; if (o.origin) origin = o.origin;
}
const json = (o, status = 200, cookie) => Response.json(o, { status, headers: { "cache-control": "no-store", ...(cookie ? { "set-cookie": cookie } : {}) } });
const b64 = (u) => Buffer.from(u).toString("base64url");
const keysOf = async (s, uid) => ((await s.get("keys/" + uid, { type: "json" })) || {}).keys || [];
const saveKeys = (s, uid, keys) => s.setJSON("keys/" + uid, { v: 1, keys });
const pub = (k) => ({ id: k.id, name: k.name, added: k.added, used: k.used || null });
const cleanName = (s) => String(s == null ? "" : s).replace(/[\u0000-\u001f\u007f<>]+/g, " ").trim().slice(0, 40) || "Passkey";

async function keepChallenge(s, uid, act, challenge) {
  const { blobs } = await s.list({ prefix: "chal/" });
  await Promise.all(blobs.slice(0, 50).map(async (b) => { const c = await s.get(b.key, { type: "json" }); if (!c || c.until < clock()) await s.delete(b.key); }));
  await s.setJSON("chal/" + challenge, { uid, act, until: clock() + CHAL_MS });
}
/** the challenge this answer was made for, used up; null when it is not one of ours for this account and act, or too old */
async function takeChallenge(s, uid, act, response) {
  let c = "";
  try { c = String(JSON.parse(Buffer.from(String(response.response.clientDataJSON), "base64url").toString("utf8")).challenge || ""); } catch (e) { return null; }
  if (!/^[A-Za-z0-9_-]{20,200}$/.test(c)) return null;
  const rec = await s.get("chal/" + c, { type: "json" });
  if (!rec) return null;
  await s.delete("chal/" + c);
  return rec.uid === uid && rec.act === act && rec.until > clock() ? c : null;
}

export default async (req) => {
  const u = await whoFor(req);
  if (!u || !u.id || !isOwner(u, getEnv("OSAP_OWNERS"))) return json({ error: "Not found." }, 404);
  if (req.method !== "POST") return json({ error: "method not allowed" }, 405);
  const raw = await req.text();
  if (raw.length > MAX_BODY) return json({ error: "too large" }, 413);
  let b; try { b = JSON.parse(raw || "{}"); } catch (e) { return json({ error: "Not readable." }, 400); }
  const uid = u.id, host = new URL(origin).host, on = stepOn(getEnv), log = (event, extra) => console.log(JSON.stringify({ event: "owner.passkey." + event, account: uid, ...extra }));
  if (b.cmd === "end") return json({ ok: true }, 200, stepCookie("", 0));
  if (!stepReady(getEnv)) return json({ error: "Passkeys are not set up on this site yet: the recovery code is missing in Netlify.", why: "setup" }, 503);
  // a passkey belongs to one address: the live site. A preview gets its hour from there (netlify/functions/osap-preview-pass.mjs)
  if (b.cmd !== "state" && new URL(req.url).host !== host) return json({ error: "Passkeys work on the live site only.", why: "address" }, 409);
  const s = storeFor(), passed = await stepOk(req, uid, getEnv, clock());
  const pass = async (extra) => json({ ok: true, ...extra }, 200, stepCookie(await mintStep({ uid, host }, getEnv, clock())));
  try {
    const keys = await keysOf(s, uid);
    if (b.cmd === "state") return json({ on, ready: true, passed, count: keys.length, keys: passed ? keys.map(pub) : undefined });

    if (b.cmd === "add-begin") {
      const byCode = !passed && (await recoveryOk(b.recovery, getEnv));
      if (!passed && !byCode) { log("add_refused"); return json({ error: b.recovery ? "That is not the recovery code." : "Type the recovery code to add a passkey on this device.", why: "recovery" }, 403); }
      if (keys.length >= MAX_KEYS) return json({ error: "Ten passkeys are saved already. Remove one first." }, 409);
      const o = await generateRegistrationOptions({ rpName: "AXIOM OSAP", rpID: new URL(origin).hostname, userName: "OSAP owner", userID: new TextEncoder().encode(uid), attestationType: "none",
        excludeCredentials: keys.map((k) => ({ id: k.id, transports: k.transports })), authenticatorSelection: { residentKey: "preferred", userVerification: "required" } });
      await keepChallenge(s, uid, "add", o.challenge);
      log("add_begun", { by: byCode ? "recovery" : "passkey" });
      return json({ options: o });
    }
    if (b.cmd === "add-finish") {
      const c = await takeChallenge(s, uid, "add", b.response || {});
      if (!c) return json({ error: "That took too long. Start again." }, 400);
      const v = await verifyRegistrationResponse({ response: b.response, expectedChallenge: c, expectedOrigin: origin, expectedRPID: new URL(origin).hostname, requireUserVerification: true }).catch(() => null);
      if (!v || !v.verified) { log("add_failed"); return json({ error: "The passkey could not be checked. Try again." }, 400); }
      const k = v.registrationInfo.credential, now = new Date(clock()).toISOString();
      if (keys.some((x) => x.id === k.id)) return json({ error: "That passkey is saved already." }, 409);
      const all = [...keys, { id: k.id, key: b64(k.publicKey), counter: k.counter, transports: k.transports || [], name: cleanName(b.name), added: now, used: now }];
      await saveKeys(s, uid, all);
      log("added", { count: all.length });
      return pass({ count: all.length, keys: all.map(pub) });
    }
    if (b.cmd === "begin") {
      if (!keys.length) return json({ error: "No passkey is saved yet. Add one with the recovery code.", why: "none" }, 409);
      const o = await generateAuthenticationOptions({ rpID: new URL(origin).hostname, userVerification: "required", allowCredentials: keys.map((k) => ({ id: k.id, transports: k.transports })) });
      await keepChallenge(s, uid, "step", o.challenge);
      return json({ options: o });
    }
    if (b.cmd === "finish") {
      const c = await takeChallenge(s, uid, "step", b.response || {});
      if (!c) return json({ error: "That took too long. Start again." }, 400);
      const k = keys.find((x) => x.id === b.response.id);
      const v = k && (await verifyAuthenticationResponse({ response: b.response, expectedChallenge: c, expectedOrigin: origin, expectedRPID: new URL(origin).hostname, requireUserVerification: true,
        credential: { id: k.id, publicKey: new Uint8Array(Buffer.from(k.key, "base64url")), counter: k.counter, transports: k.transports } }).catch(() => null));
      if (!v || !v.verified) { log("refused"); return json({ error: "That passkey was not accepted." }, 403); }
      k.counter = v.authenticationInfo.newCounter; k.used = new Date(clock()).toISOString();
      await saveKeys(s, uid, keys);
      log("passed");
      return pass({});
    }
    if (b.cmd === "remove") {
      if (!passed) return json({ error: "Use a passkey on this device first.", why: "step" }, 403);
      const left = keys.filter((k) => k.id !== b.id);
      if (left.length === keys.length) return json({ error: "That passkey is not on the list." }, 404);
      if (on && !left.length) return json({ error: "Add another passkey before removing the last one." }, 409);
      await saveKeys(s, uid, left);
      log("removed", { count: left.length });
      return json({ ok: true, count: left.length, keys: left.map(pub) });
    }
    return json({ error: "Unknown command." }, 400);
  } catch (e) {
    log("error", { why: String((e && e.message) || "").slice(0, 80) });
    return json({ error: "That did not go through. Try again in a minute." }, 502);
  }
};

export const config = { path: "/api/osap-passkey" };
