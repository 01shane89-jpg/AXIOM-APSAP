// Team claim watch (weekly firsts 2026-12-07, Shane picked "Claim watch for teams"): a team seat pins one claim ledger
// (data/live/ledger/<cc>.js, tools/claim_ledger.mjs, rules ledger-v1) and every member who switches its alerts on is told when
// the evidence around that claim changes state. Keyword alerts (Dataminr, Meltwater) and claim-repeat finders (Full Fact AI)
// say "a report mentions X"; this says "the record around this one claim moved": a new official line, the first headline
// disputing it, a figure that changed, the story going quiet, coming back, or leaving OSAP's 30-day follow.
//
// Pure: no network, no clock of its own (now is passed in). Rules "cwatch-v1". What it compares is a small snapshot of the
// ledger, kept in the push job's state (the Actions cache, never the repo), so a change is told once.
//
// Doctrine: every line is a source's claim; OSAP never rules a claim true or false; "dispute" is the ledger's word match, not a
// judgment; a quiet story is "no new report OSAP holds", never "over". Headline text is data: it is cut to one short line and
// nothing in it is followed.
export const RULES = "cwatch-v1";
export const QUIET_H = 72;            // the ledger's own end-of-chain silence (ledger-v1): no new report for 3 days
const KEEP = 300;                     // row keys kept per kind, newest first (a ledger keeps far fewer rows)
export const LEDGER_ID = /^ldg-[0-9a-f]{12}$/;
// SILENT ZERO (nightly audit 11 Dec 2026, team claim watch family): the ledgers are rebuilt every 15 minutes (refresh-flood.yml).
// A country ledger file older than this is stale: comparing it would tell a team "no new report for 3 days" when it is OSAP's own
// ledger build that stopped. A stale or unreadable file is not compared; the watch counts as unchecked until a fresh file comes.
export const LEDGER_STALE_H = 3;

const ms = (d) => Date.parse(String(d || "").slice(0, 16).replace(" ", "T") + "Z");
const one = (s, n) => String(s == null ? "" : s).replace(/<\/?[a-z][^>]*>/gi, " ").replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, n);
const rowKey = (r) => String(r[4] || "") + "|" + String(r[3] || "");

/** The ledger with this id in a country file's object (window.OSAP_LEDGER), or null. */
export function findLedger(file, id) {
  if (!file || !Array.isArray(file.ledgers) || !LEDGER_ID.test(String(id || ""))) return null;
  return file.ledgers.find((l) => l && l.id === id) || null;
}

/** Hours since a country ledger file was built (its "asof"), or Infinity when it has none or cannot be read. */
export function ledgerAgeH(file, now) {
  const t = ms(file && file.asof);
  return isFinite(t) ? Math.max(0, (now - t) / 36e5) : Infinity;
}

/** -> reasons (plain lines, watch ids and counts only) the claim part of a push run counts as a silent zero; [] when it did its
    job. `checked`: watches compared this run; `unread`/`stale`: counts not compared; `miss`: { watch id: unchecked since }. */
export function claimSilent(list, checked, unread, stale, miss, now, h = 6) {
  const why = [];
  if (!list || !list.length) return why;
  if (!checked && (unread || stale)) why.push(`claims: no claim ledger could be compared (${unread} unreadable, ${stale} stale over ${LEDGER_STALE_H} h)`);
  const late = Object.entries(miss || {}).filter(([, t]) => now - t >= h * 36e5).map(([id]) => id);
  if (late.length) why.push(`claims: ${late.length} claim watch(es) unchecked for ${h}+ h: ${late.slice(0, 8).join(", ")}${late.length > 8 ? ", ..." : ""}`);
  return why;
}

/** A ledger -> what the watch remembers: official and dispute row keys, each figure's latest value, the newest report time,
    and whether the story is quiet (no report for QUIET_H hours at `now`). */
export function snapshot(l, now) {
  const rows = (l && Array.isArray(l.rows) ? l.rows : []).filter(Array.isArray);
  const keys = (c) => rows.filter((r) => String(r[7] || "").indexOf(c) >= 0).sort((a, b) => (ms(b[3]) || 0) - (ms(a[3]) || 0)).slice(0, KEEP).map(rowKey);
  const figs = {};
  for (const fg of (l && l.figs) || []) {
    const steps = (Array.isArray(fg) && Array.isArray(fg[2]) ? fg[2] : []).filter((x) => Array.isArray(x) && isFinite(+x[0]));
    if (!steps.length || !fg[1]) continue;
    const last = steps[steps.length - 1];
    figs[one(fg[1], 60)] = { v: +last[0], i: last[1] };
  }
  let last = ms(l && l.d);
  for (const r of rows) { const t = ms(r[3]); if (isFinite(t) && (!isFinite(last) || t > last)) last = t; }
  return { v: 1, rules: RULES, off: keys("o"), dis: keys("d"), figs, last: isFinite(last) ? new Date(last).toISOString().slice(0, 16) + "Z" : "",
    quiet: isFinite(last) && now - last >= QUIET_H * 36e5, n: rows.length };
}

