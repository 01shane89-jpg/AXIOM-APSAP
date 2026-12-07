// North Korea underground facilities (UGF) source list, schema "osap-ugf/1" (Shane 2026-12-06: "Reference all of CSIS data and
// 42North data for the known UGFs in North Korea and put those on the map. But keep that one locked to me and my team").
// The plain list is never in this public repository: tools/build_ugf.mjs reads it from outside the checkout, checks it with
// validate() below, and writes assets/osap-ugf-data.js sealed for the owner key (tools/seal_owner.mjs). Only the edge
// function osap-locked.js opens it, for the owner and accounts granted the "geoint" group (tools/locked.mjs, feature "ugf").
//
// Every point is a SOURCE CLAIM: who published it, when, the link, and how the point was placed. OSAP does not locate or
// confirm these sites. Where two publications differ, both stay (diffs[]). Facts only (coordinates, counts, the source's own
// stated status); no source text, figures or imagery are stored (CSIS and 38 North are all rights reserved).

/** How a point was placed. entrance/ugf: the source printed a coordinate for the UGF itself; facility/base: for the facility
    or base the UGF belongs to; town: a named place the source printed; area: the source printed none and OSAP placed a ring
    on a public gazetteer point (Wikidata, CC0), which must say so in `how` and carry a radius. */
export const PREC = ["entrance", "ugf", "facility", "base", "town", "area"];
// North Korea's outline (Natural Earth 1:10m, public domain; the app's own data/basemap/outline-10m/north-korea.js): rings of
// [lon*s, lat*s] with the first pair absolute and the rest as steps. A point must fall inside it, so a South Korean or other
// spot can never be filed in this list by mistake (2026-12-06: a lead at 52S CH 375 132 turned out to be Pocheon, ROK).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const OUTLINE = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "data", "basemap", "outline-10m", "north-korea.js");
let RINGS = null;
function rings() {
  if (RINGS) return RINGS;
  const t = fs.readFileSync(OUTLINE, "utf8"), j = JSON.parse(t.slice(t.indexOf("\"]=") + 3).trim().replace(/;\s*$/, ""));
  RINGS = j.l.map((a) => { const r = []; let x = 0, y = 0; for (let i = 0; i < a.length; i += 2) { x += a[i]; y += a[i + 1]; r.push([x / j.s, y / j.s]); } return r; });
  return RINGS;
}
/** Is (la, lo) inside North Korea's land outline (even-odd over every ring)? */
export function inNorthKorea(la, lo) {
  let inside = false;
  for (const r of rings()) for (let i = 0, k = r.length - 1; i < r.length; k = i++) {
    const [xi, yi] = r[i], [xk, yk] = r[k];
    if ((yi > la) !== (yk > la) && lo < ((xk - xi) * (la - yi)) / (yk - yi) + xi) inside = !inside;
  }
  return inside;
}
const URL_OK = /^https:\/\/(beyondparallel\.csis\.org|www\.csis\.org|www\.38north\.org|www\.wikidata\.org)\//;
const ORG_OK = /^(CSIS|38 North|Wikidata)/;

export function validate(d) {
  const err = [];
  const e = (m) => { if (err.length < 60) err.push(m); };
  if (!d || d.schema !== "osap-ugf/1") return ["schema must be osap-ugf/1"];
  if (!d.sources || typeof d.sources !== "object") return ["sources missing"];
  for (const [id, s] of Object.entries(d.sources)) {
    if (!/^[a-z0-9-]+$/.test(id)) e(`source id ${id}`);
    if (!s || !ORG_OK.test(s.org || "")) e(`source ${id}: org must be CSIS, 38 North or Wikidata`);
    if (!URL_OK.test(s.url || "")) e(`source ${id}: link must be an https CSIS, 38 North or Wikidata page`);
    if (!/^\d{4}-\d{2}(-\d{2})?$/.test(s.date || "")) e(`source ${id}: date YYYY-MM or YYYY-MM-DD`);
    if (!s.title) e(`source ${id}: title`);
  }
  const has = (k) => Object.prototype.hasOwnProperty.call(d.sources, k);
  const ids = new Set();
  if (!Array.isArray(d.sites) || !d.sites.length) e("sites missing");
  for (const s of d.sites || []) {
    if (!/^[a-z0-9-]+$/.test(s.id || "") || ids.has(s.id)) e(`site id ${s.id}`); ids.add(s.id);
    if (!s.name) e(`${s.id}: name`);
    if (!Array.isArray(s.claims) || !s.claims.length) e(`${s.id}: at least one claim`);
    for (const c of s.claims || []) { if (!has(c.src)) e(`${s.id}: claim source ${c.src} unknown`); if (!c.text) e(`${s.id}: claim text`); }
    if (!Array.isArray(s.places) || !s.places.length) e(`${s.id}: at least one place`);
    for (const p of s.places || []) {
      if (!isFinite(p.la) || !isFinite(p.lo) || !inNorthKorea(p.la, p.lo)) e(`${s.id}: ${p.label} is outside North Korea (${p.la}, ${p.lo})`);
      if (!PREC.includes(p.prec)) e(`${s.id}: ${p.label} precision ${p.prec}`);
      if (!Array.isArray(p.src) || !p.src.length || !p.src.every(has)) e(`${s.id}: ${p.label} sources`);
      if (!p.how || p.how.length < 15) e(`${s.id}: ${p.label} must say how it was placed`);
      if (p.prec === "area" && !(p.r_m >= 500 && p.src.includes("wikidata") && /OSAP placed/.test(p.how))) e(`${s.id}: an area point needs a radius, the Wikidata source and "OSAP placed" in how`);
      // a point's sources must include a non-gazetteer source unless it is an area ring, so no point is OSAP's own find
      if (p.prec !== "area" && !p.src.some((x) => x !== "wikidata")) e(`${s.id}: ${p.label} has no publishing source`);
    }
    if (s.diffs && !Array.isArray(s.diffs)) e(`${s.id}: diffs must be a list`);
  }
  for (const u of d.unplaced || []) if (!u.name || !Array.isArray(u.src) || !u.src.every(has)) e(`unplaced ${u.name}`);
  // information only (feedback-osint-information-only): OSAP's own fields carry no estimative words
  const own = JSON.stringify([d.note, d.title, (d.sites || []).map((s) => [s.name, s.kind, (s.places || []).map((p) => p.label)])]);
  if (/\b(likely|probably|almost certainly|we assess|our assessment|confirmed by OSAP)\b/i.test(own)) e("OSAP's own labels must not use estimative words (claims belong to the sources)");
  return err;
}

/** The JS file the app loads (plain form, before sealing). */
export function toAsset(d) {
  return "/* sealed for the owner key: tools/build_ugf.mjs, opened only by netlify/edge-functions/osap-locked.js */\nwindow.OSAP_UGF_DATA = " + JSON.stringify(d) + ";\n";
}
