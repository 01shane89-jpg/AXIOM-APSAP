// Follow a claim to its source document (rules srcdoc-v1), the pure parts plus the guarded fetch. Owner 2026-12-23: "we need to
// change OSAP's rules to be able to follow the actual claim trail" and "make sure that this ability goes into the OSAP software so
// a human can use it". Used by netlify/functions/osap-source-docs.mjs; the page is assets/osap-source-docs.js.
//
// A claim trail made of headlines stops at what outlets said a document says. This lets an analyst, by hand:
//   1. search official collections for the document (COLLECTIONS: company filings, U.S. rules and notices, Congress and its
//      committees, hearing transcripts by others, UK Parliament);
//   2. open one, or any public address they paste, and see only the passages that hold their words, with the page number in a PDF;
//   3. record what they read. That record is the analyst's own reading and stays on the page side; nothing here rates a claim.
// What comes back is a pointer plus short passages, never the whole document, with the SHA-256 of the bytes read and the time, so
// a reading can be checked against the same version later. A document is the record it is: it does not settle the claim by itself.
//
// Left out on purpose: court dockets and insider-trading forms (EDGAR 3, 4, 5, 144), whose captions and filers name private people.
import { lookup as dnsLookup } from "node:dns/promises";
import { createHash } from "node:crypto";
import http from "node:http";
import https from "node:https";
import zlib from "node:zlib";
import { Readable } from "node:stream";
import { checkable, privateAddr } from "./link_health.mjs";
import { SEC_UA } from "./sec_ua.mjs";
import { CLIENT, isUs } from "./client_name.mjs";
import { newest as newestArticles, HOURS as NEWEST_HOURS } from "./newest_lib.mjs";

export const RULES = "srcdoc-v1";
export const MAX_Q = 120, PER = 8, SEARCH_MS = 9000, READ_MS = 15000, MAX_DOC = 25 * 1024 * 1024, MAX_HOPS = 4;
export const MAX_PASSAGES = 30, SPAN = 320, MAX_PASSAGE = 1400;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/* ---------- words ---------- */
/** The analyst's words: "quoted phrases" stay whole. At most 6, each 2 to 60 characters; null when none is usable. */
export function parseWords(q) {
  const s = String(q || "").replace(/[\u201c\u201d]/g, '"').replace(/[\u0000-\u001f]/g, " ").slice(0, MAX_Q), out = [];
  for (const m of s.matchAll(/"([^"]+)"|([^\s"]+)/g)) {
    const w = (m[1] || m[2]).replace(/[()[\]{}<>\\:*?^~|]/g, " ").replace(/\s+/g, " ").trim().slice(0, 60);
    if ((w.match(/[\p{L}\p{N}]/gu) || []).length >= 2 && !out.some((x) => x.toLowerCase() === w.toLowerCase())) out.push(w);
  }
  return out.length ? out.slice(0, 6) : null;
}
/** The words to count inside a document. Two to four words typed side by side without quotes are counted as one phrase too, first:
 *  "grand" and "jury" can each be in a report ("TRIAL BY JURY") that never says "grand jury" (found on a real filing, 23 Dec 2026). */
export function countWords(q) {
  const words = parseWords(q); if (!words) return null;
  const runs = String(q).replace(/[\u201c\u201d]/g, '"').slice(0, MAX_Q).split(/"[^"]*"|"/).map((r) => (parseWords(r) || []).join(" ")).filter((r) => { const n = r.split(" ").length; return n > 1 && n < 5; });
  return [...new Set([...runs, ...words])];
}
const asQuery = (words) => words.map((w) => (/[^\p{L}\p{N}]/u.test(w) ? '"' + w + '"' : w)).join(" ");

/* ---------- text and passages ---------- */
const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", rsquo: "\u2019", lsquo: "\u2018", rdquo: "\u201d", ldquo: "\u201c", mdash: "\u2014", ndash: "\u2013", hellip: "\u2026", sect: "\u00a7", pound: "\u00a3", euro: "\u20ac" };
export function decode(s) {
  return String(s).replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|([a-z]{2,8}));/gi, (m, d, h, n) => {
    if (n) return ENT[n.toLowerCase()] ?? m;
    const c = d ? +d : parseInt(h, 16); return c > 0 && c <= 0x10ffff && !(c >= 0xd800 && c <= 0xdfff) ? String.fromCodePoint(c) : " ";
  });
}
/** A web page or filing as plain text: blocks become line breaks, scripts, styles and the hidden iXBRL header are dropped. */
export function htmlText(h) {
  let s = cut(String(h), /<!--/g, () => /-->/g);
  s = cut(s, /<(script|style|noscript|template|svg|ix:header)\b/gi, (m) => new RegExp("</" + m[1] + "\\s*>", "gi"));
  // a "<" with no ">" after it is text: cut off here, so the tag patterns below never search a hostile page to its end again and again
  const last = s.lastIndexOf(">") + 1, rest = s.slice(last);
  return (decode(s.slice(0, last)
    .replace(/<\/?(?:p|div|br|li|ul|ol|tr|table|h[1-6]|section|article|header|footer|blockquote|dd|dt|hr)\b[^>]*>/gi, "\n").replace(/<\/t[dh]\s*>/gi, " \u00b7 ").replace(/<[^>]*>/g, "")) + decode(rest))
    .replace(/\r/g, "").replace(/[ \t\u00a0\u200b]+/g, " ").replace(/ *\n */g, "\n").replace(/\n{2,}/g, "\n\n").trim();
}
// what lies between an opening and its closing mark, taken out in one pass; an opening that never closes is left as it is
function cut(s, open, close) {
  const dead = new Set(); let out = "", at = 0, m;
  while ((m = open.exec(s))) {
    const k = (m[1] || "").toLowerCase(); if (dead.has(k)) continue;
    const c = close(m); c.lastIndex = open.lastIndex; const e = c.exec(s);
    if (!e) { dead.add(k); continue; }
    out += s.slice(at, m.index) + " "; at = open.lastIndex = c.lastIndex;
  }
  return out + s.slice(at);
}
export const titleOf = (h) => { const m = /<title[^>]{0,200}>([\s\S]{0,1000}?)<\/title>/i.exec(String(h).slice(0, 2e5)); return m ? decode(m[1]).replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim().slice(0, 300) : ""; };

