// Possible explosions on seismometers (MASINT section, owner only; Shane 15 Dec 2026 "include all these in the MASINT section").
// The rules, fixed and versioned so every listing can be explained. Run by tools/refresh_seis.mjs; measured by tools/seis_score.mjs.
// What it is: seismic events from two open catalogues (USGS ComCat, public domain; EMSC SeismicPortal, CC BY 4.0) that either
// the network itself typed as a blast, or that look like a blast by three plain clues: it happened in working hours by local sun
// time, on a weekday, and very shallow. Mines and quarries blast in the day on weekdays near the surface; earthquakes keep no
// clock and are mostly deeper.
// What it is not: a detection of a strike, a test or an attack. Almost every listing will be a mine or quarry blast. A shallow
// daytime earthquake scores the same. A real explosion at night or on a Sunday scores low. The clues were measured on US
// networks that label their blasts (docs/SEIS_SCORECARD.md); outside them nobody has checked the labels.
// Rules "seis-v1":
//   - score = 2 if 09:00-17:30 local sun time (longitude / 15 h from UTC), + 1 if Monday-Friday by that clock,
//     + 1.5 if depth <= 3 km (+ 0.5 if <= 6 km); max 4.5;
//   - listed: every event a network typed as a blast (TYPED), and every other event that scores 4.5;
//   - the same event in both catalogues (origin within 20 s and 50 km) is kept once, USGS first.
export const RULES = "seis-v1", FLAG = 4.5, KEEP_DAYS = 7;
export const TYPED = new Set(["explosion", "quarry blast", "mining explosion", "chemical explosion", "nuclear explosion", "industrial explosion", "experimental explosion", "rock burst"]);
// EMSC types are not read: its catalogue marks known, suspected and felt earthquakes, and no blast code was seen in a month of
// events (14 Dec 2026), so every EMSC event is scored by the clues alone.
export const USGS_WEEK = "https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/all_week.geojson";
export const EMSC_URL = (startIso) => "https://www.seismicportal.eu/fdsnws/event/1/query?format=json&limit=20000&minmag=1.5&start=" + encodeURIComponent(startIso);
export const CREDIT = "Seismic events: USGS ComCat (public domain); EMSC SeismicPortal (CC BY 4.0, emsc-csem.org).";

export function km(a, b, c, d) {
  const r = Math.PI / 180, x = Math.sin((c - a) * r / 2), y = Math.sin((d - b) * r / 2);
  return 12742 * Math.asin(Math.sqrt(x * x + Math.cos(a * r) * Math.cos(c * r) * y * y));
}

/* the three clues for one event; t = epoch ms, lo = longitude, dep = km (null = unknown, scored as not shallow) */
export function score(t, lo, dep) {
  const local = new Date(t + (lo / 15) * 36e5), h = local.getUTCHours() + local.getUTCMinutes() / 60, wd = local.getUTCDay();
  const why = [];
  let s = 0;
  if (h >= 9 && h <= 17.5) { s += 2; why.push("working hours"); }
  if (wd >= 1 && wd <= 5) { s += 1; why.push("weekday"); }
  if (dep != null && isFinite(dep) && dep <= 3) { s += 1.5; why.push("very shallow"); }
  else if (dep != null && isFinite(dep) && dep <= 6) { s += 0.5; why.push("shallow"); }
  return { s, why, hour: Math.round(h * 10) / 10 };
}

export function fromUsgs(f) {
  const p = f && f.properties, g = f && f.geometry && f.geometry.coordinates;
  if (!p || !g || !isFinite(g[0]) || !isFinite(g[1]) || !isFinite(p.time)) return null;
  return { src: "usgs", id: "us:" + f.id, t: p.time, la: g[1], lo: g[0], dep: isFinite(g[2]) ? g[2] : null, mag: isFinite(p.mag) ? p.mag : null,
    type: String(p.type || "earthquake").toLowerCase(), place: String(p.place || "").slice(0, 120), url: /^https:\/\//.test(p.url || "") ? p.url : "" };
}
export function fromEmsc(f) {
  const p = f && f.properties;
  if (!p) return null;
  const t = Date.parse(p.time), la = +p.lat, lo = +p.lon;
  if (!isFinite(t) || !isFinite(la) || !isFinite(lo)) return null;
  const dep = p.depth == null ? null : Math.abs(+p.depth);
  const id = String(p.unid || f.id || "");
  return { src: "emsc", id: "em:" + id, t, la, lo, dep: isFinite(dep) ? dep : null, mag: isFinite(+p.mag) ? +p.mag : null,
    type: "earthquake", place: String(p.flynn_region || "").slice(0, 120),
    url: id ? "https://www.seismicportal.eu/eventdetails.html?unid=" + encodeURIComponent(id) : "" };
}

/* both catalogues to one list of listed events, newest first */
export function build(usgs, emsc, now = Date.now()) {
  const since = now - KEEP_DAYS * 864e5, all = [];
  for (const e of usgs) if (e && e.t >= since) all.push(e);
  for (const e of emsc) {
    if (!e || e.t < since) continue;
    const dup = all.find((u) => u.src === "usgs" && Math.abs(u.t - e.t) <= 20e3 && km(u.la, u.lo, e.la, e.lo) <= 50);
    if (dup) { if (dup.type === "earthquake" && e.type !== "earthquake") dup.type = e.type; continue; }
    all.push(e);
  }
  const items = [];
  for (const e of all) {
    const c = score(e.t, e.lo, e.dep), typed = TYPED.has(e.type);
    if (!typed && c.s < FLAG) continue;
    items.push({ id: e.id, src: e.src, t: new Date(e.t).toISOString().slice(0, 19) + "Z", la: Math.round(e.la * 1e4) / 1e4, lo: Math.round(e.lo * 1e4) / 1e4,
      dep: e.dep == null ? null : Math.round(e.dep * 10) / 10, mag: e.mag, type: e.type, typed, s: c.s, why: c.why, hr: c.hour, place: e.place, url: e.url });
  }
  items.sort((a, b) => (a.t < b.t ? 1 : -1));
  return { schema: "osap-seis/1", rules: RULES, built: new Date(now).toISOString().slice(0, 16) + "Z", checked: all.length,
    typed: items.filter((i) => i.typed).length, flagged: items.filter((i) => !i.typed).length, credit: CREDIT, items };
}
