// Home vs abroad (rules hva-v2): what a state or public outlet tells its own country in its own language, against what its
// English edition tells the world, over the same days. Pure functions only (no files, no network), for tools/home_abroad.mjs
// and tests/homeabroad.test.mjs.
//
// What it compares: the SHARE of each edition's headlines that name a country, or fall under one of OSAP's report subjects
// (tools/view_reports.json, the index's column 9: security, politics, sanctions ...). Volumes differ (a home edition often files
// five times as much), so counts are never compared, only shares within each edition.
// A difference is shown only when it is large and unlikely to be chance:
//   - each edition has at least MIN_N readable headlines in the window;
//   - the subject has at least MIN_HITS headlines on the side where it is bigger;
//   - one edition's share is at least RATIO times the other's (an empty side counts as half a headline, so 5 vs 0 is not infinite);
//   - a two-proportion z score of at least Z (pooled), so a few headlines more on a small edition do not show;
//   - at least MIN_READ of the home edition's headlines carry a translation, so the ones read stand for the edition.
// Only an edition's own feed counts, never search results that happen to come from its site (a search engine picks those).
// What it never does: say an outlet hid, lied or misled. Editions serve different readers, carry different sections and some
// home headlines are local news; a difference is a prompt to read both, with every example headline linked to the outlet.
// Home headlines are read through OSAP's machine translation (the original is kept and shown beside it); home headlines with no
// translation yet are counted apart as unread and are never guessed at.
export const RULES = "hva-v2", DAYS = 7, MIN_DAYS = 5, MIN_N = 40, MIN_HITS = 8, RATIO = 2, Z = 3, MIN_READ = 0.6, PER_SIDE = 4, EXAMPLES = 3;

// The pairs: one outlet's home-language edition and its English edition, the same sections where the outlet splits them.
// kind: state (owned or controlled by the government: what it says is that government's claim) or public (public broadcaster
// or agency with its own editorial charter), as in tools/outlet_owners.json. Outlet names are the index's column 4.
export const PAIRS = [
  { id: "tass", name: "TASS", cc: "ru", kind: "state", lang: "Russian", home: ["TASS (Russian)"], abroad: ["TASS"] },
  { id: "anadolu", name: "Anadolu Agency", cc: "tr", kind: "state", lang: "Turkish", home: ["Anadolu Agency (Turkish)"], abroad: ["Anadolu Agency"] },
  { id: "kazinform", name: "Kazinform", cc: "kz", kind: "state", lang: "Russian", home: ["Kazinform (Russian)"], abroad: ["Kazinform"] },
  { id: "vietnamplus", name: "VietnamPlus", cc: "vn", kind: "state", lang: "Vietnamese", home: ["VietnamPlus (Vietnamese)"], abroad: ["VietnamPlus"] },
  { id: "antara", name: "ANTARA", cc: "id", kind: "state", lang: "Indonesian", home: ["ANTARA News (Indonesian)"], abroad: ["ANTARA News (English)"] },
  { id: "prensa-latina", name: "Prensa Latina", cc: "cu", kind: "state", lang: "Spanish", home: ["Prensa Latina"], abroad: ["Prensa Latina (English)"] },
  { id: "granma", name: "Granma", cc: "cu", kind: "state", lang: "Spanish", home: ["Granma"], abroad: ["Granma (English)"] },
  { id: "yonhap-nk", name: "Yonhap, North Korea desk", cc: "kr", kind: "public", lang: "Korean", home: ["Yonhap News (North Korea)"], abroad: ["Yonhap News (English, North Korea)"] }
];

// report subjects (index column 9), named for people. Hazard, weather, safety and transport subjects are left out: their word
// lists catch everyday words in translation ("Eternal Fire", a flood of visitors) and a home edition's local accidents say
// little about what it tells each audience.
export const SUBJECTS = { border: "Borders and territory", insurgency: "Armed groups and insurgency", crime: "Crime", scam: "Scams",
  aml: "Money laundering", health: "Health", crisis: "Crises", partners: "Foreign partners and allies", presence: "Foreign military presence",
  security: "Security and defense", maritime: "Maritime", cyber: "Cyber", sanctions: "Sanctions", protest: "Protests", politics: "Politics", migration: "Migration" };
