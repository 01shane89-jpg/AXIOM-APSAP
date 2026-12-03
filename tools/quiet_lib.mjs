// "Nobody's reporting this" (rules quiet-v1): places where two or more different kinds of OSAP instrument flagged something
// unusual within the same two days, and no headline in OSAP's news pool names that place. Pure logic, no files and no network,
// so tests/quiet.test.mjs can check every rule on made-up inputs. tools/refresh_quiet.mjs reads the inputs and writes the file.
//
// The method, in words an analyst can check by hand:
//  - Signals (each one is already a flag from an existing OSAP layer, read as it publishes it; nothing new is measured here):
//      heat    NASA FIRMS VIIRS fire detections in the last 24 hours: a 0.1-degree cell with HEAT_MIN detections or more, or one of
//              HEAT_FRP megawatts or more, where that cell and the eight round it were seen on fewer than HEAT_STANDING
//              different UTC days over the last HEAT_HIST_D, today included (standing heat: gas flares, steel works, a
//              long-burning fire, which clouds hide on some days). New heat only: a fire that began yesterday still counts.
//      gps     GPS interference (tools/gnss.mjs): a 1-degree cell at "medium" or "high" in the last 24 hours that was "ok" (or had
//              no reading) on at least GPS_QUIET_DAYS of the previous seven days. Interference that has gone on for days is left
//              out; it is already known.
//      emitter possible radar emitter (tools/rfi_lib.mjs) first flagged in the last EMITTER_NEW_D days and heard again within
//              WINDOW_H hours.
//      ship    dark-ships position jump (tools/darkships_lib.mjs) in the window: a reported position that leapt faster than any
//              ship sails (possible spoofing). Ships heard again after a gap are left out: a gap at sea before a port call is
//              routine receiver coverage, not a sign.
//      plane   an aircraft that went quiet mid-flight near a hot spot (tools/airdark_lib.mjs) in the window.
//      blast   a USGS seismic event the network itself typed as an explosion or blast, in the window.
//      outage  an IODA internet outage for one region of a country (not the whole country) that began in the window, placed at
//              the region's rough centre.
//  - Signals join when they lie within LINK_KM of each other (the reach is wider for coarse signals: a 1-degree GPS cell or a
//    region's centre), and a group is a candidate only when it holds KINDS_MIN or more DIFFERENT kinds. Two heat cells are one kind.
//  - Coverage: every town of 15,000 people or more (GeoNames) within NAME_KM of any signal in the group, and the region each of
//    those towns is in, are the group's names. At sea, the nearest towns within SEA_KM. A headline in OSAP's pool from WINDOW_H
//    hours before the group's first signal until now that names any of them (in English or in its own language, from the
//    GeoNames spellings) is read. A headline that names only the country, or a region named like the country, does not count.
//      none      no headline names the area                              -> listed as "No headline names this area"
//      named     headlines name it, none with an event word (EVENT below) -> listed as "Named, but not about an event like this"
//      reported  a headline names it with an event word                   -> kept for checking, after the others
//    The event word list is broad on purpose (fire, blast, drone, ship, outage, GPS...): a wrongly "reported" place drops down
//    the list, which is the safe side. Up to MAX_LINKS headlines are kept so an analyst can judge them.
// What a listing is: two different instruments noticed something unusual near the same place in the same two days while no
// outlet OSAP reads named the place. It is a pointer for an analyst to look, never a finding: farm burning, a wildfire, a
// weather or network fault, a feed gap, a place the press calls by another name, or reporting OSAP does not read can all
// explain it. OSAP does not rule on what happened.
export const RULES = "quiet-v1", SCHEMA = "osap-quiet/1";
export const WINDOW_H = 48, KINDS_MIN = 2, LINK_KM = 75, NAME_KM = 50, SEA_KM = 120, MAX_LINKS = 3, MAX_OUT = 60, MAX_NAMES = 12, SIG_PER_KIND = 4;
export const HEAT_MIN = 3, HEAT_FRP = 100, HEAT_STANDING = 3, HEAT_HIST_D = 30, HEAT_CELL = 0.1, HEAT_MAX_CELLS = 4000;
export const GPS_QUIET_DAYS = 5, GPS_LEVELS = new Set(["medium", "high"]);
export const EMITTER_NEW_D = 30;
// how far a signal's own position can be from where it happened, added to LINK_KM when two signals are compared
export const SLACK_KM = { heat: 0, gps: 80, emitter: 30, ship: 10, plane: 30, blast: 10, outage: 150 };
export const KIND_LABEL = {
  heat: "New satellite heat (NASA FIRMS VIIRS)",
  gps: "GPS interference began (aircraft reports)",
  emitter: "New possible radar emitter (Sentinel-1)",
  ship: "Ship position jump, possible spoofing (AIS)",
  plane: "Aircraft went quiet mid-flight (ADS-B)",
  blast: "Seismic event typed as an explosion (USGS)",
  outage: "Regional internet outage (IODA)",
};
const H = 36e5;

