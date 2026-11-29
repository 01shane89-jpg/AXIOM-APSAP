// The money trail of a bill: campaign money that committees (PACs, party committees, organization committees, other
// candidates' committees) gave to the bill's sponsor and cosponsors in the current two-year cycle, from the FEC bulk files
// (keyless, U.S. Government work). tools/refresh_billmoney.mjs fetches the files; this file turns them into one small record per
// member of Congress. The bill card (assets/osap-bills.js) shows these records next to a bill.
//
// What it is and is not:
// - Money to the member's campaign this cycle, from any committee, for any reason. It is NOT money for or about the bill, and the
//   card says so on every view. A gift is a linked public record, never a cause.
// - Only committees. Money from individual people is never read (the committee-to-candidate file holds none), and no person's name
//   is kept: a committee's treasurer, address and filer details are dropped. A committee's own name and the organization it says
//   it is connected to (both on its FEC registration) are kept.
// - Every member is handled the same way, whatever the party: the same transaction types, the same top-N cut, the same order.
//
// Files (pipe-delimited, no header; layouts from https://www.fec.gov/campaign-finance-data/ data dictionaries):
//   itpas2.txt  contributions from committees to candidates   cm.txt  committee master   (cn.txt and ccl.txt are not needed)

// itpas2 columns
const P = { CMTE_ID: 0, AMNDT_IND: 1, RPT_TP: 2, PGI: 3, IMAGE_NUM: 4, TP: 5, ENTITY_TP: 6, NAME: 7, DT: 13, AMT: 14, OTHER_ID: 15, CAND_ID: 16, TRAN_ID: 17, MEMO_CD: 19, SUB_ID: 21 };
// cm columns (1 CMTE_NM, 8 CMTE_DSGN, 9 CMTE_TP, 10 party, 13 CONNECTED_ORG_NM); 2-7 (treasurer, street, city, state, zip) are never read
const M = { ID: 0, NM: 1, DSGN: 8, TP: 9, PTY: 10, ORG: 13 };

// direct gifts only: 24K a contribution to the candidate's committee, 24Z an in-kind one. Independent expenditures (24E for, 24A
// against), coordinated party spending (24C) and communication costs (24F, 24N) are spending about a candidate, not money given to them.
export const GIFT_TYPES = new Set(["24K", "24Z"]);
export const TOP_N = 12;

// committee kind, from its type and designation (FEC codes)
export function kindOf(tp, dsgn) {
  if (dsgn === "D") return "Leadership PAC";
  if (tp === "X" || tp === "Y" || tp === "Z") return "Party committee";
  if (tp === "H" || tp === "S" || tp === "P") return "Candidate committee";
  if (tp === "O" || tp === "U" || tp === "V" || tp === "W") return "Super PAC or hybrid PAC";
  if (tp === "Q" || tp === "N") return "PAC";
  return "Other committee";
}

const clean = (s) => String(s || "").replace(/\s+/g, " ").trim();

// cm.txt -> { id: { nm, kind, org } } (only what the card shows; names exactly as filed with the FEC)
export function readCommittees(text) {
  const out = {};
  for (const line of String(text).split("\n")) {
    const f = line.split("|"); if (f.length < 14 || !/^C\d{8}$/.test(f[M.ID])) continue;
    const org = clean(f[M.ORG]);
    out[f[M.ID]] = { nm: clean(f[M.NM]), kind: kindOf(f[M.TP], f[M.DSGN]), org: org && !/^(NONE|N\/A|NA)$/i.test(org) ? org : "" };
  }
  return out;
}

// itpas2.txt lines -> totals by candidate and giving committee. A line counts when it is a direct gift (GIFT_TYPES), not a memo
// entry (MEMO_CD X, which repeats money already counted) and its candidate id is one we want. Refunds (negative amounts) net out.
export function addGifts(acc, text, want) {
  let read = 0, kept = 0;
  for (const line of String(text).split("\n")) {
    if (!line) continue; read++;
    const f = line.split("|");
    if (f.length < 22 || !GIFT_TYPES.has(f[P.TP]) || f[P.MEMO_CD] === "X") continue;
    const cand = f[P.CAND_ID], cmte = f[P.CMTE_ID];
    if (!want.has(cand) || !/^C\d{8}$/.test(cmte)) continue;
    const amt = Math.round(+f[P.AMT] || 0); if (!amt) continue;
    const d = f[P.DT]; const iso = /^\d{8}$/.test(d) ? d.slice(4) + "-" + d.slice(0, 2) + "-" + d.slice(2, 4) : "";
    const c = (acc[cand] = acc[cand] || {}), g = (c[cmte] = c[cmte] || { amt: 0, n: 0, last: "" });
    g.amt += amt; g.n++; if (iso > g.last) g.last = iso; kept++;
  }
  return { read, kept };
}

// congress-legislators (legislators-current.json) -> { bioguide: { nm, party, st, fec: [candidate ids] } }
export function readMembers(list) {
  const out = {};
  for (const L of list || []) {
    const b = L.id && L.id.bioguide; if (!/^[A-Z]\d{6}$/.test(b || "")) continue;
    const t = (L.terms || [])[(L.terms || []).length - 1] || {};
    out[b] = { nm: clean((L.name && (L.name.official_full || [L.name.first, L.name.last].join(" "))) || ""), party: clean(t.party), st: clean(t.state),
      ch: t.type === "sen" ? "Senate" : "House", fec: ((L.id && L.id.fec) || []).filter((x) => /^[HSP]\d[A-Z0-9]{2}\d{5}$/.test(x)) };
  }
  return out;
}

// one record per member: total, number of committees, and the TOP_N committees by amount (ties by name), each with its kind, its
// connected organization and its FEC page. Members with no FEC candidate id, or none of whose ids got committee money, are kept
// with an empty list and a reason, so the card can show the gap instead of hiding it.
export function memberRecords(members, gifts, committees) {
  const out = {};
  for (const [b, m] of Object.entries(members)) {
    const by = {};
    for (const id of m.fec) for (const [cmte, g] of Object.entries(gifts[id] || {})) {
      const x = (by[cmte] = by[cmte] || { amt: 0, n: 0, last: "" }); x.amt += g.amt; x.n += g.n; if (g.last > x.last) x.last = g.last;
    }
    const rows = Object.entries(by).filter(([, g]) => g.amt > 0).map(([id, g]) => {
      const c = committees[id] || { nm: "Committee " + id, kind: "Other committee", org: "" };
      return [c.nm, c.kind, c.org, g.amt, g.n, g.last, id];
    }).sort((a, b) => b[3] - a[3] || a[0].localeCompare(b[0]));
    const total = rows.reduce((s, r) => s + r[3], 0);
    out[b] = { nm: m.nm, party: m.party, st: m.st, ch: m.ch, fec: m.fec, total, nc: rows.length, top: rows.slice(0, TOP_N),
      gap: !m.fec.length ? "no FEC candidate id on record" : !rows.length ? "no committee money reported this cycle" : "" };
  }
  return out;
}

// the two-year cycle a date falls in (2025 and 2026 are the 2026 cycle)
export const cycleOf = (d) => { const y = d.getUTCFullYear(); return y % 2 ? y + 1 : y; };
export const committeeUrl = (id, cycle) => "https://www.fec.gov/data/committee/" + id + "/?cycle=" + cycle;
export const candidateUrl = (id, cycle) => "https://www.fec.gov/data/candidate/" + id + "/?cycle=" + cycle;