// short forms that agencies use in English headlines, read as the full name before countries are named
const SHORT = [[/\bN\.\s?Korea(n|ns)?\b/g, "North Korea$1"], [/\bS\.\s?Korea(n|ns)?\b/g, "South Korea$1"], [/\bDPRK\b/g, "North Korea"], [/\bROK\b/g, "South Korea"], [/\bU\.S\.(?=\s|$)/g, "United States"]];
export const expand = (t) => SHORT.reduce((s, [re, to]) => s.replace(re, to), String(t || ""));

const strip = (o) => String(o || "").replace(/ on MSN$/, "").trim();
// which edition of which pair a row is: [pair, "home" | "abroad"] or null
export function editionOf(pairs, outlet) {
  const o = strip(outlet);
  for (const p of pairs) { if (p.home.includes(o)) return [p, "home"]; if (p.abroad.includes(o)) return [p, "abroad"]; }
  return null;
}
// a row's readable English: the English edition's own headline, or a home headline's machine translation (column 3 holds the
// original when column 2 is a translation); a home headline with no translation is unread
export function readable(row, side) {
  if (side === "abroad") return String(row[2] || "");
  return row[3] ? String(row[2] || "") : "";
}
// the subjects a row counts under: c:<country named, not the outlet's own> and v:<report subject>. Both are read from the same
// English text on both sides (subjectsOf runs OSAP's report-subject words on it): never from the index's own subject column,
// which also reads the original headline and so would count a home edition under words its English edition cannot hit.
export function featuresOf(text, ownCc, named, subjectsOf) {
  const out = new Set(), t = expand(text);
  for (const c of named(t)) if (c !== ownCc) out.add("c:" + c);
  for (const v of subjectsOf ? subjectsOf(t, ownCc) : []) if (SUBJECTS[v]) out.add("v:" + v);
  return out;
}
// pooled two-proportion z score; positive when a/n1 > b/n2
export function zScore(a, n1, b, n2) {
  if (!n1 || !n2) return 0;
  const p = (a + b) / (n1 + n2), se = Math.sqrt(p * (1 - p) * (1 / n1 + 1 / n2));
  return se ? (a / n1 - b / n2) / se : 0;
}
// is the gap between the editions on one subject big enough to show? returns "home", "abroad" or null
export function judge(a, n1, b, n2, o = {}) {
  const minN = o.minN || MIN_N, minHits = o.minHits || MIN_HITS, ratio = o.ratio || RATIO, zMin = o.z || Z;
  if (n1 < minN || n2 < minN) return null;
  const sa = Math.max(a, 0.5) / n1, sb = Math.max(b, 0.5) / n2, z = zScore(a, n1, b, n2);
  if (a >= minHits && sa >= ratio * sb && z >= zMin) return "home";
  if (b >= minHits && sb >= ratio * sa && -z >= zMin) return "abroad";
  return null;
}

