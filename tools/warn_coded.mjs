// Japan's and Taiwan's official weather warnings, each with the areas it covers, so a watch on a city or a drawn area can match them.
// Used by tools/refresh_warnings.mjs (feed types "jma" and "ncdr"). Both agencies name areas by code or name, not by shape; the shapes
// are in tools/warn_shapes/ (tools/warn_shapes.mjs builds them). warn_areas.mjs writes the page's file, data/live/warn-areas/<cc>.js.
//   jma   Japan Meteorological Agency: the bulletins in force since 28 May 2026, one per hazard and forecast office (VPWW55 to VPWW60;
//         VPWW61 holds advisories only, VPWW53 and 54 are the old format, to be sent until about 2028). Warnings (警報), urgent
//         warnings (危険警報, Level 4) and emergency warnings (特別警報) are kept; advisories (注意報) are not.
//   ncdr  Taiwan's National Science and Technology Center for Disaster Reduction: CAP alerts from every agency, by township.
// Both agencies send a warning again every few hours while it lasts. It keeps the link and time of its first issue until it reaches
// a new area or becomes more severe (settle), so a watch hears of it once and again only when it has grown.
// What was read before is kept in data/live/warn-areas/jp-state.json and tw-state.json, so each bulletin is fetched once.
import fs from "node:fs";
import { pack } from "./warn_areas.mjs";

