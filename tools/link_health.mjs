// Is an archived report's original page still there? (rules linkhealth-v1)
// Old links rot: a 2015 article can be gone, moved to a site's front page, or answer "page not found" with a 200. The Archive
// asks this when a report is opened, so a dead original is marked and the Wayback copy becomes the main button.
//
// The answer is about the link only, never proof about the story: "ok" (the page answers), "gone" (404/410, the site no longer
// exists, redirected to a front page, or the page itself says it was not found) or "unknown" (blocked, slow, a server error, or
// an address this check will not visit). Only the status and a reason go back; the page body is never stored, logged or returned.
//
// Safety (the address comes from a user): http/https on ports 80/443 only, no user:password, no IP literals or local names, and
// every address a host name resolves to must be public, checked again on each redirect (at most MAX_HOPS). One GET with a short
// timeout, at most MAX_BYTES of the body read, then the connection is dropped.
import { lookup as dnsLookup } from "node:dns/promises";
import { isIP } from "node:net";
import { clientFor } from "./client_name.mjs";

export const RULES = "linkhealth-v1", MAX_HOPS = 4, TIMEOUT_MS = 6000, MAX_BYTES = 64 * 1024, MAX_URL = 2048;

/** true when an IPv4 or IPv6 address is one this check must never visit (private, loopback, link-local, multicast, reserved) */
export function privateAddr(a) {
  a = String(a || "").toLowerCase();
  const m4 = /^(?:::ffff:)?(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(a);
  if (m4) {
    const [x, y, z] = [+m4[1], +m4[2], +m4[3]];   // of 192.0.x.x only two blocks are reserved: whitehouse.gov and many news sites sit in 192.0.64.0 and up
    return x === 0 || x === 10 || x === 127 || x >= 224 || (x === 100 && y >= 64 && y <= 127) || (x === 169 && y === 254) ||
      (x === 172 && y >= 16 && y <= 31) || (x === 192 && y === 168) || (x === 192 && y === 0 && (z === 0 || z === 2)) || (x === 198 && (y === 18 || y === 19));
  }
  if (isIP(a) === 6) return a === "::" || a === "::1" || /^f[cd]/.test(a) || /^fe[89ab]/.test(a) || /^ff/.test(a) || /^::ffff:/.test(a) || /^64:ff9b:/.test(a) || /^2001:db8:/.test(a);
  return true;
}

/** the URL if this check may visit it, else null */
export function checkable(u) {
  if (typeof u !== "string" || !u || u.length > MAX_URL) return null;
  let url; try { url = new URL(u); } catch { return null; }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  if (url.username || url.password) return null;
  if (url.port && url.port !== "80" && url.port !== "443") return null;
  const h = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (!h || isIP(h) || !h.includes(".") || /\.(local|localhost|internal|lan|home|corp|arpa)$/.test(h) || h === "localhost") return null;
  return url;
}

const SOFT404 = /<title[^>]*>[^<]{0,200}?(page not found|not found|404|can[’']t be found|cannot be found|no longer available|does not exist|seite nicht gefunden|página no encontrada|page introuvable)[^<]{0,200}<\/title>/i;

/** { link: "ok"|"gone"|"unknown", why, code? } for one address. deps: { fetch, lookup } (tests) */
export async function linkHealth(u, deps = {}) {
  const get = deps.fetch || fetch, lookup = deps.lookup || ((h) => dnsLookup(h, { all: true, verbatim: true }));
  let url = checkable(u);
  if (!url) return { link: "unknown", why: "This address is not checked." };
  const firstPath = url.pathname;
  for (let hop = 0; hop <= MAX_HOPS; hop++) {
    let addrs;
    try { addrs = await lookup(url.hostname); }
    catch (e) {
      if (e && (e.code === "ENOTFOUND" || e.code === "ENODATA")) return { link: "gone", why: "The site no longer exists." };
      return { link: "unknown", why: "The site could not be reached." };
    }
    if (!addrs || !addrs.length || addrs.some((x) => privateAddr(x.address || x))) return { link: "unknown", why: "This address is not checked." };
    let r;
    try { r = await get(url.href, { method: "GET", redirect: "manual", headers: { "user-agent": clientFor(url.href), accept: "text/html,*/*;q=0.5" }, signal: AbortSignal.timeout(TIMEOUT_MS) }); }
    catch { return { link: "unknown", why: "The site did not answer in time." }; }
    const code = r.status;
    if (code >= 300 && code < 400) {
      const loc = r.headers.get("location"); cancel(r);
      if (!loc) return { link: "unknown", why: "The site sent a redirect with no address.", code };
      let next; try { next = new URL(loc, url); } catch { return { link: "unknown", why: "The site sent a bad redirect.", code }; }
      // an article that now lands on the site's front page is gone
      if (firstPath.length > 1 && (next.pathname === "/" || next.pathname === "") && !next.search) return { link: "gone", why: "The page now sends you to the site's front page.", code };
      url = checkable(next.href);
      if (!url) return { link: "unknown", why: "The page moved to an address that is not checked.", code };
      continue;
    }
    if (code === 404 || code === 410) { cancel(r); return { link: "gone", why: code === 410 ? "The site says the page was removed." : "The site says the page is not found.", code }; }
    if (code >= 200 && code < 300) {
      const head = await firstBytes(r);
      if (SOFT404.test(head)) return { link: "gone", why: "The page says it was not found.", code };
      return { link: "ok", why: "The page answers.", code };
    }
    cancel(r);
    return { link: "unknown", why: code === 401 || code === 403 || code === 429 ? "The site blocks automatic checks." : "The site answered with an error.", code };
  }
  return { link: "unknown", why: "Too many redirects." };
}

function cancel(r) { try { r.body && r.body.cancel(); } catch {} }
async function firstBytes(r) {
  if (!r.body || !r.body.getReader) { try { return String(await r.text()).slice(0, MAX_BYTES); } catch { return ""; } }
  const rd = r.body.getReader(), dec = new TextDecoder();
  let s = "", n = 0;
  try {
    while (n < MAX_BYTES) { const { done, value } = await rd.read(); if (done) break; n += value.length; s += dec.decode(value, { stream: true }); }
  } catch {} finally { try { rd.cancel(); } catch {} }
  return s.slice(0, MAX_BYTES);
}