export function km(a, b, c, d) {
  const r = Math.PI / 180, x = Math.sin(((c - a) * r) / 2) ** 2 + Math.cos(a * r) * Math.cos(c * r) * Math.sin(((d - b) * r) / 2) ** 2;
  return 12742 * Math.asin(Math.min(1, Math.sqrt(x)));
}
const tms = (s) => (typeof s === "number" ? s : Date.parse(String(s || "").replace(" ", "T").replace(/(T\d\d:\d\d)$/, "$1Z")));
const inWin = (t, now) => Number.isFinite(t) && t <= now + H && t >= now - WINDOW_H * H;
const r3 = (v) => Math.round(v * 1000) / 1000;
const hcell = (la, lo) => Math.floor(la / HEAT_CELL) + ":" + Math.floor(lo / HEAT_CELL);

/* heat history: { "YYYY-MM-DD": ["y:x", ...] } of 0.1-degree cells seen each UTC day, HEAT_HIST_D days kept (the job's state on
   its live branch; rebuildable: a first run seeds it from the 7-day file). addHeatHistory adds rows [la, lo, t, ...]. */
export function addHeatHistory(hist, rows, now) {
  const by = {};
  for (const r of rows || []) {
    const t = tms(r[2]); if (!(t <= now + H) || t < now - HEAT_HIST_D * 864e5) continue;
    const d = String(r[2]).slice(0, 10); (by[d] = by[d] || new Set(hist[d] || [])).add(hcell(r[0], r[1]));
  }
  for (const [d, set] of Object.entries(by)) hist[d] = [...set].sort();
  const oldest = new Date(now - HEAT_HIST_D * 864e5).toISOString().slice(0, 10);
  for (const d of Object.keys(hist)) if (d < oldest) delete hist[d];
  return hist;
}

/* heat: fresh = FIRMS rows [la, lo, t ISO minute, sat, frp, conf] of the last 24 h; hist = the history above (fresh rows
   already added). Returns one signal per new hot cell. */
export function heatSignals(fresh, hist, now) {
  const days = new Map();   // cell -> set of UTC days seen
  for (const [d, cells] of Object.entries(hist || {})) for (const k of cells) { let s = days.get(k); if (!s) days.set(k, (s = new Set())); s.add(d); }
  const standing = (k) => {
    const [y, x] = k.split(":").map(Number), all = new Set();
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) for (const d of days.get(y + dy + ":" + (x + dx)) || []) all.add(d);
    return all.size >= HEAT_STANDING;
  };
  const cut = now - 24 * H, cells = new Map();
  for (const r of fresh || []) {
    const t = tms(r[2]); if (!(t >= cut && t <= now + H)) continue;
    const k = hcell(r[0], r[1]); let c = cells.get(k);
    if (!c) cells.set(k, (c = { n: 0, frp: 0, maxfrp: 0, la: 0, lo: 0, t0: t, t1: t }));
    c.n++; c.frp += +r[4] || 0; c.maxfrp = Math.max(c.maxfrp, +r[4] || 0); c.la += r[0]; c.lo += r[1]; c.t0 = Math.min(c.t0, t); c.t1 = Math.max(c.t1, t);
  }
  const out = [];
  for (const [k, c] of cells) {
    if (c.n < HEAT_MIN && c.maxfrp < HEAT_FRP) continue;
    if (standing(k)) continue;
    out.push({ k: "heat", la: r3(c.la / c.n), lo: r3(c.lo / c.n), t: new Date(c.t1).toISOString().slice(0, 16) + "Z",
      w: c.n + " detection" + (c.n > 1 ? "s" : "") + ", " + Math.round(c.frp) + " MW total", n: c.n });
  }
  // a busy fire season can light thousands of new cells: keep the strongest, so the job stays bounded
  return out.sort((a, b) => b.n - a.n).slice(0, HEAT_MAX_CELLS);
}

