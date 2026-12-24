// Machine translation to English for the refresh jobs (warnings, news and social posts).
// One provider: MADLAD-400 (Google's open 3B translation model, Apache-2.0, commercial use allowed) run on the job's own CPU by
// tools/mt/madlad.py. No account, key or quota, and no text leaves the job. Any other model can replace it behind the same
// interface (tools/mt/madlad.py's JSON stdin/stdout contract). MyMemory's free service was a fallback until 2026-10-17; its terms
// bar resale without Translated's consent, so it was removed for the paid product (translations it already made are kept).
// Texts the model could not translate stay untranslated and are marked so; they are retried on later runs.
// A new translation the model itself is unsure of (mt_guard.mjs lowConfidence) is treated the same way.
// Every translation, new or cached, passes tools/mt_guard.mjs: a line the model invented ("The 1980s were a time of great
// success for the band." for a Thai flood story) is never used. The model is not asked again for that text (the cache keeps
// the rejection).
// A headline already in English under another language's label (mt_guard.mjs looksEnglish) is passed through as written: the
// model rewrote such headlines, moving their dates and cutting them short.
// A translation that passed the rule checks is then checked by Claude (tools/mt_verify.mjs) when ANTHROPIC_API_KEY is set: one it
// finds with other numbers, names, places, hedges or negations than the original is rejected the same way, so the original shows.
// Claude never writes a translation. Without the key or past its daily cap, the rule checks alone decide, as before.
// Results are cached in data/live/translation-cache*.json (one file per refresh lane) so the same text is never translated twice.
import fs from "node:fs";
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";
import os from "node:os";
import path from "node:path";
import { protectThaiPlaces } from "./th_places.mjs";
import { protectTerms } from "./mt_glossary.mjs";
import { protectActors } from "./mt_actors.mjs";
import { expandKoCountries } from "./mt_ko.mjs";
import { mtSuspect, looksEnglish, lowConfidence, heldLine } from "./mt_guard.mjs";
import { verifyPairs, loadState, saveState, enHash } from "./mt_verify.mjs";
import { retryRejected } from "./mt_retry.mjs";

// One cache file per refresh lane. The fast lane (warnings) and the news lane (news, Deep South, social) run at the same time and
// both committed data/live/translation-cache.json, and the later push kept only its own copy (tools/push_rebase.sh "theirs" on a
// one-line file): on 2026-11-08 every push dropped 170 to 790 of the other lane's new translations, so the fast lane translated the
// same ~210 warnings again on every run (about 4 of its 6 minutes of model time) and the news backlog stayed near 1,700.
// Each lane now writes only its own file (MT_CACHE_LANE, set by the workflow) and reads every lane's file; a run without a lane
// (both lanes in one job) writes the shared file. Where two files hold the same text, the newer entry wins.
const LANE = /^[a-z]+$/.test(process.env.MT_CACHE_LANE || "") ? process.env.MT_CACHE_LANE : "";
const CACHE_FILE = LANE ? "data/live/translation-cache-" + LANE + ".json" : "data/live/translation-cache.json";
const CACHE_FILES = ["data/live/translation-cache.json", "data/live/translation-cache-fast.json", "data/live/translation-cache-news.json"];
const MAX_CACHE = 6000;
let cache = {};
const foreign = new Set();   // keys read from another lane's file and not changed by this run: never written to this lane's file
for (const f of CACHE_FILES) {
  let c = {}; try { c = JSON.parse(fs.readFileSync(f, "utf8")); } catch (e) {}
  for (const [k, v] of Object.entries(c)) {
    if (!v || typeof v !== "object") continue;
    if (cache[k] && (cache[k].at || 0) >= (v.at || 0)) continue;
    cache[k] = v;
    if (f === CACHE_FILE) foreign.delete(k); else foreign.add(k);
  }
}
const put = (k, v) => { cache[k] = v; foreign.delete(k); };
const key = (s, lang) => crypto.createHash("sha1").update((lang || "") + "|" + s).digest("hex").slice(0, 20);
// Feeds often carry HTML character codes ("&#8216;", "&amp;"). The model reads them as text and invents around them, so they are
// turned back into the characters they stand for before anything is translated or cached.
// "<" and ">" stay encoded, so decoding can never turn feed text into markup.
const NAMED = { amp: "&", quot: '"', apos: "'", nbsp: " ", hellip: "\u2026", ndash: "\u2013", mdash: "\u2014",
  lsquo: "\u2018", rsquo: "\u2019", ldquo: "\u201c", rdquo: "\u201d" };
