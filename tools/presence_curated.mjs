// Hand-checked military and dual-use sites abroad (tools/presence-sites.json) for the Chinese, Russian and Iranian presence data
// sets. Read by tools/refresh_cnpresence.mjs and tools/refresh_ruirpresence.mjs on every run, so a reviewed record survives the
// monthly refresh. Open data sources miss most of these sites (Wikidata had no record of Ream or the Djibouti base) or keep a
// status that has since changed (Tartus and Hmeimim after the August 2026 Syria-Russia deal), so each record here cites the
// public reporting behind it and the date it was checked. Every record is its sources' claim, not an OSAP finding.
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { isSealed } from "./seal_lib.mjs";

const FILE = join(dirname(fileURLToPath(import.meta.url)), "presence-sites.json");
const fp = (...p) => createHash("sha256").update(p.join("|")).digest("hex");
const STATES = new Set(["current", "past", "cancelled", "proposed", "unclear"]);
export const CURATED_SOURCE = {
  name: "Military and dual-use sites abroad, hand-checked (each record cites its public sources)", org: "OSAP research from official statements and named outlets",
  lic: "OSAP summary; each record links its sources",
};

/** Reads and checks the file. Throws on a record that breaks the rules, so a bad edit fails the job instead of shipping. */
export function readCurated(file = FILE) {
  const txt = readFileSync(file, "utf8");
  /* sealed for the owner key (locked feature "presence", owner 22 Dec 2026): the refresh jobs open it with OSAP_OWNER_KEY first */
  if (isSealed(txt.slice(0, 32))) throw new Error("presence-sites.json is sealed for the owner key: open it first with OSAP_OWNER_KEY set (node tools/seal_owner.mjs --open tools/presence-sites.json)");
  const j = JSON.parse(txt);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(j.reviewed || "")) throw new Error("presence-sites.json: reviewed date (YYYY-MM-DD) required");
  const ids = new Set();
  for (const s of j.sites || []) {
    const where = "presence-sites.json " + (s.id || s.name);
    if (!/^(cn|ru|ir)$/.test(s.actor)) throw new Error(where + ": actor must be cn, ru or ir");
    if (!/^[a-z]{2,3}$/.test(s.cc || "")) throw new Error(where + ": cc");
    if (!s.id || ids.has(s.actor + s.id)) throw new Error(where + ": missing or repeated id"); ids.add(s.actor + s.id);
    if (!isFinite(s.lat) || !isFinite(s.lon) || Math.abs(s.lat) > 90 || Math.abs(s.lon) > 180) throw new Error(where + ": position");
    if (!STATES.has(s.state)) throw new Error(where + ": state must be one of " + [...STATES].join(", "));
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s.asof || "")) throw new Error(where + ": asof date");
    if (!Array.isArray(s.sources) || !s.sources.length || s.sources.some((e) => !/^https:\/\//.test(e.url || "") || !e.srcname)) throw new Error(where + ": needs at least one https source with a name");
    if (!s.why || !s.name || !s.kind || !s.prec) throw new Error(where + ": name, kind, prec and why are required");
  }
  for (const o of j.overrides || []) {
    if (!/^(cn|ru|ir)$/.test(o.actor) || !/^Q\d+$/.test(o.wd || "")) throw new Error("presence-sites.json override: actor and wd (Wikidata id) required");
    if (o.state && !STATES.has(o.state)) throw new Error("presence-sites.json override " + o.wd + ": state");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(o.asof || "") || !o.why) throw new Error("presence-sites.json override " + o.wd + ": asof and why required");
    if (!Array.isArray(o.sources) || !o.sources.length || o.sources.some((e) => !/^https:\/\//.test(e.url || "") || !e.srcname)) throw new Error("presence-sites.json override " + o.wd + ": needs at least one https source with a name");
  }
  return j;
}

/** The actor's curated sites as presence records: [{ cc, it }]. idPrefix keeps the existing id scheme of each data set. */
export function curatedItems(actor, idPrefix, j = readCurated()) {
  return (j.sites || []).filter((s) => s.actor === actor).map((s) => ({ cc: s.cc, it: {
    id: idPrefix + s.id, src: "curated", type: "presence", domain: s.domain || "land", name: s.name, kind: s.kind, sym: s.sym || "pr_site",
    lat: s.lat, lon: s.lon, prec: s.prec, actor: s.name, state: s.state,
    why: s.why + " Latest source " + s.asof + "; checked " + j.reviewed + ".", claim_status: "Reported, not verified: as its cited sources report it", last_reported: s.asof, checked: j.reviewed,
    lic: CURATED_SOURCE.lic, evidence: s.sources.map((e) => ({ date: e.date || null, t: e.t, src: e.url, srcname: e.srcname })),
    fp: fp("curated", actor, s.id, s.state, s.asof, j.reviewed, String(s.lat), String(s.lon)) } }));
}

/** Corrects Wikidata records in place (status, wording, sources) by their Wikidata id; returns how many it changed. */
export function applyOverrides(actor, list, j = readCurated()) {
  const by = new Map((j.overrides || []).filter((o) => o.actor === actor).map((o) => [o.wd, o]));
  let n = 0;
  for (const { it } of list) {
    const q = String(it.id || "").split(":").pop(), o = by.get(q);
    if (!o || it.src !== "wikidata") continue;
    if (o.state) it.state = o.state;
    it.why = o.why + " Latest source " + o.asof + "; checked " + j.reviewed + ".";
    it.checked = j.reviewed; it.last_reported = o.asof;
    const ev = [...(o.sources || []).map((e) => ({ date: e.date || null, t: e.t, src: e.url, srcname: e.srcname })), ...(it.evidence || [])], seen = new Set();
    it.evidence = ev.filter((e) => !seen.has(e.src) && seen.add(e.src));     // a kept record from the last run is corrected again, not doubled
    it.fp = fp("wikidata+override", it.id, it.lat, it.lon, it.state, o.asof, j.reviewed);
    n++;
  }
  return n;
}
