// Traffic baselines and thinning alerts (rules thinning-v1, Shane 16 Dec 2026, idea 5 of the seven dark-detection additions).
//
// For each watched area (aircraft: the gone-quiet hot spots, tools/airdark_lib.mjs BOXES; ships: the chokepoints,
// tools/darkships_lib.mjs BOXES) every sweep counts the aircraft or ships heard in it, and the counts build a baseline per area
// and per hour: the usual count for this hour of the week (the same hour in each of the last WEEKS weeks, once WEEK_MIN of them
// exist), else for this hour of the day (the last DAYS days, once DAY_MIN exist). "Thinning" is the area's count for the current
// hour falling to THIN or less of the usual, while the count everywhere else watched has not fallen the same way.
//
// Why the second test: a receiver network dropping out empties every area at once and says nothing about any one of them, so a
// fall in one area is only called thinning when the total across the other areas is at least NET_OK of its own usual. When the
// network fell too the area says "network dip", never thinning. Thinning is a POINTER (airspace closed, ships holding back, an
// exercise, weather, a receiver gap in that one area): the page lists those reasons and never says which.
//
// A sweep counts toward an area only when it really looked there: aircraft, every circle centred in the area was asked this sweep;
// ships, every source that covers the area answered. Each area's baseline is kept per source mix ("sig"): when the mix of sources
// changes the area starts learning again rather than compare counts from different receivers.
//
// State (osap-thinning-state/1): { areas: { "<kind>:<id>|<sig>": { cur: [hourIndex, sum, n], how: {how: [values]}, hod: {hod: [[day, mean]]} } },
//   events: [...] }. Pure: no network; the clock is the now passed in. Logs carry counts only.

export const RULES = "thinning-v1", SCHEMA = "osap-thinning/1", STATE = "osap-thinning-state/1";
export const THIN = 0.5, NET_OK = 0.8, MIN_USUAL = { air: 15, sea: 10 }, MIN_SWEEPS = 3;
export const WEEKS = 6, WEEK_MIN = 3, DAYS = 14, DAY_MIN = 5, KEEP_EVENTS_H = 7 * 24, MAX_EVENTS = 300;
export const REASONS = ["airspace or sea area closed or warned off (exercise, NOTAM, NAVAREA warning)", "traffic holding back or rerouting around the area",
  "weather", "a receiver gap in that one area (a volunteer receiver offline)", "a quiet hour that the baseline does not know yet"];

const H = 3600;
const median = (a) => { const s = a.slice().sort((x, y) => x - y), n = s.length; return n ? (n % 2 ? s[n >> 1] : (s[n / 2 - 1] + s[n / 2]) / 2) : null; };
const r1 = (x) => Math.round(x * 10) / 10;

export function emptyState() { return { schema: STATE, rules: RULES, areas: {}, events: [] }; }
export function hourIndex(nowS) { return Math.floor(nowS / H); }
const how = (hi) => (hi + 72) % 168; // hour of the week, Monday 00Z = 0 (1 Jan 1970 was a Thursday)
const hod = (hi) => hi % 24;

/** Close the finished hour of one area into its baselines. */
function roll(A, hi) {
  if (!A.cur || A.cur[0] === hi) return;
  const [h0, sum, n] = A.cur;
  if (n >= MIN_SWEEPS) {
    const mean = sum / n, w = String(how(h0)), d = String(hod(h0)), day = Math.floor(h0 / 24);
    (A.how[w] = A.how[w] || []).push(r1(mean)); if (A.how[w].length > WEEKS) A.how[w].splice(0, A.how[w].length - WEEKS);
    A.hod[d] = (A.hod[d] || []).filter((x) => x[0] > day - DAYS); A.hod[d].push([day, r1(mean)]);
  }
  A.cur = null;
}

/** The usual count for the hour hi: [value, basis] or [null, "learning"]. */
export function usual(A, hi) {
  const w = (A.how || {})[String(how(hi))] || [];
  if (w.length >= WEEK_MIN) return [median(w), "same hour of the week, " + w.length + " weeks"];
  const day = Math.floor(hi / 24), d = ((A.hod || {})[String(hod(hi))] || []).filter((x) => x[0] > day - DAYS && x[0] < day);
  if (d.length >= DAY_MIN) return [median(d.map((x) => x[1])), "same hour of the day, " + d.length + " days"];
  return [null, "learning (" + Math.max(w.length, d.length) + " of " + DAY_MIN + " days so far)"];
}

/**
 * One sweep. samples: [{ kind, id, name, sig, n, looked }] (looked = the sweep really covered the area). Returns the rows for the
 * page (every area, looked or not) and updates state (areas, events) in place.
 */