export function decodeEntities(s) {
  return String(s || "").replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|([a-z]+));/gi, (m, d, h, n) => {
    const cp = d ? +d : h ? parseInt(h, 16) : null;
    if (cp !== null) return cp > 0 && cp <= 0x10ffff && cp !== 60 && cp !== 62 ? String.fromCodePoint(cp) : m;
    return Object.prototype.hasOwnProperty.call(NAMED, n.toLowerCase()) ? NAMED[n.toLowerCase()] : m;
  });
}
// Translations already stored with the feed history (tools/history.mjs storedTranslations) are put in the in-memory cache,
// so an item keeps its English after the 6,000-entry cache file has dropped its entry (on 2026-10-06 that file held only the
// last 6 hours, and older items lost their translation on the next run and showed the original). Seeded entries carry no
// time, so saveCache never writes them back; they pass the same guard as every cached translation.
export function seed(pairs) {
  let n = 0;
  for (const p of pairs || []) {
    if (!p || !p.text || !p.en || p.text === p.en) continue;
    const k = key(decodeEntities(p.text), p.lang || "");
    if (cache[k] && (cache[k].en || cache[k].rejected)) continue;
    cache[k] = { en: p.en, tool: p.tool || MT_TOOL, seeded: true }; n++;
  }
  return n;
}
// Drop a cached translation that a caller found to be wrong, so it is not served again.
export function forget(text, lang) { delete cache[key(decodeEntities(text), lang)]; }

