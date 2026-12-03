// Open-Meteo relay for the sold version (tools/om.mjs): the app asks /api/om/<host>/v1/..., this asks Open-Meteo's customer
// server with the site's commercial key (OPEN_METEO_KEY), or a self-hosted Open-Meteo (OPEN_METEO_BASE), and hands the answer back. Only
// Open-Meteo's own API hosts, only GET, only for pages of this site (a browser says so in Sec-Fetch-Site), so the key cannot be
// borrowed by another site. Nothing is logged or kept.
import { omTarget } from "../../tools/om.mjs";

const WAIT = 20000;
const plain = (msg, status) => new Response(msg, { status, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });

export default async (req) => {
  if (req.method !== "GET") return plain("method", 405);
  const site = req.headers.get("sec-fetch-site");
  if (site && site !== "same-origin") return plain("not for other sites", 403);
  const key = Netlify.env.get("OPEN_METEO_KEY") || "", base = Netlify.env.get("OPEN_METEO_BASE") || "";
  if (!key && !base) return plain("weather is not set up yet", 503);
  const u = new URL(req.url), to = omTarget(u.pathname, u.search, key, base);
  if (!to) return plain("not relayed", 404);
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), WAIT);
  let up;
  try { up = await fetch(to, { headers: { accept: "application/json" }, signal: ctl.signal }); }
  catch (e) { return plain("Open-Meteo did not answer", 502); }
  finally { clearTimeout(t); }
  const out = { "cache-control": up.ok ? "public, max-age=600" : "no-store" };
  const ct = up.headers.get("content-type"); if (ct) out["content-type"] = ct;
  return new Response(up.body, { status: up.status, headers: out });
};

export const config = { path: "/api/om/*", onError: "bypass" };
