// The archive's word index (rules wix-v1; owner 2026-12-13: the archive gets its own section with Boolean search, "index
// first, then the section"). Pure functions only: the build job (tools/news_wix.mjs), the search function
// (netlify/functions/osap-news-archive.mjs) and tests/news_wix.test.mjs share them.
//
// What it is: a projection, never a record. It is rebuilt from the sealed day files (tools/news_archive_lib.mjs) and can be
// thrown away and rebuilt at any time; every result it returns names the sealed day it came from, and the day file stays the
// thing to check. One index file per shard: a collection and a period (GDELT: a year; OSAP's own: a month, rebuilt as days
// are sealed). Each file is laid out so a search reads only the few small pieces it needs with HTTP Range requests:
//
//   "OSAPWIX1" | header length (4 bytes, big endian) | header (gzip JSON) | blobs (each gzip JSON)
//
//   header: { schema, rules, col, period, n, days: [{ d, first, n, sha256 }], blocks: [len, ...] (rows, BLOCK each),
//             buckets: [len, ...] (1024+ term buckets), vocab: [[len, firstTerm], ...], built_at }
//   blobs follow in that order (row blocks, buckets, vocabulary); offsets are the running sum of the lengths
//   row block: [row, ...] (the archive's 10 fields, exactly as sealed)
//   bucket:    { term: [delta-encoded row ids], ... }
//   vocab:     [[term, rows], ...] sorted, for word* lookups
//
// Row ids run 0..n-1 in time order (day, then the row's own time), so "earliest first" is the order of the ids.
// Terms: words of the headline and the original headline (folded: lower case, accents off), plus field terms: o:<outlet>,
// o:<link domain>, c:<country>, f:<flag>. No positions are kept, so a "phrase" is found as all its words and then checked
// against the headline when the row is read; a count with a phrase in it is an upper bound and says so.
import zlib from "node:zlib";

export const RULES = "wix-v1";
export const SCHEMA = "osap-news-wix/1";
export const MAGIC = "OSAPWIX1";
export const BLOCK = 256;          // rows per row block (~20-40 KB gzip): a page of results reads a handful
export const BUCKETS = 1024;       // term buckets per shard: a word reads one bucket, ~50 KB on a GDELT year
export const VOCAB_BLOCK = 4000;   // terms per vocabulary block
export const MAX_TERMS = 12, MAX_EXPAND = 64, MIN_PREFIX = 3;
const STOP = new Set("a an and are as at be by for from has have in is it of on or the to was were with".split(" "));