// items: [{ text, lang }] -> [{ en, tool }] (en null when not translated). English and empty texts pass through.
// opts.model === false skips the local model (there is no other service since 2026-10-17, so nothing is translated).
// opts.verify: false skips the Claude check; an object is passed to tools/mt_verify.mjs verifyPairs (tests: { key, client, state }).
// opts.until (ms, Date.now() clock): the model stops by then and what it has not reached waits for the next run, so a job with a
// time limit still gets to write its files (tools/refresh_news.mjs). The checks on what was translated always run.
export async function translateAll(items, opts = {}) {
  const orig = items, runStart = Date.now();   // English passes through exactly as given
  items = items.map((it) => ({ ...it, text: it.text ? decodeEntities(it.text) : it.text }));
  const out = items.map((it, i) => {
    if (!it.text || /^en\b/i.test(it.lang || "") || looksEnglish(it.text)) return { en: orig[i].text || "", tool: null };
    // no language given and nothing outside Latin script: taken as English (Telegram channels carry no language tag)
    if (!it.lang && !/[^\u0000-\u024F\u1E00-\u1EFF\u2000-\u206F\u20A0-\u20CF\u2100-\u214F\uFE00-\uFE0F\u{1F000}-\u{1FAFF}]/u.test(it.text)) return { en: orig[i].text, tool: null };
    const k = key(it.text, it.lang), c = cache[k];
    const why = c && c.en ? mtSuspect(it.text, c.en, undefined, it.lang) : "";
    if (why) { if (c.tool === MT_TOOL) put(k, { en: null, rejected: MT_TOOL, held: heldLine(c.en, why) || undefined, at: c.at }); else delete cache[k]; return null; }
    return c && c.en ? { en: c.en, tool: c.tool } : null;
  });
  const todo = items.map((it, i) => (out[i] ? -1 : i)).filter((i) => i >= 0);
  // A text the quick (greedy) pass got wrong is asked once more with beam search, which on 2026-10-04 left 9 of 35 such headlines
  // invented instead of 28 (tools/mt/probe_settings.mjs); a text that fails that too goes to the fallback service only.
  if (opts.model !== false) {
    const state = (k) => cache[key(items[k].text, items[k].lang)] || {};
    const fresh = todo.filter((k) => !state(k).rejected), again = todo.filter((k) => state(k).rejected && !state(k).beam);
    const bad = fresh.length ? localModel(items, fresh, out, null, opts.until) : [];
    const retry = [...again, ...bad].slice(0, MT_BEAM_LIMIT);
    if (retry.length) localModel(items, retry, out, { MT_BEAM: "4" }, opts.until);
  }
  if (opts.verify !== false && process.env.MT_VERIFY !== "0") await claudeCheck(items, out, opts.verify || {}, runStart);
  // held: { en, why } for a text whose only translation gave an actor to someone else (tools/mt_guard.mjs heldLine)
  return out.map((o, i) => o || { en: null, tool: null, held: (items[i].text && (cache[key(items[i].text, items[i].lang)] || {}).held) || undefined });
}
// The Claude check over this call's translations (new ones first, then cached ones not yet checked). A translation Claude fails is
// taken out of out[] and cached as rejected: it gets one more try with beam search on a later run (that new English is checked
// again), and after a second fail, or when the same English comes back, it is not asked again and the original stays.
let vstate = null;
async function claudeCheck(items, out, vopts, runStart) {
  const st = vopts.state || (vstate = vstate || loadState());
  const reject = (i, k, final) => { out[i] = null; put(k, { en: null, rejected: MT_TOOL, beam: final ? 4 : undefined, claude: 1, at: Date.now() }); };
  const fresh = [], old = [];
  items.forEach((it, i) => {
    const o = out[i]; if (!o || !o.tool || !o.en) return;
    const k = key(it.text, it.lang), r = st.records[k];
    if (r && r.h === enHash(o.en)) { if (r.v === "fail") reject(i, k, true); return; }
    const c = cache[k];
    (c && c.at && c.at >= runStart ? fresh : old).push({ i, key: k, text: it.text, lang: it.lang, en: o.en });
  });
  const pairs = [...fresh, ...old];
  if (pairs.length) {
    const retryOn = vopts.retry !== false && process.env.MT_RETRY !== "0";
    const res = await verifyPairs(pairs, { share: retryOn ? 0.75 : 1, ...vopts, state: st });
    for (const [j, v] of res) if (!v.ok) reject(pairs[j].i, pairs[j].key, (st.records[pairs[j].key].f || 0) >= 2);
  }
  // Retry, not repair (tools/mt_retry.mjs): a headline whose translation was rejected, by the rule checks or by Claude, gets one
  // fresh translation from Claude, written from the original. It is used only if it passes both checks; otherwise the original stays.
  if (vopts.retry === false || process.env.MT_RETRY === "0") return;
  const flagged = [];
  items.forEach((it, i) => {
    if (out[i] || !it.text || looksEnglish(it.text) || /^en\b/i.test(it.lang || "")) return;
    const k = key(it.text, it.lang), c = cache[k];
    if (c && c.rejected) flagged.push({ i, key: k, text: it.text, lang: it.lang });
  });
  if (!flagged.length) return;
  const got = await retryRejected(flagged, { ...vopts, state: st });
  for (const [j, r] of got) { const f = flagged[j]; out[f.i] = { en: r.en, tool: r.tool }; put(f.key, { en: r.en, tool: r.tool, model: r.model, retry: 1, at: Date.now() }); }
}
export const MT_TOOL = "MADLAD-400 (Google open model, run in the refresh job)";
const MT_DIR = process.env.MT_DIR || path.join(os.homedir(), ".cache/osap-mt/madlad400-3b-mt-ct2-int8");
const MT_LIMIT = Number(process.env.MT_LIMIT || 400), MT_BEAM_LIMIT = Number(process.env.MT_BEAM_LIMIT || 80);
// Hand the untranslated texts to the model in one batch; a missing model or any failure leaves them for the fallback.
// beam: { MT_BEAM: "4" } for the second pass over rejected texts. Returns the texts whose translation was rejected.
// until: see translateAll. Under MT_MIN seconds left, the model is not started (loading it alone takes several).
const MT_MIN = 20;
function localModel(items, todo, out, beam, until) {
  if (process.env.MT === "0" || !fs.existsSync(path.join(MT_DIR, "model.bin"))) { console.log("MADLAD-400: model not installed, skipping"); return []; }
  const pick = todo.slice(0, MT_LIMIT), t0 = Date.now(), left = until ? Math.floor((until - t0) / 1000) : Infinity;
  if (left < MT_MIN) { console.log("MADLAD-400" + (beam ? " (beam search)" : "") + ": no time left this run, " + todo.length + " texts left for the next run"); return []; }
  const budget = String(Math.min(Number(process.env.MT_BUDGET || (beam ? 120 : 300)), left));
  const r = spawnSync(process.env.PYTHON || "python", ["tools/mt/madlad.py"], { input: JSON.stringify({ items: pick.map((k) => ({ ...items[k], text: prepareForModel(items[k].text, items[k].lang) })) }),
    encoding: "utf8", maxBuffer: 64 * 1024 * 1024, timeout: 12 * 60 * 1000, env: { ...process.env, MT_BUDGET: budget, MT_DIR, MT_SCORES: "1", ...(beam || {}) } });
  if (r.status !== 0) { console.error("MADLAD-400 failed:", (r.stderr || r.error || "").toString().slice(-600)); return []; }
  let res, scores; try { ({ out: res, scores = [] } = JSON.parse(r.stdout)); } catch (e) { console.error("MADLAD-400 returned unreadable output"); return []; }
  let n = 0, bad = [], unsure = 0;
  pick.forEach((k, j) => {
    const en = tidy(res[j]); if (!en) return;
    const low = lowConfidence(scores[j]); if (low) unsure++;
    const why = mtSuspect(items[k].text, en, undefined, items[k].lang);
    if (low || why) {
      // a line held for a changed actor or country keeps that English beside the original (never as the headline); a later clean
      // translation (beam search, Claude's retry) replaces the whole entry, which clears the hold
      const prev = (cache[key(items[k].text, items[k].lang)] || {}).held, held = heldLine(en, why) || (beam && prev) || undefined;
      put(key(items[k].text, items[k].lang), { en: null, rejected: MT_TOOL, beam: beam ? 4 : undefined, held, at: Date.now() }); bad.push(k); return;
    }
    out[k] = { en, tool: MT_TOOL }; put(key(items[k].text, items[k].lang), { en, tool: MT_TOOL, at: Date.now() }); n++;
  });
  console.log("MADLAD-400" + (beam ? " (beam search, texts the quick pass got wrong)" : "") + ": translated " + n + " of " + pick.length + " texts in " +
    Math.round((Date.now() - t0) / 1000) + " s" + (bad.length ? ", " + bad.length + " invented lines rejected" + (unsure ? " (" + unsure + " the model was unsure of)" : "") : "") + (todo.length > pick.length ? " (" + (todo.length - pick.length) + " left for the next run)" : ""));
  return bad;
}
// What the model is given, a derivative of the original (which stays the cache key and is what the guard checks against).
// Thai dates: the model reads the abbreviated months ("พ.ย.", November) as July, June or January almost every time and the short
// Buddhist Era year ("69", 2569 = 2026) as 1969, so they are written out first, the year after the month as the Common Era year
// the English will carry: "5 พ.ย. 69" -> "5 พฤศจิกายน 2026" (BE 2569 - 543). Left as 2569 the model either kept 2569 or made up
// another year (probe 2026-11-08). The original, with its own year, is what is kept and shown.
const TH_MONTHS = { "ม.ค.": "มกราคม", "ก.พ.": "กุมภาพันธ์", "มี.ค.": "มีนาคม", "เม.ย.": "เมษายน", "พ.ค.": "พฤษภาคม", "มิ.ย.": "มิถุนายน",
  "ก.ค.": "กรกฎาคม", "ส.ค.": "สิงหาคม", "ก.ย.": "กันยายน", "ต.ค.": "ตุลาคม", "พ.ย.": "พฤศจิกายน", "ธ.ค.": "ธันวาคม" };
