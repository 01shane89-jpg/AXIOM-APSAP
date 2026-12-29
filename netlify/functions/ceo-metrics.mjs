// The CEO analytics for the company site's owner-only /team page (tools/ceo_metrics.mjs): latest snapshot + daily history.
// Server to server only: the caller must send "Authorization: Bearer <CEO_METRICS_TOKEN>". Unset or short token = 503 for
// everyone (fails closed); wrong token = 401. No browser ever holds the token, and OSAP's own pages never call this.
import { getStore } from "@netlify/blobs";
import { tokenOk, TOKEN_MIN } from "../../tools/ceo_metrics.mjs";
import { sourceCountCard } from "../../tools/event_check.mjs";
import { readNights } from "./osap-source-count.mjs";

export async function answer(req, { token, store, nightStore = null }) {
  const h = { "cache-control": "no-store", "content-type": "application/json" };
  if (req.method !== "GET") return new Response('{"error":"GET only"}', { status: 405, headers: h });
  if (String(token || "").trim().length < TOKEN_MIN) return new Response('{"error":"not set up"}', { status: 503, headers: h });
  if (!tokenOk(req.headers.get("authorization"), token)) return new Response('{"error":"not allowed"}', { status: 401, headers: h });
  const [latest, history, saved, nights] = await Promise.all([store.get("latest", { type: "json" }), store.get("history", { type: "json" }),
    store.get("scorecards", { type: "json" }), nightStore ? readNights(nightStore).catch(() => null) : []]);
  // the nightly source-count check (tools/event_check.mjs), worked out from its saved nights; a store that cannot be read says so
  const count = nights ? sourceCountCard(nights, Date.now()) : { connected: false, why: "the saved nights could not be read" };
  const scorecards = count ? { ...(saved || {}), source_count: count } : saved;
  // scorecards: the measured feature scorecards (netlify/functions/ceo-scorecards.mjs), internal only
  return new Response(JSON.stringify({ latest: latest || null, history: history || [], scorecards: scorecards || null }), { headers: h });
}

export default (req) => answer(req, { token: Netlify.env.get("CEO_METRICS_TOKEN"), store: getStore({ name: "ceo-metrics", consistency: "strong" }),
  nightStore: getStore({ name: "osap-source-count", consistency: "strong" }) });

export const config = { path: "/api/ceo-metrics" };