/** The documents a web page links to: its PDF links, with the words of the link. Up to 20, each once, public https addresses only. */
export function docLinks(h, base) {
  const out = [], seen = new Set(), s = String(h);
  for (const m of s.matchAll(/<a\b[^>]{0,600}?\bhref\s*=\s*(?:"([^"]{1,1000})"|'([^']{1,1000})')[^>]{0,600}>/gi)) {
    let u; try { u = new URL(decode(m[1] || m[2]), base); } catch { continue; }
    u.hash = ""; if (u.protocol === "http:" && u.host === new URL(base).host) u.protocol = "https:"; // docs.house.gov writes its own links as http
    if (u.host === "docs.house.gov" && /-(Bio|TTF)-/i.test(u.pathname)) continue; // a witness's biography and disclosure form: personal details, not testimony
    if (u.protocol !== "https:" || !/\.pdf$/i.test(u.pathname) || seen.has(u.href)) continue; seen.add(u.href);
    const at = m.index + m[0].length, end = s.slice(at, at + 600).search(/<\/a/i); let name = u.pathname.split("/").pop(); try { name = decodeURIComponent(name); } catch { /* kept as it is */ }
    const t = end < 0 ? "" : decode(s.slice(at, at + end).replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();
    out.push({ u: u.href, t: (/^(here|link|read more|pdf|download|view)?\.?$/i.test(t) ? name : t + " (" + name + ")").slice(0, 200) }); if (out.length >= 20) break;
  }
  return out;
}

/** Some PDFs (Word exports, as the U.S. House's transcripts are) store joined letters under the wrong character: "tesƟmony",
 *  "leŌ", "wriƩen". Put back only next to a lower-case letter, so a real capital Ō in a name stays. */
export function unjoin(s) {
  return String(s).replace(/[\ufb00-\ufb06]/g, (c) => c.normalize("NFKC")).replace(/(?<=\p{Ll})[\u019f\u01a9\u014c]|[\u019f\u01a9](?=\p{Ll})/gu, (c) => ({ "\u019f": "ti", "\u01a9": "tt", "\u014c": "ft" })[c]);
}
const reEsc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** Matches a word at a word start in any case ("subpoena" finds "Subpoenas"); a phrase across line breaks and curly quotes. The
 *  document viewer (assets/osap-find.js) counts by these same rules, and tests/docview.test.mjs holds the two together. */
const UNSPACED = /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u;   // written without spaces between words, so a word start can't be told
export function wordRe(w) {
  const body = w.split(/\s+/).map((x) => reEsc(x).replace(/['\u2019]/g, "['\u2019]")).join("\\s+");
  return new RegExp((UNSPACED.test(w) ? "" : "(?<![\\p{L}\\p{N}])") + body, "giu");
}
/**
 * The passages of a document that hold the analyst's words. pages: [text] (one entry for a web page, one per page of a PDF).
 * Returns { counts: { word: n }, total, passages: [{ page, text, words }] }: passages holding the most different words first,
 * then in document order. Overlapping passages are joined, up to MAX_PASSAGE characters.
 */
export function passages(pages, words, max = MAX_PASSAGES) {
  const counts = Object.fromEntries(words.map((w) => [w, 0])), out = [];
  pages.forEach((text, pi) => {
    const hits = [];
    for (const w of words) for (const m of text.matchAll(wordRe(w))) { counts[w]++; hits.push([m.index, m.index + m[0].length, w]); }
    hits.sort((a, b) => a[0] - b[0]);
    let cur = null;
    const push = () => { if (cur) out.push(clip(text, cur, pi)); cur = null; };
    for (const [a, b, w] of hits) {
      const s = Math.max(0, a - SPAN), e = Math.min(text.length, b + SPAN);
      if (cur && s <= cur.e && e - cur.s <= MAX_PASSAGE) { cur.e = e; cur.w.add(w); }
      else { push(); cur = { s, e, w: new Set([w]) }; }
    }
    push();
  });
  const order = out.map((p, i) => ({ p, i })).sort((x, y) => y.p.words.length - x.p.words.length || x.i - y.i);
  return { counts, total: out.length, passages: order.slice(0, max).map((x) => x.p) };
}
// start and end a passage at a sentence or line end when one is near, and mark a cut with an ellipsis
function clip(text, c, pi) {
  let { s, e } = c;
  if (s > 0) { const m = /(?:[.!?]["\u201d\u2019)]?\s+|\n)(?=\S)/.exec(text.slice(s, s + SPAN / 2)); if (m) s += m.index + m[0].length; else { while (s < e && /\S/.test(text[s])) s++; } }
  if (e < text.length) { const tail = text.slice(e - SPAN / 2, e), k = Math.max(tail.lastIndexOf(". "), tail.lastIndexOf(".\n"), tail.lastIndexOf("\n\n")); if (k >= 0) e = e - tail.length + k + 1; else { while (e > s && /\S/.test(text[e - 1])) e--; } }
  const t = text.slice(s, e).replace(/\s+/g, " ").trim();
  return { page: pi + 1, text: (c.s > 0 && s === c.s ? "\u2026 " : "") + t + (e < text.length && !/[.!?]["\u201d\u2019)]?$/.test(t) ? " \u2026" : ""), words: [...c.w] };
}

/* ---------- whose address is it ---------- */
/** A plain label for a host. "official" means a government, parliament, court, regulator or intergovernmental address by its
 *  domain; it says whose site it is, never that what it says is so. */
export function hostKind(u) {
  let h; try { h = new URL(u).hostname.toLowerCase(); } catch { return "unknown"; }
  if (/(^|\.)(gov|mil|int)$/.test(h) || /(^|\.)(gov|gob|gub|gouv|gov?t|go|gc|mil|parliament|admin|bund)\.[a-z]{2}$/.test(h) || /\.(gov|gob|gouv|go|govt|parliament|mil)\.[a-z]{2}$/.test(h) ||
    /(^|\.)(europa\.eu|un\.org|iaea\.org|parliament\.uk|gouv\.fr|bund\.de|bundestag\.de|admin\.ch|canada\.ca|icj-cij\.org|worldbank\.org|imf\.org)$/.test(h)) return "official";
  return "other";
}

/** May OSAP show the whole document here, not only passages? Only for sites that let anyone reuse what they publish: the U.S. government
 *  (federal works carry no copyright), the UK government and Parliament (their open licences) and the European Union (free reuse
 *  with the source named). Every other site keeps passages and its link (owner 17 Nov 2026: full text only where reuse is free). */
export function showsWhole(u) {
  let h; try { const x = new URL(u); if (x.protocol !== "https:" && x.protocol !== "http:") return false; h = x.hostname.toLowerCase(); } catch { return false; }
  return /(^|\.)(gov|mil)$/.test(h) || /(^|\.)(gov\.uk|parliament\.uk|europa\.eu)$/.test(h);
}

/* ---------- the collections ---------- */
const d10 = (d) => String(d || "").slice(0, 10);
const txt = (s, n = 300) => decode(String(s || "").replace(/<[^>]*>/g, "")).replace(/\s+/g, " ").trim().slice(0, n);
const PRIVATE_FORMS = /^(3|4|5|144)(\/A)?$/;
/** EDGAR hits -> items; "Acme Corp (ACME) (CIK 0000123456)" -> "Acme Corp (ACME)" */
export function edgarItems(j) {
  const seen = new Set(), out = [];
  for (const h of (j && j.hits && j.hits.hits) || []) {
    const s = h._source || {}, adsh = String(s.adsh || ""), cik = String((s.ciks || [])[0] || "").replace(/^0+/, ""), file = String(h._id || "").split(":")[1] || "";
    if (!/^\d{10}-\d{2}-\d{6}$/.test(adsh) || !/^\d+$/.test(cik) || !/^[\w.\-]+\.(html?|txt|pdf)$/i.test(file) || PRIVATE_FORMS.test(s.form || "")) continue;
    const u = `https://www.sec.gov/Archives/edgar/data/${cik}/${adsh.replace(/-/g, "")}/${file}`;
    if (seen.has(u)) continue; seen.add(u);
    const who = txt((s.display_names || [])[0], 120).replace(/\s*\(CIK \d+\)\s*$/, "").replace(/\s+/g, " ");
    out.push({ title: who + ": " + txt(s.form, 20) + (s.file_type && s.file_type !== s.form ? ", " + txt(s.file_type, 30) : ""), kind: "Company filing", who, date: d10(s.file_date),
      u, read: u, cik, note: s.period_ending ? "Period or event date " + d10(s.period_ending) : "" });
  }
  return out;
}
export function fedregItems(j) {
  return ((j && j.results) || []).filter((r) => r && /^https:\/\/www\.federalregister\.gov\//.test(r.html_url || "")).map((r) => {
    const n = String(r.document_number || ""), d = d10(r.publication_date);
    // the Federal Register site turns automatic readers away; GovInfo, the government's own publisher, serves the same text
    return { title: txt(r.title), kind: "U.S. " + txt(r.type || "notice", 40).toLowerCase(), who: ((r.agencies || []).map((a) => a && (a.name || a.raw_name)).filter(Boolean).map((x) => txt(x, 80)).join(", ")).slice(0, 200), date: d,
      u: r.html_url, read: /^[\w-]+$/.test(n) && DAY.test(d) ? `https://www.govinfo.gov/content/pkg/FR-${d}/html/${n}.htm` : r.html_url, note: txt(r.excerpts || r.abstract, 400) };
  });
}
// these five together are a query GovInfo answers (checked live 23 Dec 2026); with PLAW, GAOREPORTS and DCPD added it answers 500
const GI = { CREC: "Congressional Record", CHRG: "Congressional hearing", CRPT: "Congressional report", CPRT: "Committee print", BILLS: "Bill text" };
// presidential documents answer to CPD (the DCPD of their file names finds nothing); checked live 28 Dec 2026
const PD = { CPD: "Presidential document", USCODE: "U.S. Code" }, GOV = { ...GI, ...PD };
const govSearch = (codes) => ({ words, from, to, key }) => ["https://api.govinfo.gov/search", { method: "POST", headers: { accept: "application/json", "content-type": "application/json", "x-api-key": key || "DEMO_KEY", "user-agent": CLIENT },
  body: JSON.stringify({ query: asQuery(words) + (from || to ? ` AND publishdate:range(${from || "1994-01-01"},${to || "2100-01-01"})` : "") + " AND collection:(" + Object.keys(codes).join(" OR ") + ")", pageSize: 20, offsetMark: "*", sorts: [{ field: "relevancy", sortOrder: "DESC" }] }) }];
export function govinfoItems(j) {
  return ((j && j.results) || []).filter((r) => r && Object.hasOwn(GOV, r.collectionCode) && /^[\w.-]+$/.test(r.packageId || "") && (!r.granuleId || /^[\w.-]+$/.test(r.granuleId))).map((r) => {
    const g = r.granuleId || r.packageId;
    return { title: txt(r.title), kind: GOV[r.collectionCode], who: txt((r.governmentAuthor || []).join(", "), 200), date: d10(r.dateIssued),
      u: "https://www.govinfo.gov/app/details/" + r.packageId + (r.granuleId ? "/" + r.granuleId : ""), read: `https://www.govinfo.gov/content/pkg/${r.packageId}/html/${g}.htm`, note: r.collectionCode === "USCODE" ? "The law as it stood in this edition: check for later changes." : "" };
  });
}
export function hansardItems(j) {
  const out = [], seen = new Set();
  for (const [k, kind] of [["Contributions", "UK Parliament, spoken"], ["WrittenStatements", "UK written statement"], ["WrittenAnswers", "UK written answer"]]) for (const r of (j && j[k]) || []) {
    const id = String(r.DebateSectionExtId || ""), d = d10(r.SittingDate), house = r.House === "Lords" ? "Lords" : "Commons";
    if (!/^[0-9A-Fa-f-]{8,40}$/.test(id) || !DAY.test(d)) continue;
    const c = /^[0-9A-Fa-f-]{8,40}$/.test(r.ContributionExtId || "") ? r.ContributionExtId : "", key = id + c; if (seen.has(key)) continue; seen.add(key);
    out.push({ title: txt(r.DebateSection) || kind, kind, who: txt(r.AttributedTo || r.MemberName, 160), date: d,
      u: `https://hansard.parliament.uk/${house}/${d}/debates/${id}/x${c ? "#contribution-" + c : ""}`, read: `https://hansard-api.parliament.uk/debates/debate/${id}.json`, note: txt(r.ContributionTextFull || r.ContributionText, 500) });
  }
  return out;
}
/* ---------- the Congress committees' own sites, and transcripts by others (owner 2026-12-23: what a trail needs and OSAP can't get
   from inside is built so it can). GovInfo publishes a hearing months later; a committee posts its letters, testimony and interview
   transcripts within days. These committees' sites run software with an open search of their own (checked live 23 Dec 2026). */
export const COMMITTEES = {
  "democrats-foreignaffairs.house.gov": "House Foreign Affairs, minority", "homeland.house.gov": "House Homeland Security", "waysandmeans.house.gov": "House Ways and Means", "intelligence.house.gov": "House Intelligence",
  "www.appropriations.senate.gov": "Senate Appropriations", "www.banking.senate.gov": "Senate Banking", "www.budget.senate.gov": "Senate Budget", "www.commerce.senate.gov": "Senate Commerce", "www.energy.senate.gov": "Senate Energy",
  "www.epw.senate.gov": "Senate Environment and Public Works", "www.finance.senate.gov": "Senate Finance", "www.hsgac.senate.gov": "Senate Homeland Security", "www.indian.senate.gov": "Senate Indian Affairs",
  "www.intelligence.senate.gov": "Senate Intelligence", "www.jec.senate.gov": "Joint Economic Committee", "www.sbc.senate.gov": "Senate Small Business",
};
// four more, each with a search page of its own kind (checked live 23 Dec 2026): a news-feed search, and one page layout three Senate sites share
export const COMMITTEE_PAGES = { "oversight.house.gov": "House Oversight", "www.foreign.senate.gov": "Senate Foreign Relations", "www.judiciary.senate.gov": "Senate Judiciary", "www.armed-services.senate.gov": "Senate Armed Services" };
const committeeName = (h) => COMMITTEES[h] || COMMITTEE_PAGES[h], COMMITTEE_COUNT = Object.keys(COMMITTEES).length + Object.keys(COMMITTEE_PAGES).length;
const dayOf = (t) => { const m = /^(\d\d)\.(\d\d)\.(\d{4})$/.exec(t); if (m) return `${m[3]}-${m[1]}-${m[2]}`; const d = Date.parse(/\d:\d\d/.test(t) ? t : t + " UTC"); return t && isFinite(d) ? new Date(d).toISOString().slice(0, 10) : ""; };
/** A committee's search page or news feed -> the rows committeeItems takes; null when the page is not the one known here */
export function committeeRows(host, body) {
  const s = String(body), feed = host === "oversight.house.gov", part = (x, re) => txt((re.exec(x) || [])[1]);
  if (!(feed ? /<rss\b[\s\S]*<channel>/ : /SearchResults__(summary|list)/).test(s)) return null;
  return s.split(feed ? "<item>" : /<li class="SearchResults__item">/).slice(1).map((x) => {
    x = x.slice(0, 6000);
    const u = feed ? part(x, /<link>([^<]{1,600})<\/link>/) : decode((/<a\b[^>]{0,300}\bhref="([^"]{1,600})"/.exec(x) || [])[1] || ""), t = feed ? part(x, /<title>([^<]{1,600})<\/title>/) : part(x, /<h2\b[^>]{0,200}>([^<]{1,600})<\/h2>/);
    const file = /\/download\/|[?&]download=1/.test(u), name = /^https?:|^[A-Z]:\\/.test(t) ? u.split("?")[0].split("/").pop() : t; // an unnamed file is listed by its address
    return { date: dayOf(feed ? part(x, /<pubDate>([^<]{1,60})</) : part(x, /Heading--(?:time|overline)[^>]{0,60}>([^<]{1,60})</)), title: name.replace(/[-_]+(?=\S)/g, name === t ? "$&" : " "), [file ? "source_url" : "url"]: u };
  });
}
const low = (s) => String(s).toLowerCase().normalize("NFKD").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const hits = (title, words) => { const t = " " + low(title) + " "; return words.filter((w) => t.includes(" " + low(w))).length; };
/** One committee site's answer (its files or its pages) -> items. Only links on that same site are kept. */
export function committeeItems(host, j) {
  const out = [];
  for (const r of Array.isArray(j) ? j : []) {
    const file = !!(r && r.source_url), u = String((r && (r.source_url || r.url)) || ""); let h; try { h = new URL(u); } catch { continue; }
    if (h.protocol !== "https:" || h.hostname !== host || (file && !/\.(pdf|txt|html?)$/i.test(h.pathname) && !COMMITTEE_PAGES[host])) continue;
    const title = txt(typeof r.title === "string" ? r.title : r.title && r.title.rendered).replace(/_/g, " "); if (!title) continue;
    const m = /\/(20\d\d)\/(\d\d)\//.exec(h.pathname);
    out.push({ title, kind: file ? "Committee document" : "Committee page", who: committeeName(host), date: DAY.test(d10(r.date)) ? d10(r.date) : m ? m[1] + "-" + m[2] : "", u, read: u,
      note: file ? "The date is when the committee posted it." : "Open it to see the documents it links to." });
  }
  return out;
}
/** With dates set, a file its site gives no date for is left out and counted, never listed as if it were in range (owner's search of
 *  2 Oct to 31 Dec 2026 listed nomination papers from years before). With no dates set everything is kept. */
const datedOnly = (l, o) => { const list = o.from || o.to ? l.filter((x) => x.date) : l, n = l.length - list.length; return { list, left: n ? n + (n === 1 ? " more match carries" : " more matches carry") + " no date on the site, so OSAP can't tell whether " + (n === 1 ? "it is" : "they are") + " in your dates. Clear the dates to see " + (n === 1 ? "it." : "them.") : "" }; };
const inRange = (d, o) => !d || ((!o.from || d >= o.from.slice(0, d.length)) && (!o.to || d <= o.to.slice(0, d.length)));
async function committees(o, get) {
  const q = encodeURIComponent(asQuery(o.words).replace(/"/g, "")), asks = [];
  for (const h of Object.keys(COMMITTEES)) asks.push([h, `https://${h}/wp-json/wp/v2/media?search=${q}&per_page=10&_fields=date,title,source_url`], [h, `https://${h}/wp-json/wp/v2/search?search=${q}&per_page=10&_fields=title,url`]);
  for (const h of Object.keys(COMMITTEE_PAGES)) asks.push([h, h === "oversight.house.gov" ? `https://${h}/?s=${q}&feed=rss2` : `https://${h}/search?q=${q}`]);
  const bad = new Set(), seen = new Set(), items = [];
  await Promise.all(asks.map(async ([h, u]) => {
    try { const r = await get(u, { headers: { ...(COMMITTEES[h] ? J : {}), "user-agent": CLIENT }, signal: AbortSignal.timeout(SEARCH_MS) }); if (!r.ok) throw 0; const j = COMMITTEES[h] ? await r.json() : committeeRows(h, await r.text()); if (!Array.isArray(j)) throw 0; items.push(...committeeItems(h, j)); } catch { bad.add(h); }
  }));
  if (bad.size === COMMITTEE_COUNT) return { fail: true };
  const { list, left } = datedOnly(items.filter((x) => inRange(x.date, o) && !seen.has(x.u) && seen.add(x.u)), o);
  const rank = (x) => hits(x.title, o.words) * 2 + (/transcript|testimony|interview/i.test(x.title) ? 1 : 0) + (x.kind === "Committee document" ? 1 : 0);
  list.sort((a, b) => rank(b) - rank(a) || (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  return { items: list, total: list.length, partial: [bad.size ? "Did not answer, so not searched: " + [...bad].map(committeeName).sort().join(", ") + "." : "", left].filter(Boolean).join(" ") };
}
/* The House's own document repository: every committee's newest meetings, each page holding the witness statements. */
export const HOUSE = { AG: "Agriculture", AP: "Appropriations", AS: "Armed Services", BA: "Financial Services", BU: "Budget", ED: "Education and Workforce", FA: "Foreign Affairs", GO: "Oversight", HA: "House Administration", HM: "Homeland Security",
  IF: "Energy and Commerce", IG: "Intelligence", II: "Natural Resources", JU: "Judiciary", PW: "Transportation and Infrastructure", RU: "Rules", SM: "Small Business", SY: "Science, Space, and Technology", VR: "Veterans' Affairs", WM: "Ways and Means", ZS: "Select Committee on the Chinese Communist Party" };
const houseMem = new Map();
/** One House committee's meeting feed -> [{ u, title, part, day }]; null when it is not that feed */
export function houseMeetings(xml) {
  const s = String(xml); if (!/<channel>[\s\S]{0,400}Meeting Feed/.test(s)) return null;
  return s.split("<item>").slice(1).map((x) => {
    x = x.slice(0, 6000); const id = (/ByEvent\.aspx\?EventID=(\d{1,9})</.exec(x) || [])[1], what = decode((/<description>([^<]{0,2000})</.exec(x) || [])[1] || ""), day = (/Meeting Date: \w+, (\w+ \d{1,2}, \d{4})/.exec(what) || [])[1] || "";
    return { u: id ? "https://docs.house.gov/Committee/Calendar/ByEvent.aspx?EventID=" + id : "", title: txt((/<title>([^<]{1,1000})</.exec(x) || [])[1]), part: txt(what.split(/<br/i)[0], 120), day: dayOf(day) };
  }).filter((x) => x.u && x.title);
}
async function houseDocs(o, get, now) {
  const bad = [], all = [], codes = Object.keys(HOUSE);
  await Promise.all(codes.map(async (c) => {
    let m = houseMem.get(c);
    if (!m || now - m.at > 36e5) try {
      const r = await get(`https://docs.house.gov/Committee/RSS.ashx?Code=${c}00`, { headers: { "user-agent": CLIENT }, signal: AbortSignal.timeout(SEARCH_MS) }), l = r.ok ? houseMeetings(await r.text()) : null; if (!l) throw 0;
      m = { at: now, l }; houseMem.set(c, m);
    } catch { bad.push(HOUSE[c]); return; }
    for (const x of m.l) all.push([hits(x.title + " " + x.part, o.words), { title: x.title, kind: "House committee meeting", who: "House " + HOUSE[c] + (/subcommittee/i.test(x.part) ? ", " + x.part : ""), date: x.day, u: x.u, read: x.u, note: "Open it for the witness statements and other papers posted for the meeting. It may have been moved or canceled." }]);
  }));
  if (bad.length === codes.length) return { fail: true };
  const seen = new Set(), list = all.filter(([n, x]) => n && inRange(x.date, o) && !seen.has(x.u) && seen.add(x.u)).sort((a, b) => b[0] - a[0] || (a[1].date < b[1].date ? 1 : -1));
  return { total: list.length, items: list.map(([, x]) => x), partial: bad.length ? "Did not answer, so not searched: " + bad.sort().join(", ") + "." : "" };
}
const TP = "https://www.techpolicy.press/sitemap-1.xml"; let tpAt = 0, tpList = null;
/** Pages of a site list whose address says "transcript" -> [{ u, title, day }] */
export function transcriptList(xml) {
  return [...String(xml).matchAll(/<loc>\s*(https:\/\/www\.techpolicy\.press\/([a-z0-9-]{1,240})\/)\s*<\/loc>\s*(?:<lastmod>([^<]{0,40})<\/lastmod>)?/g)].filter((m) => /(^|-)transcript(-|$)/.test(m[2]))
    .map((m) => ({ u: m[1], title: (m[2][0].toUpperCase() + m[2].slice(1)).replace(/-/g, " "), day: d10(m[3]) }));
}
async function transcripts(o, get, now) {
  if (!tpList || now - tpAt > 36e5) {
    const r = await get(TP, { headers: { "user-agent": CLIENT }, signal: AbortSignal.timeout(SEARCH_MS) }); if (!r.ok) return { fail: true };
    const l = transcriptList(await r.text()); if (!l.length) return { fail: true }; tpList = l; tpAt = now;
  }
  const list = tpList.map((x) => [hits(x.title, o.words), x]).filter((x) => x[0]).sort((a, b) => b[0] - a[0] || (a[1].day < b[1].day ? 1 : -1));
  return { total: list.length, items: list.map(([, x]) => ({ title: x.title, kind: "Unofficial transcript", who: "Tech Policy Press", date: "", u: x.u, read: x.u, note: "Typed up by a publisher, not by the committee: check a quote against the video or the official record. Matched by the words in its title, any of yours." })) };
}
/* The Justice Department's national press releases: the government's own account of a charge, plea or settlement (issue 3 of Claim
   Trail had to open one outside OSAP). Its open search reads titles only. The 94 district offices' releases are left out: most name
   private people in local cases, the same reason court dockets are left out. */
const DOJ = "https://www.justice.gov/api/v1/press_releases.json?", DOJ_MAX = 50;
const titled = (title, words) => { const t = low(title); return words.flatMap((w) => low(w).split(" ")).every((w) => t.includes(w)); };
export function justiceItems(j, words) {
  const out = [], seen = new Set();
  for (const r of (j && Array.isArray(j.results) && j.results) || []) {
    const u = String((r && r.url) || ""), title = txt(r && r.title), day = new Date(+(r && r.date) * 1000);
    if (!/^https:\/\/www\.justice\.gov\/opa\/pr\/[\w-]+$/.test(u) || !title || seen.has(u) || !titled(title, words)) continue;
    seen.add(u);
    out.push({ title, kind: "Justice Department release", who: "U.S. Department of Justice", date: isNaN(day) ? "" : d10(day.toISOString()), u, read: u, note: "The government's account. A charge is an accusation, not a finding of guilt." });
  }
  return out;
}
async function justice(o, get) {
  const p = new URLSearchParams({ "parameters[title]": asQuery(o.words).replace(/"/g, ""), pagesize: String(DOJ_MAX), sort: "date", direction: "DESC", fields: "title,url,date" });
  const r = await get(DOJ + p, { headers: { ...J, "user-agent": CLIENT }, signal: AbortSignal.timeout(SEARCH_MS) }); if (!r.ok) return { fail: true };
  const j = await r.json(); if (!j || !Array.isArray(j.results)) return { fail: true };
  // the search ignores a filter it does not know and answers with every release: that is a failure, not "nothing found"
  if (j.results.length && !j.results.some((r) => titled(txt(r && r.title), o.words))) return { fail: true };
  const n = +(((j.metadata || {}).resultset || {}).count) || 0, items = justiceItems(j, o.words).filter((x) => inRange(x.date, o));
  return { items, total: items.length, partial: n > DOJ_MAX ? "Only the newest " + DOJ_MAX + " of " + n.toLocaleString("en-US") + " matching releases were read. Add a word to narrow it." : "" };
}
/* ---------- the White House, the president's words, the Treasury and the Geological Survey (owner 2026-12-28, after a deep dive on
   Cuba that had to find all of these outside OSAP: "we need to be able to replicate the searches you did to make that deep dive-
   but to do it inside OSAP"). Each was checked live that day. */
const listMem = new Map();
/** A list a site publishes for its own search page, kept for an hour. parse returns null when it is not that list. */
async function listOf(u, get, now, parse) {
  const m = listMem.get(u); if (m && now - m.at < 36e5) return m.l;
  const r = await get(u, { headers: { "user-agent": CLIENT }, signal: AbortSignal.timeout(SEARCH_MS) }), l = r.ok ? parse(await r.text()) : null; if (!l) throw new Error("not the list");
  listMem.set(u, { at: now, l }); return l;
}
/** tests only */
export const forgetLists = () => listMem.clear();
const newest = (a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0);
/** Those of a list whose title holds any of the words: the most words first, then the newest */
const byTitle = (l, o) => l.map((x) => [hits(x.title, o.words), x]).filter(([n, x]) => n && inRange(x.date, o)).sort((a, b) => b[0] - a[0] || newest(a[1], b[1])).map(([, x]) => x);
const asJson = (s) => { try { return JSON.parse(s); } catch { return null; } };
/** A site map -> { maps: [{ u, day }], pages: [{ u, day }] }; null when it is not one */
export function siteMap(xml) {
  const s = String(xml); if (!/<(urlset|sitemapindex)\b/.test(s)) return null;
  const out = { maps: [], pages: [] };
  for (const x of s.split(/<(?=(?:sitemap|url)>)/).slice(1)) { const u = decode((/<loc>\s*([^<\s]{1,1000})\s*<\/loc>/.exec(x.slice(0, 4000)) || [])[1] || ""), day = d10((/<lastmod>\s*([^<]{1,40})</.exec(x.slice(0, 4000)) || [])[1]); if (u) out[x.startsWith("sitemap>") ? "maps" : "pages"].push({ u, day: DAY.test(day) ? day : "" }); }
  return out;
}
/** The words of an address's last part: /2026/05/imposing-sanctions-on-cuba/ -> "Imposing sanctions on cuba" */
const slugTitle = (path) => { let t = path.split("/").filter(Boolean).pop() || ""; try { t = decodeURIComponent(t); } catch { /* kept as it is */ } t = t.replace(/\.\w{2,5}$/, "").replace(/[-_+]+/g, " ").trim(); return t.slice(0, 1).toUpperCase() + t.slice(1, 300); };
const WHITE_HOUSE = { "presidential-actions": "Presidential action", "fact-sheets": "White House fact sheet", "briefings-statements": "White House statement", remarks: "White House remarks", releases: "White House release", research: "White House research", articles: "White House article" };
export function whiteHouseItems(pages) {
  const out = []; for (const p of pages) { const m = /^https:\/\/www\.whitehouse\.gov\/([a-z-]+)\/(20\d\d)\/(\d\d)\/[^/?#]+\/?$/.exec(p.u); if (m && WHITE_HOUSE[m[1]]) out.push({ title: slugTitle(p.u), kind: WHITE_HOUSE[m[1]], who: "The White House", date: m[2] + "-" + m[3], u: p.u, read: p.u, note: "The administration's own account. The title is taken from the page's address." }); }
  return out;
}
async function whiteHouse(o, get, now) {
  const top = await listOf("https://www.whitehouse.gov/sitemap_index.xml", get, now, siteMap), maps = top.maps.filter((x) => /^https:\/\/www\.whitehouse\.gov\/post-sitemap\d*\.xml$/.test(x.u)); if (!maps.length) return { fail: true };
  let bad = 0; const l = (await Promise.all(maps.map((m) => listOf(m.u, get, now, siteMap).catch(() => { bad++; return { pages: [] }; })))).flatMap((m) => m.pages); if (bad === maps.length) return { fail: true };
  const items = byTitle(whiteHouseItems(l), o); return { items, total: items.length, partial: bad ? "Part of the site's list did not load, so not all pages were searched." : "" };
}
/* The Senate Democratic Caucus types up the president's remarks and interviews within days; the government's own compilation comes
   later. The publisher is the president's opposition, and the page says so. */
const CAUCUS = "www.democrats.senate.gov";
export function remarkItems(body) {
  const l = committeeRows(CAUCUS, body); if (!l) return null;
  return l.filter((x) => { try { return new URL(x.url).hostname === CAUCUS && /^\/newsroom\/[a-z-]+\/transcript-/.test(new URL(x.url).pathname); } catch { return false; } })
    .map((x) => ({ title: x.title.replace(/^TRANSCRIPT:\s*/i, ""), kind: "Unofficial transcript", who: "Senate Democratic Caucus", date: x.date, u: x.url, read: x.url, note: "Typed up by the president's political opposition, not by the White House: check a quote against the recording." }));
}
async function remarks(o, get) {
  const q = encodeURIComponent(asQuery(o.words).replace(/"/g, "")), page = async (n) => { const r = await get(`https://${CAUCUS}/search?q=${q}${n > 1 ? "&page=" + n + "&pagenum_rs=" + n : ""}`, { headers: { "user-agent": CLIENT }, signal: AbortSignal.timeout(SEARCH_MS) }); return r.ok ? r.text() : ""; };
  const first = await page(1), all = remarkItems(first); if (!all) return { fail: true };
  const n = +((/SearchResults__summary[\s\S]{0,200}?<b>([\d,]{1,9})<\/b>/.exec(first) || [])[1] || "0").replace(/,/g, ""), pages = Math.min(4, Math.ceil(n / 10)); let bad = 0;
  for (const l of await Promise.all(Array.from({ length: Math.max(0, pages - 1) }, (_, i) => page(i + 2).then(remarkItems, () => null)))) if (l) all.push(...l); else bad++;
  const seen = new Set(), items = all.filter((x) => inRange(x.date, o) && !seen.has(x.u) && seen.add(x.u)).sort(newest);
  return { items, total: items.length, partial: n > 40 || bad ? "Only the first " + Math.min(40, n) + " of " + n + " matches on the site were looked at" + (bad ? ", and part of those did not load" : "") + ". Add a word to narrow it." : "" };
}
const TREASURY = "https://home.treasury.gov", OFAC = "https://ofac.treasury.gov", TREASURY_YEARS = 6;
export function treasuryItems(j) {
  return ((j && j.items) || []).filter((x) => x && /^\/news\/press-releases\/[\w-]+\/?$/.test(x.url || "") && x.title).map((x) => ({ title: txt(x.title), kind: "Treasury release", who: "U.S. Department of the Treasury", date: d10(x.date), u: TREASURY + x.url, read: TREASURY + x.url, note: "The government's account." }));
}
export function ofacItems(j) {
  return (Array.isArray(j) ? j : []).filter((x) => x && /^\/recent-actions\/[\w-]+\/?$/.test(x.url || "") && x.title).map((x) => ({ title: txt(x.title, 400), kind: "Sanctions notice", who: "Treasury, Office of Foreign Assets Control", date: d10(x.date), u: OFAC + x.url, read: OFAC + x.url, note: "Lists who was added or removed that day, State Department designations included, and new licenses." }));
}
async function treasury(o, get, now) {
  const bad = [], releases = async () => {
    const m = await listOf(TREASURY + "/news-data/press-releases/manifest.json", get, now, (s) => { const j = asJson(s); return j && Array.isArray(j.searchShards) && j.searchShards.length ? j.searchShards : null; });
    const y = m.filter((x) => /^\/news-data\/press-releases\/search\/[\w-]+\.json$/.test(x.path || "") && (!o.from || +x.endYear >= +o.from.slice(0, 4)) && (!o.to || +x.startYear <= +o.to.slice(0, 4))).sort((a, b) => b.endYear - a.endYear);
    const l = (await Promise.all(y.slice(0, TREASURY_YEARS).map((x) => listOf(TREASURY + x.path, get, now, (s) => { const j = asJson(s); return j && Array.isArray(j.items) ? treasuryItems(j) : null; })))).flat();
    return { l, cut: y.length > TREASURY_YEARS ? +y[TREASURY_YEARS - 1].startYear : 0 };
  };
  const [a, b] = await Promise.all([releases().catch(() => { bad.push("press releases"); return { l: [], cut: 0 }; }), listOf(OFAC + "/recent-actions/index.json", get, now, (s) => { const j = asJson(s); return Array.isArray(j) && j.length ? ofacItems(j) : null; }).catch(() => { bad.push("sanctions notices"); return []; })]);
  if (bad.length === 2) return { fail: true };
  const items = byTitle([...a.l, ...b], o);
  return { items, total: items.length, partial: [bad.length ? "Did not answer, so not searched: " + bad[0] + "." : "", a.cut ? "Press releases were searched back to " + a.cut + ". Set the dates to look further back." : ""].filter(Boolean).join(" ") };
}
export function usgsItems(j) {
  return ((j && j.records) || []).filter((r) => r && /^[\w.-]+$/.test(r.indexId || "") && (r.title || r.displayTitle)).map((r) => ({ title: txt(r.title || r.displayTitle), kind: "U.S. Geological Survey " + txt((r.publicationType || {}).text || "publication", 40).toLowerCase(), who: txt((r.seriesTitle || {}).text, 120), date: d10(r.displayToPublicDate),
    u: "https://pubs.usgs.gov/publication/" + r.indexId, read: "https://pubs.usgs.gov/publication/" + r.indexId, note: "Open it for the summary and a link to the full report. An estimate of undiscovered resources is not a proven reserve." }));
}
/* ---------- one site the analyst names ----------
   A company listed outside the U.S., a ministry or a member of Congress is in no collection above. The analyst gives the site; OSAP
   uses the site's own search where its robots.txt allows it, else the site's published list of pages or its newest items. The same
   address rules as reading a document hold for every request (loadPublic), and only links on that site are kept. */
export const SITE_MS = 20000, SITE_MAPS = 16;
/** What the analyst typed -> a host name, or "" */
export function siteHost(s) { s = String(s || "").trim(); if (!s) return ""; const u = checkable(/^https?:\/\//i.test(s) ? s : "https://" + s); return u ? u.hostname.toLowerCase() : ""; }
/** May this client read the path? The longest matching rule wins, and Allow wins a tie. */
export function robotsOk(text, path) {
  let on = false, naming = false, best = -1, allow = true;
  for (const raw of String(text || "").slice(0, 2e5).split(/\r?\n/)) {
    const m = /^\s*(user-agent|allow|disallow)\s*:\s*([^#]{0,500})/i.exec(raw); if (!m) continue; const k = m[1].toLowerCase(), v = m[2].trim();
    if (k === "user-agent") { if (!naming) on = false; naming = true; if (isUs(v)) on = true; continue; }
    naming = false; if (!on || !v) continue;
    if (robotsHit(v, path) && (v.length > best || (v.length === best && k === "allow"))) { best = v.length; allow = k === "allow"; }
  }
  return allow;
}
// "*" matches anything and a final "$" the end; walked piece by piece, so a hostile rule can't stall it
function robotsHit(rule, path) {
  const end = rule.endsWith("$"), parts = (end ? rule.slice(0, -1) : rule).split("*"); let at = 0;
  if (!path.startsWith(parts[0])) return false; at = parts[0].length;
  for (let i = 1; i < parts.length; i++) { if (end && i === parts.length - 1) { return path.length - parts[i].length >= at && path.endsWith(parts[i]); } const k = path.indexOf(parts[i], at); if (k < 0) return false; at = k + parts[i].length; }
  return !end || at === path.length;
}
// The newest lists by their date. Where the dates don't tell lists apart, a site may number them either way: both ends are read, more
// of the last
function newestMaps(l) {
  if (l.length <= SITE_MAPS) return l;
  const cut = l.map((x) => x.day).sort().reverse()[SITE_MAPS], sure = l.filter((x) => x.day > cut), tied = l.filter((x) => x.day === cut), n = SITE_MAPS - sure.length, head = Math.floor(n / 4);
  return [...sure, ...(tied.length > n ? [...tied.slice(0, head), ...tied.slice(head - n)] : tied)];
}
const bare = (h) => h.replace(/^www\./, "");
export async function searchSite(site, o, deps = {}) {
  const host = siteHost(site), base = { id: "site", name: "One site: " + (host || "not an address"), covers: "What the site itself lists for these words", total: 0, items: [] }, fail = (why) => ({ ...base, state: "failed", why });
  if (!host) return fail("Type the site's address, such as example.com.");
  const signal = AbortSignal.timeout(SITE_MS), at = "https://" + host, load = async (u) => { const d = await loadPublic(u, deps, signal); return d.ok ? { ...d, text: d.buf.toString("utf8") } : d; };
  const rb = await load(at + "/robots.txt"); if (!rb.ok && !(rb.code >= 400 && rb.code < 500)) return fail(rb.why);
  // a refusal of robots.txt itself (401, 403, 429) is a refusal
  if (!rb.ok && rb.code !== 404 && rb.code !== 410) return fail("The site does not let OSAP search it. Open it yourself and paste the document's address below.");
  const rules = rb.ok && !/<html/i.test(rb.text.slice(0, 2000)) ? rb.text : "", may = (u) => { const x = new URL(u); return robotsOk(rules, x.pathname + x.search); };
  const mine = (u) => { try { const x = new URL(u, at); return x.protocol === "https:" && bare(x.hostname) === bare(host) ? x.href : ""; } catch { return ""; } };
  const item = (title, date, u, kind, note) => ({ title: txt(title), kind, who: host, date, u, read: u, note: note || "" }), done = (l, how, partial = "") => {
    // a site's list often gives no dates at all, so here such pages stay, after the dated ones, and each says so
    const seen = new Set(), got = l.filter((x) => x.u && x.title && inRange(x.date, o) && !seen.has(x.u) && seen.add(x.u)), set = o.from || o.to, items = !set ? got : [...got.filter((x) => x.date), ...got.filter((x) => !x.date).map((x) => ({ ...x, note: "The site gives no date for it, so it may be from outside your dates." }))]; return { ...base, covers: how, state: "ok", total: items.length, items: items.slice(0, PER * 2), ...(partial ? { partial } : {}) };
  };
  const q = encodeURIComponent(asQuery(o.words)), when = (o.from ? "&after=" + o.from + "T00:00:00" : "") + (o.to ? "&before=" + o.to + "T23:59:59" : "");
  let wpGot = null;
  // 1. WordPress, which a third of the web runs on: its pages by their text, its files by their title
  const wp = (k, f) => `${at}/wp-json/wp/v2/${k}?search=${q}&per_page=20&_fields=${f}${when}`;
  if (may(wp("posts", "date,title,link"))) {
    const got = await Promise.all([["posts", "date,title,link"], ["pages", "date,title,link"], ["media", "date,title,source_url"]].map(async ([k, f]) => { const d = await load(wp(k, f)), j = d.ok ? asJson(d.text) : null; return Array.isArray(j) ? j.map((r) => { const u = mine((r && (r.link || r.source_url)) || ""), t = (r && r.title && r.title.rendered) || ""; return k === "media" && !/\.(pdf|txt|html?)$/i.test(u) ? null : item(t, d10(r && r.date), u, k === "media" ? "File on the site" : "Page"); }).filter(Boolean) : null; }));
    if (got[0]) wpGot = done(got.flatMap((x) => x || []).sort(newest), "Pages whose text holds all the words, and files by their title, from the site's own search");
    if (wpGot && wpGot.total) return wpGot;   // some sites answer this search with an empty list for words they do hold: their list of pages is asked too
  }
  // 2. the search page many U.S. senators' sites share
  const sp = `${at}/search?q=${encodeURIComponent(o.words.join(" "))}`;
  if (/\.senate\.gov$/.test(host) && may(sp)) { const d = await load(sp), l = d.ok ? committeeRows(host, d.text) : null; if (l) return done(l.map((r) => item(r.title, r.date, mine(r.url || r.source_url || ""), "Page")), "The first page of the site's own search"); }
  // 3. the list of pages the site publishes for search engines: words in the address only
  const lists = [...new Set([...rules.matchAll(/^\s*sitemap:\s*(\S{1,500})/gim)].map((m) => mine(m[1])).filter(Boolean).concat(at + "/sitemap.xml"))].slice(0, 3); let maps = [], pages = [], read = 0, more = false;
  for (const u of lists) { const d = await load(u), m = d.ok ? siteMap(d.text) : null; if (!m) continue; read++; maps.push(...m.maps.map((x) => ({ ...x, u: mine(x.u) })).filter((x) => x.u)); pages.push(...m.pages); if (maps.length || pages.length) break; }
  if (maps.length) { more = maps.length > SITE_MAPS; maps = newestMaps(maps);
    for (const d of await Promise.all(maps.map((x) => load(x.u)))) { const m = d.ok ? siteMap(d.text) : null; if (m) pages.push(...m.pages); else more = true; } }
  if (pages.length) { const l = pages.map((p) => { const u = mine(p.u), m = /\/(20\d\d)[/-](\d\d?)(?:[/-](\d\d?))?[/-]/.exec(p.u); return u ? item(slugTitle(new URL(u).pathname), m ? [m[1], m[2], m[3]].filter(Boolean).map((x) => x.padStart(2, "0")).join("-") : "", u, "Page", m ? "" : "The site's list gives no date for it.") : null; }).filter(Boolean);
    const byList = done(byTitle(l, o), "Pages whose address holds any of the words, from the list the site publishes. Words inside a page are not searched", more ? "Only part of the site's list of pages was read." : ""); return wpGot && !byList.total ? wpGot : byList; }
  if (wpGot) return wpGot;
  // 4. its newest items
  for (const f of ["/news/rss.aspx", "/feed/", "/rss.xml"]) { if (!may(at + f)) continue; const d = await load(at + f); if (!d.ok || !/<(rss|feed)\b/.test(d.text.slice(0, 3000))) continue;
    const l = d.text.split(/<item\b[^>]{0,200}>/).slice(1).map((x) => { const p = (k, n) => decode(((new RegExp("<" + k + "\\b[^>]{0,100}>([\\s\\S]{0," + n + "}?)</" + k + ">").exec(x) || [])[1] || "").replace(/^\s*<!\[CDATA\[|\]\]>\s*$/g, "")).trim(), t = p("title", 1000); return [t + " " + htmlText(p("description", 40000)), item(t, dayOf(p("pubDate", 60)), mine(p("link", 1000).replace(/^http:/, "https:")), "Page")]; });
    if (l.length) return done(l.map(([t, x]) => [hits(t, o.words), x]).filter((x) => x[0]).sort((a, b) => b[0] - a[0] || newest(a[1], b[1])).map(([, x]) => x), "Only the site's newest " + l.length + " items, by the words in them, any of yours"); }
  return fail("This site has no search or list of pages that OSAP can use. Open it yourself and paste the document's address below.");
}
const J = { accept: "application/json" };
// each: request({ words, from, to, key }) -> [url, init]; parse(json) -> { items, total }
export const COLLECTIONS = {
  edgar: { name: "Company filings (U.S. SEC EDGAR)", covers: "Quarterly and annual reports, event reports and exhibits filed by companies listed in the U.S., full text since 2001",
    request: ({ words, from, to }) => ["https://efts.sec.gov/LATEST/search-index?" + new URLSearchParams({ q: asQuery(words), ...(from || to ? { dateRange: "custom", startdt: from || "2001-01-01", enddt: to || "2100-01-01" } : {}) }), { headers: { ...J, "user-agent": SEC_UA } }],
    parse: (j) => ({ items: edgarItems(j), total: +((j.hits && j.hits.total && j.hits.total.value) || 0) }) },
  fedreg: { name: "U.S. rules and notices (Federal Register)", covers: "Rules, trade blacklist additions, notices and presidential documents since 1994",
    request: ({ words, from, to }) => { const p = new URLSearchParams({ "conditions[term]": asQuery(words), per_page: "20", order: "relevance" }); if (from) p.set("conditions[publication_date][gte]", from); if (to) p.set("conditions[publication_date][lte]", to); return ["https://www.federalregister.gov/api/v1/documents.json?" + p, { headers: { ...J, "user-agent": CLIENT } }]; },
    parse: (j) => ({ items: fedregItems(j), total: +j.count || 0 }) },
  congress: { name: "U.S. Congress (GovInfo)", covers: "The Congressional Record, published hearing transcripts, committee reports and prints, and bills. A hearing transcript is often published months after the hearing",
    request: govSearch(GI),
    parse: (j) => ({ items: govinfoItems(j), total: +j.count || 0 }) },
  committees: { name: "Congress committees' own sites", covers: "Letters, testimony, interview transcripts and pages posted by " + COMMITTEE_COUNT + " of the House and Senate committee sites; the others have no search OSAP can use. A document is found by its title, a page by its text",
    run: committees },
  house: { name: "House committee meetings (docs.house.gov)", covers: "Upcoming and past meetings of " + Object.keys(HOUSE).length + " House committees, with their witness statements. Only each committee's newest 25 or so, found by the words in their title, any of yours", run: houseDocs },
  justice: { name: "U.S. Justice Department", covers: "National press releases on charges, pleas and settlements, found by the words in their title (all of yours). District offices' releases are not searched", run: justice },
  transcripts: { name: "Hearing transcripts by others (Tech Policy Press)", covers: "Unofficial transcripts of hearings and speeches on technology, found by the words in their title. All dates are searched", run: transcripts },
  whitehouse: { name: "The White House", covers: "Orders, fact sheets, statements and releases on whitehouse.gov, found by the words in their address, any of yours. A page is dated by its month", run: whiteHouse },
  presdocs: { name: "Presidential documents and the U.S. Code (GovInfo)", covers: "The government's own record of what presidents said and signed, from 1993 and often two months behind, and the laws in force. The laws carry the date of their edition, so leave the dates empty to find them",
    request: govSearch(PD), parse: (j) => ({ items: govinfoItems(j), total: +j.count || 0 }) },
  remarks: { name: "The president's remarks and interviews (unofficial transcripts)", covers: "Transcripts typed up and posted by the Senate Democratic Caucus, found by the words spoken", run: remarks },
  treasury: { name: "U.S. Treasury and sanctions notices (OFAC)", covers: "Press releases, and each day's sanctions listings and licenses, found by the words in their title, any of yours. State Department sanctions notices are also in the Federal Register", run: treasury },
  // news, not a document: only when it is asked for by name (col=newest), so a search of the official collections never waits for it
  newest: { name: "Newest articles worldwide (GDELT)", covers: "Headlines of news articles read in the last " + NEWEST_HOURS + " hours, in each article's own language. All of your words must be in the headline", asked: true, per: 40, run: newestArticles },
  usgs: { name: "U.S. Geological Survey", covers: "Reports on minerals, oil and gas, water and hazards, found by title and summary. The yearly mineral figures are in one report: search for mineral commodity summaries",
    request: ({ words, from, to }) => { const p = new URLSearchParams({ q: asQuery(words), page_size: "20" }); if (from) p.set("startYear", from.slice(0, 4)); if (to) p.set("endYear", to.slice(0, 4)); return ["https://pubs.usgs.gov/pubs-services/publication/?" + p, { headers: { ...J, "user-agent": CLIENT } }]; },
    parse: (j) => ({ items: usgsItems(j), total: +j.recordCount || 0 }) },
  hansard: { name: "UK Parliament (Hansard)", covers: "What was said in the Commons and the Lords, and written statements and answers",
    request: ({ words, from, to }) => { const p = new URLSearchParams({ "queryParameters.searchTerm": asQuery(words), "queryParameters.take": "20" }); if (from) p.set("queryParameters.startDate", from); if (to) p.set("queryParameters.endDate", to); return ["https://hansard-api.parliament.uk/search.json?" + p, { headers: { ...J, "user-agent": CLIENT } }]; },
    parse: (j) => ({ items: hansardItems(j), total: (+j.TotalContributions || 0) + (+j.TotalWrittenStatements || 0) + (+j.TotalWrittenAnswers || 0) }) },
};
/** One collection searched: { id, name, covers, state: "ok"|"failed"|"busy", total, items, why? }. A failure is said, never shown as "none". */
export async function searchOne(id, o, deps = {}) {
  const C = COLLECTIONS[id], get = deps.fetch || fetch, base = { id, name: C.name, covers: C.covers, total: 0, items: [] };
  if (C.run) {
    let x; try { x = await C.run(o, get, (deps.now || Date.now)()); } catch { x = { fail: true }; }
    return x.fail ? { ...base, state: "failed", why: "The collection did not answer." } : { ...base, state: "ok", total: x.total, items: x.items.slice(0, C.per || PER), ...(x.partial ? { partial: x.partial } : {}) };
  }
  const [url, init] = C.request(o);
  for (let k = 0; k < 3; k++) {   // EDGAR answers the first search after a quiet spell with an error, twice at once: asked again after a pause
    if (k) await new Promise((ok) => setTimeout(ok, (deps.pause ?? 500) * k));
    try {
      const r = await get(url, { ...init, signal: AbortSignal.timeout(SEARCH_MS) });
      if (r.status === 429) return { ...base, state: "busy", why: "This collection's hourly limit is used up. Try again later." };
      if (r.status >= 500 && k < 2) continue;
      if (!r.ok) return { ...base, state: "failed", why: "The collection answered with an error (" + r.status + ")." };
      const x = C.parse(await r.json());
      return { ...base, state: "ok", total: Math.max(x.total, x.items.length), items: x.items.slice(0, PER) };
    } catch { if (k) return { ...base, state: "failed", why: "The collection did not answer in time." }; }
  }
  return { ...base, state: "failed", why: "The collection answered with an error." };
}

/* ---------- reading one document ---------- */
// a "prove you are human" or access page answers 200 with no document in it: say so instead of reporting "words not found"
const WALL = /<title[^>]*>[^<]{0,120}(request access|just a moment|access denied|attention required|are you a robot|captcha|verify you are human)[^<]{0,120}<\/title>/i;
// some sites answer 200 with a "not found" page: that is not a document without the words
const GONE = /^\W*(404\b|(error|page|document|file) not found|not found\b)|\b(page|document|file) (not found|cannot be found|can.t be found|no longer exists)\b/i;
const no = (why, extra) => ({ ok: false, why, ...(extra || {}) });
const CLOSED = "OSAP does not open this address. Use a public web address that starts with https.";
/** An address OSAP must not connect to: the private, local and cloud-metadata ranges of tools/link_health.mjs, and any IPv6
 *  address outside the public range or carrying an IPv4 one inside it (6to4, Teredo). */
export function closedAddr(a) {
  a = String(a || "").toLowerCase();
  return privateAddr(a) || (a.includes(":") && (!/^[23][0-9a-f]{3}:/.test(a) || /^2002:/.test(a) || /^2001:0{0,4}:/.test(a)));
}
/**
 * GET over a connection made only to an address that was checked. The name is looked up once, inside the connection itself, and
 * the socket goes to exactly those addresses: a DNS answer that changes between a check and the request cannot move it to a
 * private one. Redirects are not followed here (readDoc checks each one). Returns a Response, its body decoded and still a stream.
 */
export function pinnedGet(u, { headers, signal, lookup, request } = {}) {
  const url = new URL(u), find = lookup || ((h) => dnsLookup(h, { all: true, verbatim: true })), send = request || (url.protocol === "http:" ? http : https).request;
  return new Promise((done, fail) => {
    const guard = (host, opts, cb) => { Promise.resolve().then(() => find(host)).then((l) => {
      const all = (l || []).map((x) => ({ address: x.address, family: x.family || (String(x.address).includes(":") ? 6 : 4) }));
      if (!all.length || all.some((x) => closedAddr(x.address))) return cb(Object.assign(new Error("closed address"), { code: "ECLOSED" }));
      if (opts && opts.all) cb(null, all); else cb(null, all[0].address, all[0].family);
    }, (e) => cb(Object.assign(new Error("not found"), { code: (e && e.code) || "ENOTFOUND" }))); };
    // agent: false, a fresh connection each time: a kept one was opened for an earlier look-up
    const q = send(url, { method: "GET", headers: { ...headers, "accept-encoding": "gzip, br" }, signal, lookup: guard, agent: false }, (m) => {
      const h = new Headers(); for (const [k, v] of Object.entries(m.headers)) if (v != null) h.set(k, Array.isArray(v) ? v.join(", ") : v);
      const enc = String(m.headers["content-encoding"] || "").toLowerCase(), z = /^(x-)?gzip$/.test(enc) ? zlib.createGunzip() : enc === "br" ? zlib.createBrotliDecompress() : enc === "deflate" ? zlib.createInflate() : null;
      let b = m; if (z) { m.on("error", (e) => z.destroy(e)); z.on("close", () => m.destroy()); b = m.pipe(z); }
      const empty = m.statusCode === 204 || m.statusCode === 205 || m.statusCode === 304; if (empty) m.resume();
      done(new Response(empty ? null : Readable.toWeb(b), { status: m.statusCode, headers: h }));
    });
    q.on("error", fail); q.end();
  });
}
const READS = /^(text\/|application\/(pdf|x-pdf|octet-stream|json|xml|xhtml\+xml|[\w.+-]+\+(xml|json))\b|binary\/octet-stream)/;
/** Fetches one public address: the same address rules as tools/link_health.mjs, checked again on every redirect, one time limit for
 *  redirects and download together, and the size limit. { ok, buf, type, url } or { ok: false, why, code? }. */
async function loadPublic(u, deps = {}, signal = AbortSignal.timeout(READ_MS)) {
  const lookup = deps.lookup || ((h) => dnsLookup(h, { all: true, verbatim: true })), get = deps.fetch || ((x, o) => pinnedGet(x, { ...o, lookup }));
  let url = checkable(u); if (!url) return no(CLOSED);
  for (let hop = 0; hop <= MAX_HOPS; hop++) {
    let ad; try { ad = await lookup(url.hostname); } catch { return no("The site could not be found."); }
    if (!ad || !ad.length || ad.some((x) => closedAddr(x.address || x))) return no(CLOSED);
    const sec = /(^|\.)sec\.gov$/i.test(url.hostname);
    let r; try { r = await get(url.href, { redirect: "manual", headers: { "user-agent": sec ? SEC_UA : CLIENT, accept: "text/html,application/pdf,application/json,text/plain,*/*;q=0.5" }, signal }); }
    catch (e) { return no(e && e.code === "ECLOSED" ? CLOSED : "The site did not answer in time."); }
    const code = r.status, drop = () => { try { r.body && r.body.cancel(); } catch {} };
    if (code >= 300 && code < 400) { const loc = r.headers.get("location"); drop(); let n; try { n = new URL(loc, url); } catch { return no("The site sent a bad redirect.", { code }); } url = checkable(n.href); if (!url) return no("The page moved to an address OSAP does not open.", { code }); continue; }
    if (code < 200 || code >= 300) { drop(); return no(code === 404 || code === 410 ? "The site says this document is not there." : code === 401 || code === 403 || code === 429 ? "The site does not let OSAP read it." : "The site answered with an error.", { code }); }
    const type = String(r.headers.get("content-type") || "").toLowerCase().trim();
    if (type && !READS.test(type)) { drop(); return no("OSAP reads web pages, text files and PDFs. This is another kind of file."); }   // before a byte of it is loaded
    if (+(r.headers.get("content-length") || 0) > MAX_DOC) { drop(); return no("The document is too large to read here."); }
    let buf; try { buf = await body(r); } catch { return no("The document did not finish loading."); }
    if (!buf) return no("The document is too large to read here.");
    return { ok: true, buf, type, url };
  }
  return no("Too many redirects.");
}
/** Reads one public address (loadPublic) and returns
 *  { ok: true, url, title, type, sha256, bytes, pages: [text] } or { ok: false, why, code? }. deps: { pdf (required to
 *  read a PDF: buf -> { pages: [text], title }), fetch, lookup } */
export async function readDoc(u, deps = {}) { const d = await loadPublic(u, deps); return d.ok ? parsed(d, deps) : d; }
// Netlify streams at most 20 MB from a function (docs.netlify.com/build/functions/api, read 31 Dec 2026)
export const MAX_WHOLE = 18 * 1024 * 1024, MAX_TEXT = 3e6;
const isPdf = (buf) => buf.subarray(0, 1024).includes("%PDF-");
const NOT_WHOLE = "OSAP shows a whole document only from sites that let anyone reuse what they publish. From other sites it shows passages. Open it yourself, or save the file and open it here from your device.";
/** One whole public document for the viewer: a PDF as its bytes (kept: true when they were read a moment ago), a page as its text. The address asked for and the
 *  one it ends at must both be open for reuse (showsWhole). A scanned PDF is fine here: it can be looked at, not searched. */
export async function wholeDoc(u, deps = {}, kept = null) {
  if (!showsWhole(u)) return no(NOT_WHOLE, { closed: true });
  const d = kept || (await loadPublic(u, deps)); if (!d.ok) return d;
  if (!showsWhole(String(d.url.href || d.url))) return no(NOT_WHOLE, { closed: true });
  if (d.buf && isPdf(d.buf)) return d.buf.length > MAX_WHOLE ? no("This PDF is " + Math.round(d.buf.length / 1048576) + " MB, too large for OSAP to pass on whole. Its passages can still be read here. To see the page, save the file from its site and open it here from your device.") :
    { ok: true, type: "pdf", url: String(d.url.href || d.url), buf: d.buf, bytes: d.buf.length, sha256: d.sha256 || createHash("sha256").update(d.buf).digest("hex") };
  const p = kept || (await parsed(d, deps)); if (!p.ok) return p;
  const t = p.pages.join("\n\n");
  return { ok: true, type: p.type, url: p.url, title: p.title, bytes: p.bytes, sha256: p.sha256, text: t.slice(0, MAX_TEXT), cut: t.length > MAX_TEXT ? t.length : 0 };
}
async function parsed(d, deps) {
  const { buf, type, url } = d;
  const sha256 = createHash("sha256").update(buf).digest("hex"), base = { ok: true, url: url.href, sha256, bytes: buf.length };
  if (isPdf(buf)) {
    let p; try { p = await deps.pdf(buf); } catch { return no("This PDF could not be read."); }
    if (!p.pages.some((x) => /\p{L}{3}/u.test(x))) return no("This PDF is a scan with no text in it, so OSAP cannot search its words.", { sha256, scan: showsWhole(url.href) });
    return { ...base, ...(showsWhole(url.href) && buf.length <= MAX_WHOLE ? { buf } : {}), type: "pdf", title: txt(p.title), pages: p.pages.map(unjoin) };
  }
  if (/json/.test(type)) { const h = hansardDoc(buf.toString("utf8")); return h ? { ...base, type: "transcript", ...h } : no("This address holds data, not a document."); }
  if (type && !/html|text|xml/.test(type)) return no("OSAP reads web pages, text files and PDFs. This is another kind of file.");
  const cs = (/charset=["']?([\w-]+)/.exec(type) || /<meta[^>]+charset=["']?([\w-]+)/i.exec(buf.subarray(0, 4096).toString("latin1")) || [])[1] || "utf-8";
  let s; try { s = new TextDecoder(cs).decode(buf); } catch { s = buf.toString("utf8"); }
  if (WALL.test(s.slice(0, 2e4))) return no("The site does not let OSAP read it.");
  if (/html|xml/.test(type) && GONE.test(titleOf(s))) return no("The site says this document is not there.");
  const html = /html|xml/.test(type) || /<html|<body|<p[ >]/i.test(s.slice(0, 5000)), t = html ? htmlText(s) : s;
  if (!/\p{L}{3}/u.test(t)) return no("The page came back with no text in it.");
  return { ...base, type: html ? "page" : "text", title: html ? titleOf(s) : "", pages: [t], links: html ? docLinks(s, url.href) : [] };
}
async function body(r) {
  if (!r.body || !r.body.getReader) { const b = Buffer.from(await r.arrayBuffer()); return b.length > MAX_DOC ? null : b; }
  const rd = r.body.getReader(), parts = []; let n = 0;
  for (;;) { const { done, value } = await rd.read(); if (done) break; n += value.length; if (n > MAX_DOC) { try { rd.cancel(); } catch {} return null; } parts.push(value); }
  return Buffer.concat(parts);
}
/** A Hansard debate as text, each contribution with who said it. */
export function hansardDoc(s) {
  let j; try { j = JSON.parse(s); } catch { return null; }
  const O = j && j.Overview; if (!O || !Array.isArray(j.Items)) return null;
  const lines = []; const walk = (d) => { for (const i of d.Items || []) { const t = htmlText(i.Value || ""); if (t) lines.push((i.AttributedTo ? txt(i.AttributedTo, 160) + ": " : "") + t); } for (const c of d.ChildDebates || []) walk(c); }; walk(j);
  return { title: txt(O.Title) + ", " + txt(O.House, 20) + ", " + d10(O.Date), pages: [lines.join("\n\n")] };
}

/* ---------- the same words across a company's reports ---------- */
export const MAX_FILINGS = 8;
const REPORTS = /^(10-K|10-Q|20-F|40-F|10-KT|10-QT)(\/A)?$/;
/** data.sec.gov submissions -> the newest annual and quarterly reports */
export function reportList(j, n = MAX_FILINGS) {
  const r = (j && j.filings && j.filings.recent) || {}, cik = String((j && j.cik) || "").replace(/^0+/, ""), out = [];
  for (let i = 0; i < (r.form || []).length && out.length < n; i++) {
    if (!REPORTS.test(r.form[i]) || !/^\d{10}-\d{2}-\d{6}$/.test(r.accessionNumber[i]) || !/^[\w.\-]+\.(html?|txt)$/i.test(r.primaryDocument[i] || "")) continue;
    out.push({ form: r.form[i], date: d10(r.filingDate[i]), period: d10((r.reportDate || [])[i]), u: `https://www.sec.gov/Archives/edgar/data/${cik}/${r.accessionNumber[i].replace(/-/g, "")}/${r.primaryDocument[i]}` });
  }
  return out;
}
/** What a company's own reports say, and when they start saying it: how often each word is in each of its newest reports.
 *  { ok, who, rows: [{ form, date, period, u, ok, counts?, sha256?, why? }] }. A report that could not be read says so: it is
 *  never shown as one without the words. */
export async function acrossFilings(cik, words, deps = {}) {
  if (!/^\d{1,10}$/.test(String(cik))) return no("That is not a company OSAP can look up.");
  const get = deps.fetch || fetch;
  let j; try { const r = await get("https://data.sec.gov/submissions/CIK" + String(cik).padStart(10, "0") + ".json", { headers: { ...J, "user-agent": SEC_UA }, signal: AbortSignal.timeout(SEARCH_MS) }); if (!r.ok) return no("The company's list of filings could not be read.", { code: r.status }); j = await r.json(); }
  catch { return no("The company's list of filings did not load in time."); }
  const list = reportList(j), rows = new Array(list.length); let i = 0;
  // three at a time: the SEC asks for fewer than 10 requests a second
  await Promise.all([0, 1, 2].map(async () => { while (i < list.length) { const k = i++, d = await readDoc(list[k].u, deps); rows[k] = d.ok ? { ...list[k], ok: true, counts: passages(d.pages, words, 0).counts, sha256: d.sha256 } : { ...list[k], ok: false, why: d.why }; } }));
  return { ok: true, who: txt(j.name, 120), rows };
}