/* gps: latest = tools/gnss.mjs latest.json; days = earlier daily files (newest first), each { cells: [[lat, lon, n, bad, lost]] } */
export function gpsSignals(latest, days, level) {
  if (!latest || !Array.isArray(latest.cells)) return [];
  const before = (days || []).slice(0, 7).map((d) => { const m = new Map(); for (const c of d.cells || []) m.set(c[0] + "_" + c[1], level(c[2], c[3])); return m; });
  const t = latest.to || "";
  const out = [];
  for (const c of latest.cells) {
    const lv = level(c[2], c[3]); if (!GPS_LEVELS.has(lv)) continue;
    const quiet = before.filter((m) => { const v = m.get(c[0] + "_" + c[1]); return !v || v === "ok"; }).length;
    if (before.length < GPS_QUIET_DAYS || quiet < GPS_QUIET_DAYS) continue;
    out.push({ k: "gps", la: c[0] + 0.5, lo: c[1] + 0.5, t: String(t).slice(0, 16) + "Z", w: lv + " interference, " + c[3] + " of " + c[2] + " aircraft reports poor; quiet on " + quiet + " of the previous " + before.length + " days" });
  }
  return out;
}

export function emitterSignals(rfi, now) {
  const out = [];
  for (const s of (rfi && rfi.sites) || []) {
    const f = tms(s.first), l = tms(s.last);
    if (!(now - f <= EMITTER_NEW_D * 864e5) || !inWin(l, now)) continue;
    out.push({ k: "emitter", la: s.la, lo: s.lo, t: String(s.last).slice(0, 16) + "Z", w: "first flagged " + String(s.first).slice(0, 10) + ", " + s.hits + " flagged passes", ref: s.id });
  }
  return out;
}

export function shipSignals(dark, now) {
  const out = [];
  for (const e of (dark && dark.events) || []) {
    const to = e.to || [], t = tms(to[2]); if (!inWin(t, now)) continue;
    if (e.k === "jump") out.push({ k: "ship", la: to[0], lo: to[1], t: String(to[2]).slice(0, 16) + "Z", w: "position jumped " + e.km + " km in " + Math.max(1, Math.round(e.gap_h * 60)) + " min (possible spoofing)" });
  }
  return out;
}

export function planeSignals(dark, now) {
  const out = [];
  for (const e of (dark && dark.events) || []) {
    if (e.k && e.k !== "quiet" && e.k !== "dark") continue;
    const la = e.la ?? e.lat ?? (e.last && e.last[0]), lo = e.lo ?? e.lon ?? (e.last && e.last[1]);
    const t = typeof e.t === "number" && e.t < 1e11 ? e.t * 1000 : tms(e.t ?? (e.last && e.last[2]));
    if (!Number.isFinite(la) || !Number.isFinite(lo) || !inWin(t, now)) continue;
    out.push({ k: "plane", la, lo, t: new Date(t).toISOString().slice(0, 16) + "Z", w: "aircraft stopped broadcasting mid-flight" + (e.type ? " (" + e.type + ")" : "") });
  }
  return out;
}

export const BLAST_TYPES = /explosion|blast/i;
export function blastSignals(quakes, now) {
  const out = [];
  for (const f of (quakes && quakes.features) || []) {
    if (!BLAST_TYPES.test(f.type || "") || !inWin(f.time, now)) continue;
    out.push({ k: "blast", la: f.lat, lo: f.lon, t: new Date(f.time).toISOString().slice(0, 16) + "Z", w: (f.type || "explosion") + (f.mag ? ", magnitude " + f.mag : ""), url: f.url });
  }
  return out;
}

/* outage: ioda = window.ASAP_IODA; regionAt(cc, region name) -> { la, lo } or null (the caller's gazetteer lookup); countryName(cc) */
export function outageSignals(ioda, now, regionAt, countryName) {
  const out = [];
  for (const [cc, v] of Object.entries((ioda && ioda.items) || {})) {
    for (const e of (v && v.list) || []) {
      const t = tms(e.start); if (!inWin(t, now) || !e.region) continue;
      if (countryName && String(e.region).toLowerCase() === String(countryName(cc) || "").toLowerCase()) continue;
      const p = regionAt(cc, e.region); if (!p) continue;
      out.push({ k: "outage", la: r3(p.la), lo: r3(p.lo), t: String(e.start).slice(0, 16) + "Z", w: e.region + ", about " + Math.round(e.minutes / 60) + " h (" + e.source + ")", cc });
    }
  }
  return out;
}

