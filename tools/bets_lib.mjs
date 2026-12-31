// Betting-market watch (rules bets-v1): the pure rules, used by tools/refresh_bets.mjs, the planted case and tests/bets.test.mjs.
// Reads public Polymarket trades on world-events markets and marks bets worth a look. A mark is a reason to look, never a finding
// that information leaked: docs/BETTING_WATCH.md holds the test on 1,120 past markets and what would make this lie.
//   new      an account whose first trade ever was at most 7 days earlier puts $5,000 or more on an outcome priced at 40% or less
//   cluster  five or more accounts at most 2 days old put $100 or more each on the same such outcome within 48 hours, at least
//            three times the pace of the days before; with less than 48 hours watched before it there is no pace, so no mark
//   major    any older account puts $50,000 or more on such an outcome (context: past ones did no better than the odds)
// An account is an address. OSAP shows no profile name and never says who is behind one.
export const RULES = "bets-v1", SCHEMA = 1;
export const H = 3600, DAY = 86400;
export const MAX_PX = 0.40, MIN_PX = 0.02, FLOOR = 100, NEW_DAYS = 7, NEW_USD = 5000, BIG_USD = 10000, CL_DAYS = 2, CL_N = 5, CL_H = 48, CL_X = 3, MAJOR_USD = 50000;
export const WINDOW_DAYS = 7, KEEP_DAYS = 90, NEWS_H = 72, NEWS_MAX = 6;

/* The test on past markets (docs/BETTING_WATCH.md, 31 Dec 2026, tools/bets_score.mjs): bets, share that came true, share the price implied, margin (95%, by event) */
export const RECORD = { big: { n: 213, events: 69, won: 0.484, px: 0.259, pm: 0.146 }, mid: { n: 254, events: 77, won: 0.272, px: 0.228, pm: 0.108 },
  cluster: { n: 210, events: 118, won: 0.233, px: 0.207, pm: 0.074 }, major: { n: 73, events: 23, won: 0.274, px: 0.237, pm: 0.199 } };
export const bandOf = (f) => (f.k === "new" ? (f.usd >= BIG_USD ? "big" : "mid") : f.k);

/** trades of one market -> { "account|outcome": purchase } for purchases at a long-shot price. trade: { w, side, o, sz, px, t } */
export function purchases(trades) {
  const P = new Map();
  for (const x of trades) {
    const k = x.w + "|" + x.o;
    if (x.side === "BUY" && x.px <= MAX_PX && x.px >= MIN_PX) {
      const p = P.get(k) || { w: x.w, o: x.o, usd: 0, sz: 0, t0: x.t, t1: x.t, sold: 0 };
      p.usd += x.sz * x.px; p.sz += x.sz; p.t0 = Math.min(p.t0, x.t); p.t1 = Math.max(p.t1, x.t); P.set(k, p);
    }
  }
  for (const x of trades) if (x.side === "SELL") { const p = P.get(x.w + "|" + x.o); if (p && x.t > p.t0) p.sold += x.sz; }
  return [...P.values()].filter((p) => p.usd >= FLOOR).map((p) => ({ ...p, px: p.usd / p.sz, soldShare: Math.min(1, p.sold / p.sz) }));
}

/** purchases of one market + first(w) = epoch of the account's first trade ever, or null when unknown -> flags. An unknown age is never "new".
 *  from = epoch the market was watched from (the start of the trades read, or of the market if later): a burst is one only against the days before it. */
export function flagsOf(purch, first, from) {
  const out = [], by = new Map();
  for (const p of purch) { const f = first(p.w); p.age = f ? Math.max(0, p.t0 - f) / DAY : null; (by.get(p.o) || by.set(p.o, []).get(p.o)).push(p); }
  for (const [o, L] of by) {
    L.sort((a, b) => a.t0 - b.t0);
    for (const p of L) {
      if (p.age != null && p.age <= NEW_DAYS && p.usd >= NEW_USD) out.push(flag("new", o, [p]));
      else if (p.usd >= MAJOR_USD && p.age != null) out.push(flag("major", o, [p]));
    }
    const N = L.filter((p) => p.age != null && p.age <= CL_DAYS); let best = null;
    for (let i = 0, j = 0; j < N.length; j++) {
      while (N[j].t0 - N[i].t0 > CL_H * H) i++;
      const n = j - i + 1, watched = (N[i].t0 - from) / (CL_H * H), pace = i / watched;
      if (n >= CL_N && watched >= 1 && n >= CL_X * pace && (!best || n > best.S.length)) best = { S: N.slice(i, j + 1), pace };
    }
    if (best) out.push({ ...flag("cluster", o, best.S), pace: Math.round(best.pace * 10) / 10 });
  }
  return out;
}
function flag(k, o, S) {
  const usd = S.reduce((a, p) => a + p.usd, 0), sz = S.reduce((a, p) => a + p.sz, 0);
  return { k, o, t0: Math.min(...S.map((p) => p.t0)), t1: Math.max(...S.map((p) => p.t1)), usd: Math.round(usd), px: r3(usd / sz), pay: Math.round(sz), n: S.length,
    acc: S.slice().sort((a, b) => b.usd - a.usd).slice(0, 40).map((p) => ({ w: p.w, usd: Math.round(p.usd), px: r3(p.px), t: p.t0, age: p.age == null ? null : Math.round(p.age * 100) / 100, sold: Math.round(p.soldShare * 100) })) };
}
const r3 = (x) => Math.round(x * 1000) / 1000;
export const idOf = (f, cond) => [f.k, cond.slice(0, 18), f.o.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 30), f.k === "cluster" ? "" : f.acc[0].w.slice(0, 12)].filter(Boolean).join(":");

