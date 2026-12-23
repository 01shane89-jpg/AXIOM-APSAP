// The long-term news archive (rules newsarc-v1; owner 2026-12-13, "be able to pull reports from years ago").
// The news search index (tools/news_index.mjs) keeps 30 days and deletes each older day file. Before a day is deleted, the refresh
// job seals it into the archive (tools/news_archive.mjs seal): one gzip file per day, kept as a file on a GitHub release of this
// repository, never in the repository itself, so the code repository stays the same size. Days that rolled off before the
// archive existed (28 Sep to mid-Nov 2026) are recovered once from the repository's own history (tools/news_archive.mjs
// backfill). netlify/functions/osap-news-archive.mjs searches it.
//
// Releases are locked once published (the repository has GitHub's immutable releases on: a published release's files can never
// be added, changed or removed, 13 Dec 2026). So each run seals its days into a draft release of its own, then publishes it:
// a batch named after its first day (newsarc-2026-11-14, gdeltarc-2016-06-15). Once published, nobody, this job included, can
// alter a sealed day, which is the archive's own rule. A draft left by a run that stopped is never read and is cleared later.
//
// What a day file holds: exactly the rows the index held for that day (the same 10 fields, the same flags: n = non-commercial
// terms, g = state media, m = machine translated, s = news search result) plus where they came from. Nothing is added or
// rewritten: headline, outlet, date and link, never an article's text. The seal records the SHA-256 of the day's JSON text, the
// rows, the time it was sealed and its source (the live index, or the commit it was recovered from). Each search result
// carries its own SHA-256: of JSON.stringify(row), so anyone can check it.
//
// The release file's label carries the seal ("sha256:<hex> n:<rows> src:<kind>[@<commit>] at:<iso>"), so the manifest can
// always be rebuilt from the release listing alone (manifestFrom). The manifest is a rebuildable index, not a record: it is
// kept in the repository (data/live/news-archive/, one day per line), served with the site's other data, and rewritten from
// the listing by every job that seals.
//
// Pure functions only (no network, no files): the job, the server function and tests/news_archive.test.mjs share them.
import crypto from "node:crypto";
import zlib from "node:zlib";

export const RULES = "newsarc-v1";
export const SCHEMA = "osap-news-archive/1";
export const FIELDS = ["cc", "date", "title", "orig", "outlet", "link", "summary", "flags", "topics", "views"];
// a day is sealed once it is this many whole days old (UTC): the index starts cutting a day's rows at 30 days, so 29 leaves a
// day of refresh runs (every 15 minutes) to seal it before the first row goes
export const SEAL_AGE_DAYS = 29;
// one release per sealing run, named after its first day. (The first prefixes, news-archive- and gdelt-archive-, were one
// release a year; immutable releases ruled that out, and a locked tag can never be used again, so the names changed.)
export const RELEASE_PREFIX = "newsarc-";
export const MANIFEST_DIR = "data/live/news-archive";   // in the repository, served as site data
export const MANIFEST_NAME = "manifest.json";
// Two collections, never mixed in one file: "osap" (what OSAP itself collected: the news index) and "gdelt" (article links from
// the GDELT Project's event files, tools/gdelt_archive.mjs; commercial use allowed with a citation and link to GDELT). Each has
// its own releases, file names and manifest, so whose record a row is never depends on reading the row.
export const COLLECTIONS = {
  osap: { prefix: RELEASE_PREFIX, file: "news-", manifest: MANIFEST_NAME, kinds: ["news-index", "git-history"] },
  gdelt: { prefix: "gdeltarc-", file: "gdelt-", manifest: "gdelt-manifest.json", kinds: ["gdelt"] },
};
const C = (col) => COLLECTIONS[col] || COLLECTIONS.osap;
export const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

export const sha256 = (s) => crypto.createHash("sha256").update(s).digest("hex");
export const rowSha = (row) => sha256(JSON.stringify(row));
export const assetName = (day, col) => C(col).file + day + ".json.gz";
/** The tag of the batch release whose first day is `day`. */
export const releaseTag = (day, col, rev = 1) => C(col).prefix + (rev > 1 ? "r" + rev + "-" : "") + day;   // a used tag can never be reused, so a re-derivation names its own
export const dayOfAsset = (name, col) => { const n = String(name || ""), f = C(col).file, m = n.startsWith(f) ? /^(\d{4}-\d{2}-\d{2})\.json\.gz$/.exec(n.slice(f.length)) : null; return m ? m[1] : null; };

