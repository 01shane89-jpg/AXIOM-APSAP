// Open-Meteo in the sold version (Shane 2026-12-03: buy Open-Meteo's commercial plan). The free API is for non-commercial use
// only, so once OSAP is sold (assets/osap-sold.js OSAP_SOLD) the app asks OSAP's own relay (netlify/edge-functions/osap-om.js,
// /api/om/<host>/<path>) and the relay asks Open-Meteo's customer servers with the site's key (OPEN_METEO_KEY), which never
// reaches the browser. Self-hosting Open-Meteo (its open-source server on NOAA/DWD/ECMWF open data) works the same way: set
// OPEN_METEO_BASE to that server's address instead of a key. The free version keeps calling the free API directly.
export const OM_HOSTS = ["api", "marine-api", "air-quality-api", "geocoding-api", "archive-api", "ensemble-api", "flood-api", "climate-api"];

/** The path the app asks for a free Open-Meteo address, or null when it is not one: https://api.open-meteo.com/v1/x?q -> /api/om/api/v1/x?q */
export function omLocal(url) {
  const m = /^https:\/\/([a-z-]+)\.open-meteo\.com(\/v1\/[A-Za-z0-9_\-/]*)(\?[^#]*)?$/.exec(String(url));
  if (!m || !OM_HOSTS.includes(m[1])) return null;
  return "/api/om/" + m[1] + m[2] + (m[3] || "");
}

/**
 * The address the relay asks for /api/om/<host>/<path>?<query>, or null when the path is not one or nothing is set up.
 * base (a self-hosted Open-Meteo, https://…) wins over key (Open-Meteo's customer servers, with the key added).
 */
export function omTarget(pathname, search, key, base) {
  const m = /^\/api\/om\/([a-z-]+)(\/v1\/[A-Za-z0-9_\-/]*)$/.exec(String(pathname));
  if (!m || !OM_HOSTS.includes(m[1])) return null;
  const q = new URLSearchParams(search || "");
  q.delete("apikey");
  if (base && /^https:\/\/[^\s?#]+$/.test(base)) return base.replace(/\/+$/, "") + m[2] + (String(q) ? "?" + q : "");
  if (!key) return null;
  q.set("apikey", key);
  return "https://customer-" + m[1] + ".open-meteo.com" + m[2] + "?" + q.toString();
}