const TH_ABBR = new RegExp("(" + Object.keys(TH_MONTHS).map((k) => k.replace(/\./g, "\\.")).join("|") + ")(?:\\s*(\\d{2}|\\d{4})(?!\\d))?", "g");
// Thai place names: written in English (tools/th_places.mjs), since the model reads them as ordinary words or other places
// ("ไฟไหม้ป่าตอง", a fire in Patong, as "forest fire"). On 60 stored headlines whose translation had lost its place, 48 came back
// right with the names written in and 2 without; on 30 that had kept theirs, 28 still passed (probe 2026-11-16).
// Terms whose meaning must survive (tools/mt_glossary.mjs: 카디즈 -> KADIZ, an air defense zone is not airspace) are written in
// English for every language.
// Names that matter (tools/mt_actors.mjs: 국힘 -> People Power Party, КСИР -> IRGC, 國台辦 -> Taiwan Affairs Office) likewise.
// Korean country abbreviations (방중, 북러, 미·중·러) are written out (tools/mt_ko.mjs expandKoCountries), since the model read
// 방중 (a visit to China) as a visit to the United States and 북러 as "North and South".
export function prepareForModel(text, lang) {
  text = protectActors(protectTerms(text));
  if (/^ko\b/i.test(lang || "") || /[\uac00-\ud7af]/.test(text || "")) text = expandKoCountries(text);
  if (!/^th\b/i.test(lang || "") && !/[\u0E00-\u0E7F]/.test(text || "")) return text;
  return protectThaiPlaces(String(text)).replace(TH_ABBR, (m, mo, y, at, all) => TH_MONTHS[mo] + (y ? " " + (+(y.length === 2 ? "25" + y : y) - (y.length === 2 || /^2[45]/.test(y) ? 543 : 0)) : "") +
    (/[\u0E00-\u0E7F]/.test(all[at + m.length] || "") ? " " : ""));
}
// The model writes a cut-off headline's "..." as ". . ." ("Ca. . ."): put it back as one ellipsis.
const tidy = (en) => en ? String(en).replace(/\s*(?:\.\s){2,}\.(?=\s|$|["”’)])/g, "...") : en;
export function saveCache() {
  const ents = Object.entries(cache).filter((e) => !e[1].seeded && !foreign.has(e[0])).sort((a, b) => (b[1].at || 0) - (a[1].at || 0)).slice(0, MAX_CACHE);
  fs.mkdirSync("data/live", { recursive: true });
  fs.writeFileSync(CACHE_FILE, JSON.stringify(Object.fromEntries(ents)));
  saveState(vstate);
}
