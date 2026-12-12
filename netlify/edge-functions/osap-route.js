// Road routing relay for the sold version (tools/esri_route.mjs): the app asks /api/route/routed-car/route|table/v1/driving/...
// in OSRM form, this asks Esri's World routing services with the site's routing key (OSAP_ESRI_ROUTE_KEY) and answers in
// OSRM form. Only GET, only for pages of this site (Sec-Fetch-Site), bounded point counts, so the key cannot be borrowed by
// another site. Nothing is logged or kept: no coordinates, no key.
import { parseOsrm, routeForm, tableForm, osrmRoute, osrmTable, ROUTE_URL, OD_URL, NOT_SET_UP } from "../../tools/esri_route.mjs";

const WAIT = 25000;
const json = (o, status, cache) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": cache || "no-store" } });

export default async (req) => {
  if (req.method !== "GET") return json({ code: "InvalidQuery", message: "method" }, 405);
  const site = req.headers.get("sec-fetch-site");
  if (site && site !== "same-origin") return json({ code: "InvalidQuery", message: "not for other sites" }, 403);
  const u = new URL(req.url), q = parseOsrm(u.pathname, u.search);
  if (q.err) return json({ code: q.code || "InvalidUrl", message: q.err }, q.status);
  const key = Netlify.env.get("OSAP_ESRI_ROUTE_KEY") || "";
  if (!/^[A-Za-z0-9._-]{20,600}$/.test(key)) return json({ code: "NotSetUp", message: NOT_SET_UP }, 503);
  const form = q.op === "route" ? routeForm(q.pts, key) : tableForm(q.pts, key);
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), WAIT);
  let j;
  try {
    const up = await fetch(q.op === "route" ? ROUTE_URL : OD_URL, { method: "POST", body: form, headers: { accept: "application/json", "content-type": "application/x-www-form-urlencoded" }, signal: ctl.signal });
    j = await up.json().catch(() => null);
    if (!j) return json({ code: "NoRoute", message: "Esri answered HTTP " + up.status + " without a route" }, 502);
  } catch (e) { return json({ code: "NoRoute", message: "Esri's routing service did not answer" }, 502); }
  finally { clearTimeout(t); }
  const out = q.op === "route" ? osrmRoute(j) : osrmTable(j, q.pts.length);
  /* a found route is the same for everyone for a while (no traffic in it), so the edge may keep it ten minutes */
  return out.code === "Ok" ? json(out, 200, "public, max-age=600") : json(out, 502);
};

export const config = { path: "/api/route/*", onError: "bypass" };