/* group signals: union of pairs within LINK_KM (+ each side's slack) and within WINDOW_H of each other; candidates hold KINDS_MIN kinds */
export function groupSignals(sigs) {
  const n = sigs.length, up = sigs.map((_, i) => i);
  const find = (i) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; };
  // a grid on 1 degree keeps the pair checks local
  const grid = new Map(), key = (a, b) => a + ":" + b;
  sigs.forEach((s, i) => { const k = key(Math.floor(s.la), Math.floor(s.lo)); (grid.get(k) || grid.set(k, []).get(k)).push(i); });
  for (let i = 0; i < n; i++) {
    const s = sigs[i], ts = tms(s.t), gy = Math.floor(s.la), gx = Math.floor(s.lo);
    for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) {
      for (const j of grid.get(key(gy + dy, gx + dx)) || []) {
        if (j <= i) continue;
        const o = sigs[j]; if (o.k === s.k && s.k === "heat" && find(i) === find(j)) continue;
        if (Math.abs(tms(o.t) - ts) > WINDOW_H * H) continue;
        if (km(s.la, s.lo, o.la, o.lo) <= LINK_KM + (SLACK_KM[s.k] || 0) + (SLACK_KM[o.k] || 0)) up[find(i)] = find(j);
      }
    }
  }
  const groups = new Map();
  sigs.forEach((s, i) => { const r = find(i); (groups.get(r) || groups.set(r, []).get(r)).push(s); });
  return [...groups.values()].filter((g) => new Set(g.map((s) => s.k)).size >= KINDS_MIN);
}

/* the place a group is about: the position of its most precise signal (heat, blast, ship, emitter, plane before gps and outage) */
const PREC = ["heat", "blast", "ship", "plane", "emitter", "gps", "outage"];
export function anchor(g) {
  const best = [...g].sort((a, b) => PREC.indexOf(a.k) - PREC.indexOf(b.k))[0];
  const same = g.filter((s) => s.k === best.k);
  return { la: r3(same.reduce((a, s) => a + s.la, 0) / same.length), lo: r3(same.reduce((a, s) => a + s.lo, 0) / same.length) };
}

/* names: towns = [{ name, lat, lon, pop, a1 }] (GeoNames cities15000), regions = Map(a1 -> { name }). Returns the names to look for. */
export function areaNames(g, towns, regions, countryNames = new Set()) {
  const near = [];
  for (const t of towns) {
    let d = Infinity; for (const s of g) d = Math.min(d, km(s.la, s.lo, t.lat, t.lon));
    if (d <= NAME_KM) near.push([d, t]);
  }
  let sea = false;
  if (!near.length) {
    sea = true;
    for (const t of towns) { let d = Infinity; for (const s of g) d = Math.min(d, km(s.la, s.lo, t.lat, t.lon)); if (d <= SEA_KM) near.push([d, t]); }
  }
  near.sort((a, b) => a[0] - b[0] || b[1].pop - a[1].pop);
  const names = new Map();   // lower -> { name, kind, km }
  const ok = (n) => n && !countryNames.has(n.toLowerCase()) && !names.has(n.toLowerCase());
  for (const [d, t] of near.slice(0, MAX_NAMES)) {
    if (ok(t.name)) names.set(t.name.toLowerCase(), { name: t.name, kind: "town", km: Math.round(d) });
    if (t.alt) for (const a of t.alt) if (ok(a)) names.set(a.toLowerCase(), { name: a, kind: "town", km: Math.round(d), of: t.name });
    const r = t.a1 && regions.get(t.a1);
    if (r && ok(r.name)) names.set(r.name.toLowerCase(), { name: r.name, kind: "region", km: null });
  }
  return { names: [...names.values()], sea };
}

/* a matcher over the names: whole words, starting with a capital letter in the text */
export function nameMatcher(names) {
  const list = names.map((n) => n.name).filter((s) => s && s.length >= 3).sort((a, b) => b.length - a.length).map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  if (!list.length) return () => null;
  const re = new RegExp("(?<![\\p{L}\\p{N}])(" + list.join("|") + ")(?![\\p{L}\\p{N}])", "iu");
  return (text) => { const m = re.exec(String(text || "")); return m && /^\p{Lu}/u.test(m[1]) ? m[1] : null; };
}

