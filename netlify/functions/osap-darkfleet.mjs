// Dark fleet register (tools/darkfleet.mjs): the OSAP owner's own list of aircraft and ships to watch. Owner only, checked here
// on every request from the signed-in Netlify Identity account (tools/owner.mjs isOwner, OSAP_OWNERS); every other account,
// signed in or not, gets "Not found." (404), the same as for nothing there. Nothing the page says about itself counts.
//   GET                      the register: every entry with its events
//   GET ?key=<kind:id>&log=1 an entry's decision records, newest first
//   POST {cmd, op, ...}      add, attach, judge, note, close, reopen (tools/darkfleet.mjs run)
// Records are in the Netlify Blobs store "osap-darkfleet". Logs carry the command and the status only: never ids, call signs,
// positions, notes or reasons.
import { getStore } from "@netlify/blobs";
import { isOwner } from "../../tools/owner.mjs";
import { grantsOf } from "../../tools/locked.mjs";
import { list, readLog, run, FleetError } from "../../tools/darkfleet.mjs";

const MAX_BODY = 60000;
const json = (o, status = 200) => Response.json(o, { status, headers: { "cache-control": "no-store" } });
let storeFor = () => getStore({ name: "osap-darkfleet", consistency: "strong" });
let ownersCsv = () => (typeof Netlify !== "undefined" ? Netlify.env.get("OSAP_OWNERS") : process.env.OSAP_OWNERS);
let grantsCsv = () => (typeof Netlify !== "undefined" ? Netlify.env.get("OSAP_LOCKED_GRANTS") : process.env.OSAP_LOCKED_GRANTS);
/** tests only: a stand-in for Netlify Blobs, for the owners list and for OSAP_LOCKED_GRANTS */
export function useStore(f, owners, grants) { storeFor = f; if (owners !== undefined) ownersCsv = () => owners; if (grants !== undefined) grantsCsv = () => grants; }
let whoFor = async (req) => {
  const auth = req.headers.get("authorization");
  if (!auth || !/^Bearer\s+\S+$/.test(auth)) return null;
  const r = await fetch(new URL("/.netlify/identity/user", req.url), { headers: { authorization: auth } }).catch(() => null);
  return r && r.ok ? await r.json().catch(() => null) : null;
};
/** tests only: who is signed in */
export function useWho(f) { whoFor = f; }

export default async (req) => {
  const u = await whoFor(req);
  if (!u || !u.id) return json({ error: "Not found." }, 404);
  /* the owner, or an account granted "darkfleet" by name (tools/locked.mjs, e.g. "all"): that account may READ the register, but
     its commands and decision records stay the owner's (owner 2026-12-22, the assistant account), so it gets 404 on a command */
  const owner = isOwner(u, ownersCsv());
  if (!owner && !(req.method === "GET" && grantsOf(u, grantsCsv()).has("darkfleet"))) return json({ error: "Not found." }, 404);
  if (!owner) console.log(JSON.stringify({ event: "locked.granted_open", feature: "darkfleet", account: u.id, path: "register (read)" }));
  const store = storeFor(), actor = { uid: u.id };
  let cmd = req.method;
  try {
    if (req.method === "GET") {
      const q = new URL(req.url).searchParams;
      if (q.get("log")) return json({ log: await readLog(store, String(q.get("key") || ""), Number(q.get("limit")) || 100) });
      return json(await list(store));
    }
    if (req.method !== "POST") return json({ error: "method not allowed" }, 405);
    const text = await req.text();
    if (text.length > MAX_BODY) return json({ error: "too large" }, 413);
    let body; try { body = JSON.parse(text); } catch { return json({ error: "That is not a request the app makes." }, 400); }
    cmd = String((body && body.cmd) || "").slice(0, 10);
    const out = await run(store, actor, body);
    console.log("osap darkfleet", cmd, out.repeat ? "repeat" : "ok");
    return json(out);
  } catch (e) {
    const status = e instanceof FleetError ? e.status : 500;
    console.log("osap darkfleet", cmd, status);
    return json({ error: e instanceof FleetError ? e.message : "Something went wrong. Try again." }, status);
  }
};
export const config = { path: "/api/osap-darkfleet" };
