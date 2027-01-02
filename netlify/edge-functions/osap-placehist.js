// Background on a place (assets/osap-placehist.js): the English Wikipedia articles whose subject stands near a spot on the map,
// each with the opening lines, and, for one article, the sources it cites (owner, 2 Jan 2027: "How difficult would it be to add
// the history behind locations?"). Background only: nothing here becomes a report, a claim or evidence, and no AI is used.
//   POST /api/place-history {"lat":14.803,"lon":100.614}   the articles near the spot
//   POST /api/place-history {"page":65734907}              the sources that article cites, by section, and the exact version read
// - Asked through OSAP's server, so Wikipedia never sees who is looking at which place. The spot is sent in the body, never in the
//   address, so the host's request log does not hold it; it is rounded to 3 decimals (about 100 m); nothing is logged or stored.
//   Answers stay in this server's memory for a day at most, filed by spot or article and never by account.
// - Signed-in pages of this site only, 30 questions a minute for one sign-in.
// - Wikipedia allows a named client about 200 requests a minute. One question is one request (two where nothing is within 10 km);
//   when Wikipedia says "too many requests" nobody here asks again until the wait it names has passed, and the page is told how long.
// - Text: Wikipedia contributors, CC BY-SA 4.0. The page shows the credit, the licence and a link to the article with every extract.
import { clientFor } from "../../tools/client_name.mjs";

const API = "https://en.wikipedia.org/w/api.php";
export const NEAR_M = 10000, WIDE_KM = 100, MAX_ARTICLES = 20, MAX_SOURCES = 80;
const KEEP = 864e5, KEEP_NONE = 6 * 36e5, WAIT = 12000, A_MINUTE = 30;
const cache = new Map(), seen = new Map(), asks = new Map();
let restUntil = 0;