const clip = (s, n) => { s = String(s || "").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1) + "…" : s; };
const ex = (r, side) => {
  const e = [clip(r[2], 200), r[5], String(r[1] || "").slice(0, 16)];
  if (side === "home" && r[3]) e.push(clip(r[3], 200));
  return e;
};
// rows: index rows already limited to the window; named(text) -> country ids; subjectsOf(text, cc) -> report subject ids.
// Returns { pairs: [...] } for the page.
// hva-v2: the two editions are compared over the SAME days only. A day counts when both editions have headlines on it (a feed
// that started today must not be weighed against a week of the other edition: 3 Dec 2026, TASS "Health" was 8 rows of one
// briefing in a few hours of Russian against 7 days of English). A pair is ready only with MIN_DAYS such shared days.
const dayOf = (r) => String(r[1] || "").slice(0, 10);
export function sharedDays(rows, pairs = PAIRS) {
  const d = new Map();
  for (const r of rows || []) {
    if (!Array.isArray(r) || !/^https?:\/\//.test(r[5] || "") || !/^\d{4}-\d{2}-\d{2}$/.test(dayOf(r))) continue;
    const e = editionOf(pairs, r[4]); if (!e) continue;
    const x = d.get(e[0].id) || { home: new Set(), abroad: new Set() }; d.set(e[0].id, x);
    x[e[1]].add(dayOf(r));
  }
  const out = new Map();
  for (const [id, x] of d) out.set(id, new Set([...x.home].filter((y) => x.abroad.has(y))));
  return out;
}
export function build(rows, named, subjectsOf, o = {}) {
  const pairs = o.pairs || PAIRS, acc = new Map(), shared = sharedDays(rows, pairs);
  for (const r of rows || []) {
    if (!Array.isArray(r) || !/^https?:\/\//.test(r[5] || "")) continue;
    const e = editionOf(pairs, r[4]); if (!e) continue;
    const [p, side] = e;
    if (!(shared.get(p.id) || new Set()).has(dayOf(r))) continue;   // only the days both editions cover
    const a = acc.get(p.id) || { p, home: { n: 0, unread: 0, f: new Map() }, abroad: { n: 0, unread: 0, f: new Map() }, seen: new Set() };
    acc.set(p.id, a);
    if (a.seen.has(r[5])) continue; a.seen.add(r[5]);   // one row per article (an item filed under two countries)
    const t = readable(r, side), s = a[side];
    if (!t) { s.unread++; continue; }
    s.n++;
    for (const f of featuresOf(t, p.cc, named, subjectsOf)) { const l = s.f.get(f) || []; l.push(r); s.f.set(f, l); }
  }
  const out = [];
  for (const p of pairs) {
    if (!shared.has(p.id)) continue;   // neither edition has any headline yet
    const z = () => ({ n: 0, unread: 0, f: new Map() }), a = acc.get(p.id) || { home: z(), abroad: z() };
    const H = a.home, A = a.abroad, rowsOut = [], days = [...(shared.get(p.id) || [])].sort();
    const ready = days.length >= (o.minDays || MIN_DAYS) && H.n >= (o.minN || MIN_N) && A.n >= (o.minN || MIN_N) && H.n >= (o.minRead || MIN_READ) * (H.n + H.unread);
    if (ready) for (const f of new Set([...H.f.keys(), ...A.f.keys()])) {
      const h = (H.f.get(f) || []), b = (A.f.get(f) || []), side = judge(h.length, H.n, b.length, A.n, o);
      if (!side) continue;
      const newest = (l) => l.slice().sort((x, y) => (y[1] > x[1] ? 1 : y[1] < x[1] ? -1 : 0));
      rowsOut.push({ f, side, h: h.length, a: b.length, hs: +(h.length / H.n).toFixed(4), as: +(b.length / A.n).toFixed(4), z: +zScore(h.length, H.n, b.length, A.n).toFixed(1),
        eh: newest(h).slice(0, EXAMPLES).map((r) => ex(r, "home")), ea: newest(b).slice(0, EXAMPLES).map((r) => ex(r, "abroad")) });
    }
    const pick = (side) => rowsOut.filter((x) => x.side === side).sort((x, y) => Math.abs(y.z) - Math.abs(x.z)).slice(0, PER_SIDE);
    out.push({ id: p.id, name: p.name, cc: p.cc, kind: p.kind, lang: p.lang, home: { n: H.n, unread: H.unread }, abroad: { n: A.n, unread: A.unread },
      span: { days: days.length, from: days[0] || null, to: days[days.length - 1] || null }, ready, more_home: pick("home"), more_abroad: pick("abroad") });
  }
  return { pairs: out };
}
