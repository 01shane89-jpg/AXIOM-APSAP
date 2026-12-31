// Incident registry (rules incidents-v1): one structured record per shipping incident a source lists, kept past the source's own
// list window, with every change the source made to it. The first incident family is maritime: the UKMTO, NGA ASAM, IMB and
// ReCAAP lists that tools/refresh_more.mjs already reads into data/live/maritime.js (window.ASAP_MAR.asam). Later checks (heat at
// sea, imagery near a position) read this registry rather than the raw lists, so every one of them names the same incident id.
//
// What a record is: the source's own account (time, position, ship type, class, text), as the source gives it. Not a verified
// event, not an analyst judgement. A party's claim about it stays in the claim ledger; a link between the two is only ever made by
// an analyst (tools/claim_link_lib.mjs) and never changes either record.
// Ship identity: a name is carried only when the source itself names the ship (an "MV NAME" or "MT NAME" in its text); UKMTO does
// not, so its records say no name. Nothing here is ever joined to AIS ship tracks (that is the locked ship-track lane).
// Licences: UKMTO is Open Government Licence v3.0 (credit line kept with every record); NGA ASAM is US government work; IMB and
// ReCAAP are non-commercial (nc) and are left out when OSAP runs in commercial mode (tools/nc_strip.mjs COMMERCIAL).
import crypto from "node:crypto";

export const SCHEMA = "osap-incidents/1", RULES = "incidents-v1", KEEP_DAYS = 400, MAX_VERSIONS = 12, MAX_TEXT = 2000;
export const SOURCES = {
  ukmto: { name: "UKMTO (UK Maritime Trade Operations)", lic: "Contains public sector information licensed under the Open Government Licence v3.0 (UKMTO)", nc: false },
  nga: { name: "NGA Anti-Shipping Activity Messages", lic: "US government work (NGA), public domain", nc: false },
  imb: { name: "IMB Piracy Reporting Centre", lic: "IMB PRC live piracy map, facts only, non-commercial use", nc: true },
  recaap: { name: "ReCAAP ISC", lic: "ReCAAP ISC published reports, non-commercial use", nc: true },
};
const sha = (s) => crypto.createHash("sha256").update(s).digest("hex");
const MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const clean = (s, n) => String(s == null ? "" : s).replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, n);
const pad = (n) => String(n).padStart(2, "0");

