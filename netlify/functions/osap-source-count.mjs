// The nightly check on OSAP's source counts (tools/event_check.mjs, docs/SOURCE_COUNT_CHECK.md).
//   GET   anyone                          { show: "count" | "outlets" }: what the page puts beside a story. Nothing else is public.
//   POST  Bearer QA_RUN_TOKEN             one night's answers. One record a UTC day; a second one is refused, never replaced.
// The nights are read back only by /api/ceo-metrics (server token), for the private scorecard. OSAP_SOURCE_COUNT=count or outlets on
// the site overrides what the page shows, whatever the nights say. Function logs carry the day and the result code only.
import { getStore } from "@netlify/blobs";
import { tokenOk, TOKEN_MIN } from "../../tools/ceo_metrics.mjs";
import { CheckError, makeNight, showNow } from "../../tools/event_check.mjs";

let nightStore = () => getStore({ name: "osap-source-count", consistency: "strong" });
/** tests only: a stand-in for Netlify Blobs */
export function useStore(f) { nightStore = f; }
const json = (o, status = 200, cache = "no-store") => Response.json(o, { status, headers: { "cache-control": cache } });

/** Every saved night, oldest first. */
export async function readNights(store) {
  const { blobs } = await store.list({ prefix: "n/" });
  const nights = await Promise.all(blobs.map((b) => b.key).sort().slice(-400).map((k) => store.get(k, { type: "json" })));
  return nights.filter(Boolean);
}
const forced = () => { const v = String(Netlify.env.get("OSAP_SOURCE_COUNT") || "").trim(); return v === "count" || v === "outlets" ? v : null; };

export default async (req) => {
  if (req.method === "GET") {
    // a store that cannot be read is an error, so the page keeps what it last knew and never falls back to the count by itself
    try { return json({ show: forced() || showNow(await readNights(nightStore())).show }, 200, "public, max-age=300"); }
    catch (e) { console.log("osap source-count read failed"); return json({ error: "not readable now" }, 503); }
  }
  if (req.method !== "POST") return json({ error: "method not allowed" }, 405);
  const token = Netlify.env.get("QA_RUN_TOKEN");
  if (String(token || "").trim().length < TOKEN_MIN) return json({ error: "not set up" }, 503);
  if (!tokenOk(req.headers.get("authorization"), token)) return json({ error: "not allowed" }, 401);
  const raw = await req.text();
  if (raw.length > 40000) return json({ error: "too large" }, 413);
  try {
    let b; try { b = JSON.parse(raw); } catch { throw new CheckError(400, "bad json"); }
    const night = makeNight(b, Date.now()), store = nightStore();
    const w = await store.setJSON("n/" + night.day, night, { onlyIfNew: true });
    if (w && w.modified === false) throw new CheckError(409, "This day's check is already saved.");
    console.log("osap source-count saved", night.day);
    return json({ ok: true, day: night.day, show: forced() || showNow(await readNights(store)).show });
  } catch (e) {
    const status = (e && e.status) || 500;
    console.log("osap source-count error", status);
    return json({ error: status === 500 ? "Something went wrong." : e.message }, status);
  }
};

export const config = { path: "/api/osap-source-count" };