const DIR = "data/live/warn-areas", MEMORY = 24 * 36e5, SIDE = 8;
const load = (f) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch (e) { return {}; } };
// one entry a line, so a refresh changes only the lines that changed
const save = (cc, o) => { fs.mkdirSync(DIR, { recursive: true }); fs.writeFileSync(`${DIR}/${cc}-state.json`, "{\n" + Object.keys(o).sort().map((k) => JSON.stringify(k) + ":" + JSON.stringify(o[k])).join(",\n") + "\n}\n"); };
const shapes = (cc) => JSON.parse(fs.readFileSync(new URL(`./warn_shapes/${cc}.json`, import.meta.url), "utf8"));
const text = (s) => String(s || "").replace(/<[^>]+>/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
const one = (b, k) => { const m = String(b).match(new RegExp("<(?:cap:)?" + k + "\\b[^>]*>([\\s\\S]*?)</(?:cap:)?" + k + ">")); return m ? text(m[1]) : ""; };
const every = (b, k) => [...String(b).matchAll(new RegExp("<(?:cap:)?" + k + "\\b[^>]*>([\\s\\S]*?)</(?:cap:)?" + k + ">", "g"))].map((m) => m[1]);
async function pool(list, fn) { list = list.slice(); await Promise.all(Array.from({ length: SIDE }, async () => { while (list.length) await fn(list.shift()); })); }

/** Which issue of a warning this is. prev: { u, d, seen } of the issue before it; ranks: { area: severity rank } now; seen keeps an area
 *  for a day after it was last covered, so one that drops out of a bulletin and comes back does not count as new. */
export function settle(prev, ranks, now, u, d) {
  const seen = {}, old = (prev && prev.seen) || {};
  for (const [a, [r, at]] of Object.entries(old)) if (now - at < MEMORY) seen[a] = [r, at];
  const grew = Object.entries(ranks).some(([a, r]) => !seen[a] || r > seen[a][0]);
  for (const [a, r] of Object.entries(ranks)) seen[a] = [Math.max(r, seen[a] ? seen[a][0] : 0), now];
  return { u: grew || !prev.u ? u : prev.u, d: grew || !prev.u ? d : prev.d, seen };
}

/* ---------- Japan ---------- */
const JFEED = "https://www.data.jma.go.jp/developer/xml/feed/";
const HAZARD = { 大雨: "heavy rain", 土砂災害: "landslide", 高潮: "storm surge", 暴風: "storm", 暴風雪: "snowstorm", 波浪: "high wave", 大雪: "heavy snow", 氾濫: "flood", 洪水: "flood" };
// the agency's own English for its three grades (jma.go.jp/jma/en/Emergency_Warning)
const GRADE = { 警報: ["warning", 1], 危険警報: ["urgent warning", 2], 特別警報: ["emergency warning", 3] };
/** "レベル３高潮警報" to { en: "Level 3 storm surge warning", rank: 1 }; null for an advisory or no warning */
export function jmaKind(name) {
  const m = String(name || "").normalize("NFKC").match(/^(?:レベル(\d))?(.*?)(特別警報|危険警報|警報)$/); if (!m) return null;
  const [grade, rank] = GRADE[m[3]], t = (m[1] ? "level " + m[1] + " " : "") + (HAZARD[m[2]] ? HAZARD[m[2]] + " " : "weather ") + grade;
  return { en: t[0].toUpperCase() + t.slice(1), rank };
}
/** one bulletin: { ok, title, text, date, on: [[kind name, area code], ...] } with the warnings in force after it */
export function jmaBulletin(xml) {
  const head = every(xml, "Head")[0] || "", on = [];
  if (one(every(xml, "Control")[0], "Status") !== "通常") return { ok: false };   // drills and tests
  const block = String(xml).match(/<Warning type="気象警報・注意報（一次細分区域等）">([\s\S]*?)<\/Warning>/);
  if (!block) throw new Error("no area list in the bulletin");
  if (one(head, "InfoType") !== "取消") for (const it of every(block[1], "Item")) {
    const area = one(every(it, "Area")[0], "Code");
    for (const k of every(it, "Kind")) {
      const now = k.replace(/<LastKind>[\s\S]*?<\/LastKind>/g, ""), name = one(now, "Name");
      if (one(now, "Status") !== "解除" && jmaKind(name)) on.push([name, area]);
    }
  }
  return { ok: true, title: one(head, "Title"), text: one(every(head, "Headline")[0], "Text"), date: one(head, "ReportDateTime"), on };
}
export function jmaTitle(on, office, S) {
  const by = {}; on.forEach(([k, a]) => { (by[k] = by[k] || []).push((S[a] || {}).n || a); });
  const where = (S["office/" + office] || {}).n || "";
  return Object.keys(by).sort((a, b) => jmaKind(b).rank - jmaKind(a).rank).map((k) => jmaKind(k).en + ": " + by[k].join(", ")).join("; ") + (where && !Object.values(by).flat().every((n) => n === where) ? " (" + where + ")" : "");
}
let jmaRun = null;   // the feeds for Japan and for Okinawa read the same bulletins
export function jma(f, getText) { return (jmaRun = jmaRun || jmaRead(getText)); }
export async function jmaRead(getText, { now = Date.now() } = {}) {
  const S = shapes("jp"), st = load(DIR + "/jp-state.json"), feed = await getText(JFEED + "extra.xml"), latest = {}; let failed = 0, read = 0;
  // the short feed reaches back about 9 hours, the long one a week: that is read when the last run is too old, or there was none
  const long = !(now - (st.run || {}).at < 6 * 36e5) ? await getText(JFEED + "extra_l.xml") : "";
  for (const [, url, ts, type, office] of (feed + long).matchAll(/"(https:\/\/www\.data\.jma\.go\.jp\/developer\/xml\/data\/(\d{14})_\d+_VPWW(5[5-9]|60)_(\d{6})\.xml)"/g)) {
    const k = type + "_" + office; if (!latest[k] || ts > latest[k].ts) latest[k] = { ts, url, type, office };
  }
  await pool(Object.entries(latest).filter(([k, b]) => !st[k] || b.ts > st[k].b), async ([k, b]) => {
    try {
      const x = jmaBulletin(await getText(b.url)), prev = st[k] || {}; read++;
      if (!x.ok) { st[k] = { ...prev, b: b.ts }; return; }
      const ranks = {}; x.on.forEach(([n, a]) => { ranks[a] = Math.max(ranks[a] || 0, jmaKind(n).rank); });
      // the page's address, made different for each issue: the warnings in force at that office, in English
      const link = `https://www.jma.go.jp/bosai/warning/?osap=${b.type}-${b.office}-${b.ts}#area_type=offices&area_code=${b.office}&lang=en`;
      const s = settle(prev.on && prev.on.length ? prev : { seen: prev.seen }, ranks, now, link, x.date);
      st[k] = x.on.length ? { b: b.ts, t: x.title, s: x.text, on: x.on, ...s } : { b: b.ts, ...(Object.keys(s.seen).length ? { seen: s.seen } : {}) };
    } catch (e) { failed++; }
  });
  // a failed bulletin is asked for again next run, from the long feed if it has left the short one
  if (!failed) st.run = { at: now };
  save("jp", st);
  const keys = Object.keys(st).filter((k) => st[k].on);
  console.log(`warn-areas: jp ${keys.length} warnings in force, ${read} bulletins read, ${failed} failed`);
  if (!Object.keys(latest).length) console.log("::warning::warn-areas: no warning bulletin in the Japan feed, so its format may have changed");
  const out = keys.map((k) => { const o = st[k], top = Math.max(...o.on.map(([n]) => jmaKind(n).rank));
    // the bulletin's one line only repeats this ("in Kaetsu and Sado, beware of storms"), and the translator turned its place names into
    // other places (25 Dec 2026: Kaetsu became Shimane), so the English comes from the codes alone and the Japanese is kept
    const en = jmaTitle(o.on, k.slice(3), S);
    return { title: o.t, title_en: en, summary_en: en, mt: "OSAP wording from the agency's warning and area codes", summary: o.s, date: o.d, link: o.u, severity: ["", "", "Severe", "Extreme"][top], zones: [...new Set(o.on.map(([, a]) => a))] }; });
  return out.concat(jmaInfo(feed));
}
/** the newest explanatory bulletins (heavy snow expected, tornado watch), as listed; they name no area codes, so they have no area */
export function jmaInfo(feed, most = 10) {
  return every(feed, "entry").map((b) => ({ b, link: (b.match(/href="([^"]+)"/) || [])[1] || "" })).filter((e) => /_(VPZJ51|VPCJ51|VPFJ51|VPHW51|VPBS5\d)_/.test(e.link))
    .map(({ b, link }) => ({ title: one(b, "title"), summary: one(b, "content").slice(0, 400), date: one(b, "updated"), link, severity: "" })).slice(0, most);
}

/* ---------- Taiwan ---------- */
export const townKey = (s) => String(s || "").replace(/\s+/g, "").replace(/台/g, "臺");
const RANK = { Minor: 0, Moderate: 1, Severe: 2, Extreme: 3 };
/** "2026/12/25 下午 08:09:00" (Taiwan time) or an ISO time, in ms; NaN when neither */
export function twTime(s) {
  const m = String(s || "").match(/^(\d{4})\/(\d\d?)\/(\d\d?) (上午|下午) (\d\d?):(\d\d)/); if (!m) return Date.parse(s);
  return Date.UTC(+m[1], m[2] - 1, +m[3], (+m[5] % 12) + (m[4] === "下午" ? 12 : 0) - 8, +m[6]);
}
// the Central Weather Administration's own English for its products, longest first; other agencies' two kinds are put in words here
const TW_EVENT = [["海上陸上颱風警報", "Sea and land typhoon warning"], ["海上颱風警報", "Sea typhoon warning"], ["陸上颱風警報", "Land typhoon warning"], ["超大豪雨特報", "Extremely torrential rain advisory"], ["大豪雨特報", "Torrential rain advisory"],
  ["豪雨特報", "Extremely heavy rain advisory"], ["大雨特報", "Heavy rain advisory"], ["陸上強風特報", "Strong wind advisory"], ["低溫特報", "Cold surge advisory"], ["濃霧特報", "Dense fog advisory"], ["大雷雨", "Severe thunderstorm warning"], ["高溫", "Heat information"], ["水庫", "Reservoir release"], ["放水", "Reservoir release"]];
const COLOR = { 黃: "yellow", 橙: "orange", 紅: "red" };
/** "陸上強風特報(黃色燈號)" and its townships to "Strong wind advisory (yellow): Taipei City, ..."; "" when the words are not known (it is
 *  then machine-translated like any other line) */
export function twTitle(t, towns, S) {
  const road = t.match(/台(\d+)([甲乙丙丁]?)線? *(\d+)K\+\d+[~～](\d+)K\+\d+.*封閉/i);
  if (road) return `Road closed: Provincial Highway ${road[1]}${{ 甲: "A", 乙: "B", 丙: "C", 丁: "D" }[road[2]] || ""}, km ${road[3]}` + (road[3] === road[4] ? "" : ` to ${road[4]}`);
  const e = TW_EVENT.find(([k]) => t.includes(k)); if (!e || /解除/.test(t)) return "";
  const c = (t.match(/([黃橙紅])色/) || [])[1], where = [...new Set(towns.map((k) => ((S[k] || {}).n || "").split(", ")[1]).filter(Boolean))];
  return e[1] + (c ? ` (${COLOR[c]})` : "") + (where.length ? ": " + where.slice(0, 4).join(", ") + (where.length > 4 ? ` and ${where.length - 4} more` : "") : "");
}
/** one CAP alert: what it replaces, how severe, and its townships ({ name: rank }) or, when it names none, its own shape */
export function twAlert(xml, S) {
  const infos = every(xml, "info"), z = {}, rings = []; let top = -1, title = "";
  for (const i of infos) {
    const r = RANK[one(i, "severity")] ?? 0; if (r > top) { top = r; title = one(i, "headline"); }
    for (const a of every(i, "area")) {
      const n = townKey(one(a, "areaDesc")), towns = S[n] ? [n] : /[縣市]$/.test(n) && n.length === 3 ? Object.keys(S).filter((k) => k.startsWith(n)) : [];
      towns.forEach((t) => { z[t] = Math.max(z[t] || 0, r); });
      if (towns.length) continue;
      every(a, "polygon").forEach((p) => { const c = text(p).split(" ").map((q) => q.split(",").map(Number)).filter((q) => q.length === 2 && q.every(isFinite)); if (c.length > 2) rings.push(c); });
      every(a, "circle").forEach((p) => { const [, la, lo, km] = (text(p).match(/^(-?[\d.]+),(-?[\d.]+) ([\d.]+)$/) || []).map(Number); if (!isFinite(km)) return;
        rings.push(Array.from({ length: 16 }, (_, n) => [la + km / 111 * Math.sin(n * Math.PI / 8), lo + km / 111 / Math.cos(la * Math.PI / 180) * Math.cos(n * Math.PI / 8)])); });
    }
  }
  return { r: one(xml, "references").split(" ").map((x) => x.split(",")[1]).filter(Boolean), top: Math.max(top, 0), title, z,
    g: Object.keys(z).length ? [] : rings.flatMap((c) => pack({ type: "Polygon", coordinates: [c.map(([la, lo]) => [lo, la])] }, { tol: 0.005 })) };
}
export async function ncdr(f, getText, { now = Date.now() } = {}) {
  const S = shapes("tw"), old = load(DIR + "/tw-state.json"), st = {}, feed = await getText(f.url); let failed = 0, read = 0;
  const list = every(feed, "entry").map((b) => ({ id: one(b, "id"), title: one(b, "title"), who: one(every(b, "author")[0], "name"), summary: one(b, "summary").slice(0, 400), date: one(b, "updated"),
    link: (b.match(/href="([^"]+)"/) || [])[1] || "", cancel: one(b, "msgType") === "Cancel", over: twTime(one(b, "expires")) })).filter((e) => e.id && /^https:\/\/alerts\.ncdr\.nat\.gov\.tw\//.test(e.link)).sort((a, b) => Date.parse(a.date) - Date.parse(b.date));
  const caps = {};
  await pool(list.filter((e) => !old[e.id]), async (e) => { try { caps[e.id] = twAlert(await getText(e.link), S); read++; } catch (x) { failed++; } });
  const ids = new Set(list.map((e) => e.id));
  for (const e of list) {   // oldest first, so each issue finds the one before it
    if (old[e.id]) { st[e.id] = old[e.id]; continue; }
    const c = caps[e.id]; if (!c) continue;
    const r = c.r.filter((x) => ids.has(x)), prev = r.map((x) => st[x]).filter((x) => x && x.seen).sort((a, b) => b.at - a.at)[0];
    const at = Date.parse(e.date), s = settle(prev || {}, c.z, at, e.link, e.date);
    // severity is the weather agency's grading; other agencies grade every closed road "Extreme", which would bury the rest
    st[e.id] = { at, r, t: c.title || e.title, v: /氣象/.test(e.who) ? Object.keys(RANK)[c.top] : "", z: Object.keys(c.z), g: c.g, ...s };
  }
  const gone = new Set(Object.values(st).flatMap((x) => x.r));
  // only an alert still standing needs its areas; the rest is kept as a line that says it was read
  for (const id of Object.keys(st)) if (gone.has(id)) st[id] = { at: st[id].at, r: st[id].r };
  save("tw", st);
  const live = list.filter((e) => !e.cancel && !gone.has(e.id) && !(e.over <= now)).reverse();
  console.log(`warn-areas: tw ${live.length} alerts in force, ${read} read, ${failed} failed`);
  return live.map((e) => { const o = st[e.id] || { t: e.title, u: e.link, d: e.date, v: "", z: [], g: [] };
    return { title: o.t, title_en: twTitle(o.t, o.z, S), summary: e.summary, date: o.d, link: o.u, severity: o.v, expires: isNaN(e.over) ? "" : new Date(e.over).toISOString(), zones: o.z, rings: o.g }; });
}
