// OSAP receiver network (tools/ais_stations.mjs has the rules). One function, three kinds of caller, each checked here on the server:
//   POST /api/ais-ingest                 a volunteer station's AIS-catcher (HTTP output, protocol AISCATCHER, `userpwd id:key`):
//                                        size and rate limits, then the station's own blob "live/<id>" is updated.
//   GET  /api/ais-stations?me=1          the same station key: that station's own health only (never ships or other stations).
//   GET  /api/ais-stations?export=1      the ship sweep (GitHub Actions), with Authorization: Bearer <OSAP_AIS_SWEEP_TOKEN>: every live
//                                        station's newest reports, merged. No token set = nobody can export.
//   GET  /api/ais-stations               the OSAP owner (Netlify Identity, tools/owner.mjs): every station with its health.
//   POST /api/ais-stations {cmd, op, ...} the owner: add, rekey, revoke, restore (reason + decision record each).
// Anyone else gets "Not found." (404), the same as for nothing there. Records live in the Netlify Blobs store "osap-ais-stations",
// never in the public repository. Logs carry counts and statuses only: never keys, station positions or ship identities.
import { getStore } from "@netlify/blobs";
import { isOwner } from "../../tools/owner.mjs";
import { ownerStep } from "../../tools/stepup.mjs";
import { LIMITS, StationError, credentials, authStation, sameSecret, emptyLive, ingest, health, exportFeatures, command, listStations } from "../../tools/ais_stations.mjs";

const json = (o, status = 200, h = {}) => Response.json(o, { status, headers: { "cache-control": "no-store", ...h } });
const notFound = () => json({ error: "Not found." }, 404);
let storeFor = () => getStore({ name: "osap-ais-stations", consistency: "strong" });
const envGet = (k) => (typeof Netlify !== "undefined" ? Netlify.env.get(k) : process.env[k]);
let ownersCsv = () => envGet("OSAP_OWNERS");
let sweepToken = () => envGet("OSAP_AIS_SWEEP_TOKEN");
let clock = () => Date.now();
/** tests only: stand-ins for Netlify Blobs, the owners list, the sweep token and the clock */
export function useStore(f, owners, token, now) {
  storeFor = f;
  if (owners !== undefined) ownersCsv = () => owners;
  if (token !== undefined) sweepToken = () => token;
  if (now !== undefined) clock = now;
}
let whoFor = async (req) => {
  const auth = req.headers.get("authorization");
  if (!auth || !/^Bearer\s+\S+$/.test(auth)) return null;
  const r = await fetch(new URL("/.netlify/identity/user", req.url), { headers: { authorization: auth } }).catch(() => null);
  return r && r.ok ? await r.json().catch(() => null) : null;
};
/** tests only: who is signed in */
export function useWho(f) { whoFor = f; }

/** the request body as text, refused past `max` bytes; gzip (AIS-catcher's `gzip on`) is opened with the same cap */
async function readBody(req, max) {
  const len = Number(req.headers.get("content-length") || 0);
  if (len > max) throw new StationError(413, "Post too large. Post more often.");
  if (!req.body) return "";
  let stream = req.body;
  const enc = String(req.headers.get("content-encoding") || "").toLowerCase();
  if (enc === "gzip") stream = stream.pipeThrough(new DecompressionStream("gzip"));
  else if (enc && enc !== "identity") throw new StationError(415, "Only gzip or plain posts.");
  const reader = stream.getReader(), parts = [];
  let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    n += value.length;
    if (n > max) { reader.cancel().catch(() => {}); throw new StationError(413, "Post too large. Post more often."); }
    parts.push(value);
  }
  return Buffer.concat(parts.map((p) => Buffer.from(p))).toString("utf8");
}

async function stationPost(req, store) {
  const st = await authStation(store, credentials(req.headers.get("authorization")));
  if (!st) return notFound();
  const now = clock(), k = "live/" + st.id;
  const cur = await store.getWithMetadata(k, { type: "json" });
  const live = (cur && cur.data) || emptyLive(st.id);
  if (live.last && now - live.last < LIMITS.minGapS * 1000) {
    console.log("osap ais ingest", 429);
    return json({ error: "Too soon. Post at most every " + LIMITS.minGapS + " s (AIS-catcher interval 60 is right)." }, 429, { "retry-after": String(LIMITS.minGapS) });
  }
  const t = await readBody(req, LIMITS.body);
  let body; try { body = JSON.parse(t); } catch { throw new StationError(400, "Expected AIS-catcher's JSON (protocol AISCATCHER)."); }
  const c = ingest(live, body, now);
  // only this station writes its blob; the etag check keeps two overlapping posts from the same station from losing one
  const w = await store.setJSON(k, live, cur && cur.etag ? { onlyIfMatch: cur.etag } : { onlyIfNew: true });
  if (w && w.modified === false) { console.log("osap ais ingest", 409); return json({ error: "Another post from this station is being saved. Try again." }, 409); }
  console.log("osap ais ingest", 200, c.msgs, c.kept);
  return json({ ok: true, msgs: c.msgs, kept: c.kept, static: c.static, skipped: c.skipped, refused: c.refused, ships: c.ships });
}

export default async (req) => {
  const url = new URL(req.url), store = storeFor();
  let kind = "?";
  try {
    if (url.pathname.endsWith("/ais-ingest")) {
      kind = "ingest";
      if (req.method !== "POST") return json({ error: "method not allowed" }, 405);
      return await stationPost(req, store);
    }
    const q = url.searchParams;
    if (req.method === "GET" && q.get("export")) {
      kind = "export";
      const tok = String(req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
      if (!sameSecret(tok, String(sweepToken() || ""))) return notFound();
      const now = clock(), { blobs } = await store.list({ prefix: "station/" }), lives = [];
      for (const b of blobs) {
        const st = await store.get(b.key, { type: "json" });
        if (st && st.status === "active") lives.push([st, await store.get("live/" + st.id, { type: "json" })]);
      }
      const out = exportFeatures(lives, now);
      console.log("osap ais export", out.stations, out.features.length);
      return json(out);
    }
    if (req.method === "GET" && q.get("me")) {
      kind = "me";
      const st = await authStation(store, credentials(req.headers.get("authorization")));
      if (!st) return notFound();
      const h = health(await store.get("live/" + st.id, { type: "json" }), st, clock());
      return json({ id: st.id, label: st.label, area: st.area, health: h });
    }
    kind = "owner";
    const u = await ownerStep(req, await whoFor(req));
    if (!u || !u.id || !isOwner(u, ownersCsv())) return notFound();
    if (req.method === "GET") return json(await listStations(store, clock()));
    if (req.method !== "POST") return json({ error: "method not allowed" }, 405);
    const t = await readBody(req, 20000);
    let body; try { body = JSON.parse(t); } catch { return json({ error: "That is not a request the app makes." }, 400); }
    const out = await command(store, { uid: u.id }, body, clock());
    console.log("osap ais owner", String(body.cmd || "").slice(0, 10), out.repeat ? "repeat" : "ok");
    return json(out);
  } catch (e) {
    const status = e instanceof StationError ? e.status : 500;
    console.log("osap ais", kind, status);
    return json({ error: e instanceof StationError ? e.message : "Something went wrong. Try again." }, status);
  }
};
export const config = { path: ["/api/ais-ingest", "/api/ais-stations"] };