export const fold = (s) => String(s || "").normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase();
/** Words of a text: letters and digits, 2 to 40 characters, stop words left out. */
export function words(s) {
  const out = [];
  for (const w of fold(s).split(/[^\p{L}\p{N}]+/u)) if (w.length >= 2 && w.length <= 40 && !STOP.has(w)) out.push(w);
  return out;
}
const fieldVal = (s) => fold(s).trim().replace(/\s+/g, "_").replace(/[^\p{L}\p{N}._-]/gu, "").slice(0, 80);
export function domainOf(link) { try { return new URL(link).hostname.replace(/^www\./, "").toLowerCase(); } catch (e) { return ""; } }
/** Every term a row is found under. */
export function termsOf(row) {
  const t = new Set(words(row[2] + " " + (row[3] || "")));
  if (row[4]) t.add("o:" + fieldVal(row[4]));
  const dom = domainOf(row[5]); if (dom) t.add("o:" + dom);
  for (const c of String(row[0] || "").split(",")) if (/^[a-z]{2,3}$/.test(c)) t.add("c:" + c);
  for (const f of String(row[7] || "")) if (/[a-z]/.test(f)) t.add("f:" + f);
  return t;
}
/** FNV-1a: which bucket a term lives in. */
export function bucketOf(term, n = BUCKETS) {
  let h = 0x811c9dc5;
  for (let i = 0; i < term.length; i++) { h ^= term.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h % n;
}
const delta = (ids) => ids.map((v, i) => (i ? v - ids[i - 1] : v));
const undelta = (d) => { const out = new Int32Array(d.length); let v = 0; for (let i = 0; i < d.length; i++) { v += d[i]; out[i] = v; } return out; };

/* ---------- building a shard ---------- */
/** Bucket count for a shard: grows with its postings so a bucket stays small (~5 K ids), 1024 to 16384. */
export function bucketCount(postings) { let n = BUCKETS; while (n < 16384 && postings / n > 5000) n *= 2; return n; }
/** A shard builder. Add days oldest first (each day's rows as sealed); row blocks are written as they fill, so a GDELT year
 *  never sits in memory as rows, only as term lists. build() gives the file as a Buffer. */
export function shardBuilder(col, period) {
  const meta = [], post = new Map(), blockBlobs = [];
  let id = 0, block = [], postings = 0, last = "";
  const gz = (obj) => zlib.gzipSync(Buffer.from(JSON.stringify(obj)), { level: 9 });
  const flush = () => { if (block.length) { blockBlobs.push(gz(block)); block = []; } };
  return {
    addDay(day, rows, sha256) {
      if (day <= last) throw new Error("days must be added oldest first: " + day + " after " + last);
      last = day;
      const sorted = rows.map((r, i) => [r, i]).sort((a, b) => (a[0][1] < b[0][1] ? -1 : a[0][1] > b[0][1] ? 1 : a[1] - b[1])).map((x) => x[0]);
      meta.push({ d: day, first: id, n: sorted.length, sha256: sha256 || "" });
      for (const r of sorted) {
        for (const t of termsOf(r)) { let l = post.get(t); if (!l) post.set(t, (l = [])); l.push(id); postings++; }
        block.push(r); id++;
        if (block.length === BLOCK) flush();
      }
    },
    build(now = new Date()) {
      flush();
      const nb = bucketCount(postings), bk = Array.from({ length: nb }, () => ({}));
      for (const [t, l] of post) bk[bucketOf(t, nb)][t] = delta(l);
      const bucketBlobs = bk.map(gz);
      const terms = [...post.keys()].sort(), vocabBlobs = [], vocab = [];
      for (let i = 0; i < terms.length; i += VOCAB_BLOCK) {
        const part = terms.slice(i, i + VOCAB_BLOCK).map((t) => [t, post.get(t).length]);
        const z = gz(part); vocabBlobs.push(z); vocab.push([z.length, part[0][0]]);
      }
      // blobs lie in this order: row blocks, buckets, vocabulary; the header keeps only lengths (offsets add up on open)
      const header = { schema: SCHEMA, rules: RULES, col, period, n: id, days: meta, blocks: blockBlobs.map((z) => z.length),
        buckets: bucketBlobs.map((z) => z.length), vocab, terms: terms.length, postings, built_at: now.toISOString().slice(0, 19) + "Z" };
      const hz = gz(header), len = Buffer.alloc(4); len.writeUInt32BE(hz.length);
      return { body: Buffer.concat([Buffer.from(MAGIC), len, hz, ...blockBlobs, ...bucketBlobs, ...vocabBlobs]), header };
    },
  };
}

/* ---------- reading a shard (through a range reader: (start, endInclusive) => Promise<Buffer>) ---------- */
export async function openShard(read) {
  const head = await read(0, 65535);
  if (head.slice(0, 8).toString() !== MAGIC) throw new Error("not an index file");
  const hl = head.readUInt32BE(8), need = 12 + hl;
  const hbuf = head.length >= need ? head.slice(12, need) : Buffer.concat([head.slice(12), await read(head.length, need - 1)]);
  const h = JSON.parse(zlib.gunzipSync(hbuf).toString("utf8"));
  if (h.schema !== SCHEMA) throw new Error("unknown index schema");
  let at = need;
  const place = (lens) => lens.map((l) => { const x = [at, l]; at += l; return x; });
  const blocks = place(h.blocks), buckets = place(h.buckets), vocab = place(h.vocab.map((v) => v[0])).map((x, i) => [x[0], x[1], h.vocab[i][1]]);
  const cache = new Map();
  const blob = async (key, [o, l]) => {
    if (cache.has(key)) return cache.get(key);
    const v = JSON.parse(zlib.gunzipSync(await read(o, o + l - 1)).toString("utf8"));
    cache.set(key, v); if (cache.size > 400) cache.delete(cache.keys().next().value);
    return v;
  };
  const nb = buckets.length;
  const shard = {
    h,
    /** Row ids for one exact term. */
    async term(t) { const k = bucketOf(t, nb), b = await blob("b" + k, buckets[k]); return b[t] ? undelta(b[t]) : new Int32Array(0); },
    /** Terms starting with p (at most MAX_EXPAND, most used first). */
    async prefix(p) {
      let i = 0;
      while (i + 1 < vocab.length && vocab[i + 1][2] <= p) i++;
      const out = [];
      for (let k = i; k < vocab.length && (k === i || vocab[k][2] < p + "\uffff"); k++) for (const [t, n] of await blob("v" + k, vocab[k])) if (t.startsWith(p)) out.push([t, n]);
      return out.sort((a, b) => b[1] - a[1]).slice(0, MAX_EXPAND).map((x) => x[0]);
    },
    async rows(ids) {
      const by = new Map();
      for (const id of ids) { const k = Math.floor(id / BLOCK); if (!by.has(k)) by.set(k, []); by.get(k).push(id); }
      const out = new Map();
      await Promise.all([...by.keys()].map(async (k) => { const b = await blob("r" + k, blocks[k]); for (const id of by.get(k)) out.set(id, b[id - k * BLOCK]); }));
      return ids.map((id) => out.get(id));
    },
    dayOf(id) { let lo = 0, hi = h.days.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (h.days[m].first <= id) lo = m; else hi = m - 1; } return h.days[lo]; },
    /** The row-id span of days within from..to (inclusive), or null. */
    span(from, to) {
      const ds = h.days.filter((x) => (!from || x.d >= from) && (!to || x.d <= to) && x.n);
      return ds.length ? [ds[0].first, ds[ds.length - 1].first + ds[ds.length - 1].n] : null;
    },
  };
  return shard;
}

