// Fetch helpers shared by the news job (tools/refresh_news.mjs) and the data-set job (tools/refresh_topics.mjs):
// one feed read with a timeout, the robots.txt check every news search goes through, and Bing's click-through unwrapping.
import { charsetOf } from "./feedparse.mjs";
import { clientFor, isUs } from "./client_name.mjs";
const FEED_TIMEOUT = 20000;
// where each address was served from after any redirect (a web-page source's links are relative to that address)
const landedAt = new Map();
export const landed = (url) => landedAt.get(url) || url;
export async function getFeed(url) {
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), FEED_TIMEOUT);
  try {
    const r = await fetch(url, { signal: ctl.signal, headers: { "user-agent": clientFor(url), accept: "application/rss+xml, application/xml, text/xml, */*" } });
    if (!r.ok) throw new Error("HTTP " + r.status);
    if (r.url) landedAt.set(url, r.url);
    return decodeBody(r.headers.get("content-type"), Buffer.from(await r.arrayBuffer()));
  } finally { clearTimeout(t); }
}
// A page in a legacy Chinese encoding (the Taiwan Affairs Office's lists are gb2312) is decoded by the charset the server or the
// page names; everything else stays UTF-8. SITREP gap 17 Dec 2026: PR #1222 taught the other fetch helper this, but the feed
// reader used this one, so every TAO headline arrived as mojibake and the relevance check dropped all of them.
export function decodeBody(ctype, buf) {
  return new TextDecoder(charsetOf(ctype, buf)).decode(buf);
}
// Search-engine fallbacks are read only when the site's robots.txt allows the path for every user agent (and for OSAP, when a site names it).
// robots.txt is read once a run for each site, so one dropped connection used to answer for every search on that site: on 31 Dec 2026
// the runs of 01:24Z and 06:06Z lost all 288 Bing searches that way, and one country had no news. A read that fails is tried again
// after each of these pauses. Still no answer after that means no permission, as before; a refusal (HTTP 4xx) is an answer.
export const ROBOTS_WAITS = [2000, 8000];
export async function robotsText(origin, read = getFeed, waits = ROBOTS_WAITS) {
  for (let n = 0; ; n++) {
    try { return await read(origin + "/robots.txt"); }
    catch (e) {
      if (/HTTP 4/.test(e.message)) return "";
      if (n >= waits.length) { console.log("robots.txt could not be read: " + origin + " (" + (e.name === "AbortError" ? "timed out" : e.message) + "), tried " + (n + 1) + " times"); return null; }
      await new Promise((r) => setTimeout(r, waits[n]));
    }
  }
}
const robotsCache = {};
export async function robotsAllow(url) {
  const u = new URL(url);
  if (!(u.origin in robotsCache)) robotsCache[u.origin] = robotsText(u.origin);
  const txt = await robotsCache[u.origin];
  if (txt === null) return false;                       // robots.txt unreachable: do not assume permission
  let on = false, best = { len: -1, allow: true };
  const path = u.pathname + u.search;
  for (const raw of txt.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, "").trim(), m = line.match(/^([a-z-]+)\s*:\s*(.*)$/i); if (!m) continue;
    const k = m[1].toLowerCase(), v = m[2].trim();
    if (k === "user-agent") { on = isUs(v); continue; }
    if (!on || (k !== "allow" && k !== "disallow") || !v) continue;
    const re = new RegExp("^" + v.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\\\$$/, "$"));
    if (re.test(path) && v.length > best.len) best = { len: v.length, allow: k === "allow" };
  }
  return best.allow;
}
// Bing wraps each result in a click-through link; keep the publisher's own address and name instead.
export function unwrap(link) {
  try { const u = new URL(link); if (/bing\.com$/.test(u.hostname) && u.searchParams.get("url")) return u.searchParams.get("url"); } catch (e) {}
  return link;
}
