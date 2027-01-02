// Follow it to the source (rules srcdoc-v1, tools/source_docs_lib.mjs): the official documents behind a claim, for an analyst.
//   GET /api/source-docs                                 which collections there are and the plan that opens them; anyone may ask
//   GET /api/source-docs?q=…[&from=][&to=][&col=a,b]     signed in, with the plan tools/tiers.mjs FEATURES.sources names: each
//                                                        collection's matches, and a collection that failed says so
//   GET /api/source-docs?site=<address>&q=…[&from=][&to=] same: one site the analyst names (a company, a ministry, a senator), through
//                                                        the site's own search or list of pages, where its robots.txt allows it
//   GET /api/source-docs?open=<url>&q=…                  same: one document read, and only the passages that hold the words, with
//                                                        the page in a PDF, the SHA-256 of the bytes read and the time
//   GET /api/source-docs?open=<url>&whole=1              same: the whole document for the viewer (assets/osap-docview.js), only from sites
//                                                        that let anyone reuse what they publish (showsWhole): a PDF as its own bytes,
//                                                        a page as its text. Any other site: the passages above and its link
//   GET /api/source-docs?company=<cik>&q=…               same: how often each word is in each of a company's newest annual and
//                                                        quarterly reports, to see when it started, or never started, saying it
// OSAP asks on the analyst's behalf, so the collections see OSAP's server and not the analyst. Nothing is stored, and the words and
// addresses are not logged. This only points and quotes: it holds no record, links nothing to a claim and rates nothing.
// GOVINFO_API_KEY (optional, free from api.data.gov) lifts the U.S. Congress collection off the shared demonstration limit.
import { getDocumentProxy, extractText, getMeta } from "unpdf";
import { planOf, earlyAccess } from "../../tools/owner.mjs";
import { tierOfRoles, allows, FEATURES } from "../../tools/tiers.mjs";
import { RULES, COLLECTIONS, parseWords, countWords, searchOne, readDoc, passages, hostKind, acrossFilings, searchSite, showsWhole, wholeDoc } from "../../tools/source_docs_lib.mjs";

const env = (k) => (typeof Netlify !== "undefined" ? Netlify.env.get(k) : process.env[k]);
const json = (o, status = 200) => Response.json(o, { status, headers: { "cache-control": "no-store" } });
export const PER_MIN = 30, KEEP = 3, KEEP_MS = 10 * 60e3;

export async function pdfPages(buf) {
  const pdf = await getDocumentProxy(new Uint8Array(buf)), { text } = await extractText(pdf, { mergePages: false });
  let title = ""; try { title = ((await getMeta(pdf)).info || {}).Title || ""; } catch { /* a PDF without a title is still readable */ }
  return { pages: text, title };
}
const DEPS = {
  who: async (req) => {
    const auth = req.headers.get("authorization");
    if (!auth || !/^Bearer\s+\S+$/.test(auth)) return null;
    const r = await fetch(new URL("/.netlify/identity/user", req.url), { headers: { authorization: auth } }).catch(() => null);
    return r && r.ok ? await r.json().catch(() => null) : null;
  },
  now: () => Date.now(), pdf: pdfPages,
};
let deps = DEPS;
const kept = new Map(), asked = new Map();   // documents read in the last minutes (new words, same bytes); requests per account
/** tests only */
export function useDeps(d) { deps = { ...DEPS, ...d }; kept.clear(); asked.clear(); }

function tooMany(id) {
  const t = deps.now(), l = (asked.get(id) || []).filter((x) => t - x < 60e3);
  if (l.length >= PER_MIN) return true;
  l.push(t); asked.set(id, l);
  if (asked.size > 500) asked.delete(asked.keys().next().value);
  return false;
}
async function docOf(u) {
  const k = kept.get(u); if (k && deps.now() - k.at < KEEP_MS) return k;
  const d = await readDoc(u, deps); if (!d.ok) return d;
  const x = { ...d, at: deps.now() }; kept.delete(u); kept.set(u, x);
  while (kept.size > KEEP) kept.delete(kept.keys().next().value);
  return x;
}
const DAY = /^\d{4}-\d{2}-\d{2}$/;

