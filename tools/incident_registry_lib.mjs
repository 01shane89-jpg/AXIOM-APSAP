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
  const cut = new Date(Date.parse(stamp + "Z") - KEEP_DAYS * 864e5).toISOString().slice(0, 16);
  const incidents = [...by.values()].filter((r) => String(r.last_seen || "") >= cut)
    .sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : a.id < b.id ? -1 : 1));
  return { schema: SCHEMA, rules: RULES, asof: stamp.replace("T", " ") + "Z", count: { listed_now: n, added, changed, kept: incidents.length },
    note: "Each record is the source's own account of an incident (time, position, ship type, class and text as the source gives them), kept after the source drops it from its list. Not verified by OSAP and not an analyst judgement. A ship is named only when the source names it.",
    sources: Object.entries(SOURCES).filter(([, s]) => !(commercial && s.nc)).map(([k, s]) => ({ src: k, name: s.name, lic: s.lic, nc: s.nc })),
    incidents };
}