// "window.OSAP_NEWSIX_DAY=window.OSAP_NEWSIX_DAY||{};window.OSAP_NEWSIX_DAY["2026-11-01"]=[...];" -> { day, rows }
const JS_HEAD = /^window\.OSAP_NEWSIX_DAY=window\.OSAP_NEWSIX_DAY\|\|\{\};window\.OSAP_NEWSIX_DAY\["(\d{4}-\d{2}-\d{2})"\]=/;
export function parseIndexDay(text) {
  const t = String(text || ""), m = t.match(JS_HEAD);
  if (!m) throw new Error("not a news index day file");
  const rows = JSON.parse(t.slice(m[0].length).trim().replace(/;\s*$/, ""));
  if (!Array.isArray(rows)) throw new Error("day file is not a list");
  return { day: m[1], rows };
}
/** A row the archive keeps: the index's 10 fields, an http(s) link, a date on its own day. Anything else is left out and counted. */
export function validRow(r, day) {
  return Array.isArray(r) && r.length >= 10 && typeof r[1] === "string" && r[1].slice(0, 10) === day &&
    typeof r[5] === "string" && /^https?:\/\//i.test(r[5]) && (typeof r[2] === "string" && r[2].length > 0);
}

/** The sealed day: { body (gzip Buffer), text (its JSON), seal } from a parsed index day. source: { kind, commit?, asof? }. */
/** coverage (GDELT only): { files, missing }: how many of the source's files for the day exist. A file GDELT never published
    (HTTP 404 on its archive) is a gap in GDELT's own record, not a fault to retry, so the day is sealed with what exists and
    says how much that is; a day with no files at all is sealed empty, a record that GDELT holds nothing for it. */
export function sealDay(day, rows, source, now = new Date(), coverage = null) {
  if (!DAY_RE.test(day)) throw new Error("bad day " + day);
  const keep = rows.filter((r) => validRow(r, day)).map((r) => r.slice(0, 10));
  const archivedAt = now.toISOString().slice(0, 19) + "Z";
  const cov = cleanCoverage(coverage);
  const doc = { schema: SCHEMA, rules: RULES, day, fields: FIELDS, archived_at: archivedAt, source: cleanSource(source), ...(cov ? { coverage: cov } : {}), rows: keep };
  const text = JSON.stringify(doc);
  const body = zlib.gzipSync(Buffer.from(text, "utf8"), { level: 9 });
  const seal = { day, n: keep.length, left_out: rows.length - keep.length, sha256: sha256(text), bytes: body.length, archived_at: archivedAt, source: doc.source, ...(cov ? { coverage: cov } : {}) };
  return { body, text, seal };
}
function cleanCoverage(c) {
  const f = Math.floor(Number(c && c.files)), m = Math.floor(Number(c && c.missing));
  return f > 0 && m >= 0 && m <= f ? { files: f, missing: m } : null;
}
function cleanSource(s) {
  const o = { kind: s && (s.kind === "git-history" || s.kind === "gdelt") ? s.kind : "news-index" };
  if (s && /^[0-9a-f]{7,40}$/.test(String(s.commit || ""))) o.commit = String(s.commit);
  if (s && Number.isInteger(s.rev) && s.rev >= 2 && s.rev <= 99) o.rev = s.rev;
  return o;
}
/** A day's derivation revision: 1 for the first seal; a later re-derivation from the same source with corrected rules (GDELT
    rev 2, 13 Dec 2026: every country's code, where rev 1 knew only 170) carries a higher one. */
export const revOf = (x) => (x && x.source && x.source.rev) || 1;
/** The release file's label, and back. GitHub keeps a label to 255 characters or so; this one is about 130. */
export function labelOf(seal) {
  return "sha256:" + seal.sha256 + " n:" + seal.n + " src:" + seal.source.kind + (seal.source.commit ? "@" + seal.source.commit.slice(0, 12) : "") + " at:" + seal.archived_at +
    (seal.source.rev ? " rev:" + seal.source.rev : "") + (seal.coverage ? " cov:" + (seal.coverage.files - seal.coverage.missing) + "/" + seal.coverage.files : "");
}
export function parseLabel(label) {
  const m = /^sha256:([0-9a-f]{64}) n:(\d+) src:(news-index|git-history|gdelt)(?:@([0-9a-f]{7,40}))? at:(\S+?)(?: rev:(\d{1,2}))?(?: cov:(\d+)\/(\d+))?$/.exec(String(label || "").trim());
  if (!m) return null;
  const out = { sha256: m[1], n: Number(m[2]), source: m[4] ? { kind: m[3], commit: m[4] } : { kind: m[3] }, archived_at: m[5] };
  if (m[6] && Number(m[6]) >= 2) out.source.rev = Number(m[6]);
  if (m[8] && Number(m[7]) <= Number(m[8])) out.coverage = { files: Number(m[8]), missing: Number(m[8]) - Number(m[7]) };
  return out;
}
/** The manifest from the release listing ([{ tag_name, draft, assets:[{ name, label, size }] }]): the days, oldest first. A
    draft is left out (its files are not public and it may be half written). Should a day sit in two releases, the higher
    revision counts (a re-derivation with corrected rules), then the one sealed first, so the answer never depends on the
    listing's order. The file it replaces stays locked where it is and is named in the entry's "replaces". */
