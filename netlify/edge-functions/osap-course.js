// The OSAP course's gate (tools/course.mjs): every lesson video and poster passes here, at /api/course/<lesson id>.mp4|.jpg.
// A video is streamed only to a signed-in account whose plan allows the lesson (lesson 1 is free, the rest need the plan of the
// feature they teach); a poster needs only a sign-in. A lesson not yet OK'd answers 404 for everyone but the owner.
// The plan comes from Netlify Identity, the same way as the data gate (netlify/edge-functions/osap-data.js): only what Identity
// returns for the token is trusted, never the token's own claims. Range requests pass through, so a video can seek.
// Under /api/, so the service worker never saves a lesson (sw.js) and the headers in netlify.toml say no-store.
import { tierOfRoles } from "../../tools/tiers.mjs";
import { earlyAccess, planOf, isOwner } from "../../tools/owner.mjs";
import { ownerStep, stepKey } from "../../tools/stepup.mjs";
import { courseAnswer, COURSE_ORIGIN } from "../../tools/course.mjs";

const seen = new Map();
async function whoIs(req, fresh) {
  const m = /(?:^|;\s*)nf_jwt=([^;]+)/.exec(req.headers.get("cookie") || "");
  if (!m) return { tier: "free", signedIn: false, owner: false };
  const kept = m[1] + stepKey(req);
  const hit = seen.get(kept);
  if (!fresh && hit && hit.until > Date.now()) return { ...hit.v, kept: true };
  const r = await fetch(new URL("/.netlify/identity/user", req.url), { headers: { authorization: "Bearer " + decodeURIComponent(m[1]) } }).catch(() => null);
  const u = await ownerStep(req, r && r.ok ? await r.json().catch(() => null) : null);
  const owners = Netlify.env.get("OSAP_OWNERS");
  const v = { tier: planOf(u, owners, tierOfRoles, earlyAccess((k) => Netlify.env.get(k))), signedIn: !!u, owner: isOwner(u, owners) };
  if (seen.size > 500) seen.clear();
  if (v.signedIn) seen.set(kept, { until: Date.now() + 60000, v });
  return v;
}

const TEXT = { 401: "sign in to watch the OSAP course", 402: "this lesson needs a higher plan", 404: "not found" };

export default async (req) => {
  if (req.method !== "GET" && req.method !== "HEAD") return new Response("method not allowed", { status: 405, headers: { allow: "GET, HEAD" } });
  const path = new URL(req.url).pathname;
  let who = await whoIs(req);
  let a = courseAnswer(path, who);
  // a kept plan that refuses is asked again: a customer just back from checkout has the same token and a new plan
  if (a.status === 402 && who.kept) { who = await whoIs(req, true); a = courseAnswer(path, who); }
  const base = { "cache-control": "private, no-store", "x-content-type-options": "nosniff" };
  if (a.status) {
    const h = { ...base, "content-type": "text/plain; charset=utf-8" };
    if (a.need) h["x-osap-tier-needed"] = a.need;
    return new Response(TEXT[a.status] || "refused", { status: a.status, headers: h });
  }
  const origin = (Netlify.env.get("OSAP_COURSE_ORIGIN") || COURSE_ORIGIN).replace(/\/+$/, "");
  const range = req.headers.get("range");
  const up = await fetch(origin + "/" + a.fetch, { method: req.method, headers: range ? { range } : {}, redirect: "follow" }).catch(() => null);
  if (!up || !(up.ok || up.status === 206)) return new Response("lesson unavailable", { status: 502, headers: { ...base, "content-type": "text/plain; charset=utf-8" } });
  const h = { ...base, "content-type": a.fetch.endsWith(".mp4") ? "video/mp4" : "image/jpeg", "accept-ranges": "bytes", "content-disposition": "inline" };
  for (const k of ["content-length", "content-range"]) { const v = up.headers.get(k); if (v) h[k] = v; }
  return new Response(req.method === "HEAD" ? null : up.body, { status: up.status, headers: h });
};

export const config = { path: "/api/course/*", onError: "fail" };
