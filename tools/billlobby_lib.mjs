// The lobbying trail of a bill: Lobbying Disclosure Act reports (lda.gov, keyless public API, U.S. Government work) whose lobbying
// activity names the bill by its number. tools/refresh_billlobby.mjs asks lda.gov a few bills at a time; this file builds the
// questions, checks that a filing really names the bill (the API's text search is loose) and keeps only what the card shows.
//
// What it is and is not:
// - A filing says an organization paid (or spent, when it lobbies for itself) to lobby on issues that include this bill in that
//   quarter. It does not say for or against, and the amount covers every issue on that report, not this bill alone. The card says so.
// - Only organizations are kept: the client and the lobbying firm (registrant), as filed. Lobbyists' own names, the contact name and
//   telephone, the person who posted the report and street addresses are never kept.
// - Every bill is asked the same questions, whatever its sponsor's party.

// how a filer may write each bill's number (the API's text search gets each spelling; the check below decides)
const SPELL = { hr: ["H.R.", "HR"], s: ["S."], hjres: ["H.J.Res.", "HJRES"], sjres: ["S.J.Res.", "SJRES"] };
export const LOBBY_TYPES = Object.keys(SPELL);
export const queriesFor = (type, n) => (SPELL[type] || []).map((p) => p + " " + n);

// does this text name the bill? The number must stand alone (H.R. 23 is not H.R. 2347), and other kinds of measure with the same
// number do not count: for an H.R. or an S., resolutions (H.Res., H.J.Res., H.Con.Res. and the Senate ones) are blanked out first.
const OTHER = /(?<![A-Za-z])(?:H|S)\.?\s?(?:J\.?\s?|Con\.?\s?)?Res\.?\s?\d+/gi;
export function namesBill(text, type, n) {
  const N = String(n) + "(?!\\d)";
  const re = {
    hr: new RegExp("(?<![A-Za-z.])H\\.?\\s?R\\.?\\s?" + N, "i"),
    s: new RegExp("(?<![A-Za-z.])S\\.?\\s?" + N),
    hjres: new RegExp("(?<![A-Za-z.])H\\.?\\s?J\\.?\\s?Res\\.?\\s?" + N, "i"),
    sjres: new RegExp("(?<![A-Za-z.])S\\.?\\s?J\\.?\\s?Res\\.?\\s?" + N, "i"),
  }[type];
  if (!re) return false;
  const t = String(text || "");
  return re.test(type === "hr" || type === "s" ? t.replace(OTHER, " ") : t);
}

const clean = (s) => String(s || "").replace(/\s+/g, " ").trim();
const PERIOD = { first_quarter: "Q1", second_quarter: "Q2", third_quarter: "Q3", fourth_quarter: "Q4", mid_year: "H1", year_end: "H2" };

// one lda.gov filing -> [client, registrant, year, period, amount, issue codes, filing uuid], or null when no activity on it names
// the bill or it falls before the Congress began. Amount: income (a firm paid by a client) or expenses (an organization lobbying for
// itself), whole dollars, or null when the filer reported under the threshold.
export function reduceFiling(f, type, n, fromYear) {
  if (!f || !/^[0-9a-f-]{36}$/.test(f.filing_uuid || "") || (+f.filing_year || 0) < fromYear) return null;
  const acts = (f.lobbying_activities || []).filter((a) => namesBill(a.description, type, n));
  if (!acts.length) return null;
  const amt = f.income != null ? Math.round(+f.income) : f.expenses != null ? Math.round(+f.expenses) : null;
  return [clean(f.client && f.client.name), clean(f.registrant && f.registrant.name), +f.filing_year, PERIOD[f.filing_period] || clean(f.filing_type),
    Number.isFinite(amt) ? amt : null, [...new Set(acts.map((a) => clean(a.general_issue_code)).filter(Boolean))].join(" "), f.filing_uuid];
}

// one bill's record from its filings: newest first, one row per filing (an amended report replaces nothing here: both are public
// filings, and each is linked), with counts of filings and distinct clients
export function billRecord(rows, max = 60) {
  const seen = new Set(), out = [];
  for (const r of rows) if (r && !seen.has(r[6])) { seen.add(r[6]); out.push(r); }
  const q = { Q1: 1, H1: 2, Q2: 2, Q3: 3, Q4: 4, H2: 4 };
  out.sort((a, b) => b[2] - a[2] || (q[b[3]] || 0) - (q[a[3]] || 0) || a[0].localeCompare(b[0]));
  return { nf: out.length, nc: new Set(out.map((r) => r[0])).size, rows: out.slice(0, max) };
}

export const filingUrl = (uuid) => "https://lda.gov/filings/public/filing/" + uuid + "/print/";
// newest first, and only reports posted since this Congress began (the API's own order is oldest first, back to 1999)
export const searchUrl = (q, fromYear) => "https://lda.gov/api/v1/filings/?filing_specific_lobbying_issues=" + encodeURIComponent(q) +
  "&filing_dt_posted_after=" + fromYear + "-01-01&ordering=-dt_posted&page_size=25";

// which bills to ask about this run: only bills that have moved past introduction and committee referral (reported or further),
// never asked first, then the longest since asked; a bill that changed stage since it was last asked is asked again first
export function pickBills(bills, state, now, budget, recheckDays = 7) {
  const MOVED = new Set(["reported", "passed-h", "passed-s", "passed-both", "president", "law", "vetoed", "failed"]);
  const due = bills.filter((b) => LOBBY_TYPES.includes(b.type) && MOVED.has(b.stage)).map((b) => {
    const s = state[b.id];
    const age = s && s.at ? (now - Date.parse(s.at)) / 864e5 : Infinity;
    return { b, pri: !s ? 0 : s.stage !== b.stage ? 1 : age >= recheckDays ? 2 : 9, age };
  }).filter((x) => x.pri < 9).sort((a, b) => a.pri - b.pri || b.age - a.age || a.b.id.localeCompare(b.b.id));
  const out = []; let used = 0;
  for (const x of due) { const c = queriesFor(x.b.type, x.b.num).length; if (used + c > budget) break; out.push(x.b); used += c; }
  return out;
}
