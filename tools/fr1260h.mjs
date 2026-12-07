// The DoD Section 1260H list as the Federal Register prints it (govinfo.gov HTML of the notice): clean the page text and read
// each listed company, its named subsidiaries and the Department's stated basis. Used by tools/refresh_cnpresence.mjs; tested
// by tests/presence_1260h.test.mjs.
const clip = (s, n = 300) => { const t = String(s == null ? "" : s).replace(/\s+/g, " ").trim(); return t.length > n ? t.slice(0, n - 1) + "…" : t; };
export const normName = (s) => String(s || "").toLowerCase().replace(/&/g, " and ").replace(/\b(co|company|corp|corporation|ltd|limited|inc|group|holdings?|the)\b/g, "").replace(/[^a-z0-9]/g, "");
/** govinfo.gov HTML of a Federal Register notice to plain text with bullets kept and page breaks marked. */
export const cleanFr = (html) => html
  .replace(/<bullet>/gi, "\u2022").replace(/<[^>]+>/g, "").replace(/&#160;|&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
  .replace(/&#39;|&#x27;/g, "'").replace(/&quot;/g, '"').replace(/``|''/g, '"').replace(/\n\s*\[\[Page \d+\]\]\s*\n/g, "\n\n\u0001\n\n")
  /* every basis bullet ends with its statute citation, "...(I))." or "...(A))."; a company name can follow on the very next
     line with no blank line between (COSCO SHIPPING, China Unicom in the June 2026 list), so break the paragraph there */
  .replace(/(\)\)\.)[ \t]*\n(?=[A-Z0-9])/g, "$1\n\n")
  /* and a basis bullet can start on the line right after its company's name: a bullet always starts a paragraph */
  .replace(/\n([ \t]*\u2022)/g, "\n\n$1");
/** Splits "A, B (C), and D" at commas outside parentheses. */
export function splitTop(s) {
  const out = []; let d = 0, f = "";
  for (const ch of s) { if (ch === "(") d++; if (ch === ")") d--; if (ch === "," && d === 0) { out.push(f); f = ""; } else f += ch; }
  out.push(f);
  /* "X Co., Ltd." and "SMIC, Americas" split at their own comma: a piece that is only a company suffix or a region joins the
     name before it */
  const names = [];
  for (const x of out.map((y) => y.trim().replace(/^and\s+/i, "").trim()).filter(Boolean)) {
    if (names.length && /^(Ltd|Limited|Inc|LLC|L\.L\.C|PLC|Co|Corp|S\.A|GmbH|B\.V|Pte\.? Ltd|Americas?|USA|Europe)\.?(\s*\([^()]*\))?$/i.test(x)) names[names.length - 1] += ", " + x;
    else names.push(x);
  }
  return names;
}
export function parse1260h(text) {
  const start = text.search(/in accordance with\s+section 1260H:/i);
  if (start < 0) throw new Error("1260H notice: list start not found");
  let end = text.search(/previously listed\s+entities should be removed|The list of entities designated as/i);
  if (end < start) end = text.length;
  const removedBefore = end < text.length && /previously listed/i.test(text.slice(end, end + 40))
    ? text.slice(end, text.length).split(/\n\s*\n/)[1] || "" : "";
  /* a page break (marked \u0001 by frText) splits a heading or a sentence in two: join the halves unless the first ended a
     sentence and the second starts a new bullet or company; a half that opens with "(" or lower case always joins */
  const chunks = text.slice(start, end).split(/\n\s*\n/).slice(1), paras = [];
  let joinNext = false;
  for (let c of chunks) {
    const brk = c.includes("\u0001"); c = c.replace(/\u0001/g, " ").replace(/\s+/g, " ").trim();
    if (!c) { if (brk) joinNext = true; continue; }
    const prev = paras[paras.length - 1];
    if ((joinNext || brk) && prev && !c.startsWith("\u2022") && (!/\.$/.test(prev) || /^[a-z(]/.test(c))) paras[paras.length - 1] = prev + " " + c;
    else paras.push(c);
    joinNext = false;
  }
  const rows = [];
  for (const p of paras) {
    if (p.startsWith("\u2022")) { const r = rows[rows.length - 1]; if (r) r.basis = clip((r.basis ? r.basis + " " : "") + p.slice(1).trim(), 600); continue; }
    if (/^The Deputy Secretary/i.test(p)) break;
    let head = p, subs = [];
    const m = /\(and [^:]*?subsidiar(?:y|ies)[^:]*:\s*([\s\S]*)\)\s*$/i.exec(head);
    if (m) { subs = splitTop(m[1]); head = head.slice(0, m.index).trim(); }
    const ab = /\(([^()]+)\)\s*$/.exec(head), plain = ab ? head.slice(0, ab.index).trim() : head;
    if (plain.length < 3 || plain.length > 200) continue;
    rows.push({ id: normName(plain).slice(0, 40), name: head, plain, aliases: [ab && ab[1], ...subs.map((x) => x.replace(/\s*\([^()]*\)\s*$/, ""))].filter(Boolean).join(";"), subs, countries: "CN" });
  }
  return { rows, removedText: removedBefore };
}