function rowLine(r) { return one(r[5], 160) + " (" + one(r[0], 50) + ", " + String(r[3] || "").slice(0, 16).replace("T", " ") + "Z)"; }
function rowsBy(l, keys) {
  const want = new Set(keys), out = [];
  for (const r of (l && l.rows) || []) if (Array.isArray(r) && want.has(rowKey(r))) out.push(r);
  return out.sort((a, b) => (ms(b[3]) || 0) - (ms(a[3]) || 0));
}

/** What changed between the remembered snapshot `prev` and now. `l` is the ledger now (null: OSAP no longer follows it).
    Returns [{ kind, text }] in a fixed order; [] when nothing changed or on the first look (prev null: noted only). */
export function changes(prev, l, now) {
  if (!prev) return [];
  if (!l) return prev.gone ? [] : [{ kind: "gone", text: "OSAP no longer follows this story: no report joined it for 3 days and it left the 30-day follow, or the ledger was rebuilt. Your pin stays until someone removes it." }];
  const cur = snapshot(l, now), out = [];
  if (prev.quiet && !cur.quiet && cur.last !== prev.last) {
    const newest = ((l.rows || []).filter(Array.isArray).sort((a, b) => (ms(b[3]) || 0) - (ms(a[3]) || 0)))[0];
    const days = Math.max(3, Math.round((ms(cur.last) - ms(prev.last)) / 864e5));
    out.push({ kind: "back", text: "Back in the news after about " + days + " days with no report OSAP holds" + (newest ? ": " + rowLine(newest) : ".") });
  }
  const seenOff = new Set(prev.off || []), newOff = cur.off.filter((k) => !seenOff.has(k));
  if (newOff.length) {
    const r = rowsBy(l, newOff);
    if (r.length) out.push({ kind: "official", text: "New official line (a claim, not established fact): " + rowLine(r[0]) + (r.length > 1 ? " · and " + (r.length - 1) + " more" : "") });
  }
  const seenDis = new Set(prev.dis || []), newDis = cur.dis.filter((k) => !seenDis.has(k));
  if (newDis.length) {
    const r = rowsBy(l, newDis);
    if (r.length) out.push({ kind: "dispute", text: ((prev.dis || []).length ? r.length + " new headline" + (r.length === 1 ? "" : "s") + " with dispute words: " : "First headline with dispute words (a word match, not a judgment): ") + rowLine(r[0]) });
  }
  for (const [label, f] of Object.entries(cur.figs)) {
    const p = (prev.figs || {})[label];
    if (p && p.v !== f.v) {
      const r = (l.rows || [])[f.i];
      out.push({ kind: "figure", text: label + ": now " + f.v + " (was " + p.v + ")" + (Array.isArray(r) ? ", from " + one(r[0], 50) + ", " + String(r[3] || "").slice(0, 16).replace("T", " ") + "Z" : "") + ". A changed figure can be new information, a correction or another event joined by mistake." });
    }
  }
  if (cur.quiet && !prev.quiet) out.push({ kind: "quiet", text: "No new report OSAP holds for 3 days (latest " + cur.last.replace("T", " ") + "). That is not the same as over: OSAP keeps following for up to 30 days and tells you if it comes back." });
  return out;
}

/** The snapshot to keep after a look: the ledger's now, or the old one marked gone. */
export function remember(prev, l, now) {
  if (l) return snapshot(l, now);
  // a pin whose ledger had already left on the first look: remembered as gone, so it is not "first check" on every run forever
  return prev ? { ...prev, gone: true } : { v: 1, rules: RULES, off: [], dis: [], figs: {}, last: "", quiet: false, n: 0, gone: true };
}

/** One alert for a pinned claim: at most `max` changes spelled out, then "and N more". */
export function compose(w, ch, link, max = 3) {
  const shown = ch.slice(0, max), more = ch.length - shown.length;
  return {
    title: one("Team claim watch: " + (w.title || w.name || "a claim"), 120),
    message: shown.map((c) => "· " + c.text).join("\n").slice(0, 900) + (more > 0 ? "\n· and " + more + " more change" + (more === 1 ? "" : "s") : "") +
      "\nSources' claims, not verified. OSAP does not rule a claim true or false. Tap to open the claim ledger.",
    click: link, tags: ["osap"], priority: ch.some((c) => c.kind === "official" || c.kind === "dispute" || c.kind === "back") ? 4 : 3,
  };
}