/* headlines: rows of the news index [cc, time "YYYY-MM-DDTHH:MM", headline (English), original, outlet, url, ...] */
export const EVENT = /\b(fires?|blaze|burn\w*|wildfires?|smoke|explo\w*|blasts?|attack\w*|strikes?|struck|drones?|missiles?|rockets?|shell\w*|bomb\w*|clash\w*|fight\w*|militar\w*|army|troops?|soldiers?|exercises?|drills?|jamm\w*|GPS|GNSS|spoof\w*|outages?|internet|blackouts?|shutdowns?|power cuts?|ships?|vessels?|tankers?|navy|naval|coast ?guard|aircraft|planes?|jets?|flights?|crash\w*|quakes?|earthquakes?|tremors?|radars?|evacuat\w*|killed|dead|deaths?|wounded|injured|sabotage|incident|emergency|refinery|depot|warehouse|factory|plant|pipeline|leak|protests?|riots?|unrest)\b/i;
export function coverage(g, names, headlines, now) {
  const from = Math.min(...g.map((s) => tms(s.t))) - WINDOW_H * H;
  const match = nameMatcher(names), hits = [];
  for (const r of headlines) {
    const t = tms(r[1]); if (!(t >= from && t <= now + H)) continue;
    const m = match(r[2]) || match(r[3]); if (!m) continue;
    hits.push({ t: String(r[1]).slice(0, 16) + "Z", h: r[2], o: r[4], u: r[5], name: m, ev: EVENT.test(r[2] || "") || EVENT.test(r[3] || "") });
  }
  const ev = hits.filter((x) => x.ev);
  const pick = (ev.length ? ev : hits).sort((a, b) => (a.t < b.t ? 1 : -1)).slice(0, MAX_LINKS).map(({ ev: _e, ...x }) => x);
  return { state: ev.length ? "reported" : hits.length ? "named" : "none", n: hits.length, nev: ev.length, links: pick };
}

/* the whole build, from signals already read; towns/regions from GeoNames; ccAt(la, lo) -> [cc]; returns the file body */
export function build({ sigs, towns, regions, headlines, ccAt, now, sources, countryNames }) {
  const groups = groupSignals(sigs);
  const items = [];
  for (const g of groups) {
    const a = anchor(g), { names, sea } = areaNames(g, towns, regions, countryNames), cov = coverage(g, names, headlines, now);
    const kinds = [...new Set(g.map((s) => s.k))].sort((x, y) => PREC.indexOf(x) - PREC.indexOf(y));
    const first = g.map((s) => s.t).sort()[0], last = g.map((s) => s.t).sort().slice(-1)[0];
    const id = "q-" + Math.round(a.la * 10) + "-" + Math.round(a.lo * 10) + "-" + first.slice(0, 10);
    items.push({ id, la: a.la, lo: a.lo, cc: ccAt(a.la, a.lo), sea, kinds, first, last, n: g.length,
      near: names.filter((x) => x.kind === "town" && !x.of).slice(0, 3).map((x) => x.name + (x.km != null ? " (" + x.km + " km)" : "")),
      looked: names.filter((x) => !x.of).map((x) => x.name), spellings: names.filter((x) => x.of).length,
      cov: cov.state, named: cov.n, reported: cov.nev, links: cov.links,
      kc: Object.fromEntries(kinds.map((k) => [k, g.filter((s) => s.k === k).length])),
      // the newest SIG_PER_KIND of each kind, so one busy kind (dozens of ship jumps) never hides the other
      sig: kinds.flatMap((k) => g.filter((s) => s.k === k).sort((x, y) => (x.t < y.t ? 1 : -1)).slice(0, SIG_PER_KIND))
        .map((s) => ({ k: s.k, la: s.la, lo: s.lo, t: s.t, w: s.w, ...(s.url ? { url: s.url } : {}) })) });
  }
  // no headline first, then named but not about an event, then reported; within each, more kinds, then the newest
  const rank = { none: 0, named: 1, reported: 2 };
  items.sort((x, y) => rank[x.cov] - rank[y.cov] || y.kinds.length - x.kinds.length || (x.last < y.last ? 1 : -1));
  const counts = {}; for (const s of sigs) counts[s.k] = (counts[s.k] || 0) + 1;
  return { schema: SCHEMA, rules: RULES, built: new Date(now).toISOString(), window_h: WINDOW_H, kinds_min: KINDS_MIN, link_km: LINK_KM, name_km: NAME_KM,
    labels: KIND_LABEL, signals: counts, sources, headlines: headlines.length,
    unreported: items.filter((i) => i.cov !== "reported").length, items: items.slice(0, MAX_OUT) };
}
