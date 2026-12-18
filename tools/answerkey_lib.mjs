// Answer key of known switch-offs (rules answerkey-v1, owner 16 Dec 2026, idea 3 of the seven dark-detection additions).
//
// A short, hand-kept list of SOURCE CLAIMS that a named vessel or aircraft turned off, manipulated or spoofed its AIS / ADS-B:
// sanctions designations and advisories, court filings, published investigations. Each entry quotes the sentence that makes the
// claim and links it. A claim is not a fact: the key says who claimed what, and when; OSAP does not rule on it.
//
// What it is for: calibrating the switch-off grades the sweeps PROPOSE (aircraft airdark-assess-v1, ships dkgrade-v1). Every run
// the job matches the events in the latest files against the key (ships by IMO, then MMSI; aircraft by ICAO address) and keeps a
// tally per proposed grade: how many flagged events, and how many of them were vessels or aircraft on the key. A grade earns
// trust when its events land on the key more often than the grade below it. The tally says "too few to calibrate" until each grade
// holds MIN_ON_KEY events on the key: the key is small and OSAP's coverage is narrow, so this takes time, and the page says so.
//
// Nothing here grades anything, changes a grade, or adds anything to the Dark fleet register: it only labels and counts.
// The tally is idempotent: the same event seen in many runs counts once (keyed kind:id@time), with its latest grade.
//
// Key file (osap-answerkey/1, sealed for the owner key in data/locked/answerkey.json; the plain master is kept privately):
//   { schema, updated, entries: [{ id, kind: "sea"|"air", imo?, mmsi?, hex?, name, claim: CLAIMS, quote, where?, from?, to?,
//     source: { type: SOURCE_TYPES, publisher, title, date, url } }] }

export const RULES = "answerkey-v1", SCHEMA = "osap-answerkey/1", OUT_SCHEMA = "osap-answerkey-out/1";
export const CLAIMS = { ais_off: "turned off its AIS", ais_manipulated: "manipulated its AIS data", spoofing: "spoofed its position", adsb_off: "turned off its transponder" };
export const SOURCE_TYPES = ["sanctions", "advisory", "court", "investigation"];
export const GRADES = ["High", "Moderate", "Low"];
export const MIN_ON_KEY = 5;          // events on the key a grade needs before its rate is shown as a calibration
export const MAX_SEEN = 20000;        // tally memory cap (oldest dropped first)
export const MAX_ENTRIES = 2000;

const txt = (s, n) => String(s == null ? "" : s).replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, n);
const isoDay = (s) => (typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && isFinite(Date.parse(s)) ? s : null);
const imoOk = (s) => {
  const t = String(s == null ? "" : s).replace(/^IMO\s*/i, "");
  if (!/^\d{7}$/.test(t)) return null;
  const d = t.split("").map(Number), sum = d.slice(0, 6).reduce((a, x, i) => a + x * (7 - i), 0);
  return sum % 10 === d[6] ? t : null; // IMO check digit
};
const mmsiOk = (s) => (/^\d{9}$/.test(String(s == null ? "" : s)) ? String(s) : null);
const hexOk = (s) => (/^[0-9a-f]{6}$/i.test(String(s == null ? "" : s)) ? String(s).toLowerCase() : null);