export function step(state, samples, nowS) {
  const st = state && state.schema === STATE ? state : emptyState();
  st.areas = st.areas || {}; st.events = Array.isArray(st.events) ? st.events : [];
  const hi = hourIndex(nowS), rows = [];
  for (const s of samples) {
    const k = s.kind + ":" + s.id + "|" + s.sig, A = (st.areas[k] = st.areas[k] || { how: {}, hod: {}, cur: null });
    roll(A, hi);
    if (s.looked) { A.cur = A.cur || [hi, 0, 0]; A.cur[1] += s.n; A.cur[2]++; }
    A.seen = nowS;
    const [u, basis] = usual(A, hi), nowMean = A.cur && A.cur[2] ? A.cur[1] / A.cur[2] : null;
    rows.push({ kind: s.kind, id: s.id, name: s.name, bbox: Array.isArray(s.bbox) ? s.bbox : null, sig: s.sig, looked: !!s.looked, n: s.n, hour_mean: nowMean == null ? null : r1(nowMean), sweeps: A.cur ? A.cur[2] : 0, usual: u, basis });
  }
  // the network test: for each area, the other looked areas of the same kind with a usual count, their total vs their usual
  for (const r of rows) {
    const others = rows.filter((o) => o !== r && o.kind === r.kind && o.looked && o.usual != null && o.hour_mean != null);
    const tot = others.reduce((a, o) => a + o.hour_mean, 0), totU = others.reduce((a, o) => a + o.usual, 0);
    r.net = totU > 0 ? r1(tot / totU * 100) / 100 : null;
    r.ratio = r.usual ? Math.round((r.hour_mean || 0) / r.usual * 100) / 100 : null;
    r.state = !r.looked ? "not_looked" : r.usual == null ? "learning" : r.usual < MIN_USUAL[r.kind] ? "too_little_traffic" : r.sweeps < MIN_SWEEPS ? "settling" :
      r.ratio > THIN ? "usual" : r.net == null ? "no_network_check" : r.net < NET_OK ? "network_dip" : "thinning";
  }
  // events: one per area and spell of thinning; ended when the area is back above THIN (or not looked for an hour)
  for (const r of rows) {
    const open = st.events.find((e) => e.kind === r.kind && e.id === r.id && !e.end);
    if (r.state === "thinning") {
      if (open) Object.assign(open, { last: nowS, low: Math.min(open.low, r.hour_mean), ratio: Math.min(open.ratio, r.ratio), net: r.net });
      else st.events.push({ k: "thinning", kind: r.kind, id: r.id, name: r.name, t: nowS, last: nowS, end: null, usual: r.usual, low: r.hour_mean, ratio: r.ratio, net: r.net, basis: r.basis });
    } else if (open && (r.state === "usual" || nowS - open.last > H)) open.end = nowS;
  }
  st.events = st.events.filter((e) => nowS - (e.end || e.last) <= KEEP_EVENTS_H * H).slice(-MAX_EVENTS);
  for (const k of Object.keys(st.areas)) if (nowS - (st.areas[k].seen || 0) > (WEEKS + 1) * 7 * 24 * H) delete st.areas[k];
  st.at = nowS;
  return { state: st, rows };
}

// Planted case: three stand-in areas with 14 days of history (built here, never real): one falls to a quarter while the others
// hold (must be "thinning"), then every area falls together (must be "network dip", no new event), and a fourth with 2 days of
// history must stay "learning".
export function proof() {
  const T0 = 1765843200, cases = []; // a Monday 00Z
  let st = emptyState();
  const S = (id, n, looked = true) => ({ kind: "sea", id: "planted-" + id, name: "planted " + id, sig: "x", n, looked });
  for (let h = -14 * 24; h < 0; h++) { const t = T0 + h * H; for (let j = 0; j < 3; j++) st = step(st, [S("a", 40), S("b", 30), S("c", 50), ...(h >= -48 ? [S("d", 20)] : [])], t + j * 600).state; }
  let r = null;
  for (let j = 0; j < 3; j++) r = step(st, [S("a", 10), S("b", 30), S("c", 50), S("d", 20)], T0 + j * 600);
  const get = (id) => r.rows.find((x) => x.id === "planted-" + id);
  cases.push({ case: "one area falls to a quarter", ok: get("a").state === "thinning" && r.state.events.some((e) => e.id === "planted-a" && !e.end) });
  cases.push({ case: "the others stay usual", ok: get("b").state === "usual" && get("c").state === "usual" });
  cases.push({ case: "two days of history is learning", ok: get("d").state === "learning" });
  let st2 = emptyState();
  for (let h = -14 * 24; h < 0; h++) { const t = T0 + h * H; for (let j = 0; j < 3; j++) st2 = step(st2, [S("a", 40), S("b", 30), S("c", 50)], t + j * 600).state; }
  let r2 = null;
  for (let j = 0; j < 3; j++) r2 = step(st2, [S("a", 10), S("b", 8), S("c", 12)], T0 + j * 600);
  cases.push({ case: "everything falls together is a network dip", ok: r2.rows.every((x) => x.state === "network_dip") && !r2.state.events.length });
  let st3 = emptyState(), r3 = null;
  for (let h = -14 * 24; h < 0; h++) { const t = T0 + h * H; for (let j = 0; j < 3; j++) st3 = step(st3, [S("a", 40), S("b", 30), S("c", 50)], t + j * 600).state; }
  for (let j = 0; j < 3; j++) r3 = step(st3, [S("a", 10, false), S("b", 30), S("c", 50)], T0 + j * 600);
  cases.push({ case: "an area not looked at is never thinning", ok: r3.rows.find((x) => x.id === "planted-a").state === "not_looked" && !r3.state.events.length });
  return { rules: RULES, ok: cases.every((c) => c.ok), cases };
}

export function publish(rows, st, built, prf, sources) {
  return { schema: SCHEMA, rules: RULES, built, thin: THIN, net_ok: NET_OK, min_usual: MIN_USUAL, reasons: REASONS, sources, proof: prf,
    areas: rows, events: prf && prf.ok ? st.events : [],
    counts: { areas: rows.length, looked: rows.filter((r) => r.looked).length, learning: rows.filter((r) => r.state === "learning").length,
      thinning: rows.filter((r) => r.state === "thinning").length, network_dip: rows.filter((r) => r.state === "network_dip").length },
    note: "Counts of aircraft or ships heard, not of all traffic: only what broadcasts and what OSAP's sources hear. Thinning is a pointer to look, not a finding." };
}