export function manifestFrom(releases, now = new Date(), col = "osap") {
  const days = {}, all = {}, c = C(col);
  for (const rel of releases || []) {
    if (!rel || rel.draft || !String(rel.tag_name || "").startsWith(c.prefix)) continue;
    for (const a of rel.assets || []) {
      const day = dayOfAsset(a.name, col), lab = parseLabel(a.label);
      if (!day || !lab || !c.kinds.includes(lab.source.kind)) continue;
      const e = { d: day, n: lab.n, sha256: lab.sha256, bytes: a.size || 0, archived_at: lab.archived_at, source: lab.source, tag: rel.tag_name, ...(lab.coverage ? { coverage: lab.coverage } : {}) };
      (all[day] = all[day] || []).push(e);
    }
  }
  const before = (a, b) => revOf(a) !== revOf(b) ? revOf(a) > revOf(b) : a.archived_at !== b.archived_at ? a.archived_at < b.archived_at : a.tag < b.tag;
  for (const [day, l] of Object.entries(all)) {
    l.sort((a, b) => (before(a, b) ? -1 : before(b, a) ? 1 : 0));
    const win = l[0], old = l.find((x) => revOf(x) < revOf(win));
    days[day] = old ? { ...win, replaces: { sha256: old.sha256, archived_at: old.archived_at, tag: old.tag, rev: revOf(old) } } : win;
  }
  const list = Object.keys(days).sort().map((d) => days[d]);
  return { schema: SCHEMA + "/manifest", rules: RULES, collection: col in COLLECTIONS ? col : "osap", asof: now.toISOString().slice(0, 19) + "Z", first: list.length ? list[0].d : null,
    last: list.length ? list[list.length - 1].d : null, n: list.reduce((s, x) => s + x.n, 0), days: list };
}
/** The manifest as the repository keeps it: one day per line, so each run's commit shows only the days it added. */
export function manifestText(man) {
  const { days: list, ...head } = man;
  return JSON.stringify(head).replace(/}$/, ',"days":[') + (list.length ? "\n" + list.map((x) => JSON.stringify(x)).join(",\n") + "\n" : "") + "]}\n";
}
/** Same days, same counts: a rewrite that would change only asof is skipped. */
export const sameManifest = (a, b) => !!a && !!b && JSON.stringify({ ...a, asof: 0 }) === JSON.stringify({ ...b, asof: 0 });
/** The day the refresh job seals today: the one 29 days old. Its rows are whole until the index starts cutting it at 30 days
    (news_index.mjs drops rows older than now minus 30 days, so a day shrinks through its 30th day). An older unsealed day is
    already cut, so it is not sealed from the index: the backfill recovers it whole from the repository's history (dayWhole). */
export function sealLimit(now = new Date()) {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) - SEAL_AGE_DAYS * 864e5).toISOString().slice(0, 10);
}
export function daysToSeal(indexDays, sealed, now = new Date()) {
  const limit = sealLimit(now), have = new Set(sealed || []);
  return [...new Set(indexDays)].filter((d) => d === limit && !have.has(d));
}
/** Older index days not sealed: already being cut, left for the backfill. */
export function daysCut(indexDays, sealed, now = new Date()) {
  const limit = sealLimit(now), have = new Set(sealed || []);
  return [...new Set(indexDays)].filter((d) => DAY_RE.test(d) && d < limit && !have.has(d)).sort();
}
/** The time before which a day's file in the history is still whole: 30 days after the day began (UTC). */
export const wholeUntil = (day) => new Date(Date.parse(day + "T00:00:00Z") + (SEAL_AGE_DAYS + 1) * 864e5).toISOString().slice(0, 19) + "Z";
/** Opens a sealed day: checks its SHA-256 against the manifest's before a single row is used. */
export function openDay(gz, expectSha) {
  const text = zlib.gunzipSync(gz).toString("utf8");
  if (expectSha && sha256(text) !== expectSha) throw new Error("archive day failed its SHA-256 check");
  const doc = JSON.parse(text);
  if (doc.schema !== SCHEMA || !Array.isArray(doc.rows)) throw new Error("not an archive day");
  return doc;
}

