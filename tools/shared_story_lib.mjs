// The story a shared link names, found on the server (rules shared-v1). A shared link (assets/osap-share.js deepLink) carries only
// short hashes: t = the headline's words, u = the article's address, d = the day it is filed under, and the country in the address.
// The words shown to whoever opens the link always come from OSAP's own news records, never from the link, so a made-up link can
// not put words or an address of its own on OSAP's page: it matches nothing.
// News reports only. Nothing owner-only, nothing from a paid data set and no social post is ever looked at here.
// The hashes must equal the page's (storyLinkKey, headlineWords, titleHash in index.html; titleKey, urlKey in assets/osap-share.js);
// tests/shared_story.test.mjs compares them.
import { storyTitle, storyLink } from "./news_dedupe.mjs";
import { shownTo } from "./news_archive_lib.mjs";

export const RULES = "shared-v1";
const HASH = /^[a-z0-9]{2,20}$/, DAY = /^\d{4}-\d{2}-\d{2}$/;

export function fnv(s) {
  let h1 = 0x811c9dc5, h2 = 0x01000193;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); h1 = Math.imul(h1 ^ c, 16777619); h2 = Math.imul(h2 ^ c, 2246822519); }
  return (h1 >>> 0).toString(36) + (h2 >>> 0).toString(36);
}
const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
/** entities left in a stored headline, as the page decodes them before it hashes or shows one */
export const plain = (s) => String(s || "").replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e) => {
  if (e[0] !== "#") return ENT[e.toLowerCase()] || m;
  const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
  return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m;
}).replace(/<\/?[a-z][^>]*>/gi, " ").replace(/\s+/g, " ").trim();
export const titleKey = (t) => { const w = storyTitle(plain(t)); return w ? fnv(w) : ""; };
export const urlKey = (u) => (/^https?:\/\//i.test(String(u || "")) ? fnv(storyLink(u)) : "");

/** The request's query string -> { cc, t, u, d }, or null when it names no story. */
export function parseAsk(p) {
  const g = (k, re) => { const v = String(p.get(k) || ""); return re.test(v) ? v : ""; };
  const o = { cc: g("cc", /^[a-z]{2,3}$/), t: g("t", HASH), u: g("u", HASH), d: g("d", DAY) };
  return o.cc && (o.t || o.u) ? o : null;
}

/** news and history items ({ title, title_en, link, date, outlet… }) as index rows, so both kinds are matched the same way */
export const rowOf = (i, cc) => [cc, String(i.date || ""), i.title_en || i.title || "", i.title || "", i.outlet || "", i.link || "", "",
  (i.nc ? "n" : "") + (i.state ? "g" : "") + (i.title_en && i.mt && i.mt !== "untranslated" ? "m" : ""), "", ""];

/** The row the link names: the same article first, then the same headline (in the link's own country before any other), newest first. */
export function findRow(rows, ask, who) {
  let best = null, rank = 0;
  for (const r of rows) {
    if (!Array.isArray(r) || !/^https?:\/\//i.test(String(r[5] || "")) || !r[2]) continue;
    const here = String(r[0] || "").split(",").includes(ask.cc);
    let k = 0;
    if (ask.u && urlKey(r[5]) === ask.u) k = here ? 4 : 3;
    else if (ask.t && (titleKey(r[2]) === ask.t || (r[3] !== r[2] && titleKey(r[3]) === ask.t))) k = here ? 2 : 1;
    if (!k || k < rank || (k === rank && best && String(r[1]) <= String(best[1]))) continue;
    if (!shownTo(r, who)) continue;
    best = r; rank = k;
  }
  return best;
}
/** What is sent: headline, outlet, date and the original's address. No summary, place, picture or OSAP analysis. */
export function cardOf(r) {
  const f = String(r[7] || ""), title = plain(r[2]), orig = plain(r[3]);
  return { title, orig: orig && orig !== title ? orig : "", outlet: plain(r[4]) || "Source not named", date: String(r[1] || "").slice(0, 16), link: r[5], state: f.includes("g"), mt: f.includes("m") };
}