// "2026-11-16" + "1900 UTC" -> "2026-11-16T19:00" (no time: the day only)
export function listedAt(date, time) {
  const d = String(date || "").slice(0, 10); if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return "";
  const t = String(time || "").match(/(\d{2}):?(\d{2})/);
  return t && +t[1] < 24 && +t[2] < 60 ? d + "T" + t[1] + ":" + t[2] : d;
}
// The incident's own date and time when the text gives them ("Incident Date: 27 Nov 26 Incident Time: 2018UTC"), else "".
export function incidentAt(text) {
  const m = String(text || "").match(/Incident Date:?\s*(\d{1,2})\s+([A-Za-z]{3})[a-z]*\s+(\d{2,4})(?:\s+Incident Time:?\s*(\d{2}):?(\d{2})\s*(?:UTC|Z))?/i);
  if (!m || !MON[m[2].toLowerCase()]) return "";
  const y = m[3].length === 2 ? 2000 + +m[3] : +m[3], day = y + "-" + pad(MON[m[2].toLowerCase()]) + "-" + pad(+m[1]);
  if (!isFinite(Date.parse(day + "T00:00Z"))) return "";
  return m[4] && +m[4] < 24 && +m[5] < 60 ? day + "T" + m[4] + ":" + m[5] : day;
}
// A ship name only where the source names one: "MV NAME" / "M/V NAME" / "MT NAME" in capitals in its own text.
export function vesselName(text) {
  const m = String(text || "").match(/\b(?:MV|M\/V|MT|M\/T)\s+["'“]?([A-Z][A-Z0-9-]{1,}(?:\s[A-Z0-9][A-Z0-9-]*){0,3})["'”]?(?=[\s,.;:)]|$)/);
  return m && !/^(UTC|NM|UKMTO)$/.test(m[1]) ? m[1].slice(0, 60) : null;
}
const slug = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);

// Position check (SITREP gap 16 Dec 2026: UKMTO 245 says "11NM west of Khasab" but its list position is about 17 NM east of
// Khasab). The text's own "N NM <direction> of <place>" is turned into a point from the place's harbour position and compared with
// the position the source lists. The listed position stays the record's position (it is the source's own); a disagreement is
// flagged, never corrected. Places: harbour towns UKMTO and other warning services name in the Gulf, Gulf of Oman, Arabian Sea
// and Red Sea (approximate town positions, so only a gap bigger than 6 NM, or 40 % of the stated range, is flagged).
const REF_PLACES = {
  "khasab": [26.18, 56.25], "fujairah": [25.12, 56.33], "khor fakkan": [25.34, 56.36], "bandar abbas": [27.18, 56.27], "jask": [25.64, 57.77],
  "muscat": [23.61, 58.59], "sohar": [24.36, 56.73], "duqm": [19.67, 57.70], "ras al hadd": [22.53, 59.80], "salalah": [16.94, 54.0],
  "ras al khaimah": [25.79, 55.94], "dubai": [25.27, 55.30], "ras tanura": [26.64, 50.16], "hodeidah": [14.80, 42.95], "mokha": [13.32, 43.25],
  "aden": [12.79, 45.03], "mukalla": [14.53, 49.13], "nishtun": [15.82, 52.19], "djibouti": [11.59, 43.15], "assab": [13.01, 42.74],
  // northern Gulf (SITREP gap 17 Dec 2026: UKMTO 248, "96NM east of Ras Al Khafji", was listed at 28.25N 5.04E, in Algeria, and
  // went unflagged because the place was not on this list)
  "ras al khafji": [28.42, 48.50], "al khafji": [28.42, 48.50], "khafji": [28.42, 48.50], "al basrah": [30.50, 47.81], "basra": [30.50, 47.81],
  "umm qasr": [30.03, 47.95], "kuwait": [29.37, 47.98], "jubail": [27.01, 49.66], "ras laffan": [25.91, 51.58], "kharg": [29.25, 50.31],
  // SITREP gap 24 Dec 2026: UKMTO 259, "32NM southeast of Al Faw", was listed at 21.15N 48.93E, in the Saudi desert, and went unflagged;
  // Jizan (UKMTO 260) and the other ports named in the week's reports were missing too
  "al faw": [29.97, 48.47], "faw": [29.97, 48.47], "jizan": [16.89, 42.54], "jazan": [16.89, 42.54], "jeddah": [21.48, 39.17], "yanbu": [24.09, 38.05],
  "bushehr": [28.97, 50.83], "doha": [25.29, 51.55], "abu dhabi": [24.52, 54.38],
  // other spellings UKMTO uses for places already listed
  "al mukalla": [14.53, 49.13], "al mukha": [13.32, 43.25], "al hudaydah": [14.80, 42.95], "khawr fakkan": [25.34, 56.36], "al jubayl": [27.01, 49.66], "al khasab": [26.18, 56.25],
};
const BEARING = { north: 0, northnortheast: 22.5, northeast: 45, eastnortheast: 67.5, east: 90, eastsoutheast: 112.5, southeast: 135, southsoutheast: 157.5,
  south: 180, southsouthwest: 202.5, southwest: 225, westsouthwest: 247.5, west: 270, westnorthwest: 292.5, northwest: 315, northnorthwest: 337.5 };
const nmBetween = (a, b, c, d) => { const r = Math.PI / 180, x = (d - b) * r * Math.cos(((a + c) / 2) * r), y = (c - a) * r; return Math.sqrt(x * x + y * y) * 3440.065; };
export function posCheck(text, lat, lon) {
  const m = String(text || "").match(/(\d+(?:\.\d+)?)\s*NM\s+((?:north|south|east|west)(?:[\s-]?(?:north|south|east|west)){0,2})\s+(?:of|off(?:\s+the\s+coast\s+of)?)\s+([A-Z][A-Za-z' -]{2,30}?)(?=[,.;]|\s+(?:within|in|off|and|at)\b|$)/i);
  if (!m) return null;
  const place = m[3].trim().toLowerCase().replace(/^the\s+/, "").replace(/-/g, " "), at = REF_PLACES[place], brg = BEARING[m[2].toLowerCase().replace(/[\s-]/g, "")];
  if (!at || brg === undefined || !isFinite(+lat) || !isFinite(+lon)) return null;
  const nm = +m[1], r = Math.PI / 180, tlat = at[0] + (nm / 60) * Math.cos(brg * r), tlon = at[1] + (nm / 60) * Math.sin(brg * r) / Math.cos(at[0] * r);
  const off = nmBetween(+lat, +lon, tlat, tlon);
  return { says: m[0].replace(/\s+/g, " "), text_lat: +tlat.toFixed(3), text_lon: +tlon.toFixed(3), off_nm: Math.round(off), agrees: off <= Math.max(6, nm * 0.4) };
}

// One source list entry (an ASAP_MAR.asam item) -> an incident record without its history fields. null when it has no position.
export function fromAsam(a) {
  if (!a || typeof a !== "object") return null;
  const lat = +a.lat, lon = +a.lon;
  if (!isFinite(lat) || !isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  const src = SOURCES[a.src] ? a.src : "nga", S = SOURCES[src], text = clean(a.text, MAX_TEXT);
  const listed = listedAt(a.date, a.time), own = src === "ukmto" ? incidentAt(text) : "";
  if (!listed && !own) return null;
  // the id: source and reference, with the year (UKMTO numbers its warnings again each year); no reference: day and position
  const year = (own || listed).slice(0, 4), ref = clean(a.ref, 80);
  const id = "inc-" + src + "-" + (ref ? year + "-" + slug(ref.replace(/^(UKMTO|IMB|ReCAAP ISC)\s*/i, "")) : sha(listed + "|" + lat.toFixed(3) + "|" + lon.toFixed(3)).slice(0, 12));
  const name = vesselName(text);
  return {
    id, src, ref, source: S.name, lic: S.lic, nc: !!(S.nc || a.nc), link: /^https?:\/\//.test(a.link || "") ? String(a.link) : "",
    at: own || listed, at_basis: own ? "incident" : "listed", listed, late: /time[- ]late/i.test(text),
    lat: +lat.toFixed(4), lon: +lon.toFixed(4), pos_basis: "as the source gives it", where: clean(a.where, 120),
    class: clean(a.hostility, 60), vessel: { type: clean(a.victim, 40).toLowerCase() || null, name, name_basis: name ? "named in the source's text" : "the source names no ship" },
    ...((pc) => (pc && !pc.agrees ? { pos_check: pc } : {}))(posCheck(text, lat, lon)),
    text, ccs: Array.isArray(a.ccs) ? a.ccs.filter((c) => /^[a-z]{2,3}$/.test(c)).slice(0, 6) : [],
  };
}
// What the fingerprint covers: the source's account, not when OSAP saw it.
export function fingerprint(r) {
  return sha(JSON.stringify([r.src, r.ref, r.at, r.at_basis, r.listed, r.lat, r.lon, r.where, r.class, r.vessel.type, r.vessel.name, r.text]));
}

// prev: the registry's earlier object (or null). list: ASAP_MAR.asam now. now: ISO time. commercial: drop nc sources.
// Pure. Returns the new registry object. A record keeps first_seen; last_seen moves while the source lists it; when the source's
// account changes (a class changed, an update added) a version is added, newest first, and fp is the newest version's.
export function merge(prev, list, now, commercial = false) {
  const stamp = String(now).slice(0, 16), by = new Map();
  for (const r of (prev && Array.isArray(prev.incidents) ? prev.incidents : [])) if (r && r.id && !(commercial && r.nc)) by.set(r.id, { ...r, on_list: false });
  let n = 0, added = 0, changed = 0;
  const seen = new Set();
  for (const a of Array.isArray(list) ? list : []) {
    const r = fromAsam(a); if (!r || (commercial && r.nc) || seen.has(r.id)) continue;
    seen.add(r.id); n++;
    r.fp = fingerprint(r);
    const old = by.get(r.id);
    if (!old) { by.set(r.id, { ...r, first_seen: stamp, last_seen: stamp, on_list: true, versions: [{ fp: r.fp, seen: stamp, class: r.class }] }); added++; continue; }
    const versions = Array.isArray(old.versions) ? old.versions.slice() : [];
    if (old.fp !== r.fp) { versions.unshift({ fp: r.fp, seen: stamp, class: r.class }); changed++; }
    by.set(r.id, { ...r, first_seen: old.first_seen || stamp, last_seen: stamp, on_list: true, versions: versions.slice(0, MAX_VERSIONS) });
  }
  // a record the source dropped from its list while an identical account (same source, listed time, position and text) stands under
  // another number is marked superseded, never deleted (SITREP gap 17 Dec 2026: UKMTO 248 was first listed as "28082035")
  const onList = [...by.values()].filter((r) => r.on_list), key = (r) => [r.src, r.listed, r.lat, r.lon, r.text].join("|");
  const live = new Map(onList.map((r) => [key(r), r.id]));
  // UKMTO's draft numbers (eight digits) are replaced by a short one, sometimes with the text edited (31 Dec 2026: "28082036" off
  // "Fujairah, Oman" became 281 off "Fujairah, UAE"). A dropped draft needs the same listed time, position and class only, and just
  // one listed record there: two would leave which one it became unknown.
  const isDraft = (r) => /\b\d{8}$/.test(r.ref || ""), place = (r) => [r.src, r.listed, r.lat, r.lon, r.class].join("|"), at = new Map();
  for (const r of onList) if (!isDraft(r)) at.set(place(r), at.has(place(r)) ? null : r.id);
  for (const r of by.values()) {
    const twin = !r.on_list && (live.get(key(r)) || (isDraft(r) && at.get(place(r))));
    if (twin && twin !== r.id) r.superseded_by = twin; else delete r.superseded_by;
  }
  const cut = new Date(Date.parse(stamp + "Z") - KEEP_DAYS * 864e5).toISOString().slice(0, 16);
  const incidents = [...by.values()].filter((r) => String(r.last_seen || "") >= cut)
    .sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : a.id < b.id ? -1 : 1));
  return { schema: SCHEMA, rules: RULES, asof: stamp.replace("T", " ") + "Z", count: { listed_now: n, added, changed, kept: incidents.length },
    note: "Each record is the source's own account of an incident (time, position, ship type, class and text as the source gives them), kept after the source drops it from its list. Not verified by OSAP and not an analyst judgement. A ship is named only when the source names it.",
    sources: Object.entries(SOURCES).filter(([, s]) => !(commercial && s.nc)).map(([k, s]) => ({ src: k, name: s.name, lic: s.lic, nc: s.nc })),
    incidents };
}