/* ---------- search ---------- */
export const fold = (s) => String(s || "").normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase();
/** Words, "a phrase" kept together, -word left out. At most 8 terms; each 2 to 80 characters. Returns null when nothing to find. */
export function parseQuery(q) {
  const s = String(q || "").replace(/[\u0000-\u001f]/g, " ").slice(0, 200), out = [];
  const re = /(-?)"([^"]+)"|(-?)(\S+)/g; let m;
  while ((m = re.exec(s)) && out.length < 8) {
    const not = !!(m[1] || m[3]), t = fold((m[2] || m[4] || "").trim());
    if (t.length >= 2 && t.length <= 80) out.push({ t, not });
  }
  return out.some((x) => !x.not) ? out : null;
}
/** The search options from a request's query string; null when they make no search. */
export function parseOpts(p) {
  const terms = parseQuery(p.get("q"));
  if (!terms) return null;
  const cc = String(p.get("cc") || "").toLowerCase(), from = String(p.get("from") || ""), to = String(p.get("to") || ""), cur = String(p.get("cursor") || "");
  return { terms, cc: /^[a-z]{2,3}$/.test(cc) ? cc : "", from: DAY_RE.test(from) ? from : "", to: DAY_RE.test(to) ? to : "",
    order: p.get("order") === "oldest" ? "oldest" : "newest", cursor: DAY_RE.test(cur) ? cur : "" };
}
/** The days a call reads, in order, from the manifest: within from..to, and from the cursor on (the cursor day included). */
export function planDays(manifest, o) {
  let days = ((manifest && manifest.days) || []).map((x) => x.d).filter((d) => (!o.from || d >= o.from) && (!o.to || d <= o.to));
  if (o.order === "newest") days.reverse();
  if (o.cursor) days = days.filter((d) => (o.order === "newest" ? d <= o.cursor : d >= o.cursor));
  return days;
}
/** Does a row match? Words and phrases in the English headline, the original headline or the outlet; filed under cc if given. */
export function matches(row, o) {
  if (o.cc && !String(row[0] || "").split(",").includes(o.cc)) return false;
  const hay = fold(row[2] + " \n " + row[3] + " \n " + row[4]);
  return o.terms.every((x) => hay.includes(x.t) !== x.not);
}
/** Whom a row may be shown to: paid mode never shows a non-commercial row, except to the owner's own unsold account (owner
    16 Dec 2026, "Free sources on the owner's account", docs/LOCKED_FEATURES.md); a row filed only under hidden areas only to the owner. */
export function shownTo(row, { commercial = false, hidden = [], owner = false } = {}) {
  if (commercial && !owner && /n/.test(String(row[7] || ""))) return false;
  if (!owner && hidden.length) { const cs = String(row[0] || "").split(",").filter(Boolean); if (cs.length && cs.every((c) => hidden.includes(c))) return false; }
  return true;
}
/** The Wayback Machine's copy of a link nearest to a time: a plain address (no lookup), which the Wayback Machine resolves to
    its closest capture, so a report whose page is gone can still be opened. */
export function waybackUrl(link, date) {
  const ts = String(date || "").replace(/[^0-9]/g, "").slice(0, 14);
  return "https://web.archive.org/web/" + (ts.length >= 8 ? ts : "2") + "/" + link;
}
export const GDELT_CITE = { name: "The GDELT Project", url: "https://www.gdeltproject.org/" };
/** One result as the API sends it: the row's fields by name, where it is kept, a Wayback copy and its own SHA-256. A GDELT row
    names GDELT (its terms ask for a citation and a link). */
export function resultOf(row, doc) {
  const out = { cc: String(row[0] || "").split(",").filter(Boolean), date: row[1], title: row[2], orig: row[3] || "", outlet: row[4], link: row[5],
    wayback: waybackUrl(row[5], row[1]), flags: row[7] || "", topics: String(row[8] || "").split(",").filter(Boolean), day: doc.day, archived_at: doc.archived_at,
    source: doc.source.kind, sha256: rowSha(row) };
  if (doc.source.kind === "gdelt") out.via = GDELT_CITE;
  return out;
}
