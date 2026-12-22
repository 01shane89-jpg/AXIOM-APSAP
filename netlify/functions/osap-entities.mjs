// An analyst's decisions about names found in reports (tools/entity_decisions.mjs): confirm a suggested name, mark it as not an
// entity, say two names are the same, take a decision back. Full plan only (tools/tiers.mjs FEATURES.entities), checked here on
// every request from the signed-in Netlify Identity account; nothing the page says about itself counts. Each account reads and
// writes only its own decisions: the account is the token's, never one named in the request.
//   GET            the account's standing decisions
//   GET ?log=1     its decision records, newest first
//   POST {cmd, op, target, into, reason}
// Logs carry the command and the status only: never a name, a reason or an account.
import { getStore } from "@netlify/blobs";
import { planOf, earlyAccess } from "../../tools/owner.mjs";
import { tierOfRoles, allows, FEATURES } from "../../tools/tiers.mjs";
import { read, readLog, run, EntityError } from "../../tools/entity_decisions.mjs";

const MAX_BODY = 4096, NEED = FEATURES.entities;
const env = (k) => (typeof Netlify !== "undefined" ? Netlify.env.get(k) : process.env[k]);
const json = (o, status = 200) => Response.json(o, { status, headers: { "cache-control": "no-store" } });
let storeFor = () => getStore({ name: "osap-entities", consistency: "strong" });
let whoFor = async (req) => {
  const auth = req.headers.get("authorization");
  if (!auth || !/^Bearer\s+\S+$/.test(auth)) return null;
  const r = await fetch(new URL("/.netlify/identity/user", req.url), { headers: { authorization: auth } }).catch(() => null);
  return r && r.ok ? await r.json().catch(() => null) : null;
};
/** tests only: a stand-in for Netlify Blobs, and who is signed in */
export function useStore(f) { storeFor = f; }
export function useWho(f) { whoFor = f; }

export default async (req) => {
  const u = await whoFor(req);
  if (!u || !u.id) return json({ error: "Sign in first.", need: NEED }, 401);
  if (!allows(planOf(u, env("OSAP_OWNERS"), tierOfRoles, earlyAccess(env)), NEED)) return json({ error: "This needs the Full plan.", need: NEED }, 402);
  let cmd = req.method;
  try {
    const store = storeFor();
    if (req.method === "GET") return new URL(req.url).searchParams.get("log") ? json({ log: await readLog(store, u.id) }) : json(await read(store, u.id));
    if (req.method !== "POST") return json({ error: "method not allowed" }, 405);
    const text = await req.text();
    if (text.length > MAX_BODY) return json({ error: "too large" }, 413);
    let body; try { body = JSON.parse(text); } catch { return json({ error: "That is not a request the app makes." }, 400); }
    const out = await run(store, u.id, body);
    cmd = body.cmd;
    console.log("osap entities", cmd, out.repeat ? "repeat" : "ok");
    return json(out);
  } catch (e) {
    const status = e instanceof EntityError ? e.status : 500;
    console.log("osap entities", req.method, status);
    return json({ error: e instanceof EntityError ? e.message : "That could not be saved. Try again." }, status);
  }
};
export const config = { path: "/api/osap-entities" };