/* ---------- what the market is about, and the reports that match it ---------- */
const fold = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[’`]/g, "'");
/* action families: a market about one matches headlines that speak of it */
export const ACTS = [
  ["strike", /\b(air ?strikes?|strikes?|struck|bomb(s|ed|ing|ings)?|missiles?|attack(s|ed)?|military action|shell(s|ed|ing)|drone (attack|strike)s?)\b/i],
  ["invasion", /\b(invad\w+|invasion|ground (operation|offensive|troops|forces)|troops|forces enter|incursion|offensive|captur\w+ \w+)\b/i],
  ["ceasefire", /\b(cease-?fires?|truce|armistice)\b/i],
  ["deal", /\b(peace (deal|agreement|talks|plan|treaty)|deal|agreement|accord|treaty|negotiat\w+|talks)\b/i],
  ["leader", /\b(resign\w*|oust\w*|step(s|ped|ping)? down|out as|out by|removed|overthrow\w*|coup|impeach\w*|successor|leader of|regime|collapse\w*)\b/i],
  ["custody", /\b(custody|arrest\w*|captured?|detain\w*|extradit\w*|indict\w*|charged?|jail\w*|prison)\b/i],
  ["sanctions", /\b(sanction\w*|embargo|tariffs?|export controls?)\b/i],
  ["blockade", /\b(blockad\w*|strait|closes?|closure|shipping|tankers?|seiz\w+|airspace)\b/i],
  ["nuclear", /\b(nuclear|enrich\w*|uranium|warheads?)\b/i],
  ["talks", /\b(meet\w*|visit\w*|summit|diplomat\w*|embassy|expel\w*)\b/i],
  ["war", /\b(war powers|declar\w+ war|\bwar\b|clash\w*)\b/i],
];
/* names a country goes by in a headline, beside its own */
const ALSO = { us: ["U.S.", "US", "United States", "American", "Pentagon", "Trump"], gb: ["UK", "Britain", "British"], ir: ["Iran", "Iranian", "Tehran"], il: ["Israel", "Israeli"], ru: ["Russia", "Russian", "Moscow", "Kremlin"], ua: ["Ukraine", "Ukrainian", "Kyiv"],
  cn: ["China", "Chinese", "Beijing"], tw: ["Taiwan", "Taiwanese"], kp: ["North Korea", "North Korean", "Pyongyang", "Kim Jong"], kr: ["South Korea", "South Korean", "Seoul"], cu: ["Cuba", "Cuban", "Havana"], ve: ["Venezuela", "Venezuelan", "Maduro", "Caracas"],
  lb: ["Lebanon", "Lebanese", "Hezbollah"], ye: ["Yemen", "Houthi", "Houthis"], ps: ["Gaza", "Hamas", "Palestinian", "West Bank"], sy: ["Syria", "Syrian", "Damascus"], iq: ["Iraq", "Iraqi"], in: ["India", "Indian"], pk: ["Pakistan", "Pakistani"], tr: ["Turkey", "Turkish", "Turkiye"],
  fr: ["France", "French"], de: ["Germany", "German"], pl: ["Poland", "Polish"], sa: ["Saudi"], ae: ["UAE", "Emirati", "United Arab Emirates"], qa: ["Qatar", "Qatari"], th: ["Thailand", "Thai"], kh: ["Cambodia", "Cambodian"], mx: ["Mexico", "Mexican"], co: ["Colombia", "Colombian"], gl: ["Greenland"], jp: ["Japan", "Japanese"], ph: ["Philippines", "Philippine"] };
const rx = (w) => new RegExp("(^|[^A-Za-z0-9.])" + w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "(?![A-Za-z0-9])", /^(US|UK|UAE)$/.test(w) ? "" : "i");
export function placer(countries) {
  const T = countries.filter((c) => c.id !== "oki").map((c) => ({ id: c.id, r: [...new Set([c.name, ...(ALSO[c.id] || [])])].filter((n) => n.length > 1).map((n) => rx(fold(n))) }));
  return (text) => { const s = fold(text); return T.filter((c) => c.r.some((r) => r.test(s))).map((c) => c.id); };
}
export const actsOf = (text) => ACTS.filter((a) => a[1].test(fold(text))).map((a) => a[0]);
/* a market counts what a person says or a price or a count, not an event somebody could know in advance */
export const SKIP = /\b(what will .* say|say during|mention\w*|all[- ]time high|price of|crude oil|how many (tweets|posts)|tweets?|ships? (traffic|transit)|average ship|gay marriage|nobel)\b/i;

/** the headlines OSAP holds on the same places and the same kind of event, near the bets: before the first one, and after it.
 *  rows: [cc, date, title, original, outlet, link]. When a market names other countries beside the US, one of those must be named. */
export function reportsNear(m, f, rows, places) {
  const cc = m.cc, need = cc.filter((c) => c !== "us"), acts = m.acts, before = [], after = [], seen = new Set(); let nb = 0, na = 0, nb48 = 0;
  if (!cc.length || !acts.length) return null;
  const A = ACTS.filter((a) => acts.includes(a[0])).map((a) => a[1]), t0 = f.t0 * 1000, t1 = f.t1 * 1000;
  for (const r of rows) {
    if (!r[1] || r[1].length < 16 || /T00:00$/.test(r[1]) || !/^https:/.test(r[5] || "")) continue;   // a day without a time cannot be put before or after
    const t = Date.parse(r[1] + "Z"); if (!(t >= t0 - NEWS_H * 36e5 && t <= t1 + NEWS_H * 36e5)) continue;
    const s = fold(r[2]); if (!A.some((a) => a.test(s))) continue;
    const p = places(r[2]), hit = need.length ? need.filter((c) => p.includes(c)).length >= Math.min(2, need.length) : p.includes("us"); if (!hit) continue;
    const key = s.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 60); if (seen.has(key)) continue; seen.add(key);
    const x = { t, h: String(r[2]).slice(0, 220), s: String(r[4] || "").replace(/ \(via [^)]*\)/, ""), u: r[5] };
    if (t < t0) { nb++; if (t >= t0 - 48 * 36e5) nb48++; before.push(x); } else { na++; after.push(x); }
  }
  before.sort((a, b) => b.t - a.t); after.sort((a, b) => a.t - b.t);
  const slim = (L) => L.slice(0, NEWS_MAX).map((x) => ({ ...x, t: Math.round(x.t / 1000) }));
  return { nb, nb48, na, before: slim(before), after: slim(after) };
}

/** what happened to the price around the bets: 24 h before the first one, at the first one, and 24 h after the last one */
export function priceMove(series, f) {
  const at = (t) => { let v = null; for (const [x, p] of series) { if (x > t) break; v = p; } return v; };
  return { d1: at(f.t0 - DAY), at: at(f.t0), a1: series.length && series[series.length - 1][0] >= f.t1 + DAY ? at(f.t1 + DAY) : null };
}

/** the earlier list and this run's flags -> one list. An old flag keeps its first time, and is never lost while it is inside KEEP_DAYS. */
export function merge(old, now, nowS) {
  const by = new Map((old || []).filter((f) => f.t1 > nowS - KEEP_DAYS * DAY).map((f) => [f.id, f]));
  for (const f of now) {
    const w = by.get(f.id); if (!w) { by.set(f.id, f); continue; }
    if (f.t0 > w.t1 + WINDOW_DAYS * DAY) { by.set(w.id + "@" + w.t0, { ...w, id: w.id + "@" + w.t0 }); by.set(f.id, f); continue; }   // a new burst long after the old one
    /* the 7-day window slides: keep the larger reading, and the earliest start */
    const keep = f.usd >= w.usd || f.n > w.n ? f : w; by.set(f.id, { ...w, ...keep, t0: Math.min(w.t0, f.t0), t1: Math.max(w.t1, f.t1), found: w.found });
  }
  return [...by.values()].sort((a, b) => b.t1 - a.t1 || (a.id < b.id ? -1 : 1));
}
/** the flags whose market has ended, by band: how many came true against what the price said. OSAP's own running record. */
export function tally(flags) {
  const T = {}; for (const f of flags) { if (f.st !== "won" && f.st !== "lost") continue; const b = (T[bandOf(f)] = T[bandOf(f)] || { n: 0, won: 0, px: 0 }); b.n++; if (f.st === "won") b.won++; b.px += f.px; }
  for (const b of Object.values(T)) b.px = r3(b.px / b.n); return T;
}