const reply = (obj, status, more) => new Response(JSON.stringify(obj), { status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff", ...more } });

async function signedIn(req) {
  const m = /(?:^|;\s*)nf_jwt=([^;]+)/.exec(req.headers.get("cookie") || "");
  if (!m) return "";
  const hit = seen.get(m[1]);
  if (hit && hit.until > Date.now()) return hit.v ? m[1] : "";
  const r = await fetch(new URL("/.netlify/identity/user", req.url), { headers: { authorization: "Bearer " + decodeURIComponent(m[1]) } }).catch(() => null);
  const v = !!(r && r.ok);
  if (seen.size > 500) seen.clear();
  seen.set(m[1], { until: Date.now() + 60000, v });
  return v ? m[1] : "";
}
function tooMany(who, now = Date.now()) {
  const a = asks.get(who);
  if (!a || now - a.t > 60000) { if (asks.size > 2000) asks.clear(); asks.set(who, { t: now, n: 1 }); return 0; }
  return ++a.n > A_MINUTE ? Math.ceil((a.t + 60000 - now) / 1000) || 1 : 0;
}

/** What is asked: { lat, lon } rounded, { page }, or null. */
export function asked(b) {
  if (!b || typeof b !== "object" || Array.isArray(b)) return null;
  if (b.page !== undefined) return b.lat === undefined && b.lon === undefined && Number.isInteger(b.page) && b.page > 0 && b.page < 1e10 ? { page: b.page } : null;
  const { lat, lon } = b;
  if (typeof lat !== "number" || typeof lon !== "number" || !(Math.abs(lat) <= 90) || !(Math.abs(lon) <= 180)) return null;
  return { lat: +lat.toFixed(3) + 0, lon: +lon.toFixed(3) + 0 };
}

class Busy extends Error { constructor(s) { super("busy"); this.wait = s; } }
async function wiki(params) {
  if (restUntil > Date.now()) throw new Busy(Math.ceil((restUntil - Date.now()) / 1000));
  const u = API + "?" + new URLSearchParams({ action: "query", format: "json", formatversion: "2", maxlag: "5", ...params });
  const r = await fetch(u, { headers: { "user-agent": clientFor(u), accept: "application/json" }, signal: AbortSignal.timeout(WAIT) });
  const rest = () => {
    const s = Math.min(300, Math.max(5, parseInt(r.headers.get("retry-after"), 10) || 30));
    restUntil = Date.now() + s * 1000;
    return new Busy(s);
  };
  if (r.status === 429 || r.status === 503) throw rest();
  if (!r.ok) throw new Error("HTTP " + r.status);
  const j = await r.json();
  if (j && j.error) { if (/^(maxlag|ratelimited)$/.test(j.error.code)) throw rest(); throw new Error(String(j.error.code || "error")); }
  return j;
}

/** One article from Wikipedia's answer, or null when it has no place of its own, no text, or is a list of same-named places. */
export function article(p) {
  const c = p && Array.isArray(p.coordinates) && p.coordinates.find((x) => x.primary && (!x.globe || x.globe === "earth"));
  const text = String((p && p.extract) || "").replace(/\s+/g, " ").trim(), url = String((p && p.fullurl) || ""), pp = (p && p.pageprops) || {};
  if (!c || !text || "disambiguation" in pp || !/^https:\/\/en\.wikipedia\.org\/wiki\//.test(url)) return null;
  return { id: p.pageid, title: String(p.title), about: String(pp["wikibase-shortdesc"] || "").slice(0, 160), text: text.length > 700 ? text.slice(0, 700).replace(/\s+\S*$/, "") + "…" : text, lat: c.lat, lon: c.lon, url };
}
const PROPS = { prop: "extracts|coordinates|info|pageprops", exintro: "1", explaintext: "1", exsentences: "3", exlimit: String(MAX_ARTICLES), colimit: String(MAX_ARTICLES),
  coprimary: "primary", inprop: "url", ppprop: "wikibase-shortdesc|disambiguation" };
const pages = (j) => ((j && j.query && j.query.pages) || []).map(article).filter(Boolean);
export async function near(at) {
  let list = pages(await wiki({ generator: "geosearch", ggscoord: at.lat + "|" + at.lon, ggsradius: String(NEAR_M), ggslimit: String(MAX_ARTICLES), ...PROPS })), km = NEAR_M / 1000;
  // open sea and empty country: geosearch stops at 10 km, Wikipedia's text search takes a wider circle
  if (!list.length) {
    km = WIDE_KM;
    list = pages(await wiki({ generator: "search", gsrsearch: "nearcoord:" + WIDE_KM + "km," + at.lat + "," + at.lon, gsrlimit: String(MAX_ARTICLES), ...PROPS }));
  }
  return { at: [at.lat, at.lon], km, articles: list };
}

/* ---------- the sources an article cites, read from its own text ---------- */
/** The end of the {{template}} that starts at i (after its closing braces), or -1. */
function closes(s, i) {
  for (let d = 0, k = i; k < s.length - 1; k++) {
    if (s[k] === "{" && s[k + 1] === "{") { d++; k++; } else if (s[k] === "}" && s[k + 1] === "}") { d--; k++; if (!d) return k + 1; }
  }
  return -1;
}
/** A template's parts, split at the bars that belong to it and not to a link or template inside it. */
function parts(t) {
  const out = [""]; let d = 0;
  for (let k = 0; k < t.length; k++) {
    const two = t.slice(k, k + 2);
    if (two === "{{" || two === "[[") { d++; out[out.length - 1] += two; k++; } else if (two === "}}" || two === "]]") { d--; out[out.length - 1] += two; k++; }
    else if (t[k] === "|" && d <= 0) out.push(""); else out[out.length - 1] += t[k];
  }
  return out;
}
const ENT = { nbsp: " ", ndash: "–", mdash: "—", amp: "&", quot: '"', lt: "<", gt: ">", apos: "'" };
/** Wiki text as plain words. */
export function plain(s) {
  let t = String(s || "");
  for (let n = 0; n < 4 && /\{\{/.test(t); n++) t = t.replace(/\{\{([^{}]*)\}\}/g, (m, x) => { const p = x.split("|"); return /^\s*(lang|transl|nihongo|'|interlanguage link|ill)/i.test(p[0]) ? " " + (/^\s*(lang|transl)/i.test(p[0]) ? p[p.length - 1] : p[1] || "") + " " : " "; });
  return t.replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, "$1").replace(/\[(?:https?:)?\/\/\S+\s*([^\]]*)\]/g, " $1").replace(/https?:\/\/\S+/g, " ").replace(/'{2,}/g, "").replace(/<[^>]*>/g, " ")
    .replace(/&(\w+);/g, (m, n) => ENT[n.toLowerCase()] || m).replace(/&#(\d{1,6});/g, (m, n) => (+n > 31 && +n < 0x110000 ? String.fromCodePoint(+n) : " ")).replace(/\s+/g, " ").replace(/\s+([,.;:)])/g, "$1").replace(/^[\s,.;:]+|[\s,;:]+$/g, "");
}
const web = (u) => { try { const x = new URL(String(u || "").trim().replace(/^\/\//, "https://")); return /^https?:$/.test(x.protocol) && !x.username && !x.password && x.href.length < 1500 ? x.href : ""; } catch { return ""; } };
function fromCite(t) {
  const p = parts(t.slice(2, -2)), name = p[0].trim().toLowerCase(), v = {};
  for (const x of p.slice(1)) { const e = x.indexOf("="); if (e > 0) v[x.slice(0, e).trim().toLowerCase()] = x.slice(e + 1).trim(); }
  const one = (...k) => { for (const x of k) { const w = plain(v[x]); if (w) return w; } return ""; };
  const doi = String(v.doi || "").trim(), last = one("last", "last1", "author", "author1", "editor-last", "editor1-last", "editor"), first = v.last || v.last1 ? one("first", "first1") : "";
  const more = ["last2", "author2"].some((k) => v[k]);
  return { kind: (/^cite\s+(\w+)/.exec(name) || [])[1] || "", title: one("title", "chapter", "trans-title", "script-title").slice(0, 240), by: (last ? last + (first ? ", " + first : "") + (more ? " and others" : "") : "").slice(0, 120),
    from: one("work", "website", "newspaper", "journal", "magazine", "publisher", "agency", "institution", "series").slice(0, 120), date: one("date", "year", "publication-date").slice(0, 40),
    url: web(v.url) || web(v["chapter-url"]) || (/^10\.\d{4,}\/\S+$/.test(doi) ? web("https://doi.org/" + encodeURI(doi)) : ""), copy: web(v["archive-url"] || v.archiveurl) };
}
function fromText(t) {
  const u = /(?:https?:)?\/\/[^\s\]|}<>"]+/.exec(t), title = plain(t);
  return title || u ? { kind: "", title: title.slice(0, 240), by: "", from: "", date: "", url: u ? web(u[0]) : "", copy: "" } : null;
}
/** Every source an article's text cites: [{ n, section, kind, title, by, from, date, url, copy }], in the order they come, each once. */
export function sources(text) {
  const s = String(text || "").replace(/<!--[\s\S]*?-->/g, "").replace(/<nowiki>[\s\S]*?<\/nowiki>/gi, "");
  const out = [], had = new Set(); let section = "", m, stop = 0;
  const add = (x) => {
    if (!x || !(x.title || x.url)) return;
    const k = (x.url || x.title + "|" + x.by).toLowerCase(); if (had.has(k)) return; had.add(k);
    out.push({ n: out.length + 1, section, ...x, title: x.title || new URL(x.url).hostname });
  };
  const cites = (t) => { let n = 0, c; const re = /\{\{\s*(?:cite\s+\w|citation\s*\|)/gi; while ((c = re.exec(t))) { const e = closes(t, c.index); if (e < 0) break; add(fromCite(t.slice(c.index, e))); re.lastIndex = e; n++; } return n; };
  const re = /^==([^=].*?)==[ \t]*$|<ref\b((?:"[^"]*"|[^>"])*)>|\{\{\s*(?:cite\s+\w|citation\s*\|)/gim;
  while ((m = re.exec(s))) {
    if (m[1] !== undefined) { section = plain(m[1]); continue; }
    if (m[2] !== undefined) {
      if (/\/\s*$/.test(m[2])) continue;
      stop = s.indexOf("</ref", re.lastIndex); if (stop < 0) break;
      const t = s.slice(re.lastIndex, stop);
      if (!cites(t) && !/^\s*\{\{\s*(sfn|harv|r\s*\|)/i.test(t)) add(fromText(t));
      re.lastIndex = stop; continue;
    }
    const e = closes(s, m.index); if (e < 0) break;
    add(fromCite(s.slice(m.index, e))); re.lastIndex = e;
  }
  return out;
}
export async function cited(page) {
  const j = await wiki({ prop: "revisions|info", pageids: String(page), rvprop: "ids|timestamp|content", rvslots: "main", inprop: "url" });
  const p = j && j.query && j.query.pages && j.query.pages[0], r = p && p.revisions && p.revisions[0], t = r && r.slots && r.slots.main && r.slots.main.content;
  if (!p || p.missing || p.ns !== 0 || typeof t !== "string") return null;
  const all = sources(t);
  return { id: p.pageid, title: p.title, version: r.revid, edited: r.timestamp, versionUrl: "https://en.wikipedia.org/w/index.php?oldid=" + r.revid, total: all.length, sources: all.slice(0, MAX_SOURCES) };
}

export default async (req) => {
  if (req.method !== "POST") return reply({ error: "method" }, 405);
  const site = req.headers.get("sec-fetch-site");
  if (site && site !== "same-origin") return reply({ error: "OSAP pages only" }, 403);
  const raw = await req.text().catch(() => "");
  let q = null; try { q = raw.length < 300 ? asked(JSON.parse(raw)) : null; } catch { /* not JSON */ }
  if (!q) return reply({ error: "lat and lon, or page, needed" }, 400);
  const who = await signedIn(req);
  if (!who) return reply({ error: "sign in" }, 401);
  const key = q.page ? "p" + q.page : q.lat + "," + q.lon, hit = cache.get(key);
  if (hit && hit.until > Date.now()) return reply(hit.body, 200);
  const over = tooMany(who);
  if (over) return reply({ error: "busy", wait: over }, 429, { "retry-after": String(over) });
  try {
    const body = q.page ? await cited(q.page) : await near(q);
    if (!body) return reply({ error: "no such article" }, 404);
    if (cache.size > 1000) cache.clear();
    cache.set(key, { until: Date.now() + (q.page || body.articles.length ? KEEP : KEEP_NONE), body });
    return reply(body, 200);
  } catch (e) {
    if (e instanceof Busy) return reply({ error: "busy", wait: e.wait }, 503, { "retry-after": String(e.wait) });
    return reply({ error: "Wikipedia did not answer" }, 502);
  }
};

export const config = { path: "/api/place-history", onError: "bypass" };