export default async (req) => {
  if (req.method !== "GET") return json({ error: "method not allowed" }, 405);
  const p = new URL(req.url).searchParams, need = FEATURES.sources;
  if (!p.has("q") && !p.has("open") && !p.has("company")) return json({ rules: RULES, need, collections: Object.entries(COLLECTIONS).map(([id, c]) => ({ id, name: c.name, covers: c.covers, ...(c.asked ? { asked: true } : {}) })) });
  const me = await deps.who(req);
  if (!me) return json({ error: "Sign in to search source documents.", need }, 401);
  if (!allows(planOf(me, env("OSAP_OWNERS"), tierOfRoles, earlyAccess(env)), need)) return json({ error: "Following a claim to its source needs the Full plan.", need }, 402);
  const whole = p.has("open") && p.get("whole") === "1";
  const words = whole ? [] : (p.has("open") || p.has("company") ? countWords : parseWords)(p.get("q"));
  if (!words) return json({ error: "Give at least one word of 2 or more letters." }, 400);
  if (tooMany(String(me.id || me.email || ""))) return json({ error: "That is a lot of searches in one minute. Wait a moment and try again." }, 429);
  const t0 = deps.now();
  if (whole) {
    const u = String(p.get("open")), k = kept.get(u), d = await wholeDoc(u, deps, k && deps.now() - k.at < KEEP_MS && (k.type !== "pdf" || k.buf) ? k : null), at = new Date(k && k.sha256 === d.sha256 ? k.at : deps.now()).toISOString();
    console.log(`source-docs whole: ${d.ok ? d.type + ", " + d.bytes + " bytes" : d.closed ? "not a site it shows whole" : "not read"}, ${deps.now() - t0} ms`);
    if (!d.ok) return json({ rules: RULES, ok: false, why: d.why });
    if (d.type !== "pdf") return json({ rules: RULES, ok: true, url: d.url, title: d.title, type: d.type, bytes: d.bytes, sha256: d.sha256, read_at: at, text: d.text, cut: d.cut });
    // streamed (a buffered answer may hold only 6 MB); saved as a file if anyone opens this address by itself, never shown as a page of OSAP's
    let i = 0; const body = new ReadableStream({ pull(c) { if (i >= d.buf.length) return c.close(); c.enqueue(new Uint8Array(d.buf.subarray(i, i += 262144))); } });
    return new Response(body, { headers: { "content-type": "application/pdf", "content-disposition": "attachment", "x-content-type-options": "nosniff", "cache-control": "no-store", "x-doc-bytes": String(d.bytes), "x-doc-sha256": d.sha256, "x-doc-url": d.url, "x-doc-read": at } });
  }
  if (p.has("open")) {
    const d = await docOf(String(p.get("open")));
    if (!d.ok) { console.log(`source-docs open: not read${d.code ? " " + d.code : ""}`); return json({ rules: RULES, ok: false, why: d.why, words, whole: !!d.scan }); }
    const f = passages(d.pages, words);
    console.log(`source-docs open: ${d.type}, ${d.bytes} bytes, ${f.total} passages, ${deps.now() - t0} ms`);
    return json({ rules: RULES, ok: true, url: d.url, host: hostKind(d.url), whole: showsWhole(d.url) && (d.type !== "pdf" || !!d.buf), title: d.title, type: d.type, n_pages: d.type === "pdf" ? d.pages.length : null, bytes: d.bytes, sha256: d.sha256, read_at: new Date(d.at).toISOString(), links: d.links || [], words, ...f });
  }
  if (p.has("company")) {
    const x = await acrossFilings(p.get("company"), words, deps);
    console.log(`source-docs company: ${x.ok ? x.rows.length + " reports, " + x.rows.filter((r) => !r.ok).length + " not read" : "not read"}, ${deps.now() - t0} ms`);
    return json({ rules: RULES, words, ...x });
  }
  const day = (k) => (DAY.test(p.get(k) || "") ? p.get(k) : ""), pick = String(p.get("col") || "").split(",").filter((c) => Object.hasOwn(COLLECTIONS, c));
  const o = { words, from: day("from"), to: day("to"), key: env("GOVINFO_API_KEY") };
  if (p.has("site")) {
    const c = await searchSite(p.get("site"), o, deps);
    console.log(`source-docs site: ${c.state} ${c.total}, ${deps.now() - t0} ms`);
    return json({ rules: RULES, words, from: o.from, to: o.to, collections: [c] });
  }
  const collections = await Promise.all((pick.length ? pick : Object.keys(COLLECTIONS).filter((id) => !COLLECTIONS[id].asked)).map((id) => searchOne(id, o, deps)));
  console.log(`source-docs search: ${collections.map((c) => c.id + " " + c.state + " " + c.total).join(", ")}, ${deps.now() - t0} ms`);
  return json({ rules: RULES, words, from: o.from, to: o.to, collections });
};
// and before any of this runs, Netlify itself holds one address to 60 requests a minute, across every copy of this function
export const config = { path: "/api/source-docs", rateLimit: { windowLimit: 60, windowSize: 60, aggregateBy: ["ip", "domain"] } };