/** One entry, checked and bounded. Throws with the reason when it cannot be kept. */
export function checkEntry(e) {
  if (!e || typeof e !== "object") throw new Error("not an object");
  const id = txt(e.id, 40); if (!/^ak-[a-z0-9-]{1,36}$/.test(id)) throw new Error("bad id " + JSON.stringify(e.id));
  const kind = e.kind === "air" ? "air" : e.kind === "sea" ? "sea" : null; if (!kind) throw new Error(id + ": kind must be sea or air");
  const out = { id, kind };
  if (kind === "sea") {
    if (e.imo != null && e.imo !== "") { out.imo = imoOk(e.imo); if (!out.imo) throw new Error(id + ": IMO fails its check digit"); }
    if (e.mmsi != null && e.mmsi !== "") { out.mmsi = mmsiOk(e.mmsi); if (!out.mmsi) throw new Error(id + ": bad MMSI"); }
    if (!out.imo && !out.mmsi) throw new Error(id + ": a ship needs an IMO or an MMSI");
  } else {
    out.hex = hexOk(e.hex); if (!out.hex) throw new Error(id + ": an aircraft needs its ICAO address (hex)");
  }
  out.name = txt(e.name, 60); if (!out.name) throw new Error(id + ": no name");
  if (!(e.claim in CLAIMS)) throw new Error(id + ": claim must be one of " + Object.keys(CLAIMS).join(", "));
  out.claim = e.claim;
  out.quote = txt(e.quote, 400); if (out.quote.length < 10) throw new Error(id + ": quote the sentence that makes the claim");
  if (e.where) out.where = txt(e.where, 80);
  for (const f of ["from", "to"]) if (e[f] != null) { const d = isoDay(e[f]); if (!d) throw new Error(id + ": " + f + " must be YYYY-MM-DD"); out[f] = d; }
  const s = e.source || {};
  if (!SOURCE_TYPES.includes(s.type)) throw new Error(id + ": source type must be one of " + SOURCE_TYPES.join(", "));
  const url = txt(s.url, 300); if (!/^https:\/\/[a-z0-9.-]+\.[a-z]{2,}\//i.test(url)) throw new Error(id + ": source needs an https link");
  const date = isoDay(s.date); if (!date) throw new Error(id + ": source date must be YYYY-MM-DD");
  out.source = { type: s.type, publisher: txt(s.publisher, 80), title: txt(s.title, 200), date, url };
  if (!out.source.publisher || !out.source.title) throw new Error(id + ": source needs a publisher and a title");
  return out;
}

/** The whole key, checked: duplicates by id refused, at most MAX_ENTRIES. */
export function checkKey(k) {
  if (!k || k.schema !== SCHEMA || !Array.isArray(k.entries)) throw new Error("not an " + SCHEMA + " file");
  if (k.entries.length > MAX_ENTRIES) throw new Error("too many entries");
  const seen = new Set(), entries = k.entries.map(checkEntry);
  for (const e of entries) { if (seen.has(e.id)) throw new Error("duplicate id " + e.id); seen.add(e.id); }
  return { schema: SCHEMA, updated: txt(k.updated, 40), entries };
}

/** Index for matching: ships by IMO and MMSI, aircraft by hex. */
export function index(entries) {
  const ix = { imo: new Map(), mmsi: new Map(), hex: new Map() };
  const put = (m, k, e) => { if (!k) return; if (!m.has(k)) m.set(k, []); m.get(k).push(e); };
  for (const e of entries) { put(ix.imo, e.imo, e); put(ix.mmsi, e.mmsi, e); put(ix.hex, e.hex, e); }
  return ix;
}

/** Entries an event's vessel or aircraft is on, with whether the event falls inside the claimed window. */
export function matchOne(ix, kind, ids, tS) {
  let hits = [];
  if (kind === "air") hits = ix.hex.get(hexOk(ids.hex)) || [];
  else {
    const byImo = imoOk(ids.imo) ? ix.imo.get(imoOk(ids.imo)) || [] : [];
    hits = byImo.length ? byImo : ix.mmsi.get(mmsiOk(ids.mmsi)) || [];
  }
  return hits.map((e) => {
    const day = isFinite(tS) ? new Date(tS * 1000).toISOString().slice(0, 10) : null;
    const inWin = !e.from && !e.to ? null : day != null && (!e.from || day >= e.from) && (!e.to || day <= e.to);
    return { id: e.id, by: kind === "air" ? "hex" : ix.imo.get(imoOk(ids.imo)) ? "imo" : "mmsi", in_window: inWin };
  });
}

/** Events from the sweeps' files, in one shape: { key, kind, id, t, grade, ids }. Unknown shapes are skipped. */
export function eventsFrom(air, sea) {
  const out = [];
  for (const e of (air && Array.isArray(air.events) ? air.events : [])) {
    const hex = hexOk(e.hex), t = Number(e.last_t); if (!hex || !isFinite(t)) continue;
    const g = e.assess && GRADES.includes(e.assess.grade) ? e.assess.grade : null;
    out.push({ key: "air:" + hex + "@" + t, kind: "air", id: hex, t, grade: g, ids: { hex }, cs: txt(e.cs, 12) });
  }
  // ships: a silence is keyed by its MMSI and the time of its last fix before the gap, so the quiet row (still silent) and the
  // "reappeared" event (heard again) of one silence count once. Explained candidates are counted apart ("explained"); jumps are skipped.
  const sec = (iso) => { const t = Date.parse(iso); return isFinite(t) ? Math.round(t / 1000) : NaN; };
  const seaOne = (e, t, g, expl) => {
    const mmsi = mmsiOk(e.mmsi); if (!mmsi || !isFinite(t)) return;
    out.push({ key: "sea:" + mmsi + "@" + t, kind: "sea", id: mmsi, t, grade: expl ? "explained" : g && GRADES.includes(g.level) ? g.level : null, ids: { mmsi, imo: e.imo || "" }, name: txt(e.name, 40) });
  };
  if (sea) {
    for (const e of Array.isArray(sea.quiet) ? sea.quiet : []) seaOne(e, sec(e.last), e.grade, false);
    for (const e of Array.isArray(sea.events) ? sea.events : []) if (e.k === "reappeared" && Array.isArray(e.from)) seaOne(e, sec(e.from[2]), e.grade, false);
    for (const e of Array.isArray(sea.explained) ? sea.explained : []) seaOne(e, sec(e.last), null, true);
  }
  return out;
}

/** Fold this run's events into the tally (state.seen). Same key = same event: its grade and matches are updated, never counted twice. */
export function tally(state, events, ix, nowS) {
  const st = state && typeof state === "object" ? state : {};
  st.seen = st.seen && typeof st.seen === "object" ? st.seen : {};
  let added = 0, onKey = 0;
  const matches = [];
  for (const e of events) {
    const m = matchOne(ix, e.kind, e.ids, e.t);
    if (!(e.key in st.seen)) added++;
    st.seen[e.key] = { k: e.kind, g: e.grade || "none", on: m.map((x) => x.id), t: e.t };
    if (m.length) { onKey++; matches.push({ key: e.key, kind: e.kind, id: e.id, t: e.t, grade: e.grade, cs: e.cs, name: e.name, on: m }); }
  }
  const keys = Object.keys(st.seen);
  if (keys.length > MAX_SEEN) keys.sort((a, b) => st.seen[a].t - st.seen[b].t).slice(0, keys.length - MAX_SEEN).forEach((k) => delete st.seen[k]);
  st.updated = nowS;
  return { state: st, added, onKey, matches };
}

/** Per kind and grade: events, events on the key, and the rate once there are enough on the key. */
export function calibration(state) {
  const tab = {};
  for (const kind of ["air", "sea"]) {
    tab[kind] = {};
    for (const g of [...GRADES, "explained", "none"]) tab[kind][g] = { n: 0, on_key: 0 };
  }
  for (const v of Object.values((state && state.seen) || {})) {
    const row = tab[v.k] && tab[v.k][v.g]; if (!row) continue;
    row.n++; if (v.on && v.on.length) row.on_key++;
  }
  for (const kind of Object.keys(tab)) for (const g of Object.keys(tab[kind])) {
    const r = tab[kind][g]; r.enough = r.on_key >= MIN_ON_KEY; r.rate = r.enough && r.n ? +(r.on_key / r.n).toFixed(4) : null;
  }
  // a grade scale is "in order" only when every graded rate is known and High >= Moderate >= Low
  const order = {};
  for (const kind of Object.keys(tab)) {
    const r = GRADES.map((g) => tab[kind][g].rate);
    order[kind] = r.some((x) => x == null) ? "too_few" : r[0] >= r[1] && r[1] >= r[2] ? "in_order" : "out_of_order";
  }
  return { min_on_key: MIN_ON_KEY, table: tab, order };
}

/** Planted case: stand-in key entries and events (never real ids). Both must match, the control must not, and feeding the
 *  same events twice must not change the tally. */
export const PLANTED_KEY = { schema: SCHEMA, updated: "planted", entries: [
  { id: "ak-planted-sea", kind: "sea", imo: "9999993", mmsi: "299999101", name: "STAND-IN SHIP", claim: "ais_off", quote: "Planted case: a made-up ship said to have turned off its AIS.", from: "2026-01-01",
    source: { type: "advisory", publisher: "OSAP planted case", title: "Stand-in", date: "2026-12-16", url: "https://example.test/planted" } },
  { id: "ak-planted-air", kind: "air", hex: "a00099", name: "STAND-IN AIRCRAFT", claim: "adsb_off", quote: "Planted case: a made-up aircraft said to have turned off its transponder.",
    source: { type: "investigation", publisher: "OSAP planted case", title: "Stand-in", date: "2026-12-16", url: "https://example.test/planted" } },
] };
export function proof() {
  try {
    const key = checkKey(PLANTED_KEY), ix = index(key.entries), t = 1797400000;
    const air = { events: [{ hex: "a00099", last_t: t, assess: { grade: "High" } }, { hex: "a00098", last_t: t, assess: { grade: "Low" } }] };
    const iso = new Date(t * 1000).toISOString();
    const sea = { quiet: [{ mmsi: "299999102", imo: "9999993", last: iso, grade: { level: "Moderate" } }],
      events: [{ k: "reappeared", mmsi: "299999102", imo: "9999993", from: [0, 0, iso], grade: { level: "Moderate" } }, { k: "reappeared", mmsi: "299999103", from: [0, 0, iso], grade: { level: "High" } }] };
    const ev = eventsFrom(air, sea);
    const a = tally({}, ev, ix, t), c1 = JSON.stringify(calibration(a.state).table);
    const b = tally(a.state, ev, ix, t), c2 = JSON.stringify(calibration(b.state).table);
    const fired = { air: a.matches.some((m) => m.id === "a00099"), sea_by_imo: a.matches.some((m) => m.id === "299999102" && m.on[0].by === "imo" && m.on[0].in_window === true) };
    const control = a.matches.filter((m) => m.id === "a00098" || m.id === "299999103").length;
    // the quiet row and the reappeared event of one silence are one event: 2 matches, 4 events seen, not 5
    const ok = fired.air && fired.sea_by_imo && control === 0 && new Set(a.matches.map((m) => m.key)).size === 2 && Object.keys(a.state.seen).length === 4 && b.added === 0 && c1 === c2;
    return { ok, rules: RULES, fired, control, idempotent: b.added === 0 && c1 === c2 };
  } catch (e) { return { ok: false, rules: RULES, error: String(e.message || e).slice(0, 160) }; }
}

/** The page's file. The key's entries are copied in (the page shows them with their sources); matches keep 30 days. */
export function publish(key, run, prevMatches, nowS, prf, inputs) {
  const keep = new Map();
  for (const m of [...(Array.isArray(prevMatches) ? prevMatches : []), ...run.matches]) if (nowS - m.t <= 30 * 86400) keep.set(m.key, m);
  return { schema: OUT_SCHEMA, rules: RULES, built: new Date(nowS * 1000).toISOString(), key_updated: key.updated, claims: CLAIMS,
    entries: key.entries, matches: [...keep.values()].sort((a, b) => b.t - a.t).slice(0, 500), calibration: calibration(run.state),
    seen: Object.keys(run.state.seen).length, inputs, proof: prf,
    note: "Source claims, not facts. The key labels and counts; it never sets or changes a grade." };
}