/* ---------- the query language ---------- */
// words, "a phrase", word*, field:value (outlet:, cc:, title: (= words)), AND, OR, NOT, -word, ( ). Words side by side mean AND.
export function parseQuery(q) {
  const src = String(q || "").replace(/[\u0000-\u001f]/g, " ").slice(0, 400), toks = [];
  const re = /\s*(\(|\)|-?"[^"]*"|-?[^\s()"]+)/g; let m;
  while ((m = re.exec(src))) toks.push(m[1]);
  let i = 0, terms = 0;
  const err = (s) => { throw new Error(s); };
  const leaf = (raw) => {
    let neg = false, t = raw;
    if (t.startsWith("-") && t.length > 1) { neg = true; t = t.slice(1); }
    let node;
    if (t.startsWith('"')) {
      const ws = words(t.replace(/"/g, ""));
      if (!ws.length) return null;
      node = ws.length === 1 ? { w: ws[0] } : { phrase: ws, text: fold(t.replace(/"/g, "")).replace(/\s+/g, " ").trim() };
    } else {
      const f = /^(outlet|cc|title|country|source):(.+)$/i.exec(t);
      if (f) {
        const k = f[1].toLowerCase(), v = f[2];
        if (k === "cc" || k === "country") { if (!/^[a-z]{2,3}$/i.test(v)) err("cc: needs a 2 or 3 letter country code"); node = { w: "c:" + v.toLowerCase() }; }
        else if (k === "outlet" || k === "source") node = { w: "o:" + fieldVal(v) };
        else { const ws = words(v); if (!ws.length) return null; node = { w: ws[0] }; }
      } else if (/\*$/.test(t)) {
        const p = fold(t.slice(0, -1)).replace(/[^\p{L}\p{N}]/gu, "");
        if (p.length < MIN_PREFIX) err(`word* needs at least ${MIN_PREFIX} letters before the *`);
        node = { prefix: p };
      } else {
        const ws = words(t);
        if (!ws.length) return null;
        node = ws.length === 1 ? { w: ws[0] } : { and: ws.map((w) => ({ w })) };
      }
    }
    if (++terms > MAX_TERMS) err(`at most ${MAX_TERMS} terms`);
    return neg ? { not: node } : node;
  };
  const isOp = (t, o) => t && t.toUpperCase() === o && !t.startsWith('"');
  function atom() {
    const t = toks[i];
    if (t === undefined) err("the search ends too soon");
    if (t === "(") { i++; const e = orE(); if (toks[i] !== ")") err("a ( is not closed"); i++; return e; }
    if (t === ")") err("a ) has no (");
    if (isOp(t, "NOT")) { i++; const a = atom(); return a ? { not: a } : null; }
    i++; return leaf(t);
  }
  function andE() {
    const parts = [];
    while (i < toks.length && toks[i] !== ")" && !isOp(toks[i], "OR")) {
      if (isOp(toks[i], "AND")) { i++; continue; }
      const a = atom(); if (a) parts.push(a);
    }
    if (!parts.length) return null;
    return parts.length === 1 ? parts[0] : { and: parts };
  }
  function orE() {
    const parts = [andE()];
    while (isOp(toks[i], "OR")) { i++; parts.push(andE()); }
    const p = parts.filter(Boolean);
    if (!p.length) return null;
    return p.length === 1 ? p[0] : { or: p };
  }
  const tree = orE();
  if (i < toks.length) err("a ) has no (");
  if (!tree) return null;
  if (!positive(tree)) err("give at least one word to find, not only words to leave out");
  return tree;
}
/** Does the tree find anything on its own (not only NOT)? */
function positive(n) {
  if (n.not) return false;
  if (n.and) return n.and.some(positive);
  if (n.or) return n.or.every(positive);
  return true;
}
export const hasPhrase = (n) => !!n && (!!n.phrase || (n.and || n.or || []).some(hasPhrase) || (!!n.not && hasPhrase(n.not)));
/** The terms a tree needs read (exact terms and prefixes). */
export function needs(n, out = { terms: new Set(), prefixes: new Set() }) {
  if (n.w) out.terms.add(n.w);
  else if (n.phrase) n.phrase.forEach((w) => out.terms.add(w));
  else if (n.prefix) out.prefixes.add(n.prefix);
  else (n.and || n.or || [n.not]).forEach((c) => needs(c, out));
  return out;
}

/* ---------- sorted id list algebra ---------- */
export function and2(a, b) { const o = []; let i = 0, j = 0; while (i < a.length && j < b.length) { if (a[i] === b[j]) { o.push(a[i]); i++; j++; } else if (a[i] < b[j]) i++; else j++; } return Int32Array.from(o); }
export function or2(a, b) { const o = []; let i = 0, j = 0; while (i < a.length || j < b.length) { if (j >= b.length || (i < a.length && a[i] < b[j])) o.push(a[i++]); else if (i >= a.length || b[j] < a[i]) o.push(b[j++]); else { o.push(a[i]); i++; j++; } } return Int32Array.from(o); }
export function not2(a, b) { const o = []; let i = 0, j = 0; while (i < a.length) { if (j >= b.length || a[i] < b[j]) o.push(a[i++]); else if (a[i] === b[j]) { i++; j++; } else j++; } return Int32Array.from(o); }
/** Evaluate a tree given each term's ids (lists: Map term -> Int32Array) and expanded prefixes (Map prefix -> [terms]). */
export function evaluate(n, lists, expand) {
  const E = (x) => evaluate(x, lists, expand), empty = new Int32Array(0);
  if (n.w) return lists.get(n.w) || empty;
  if (n.phrase) return n.phrase.map((w) => lists.get(w) || empty).reduce(and2);
  if (n.prefix) return (expand.get(n.prefix) || []).map((t) => lists.get(t) || empty).reduce(or2, empty);
  if (n.or) return n.or.map(E).reduce(or2);
  if (n.and) {
    const pos = n.and.filter((c) => !c.not), neg = n.and.filter((c) => c.not);
    let r = pos.map(E).sort((a, b) => a.length - b.length).reduce(and2);
    for (const c of neg) r = not2(r, E(c.not));
    return r;
  }
  if (n.not) return empty;   // a bare NOT inside OR finds nothing on its own (parseQuery refuses a query of only NOTs)
  return empty;
}
/** Does a row's headline hold every phrase of the tree that must be there? (Checked when the row is read.) */
export function phrasesHold(n, row) {
  const text = " " + words(row[2] + " " + (row[3] || "")).join(" ") + " ";
  const ok = (x) => {
    if (x.phrase) return text.includes(" " + x.phrase.join(" ") + " ");
    if (x.and) return x.and.every((c) => (c.not ? !(c.not.phrase && ok(c.not)) : ok(c)));
    if (x.or) return x.or.some(ok);
    return true;
  };
  return ok(n);
}
/** Matches per month from row ids, for the timeline. */
export function monthCounts(shard, ids) {
  const out = {};
  for (const x of shard.h.days) {
    const a = lowerBound(ids, x.first), b = lowerBound(ids, x.first + x.n);
    if (b > a) { const k = x.d.slice(0, 7); out[k] = (out[k] || 0) + (b - a); }
  }
  return out;
}
export function lowerBound(a, v) { let lo = 0, hi = a.length; while (lo < hi) { const m = (lo + hi) >> 1; if (a[m] < v) lo = m + 1; else hi = m; } return lo; }
/** Keep ids inside [lo, hi). */
export function clip(ids, span) { if (!span) return new Int32Array(0); return ids.slice(lowerBound(ids, span[0]), lowerBound(ids, span[1])); }

/** Which shard a day belongs to in a collection. */
export const periodOf = (col, day) => (col === "gdelt" ? day.slice(0, 4) : day.slice(0, 7));
export const wixAsset = (col, period) => "wix-" + col + "-" + period + ".bin";
