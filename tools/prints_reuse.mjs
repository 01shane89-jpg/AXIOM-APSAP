// Picture reuse for "Where this picture ran before" on a report (assets/osap-picorigin.js, rules reuse-v1). Runs inside the
// hourly print job (tools/refresh_prints.mjs) after the new pictures are printed. Every story in the print archive is compared,
// once, with the stories printed before it, by the "whole" view's two 64-bit hashes (assets/osap-seenit.js rules prints-v1).
// Stories whose pictures match at "near-identical" or "very close" (never the weaker "close") share a picture group (see scan).
// Only the archive's own prints are used: no picture is downloaded here.
//
// State (state.json "reuse", the job's memory): { rules, done, lead: { storyIndex: index of its group's first story } }. A
// story's index is its place in the archive (shards in id order, then the order the stories were added); shards only grow at
// the end, so indexes never move. done = how many stories have been compared. The first run on an existing archive has 600k+
// stories to compare, so each run compares for at most PRINTS_REUSE_MINUTES and the next run carries on.
//
// Published (next to the prints, on the live-prints branch):
//   u/k/<xx>.json  { storyKey: groupId } for every story in a group (storyKey = first 16 hex of SHA-1 of the story link, the
//                  job's own key(); xx = its first two characters)
//   u/g/<yy>.json  { groupId: { n, o, std, m: [[date, country page, outlet, link, headline (English when OSAP has it), outlet's
//                  picture link], ...] } } (yy = groupId % 256 as two hex characters). m lists at most GROUP_LIST stories,
//                  earliest first; n = stories in the group, o = outlets (sites). std = 1 when one outlet carries most of a big group
//                  (its logo or placeholder): the page shows nothing for those.
// What a group means, and what the page says: OSAP holds these stories with the same (or nearly the same) picture. It never says
// a picture is fake, misused or real; "earliest use OSAP holds" is only the earliest story in OSAP's own archive.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

export const RULES = "reuse-v1", GROUP_LIST = 40, STD_MIN = 20, STD_SHARE = 0.8;
// prints-v1 strengths kept for reuse: near-identical (p <= 6 and d <= 16) and very close (p <= 10 and d <= 14)
const P_MAX = 10;
export const strongEnough = (dp, dd) => (dp <= 6 && dd <= 16) || (dp <= 10 && dd <= 14);
export const storyKey = (link) => crypto.createHash("sha1").update(String(link)).digest("hex").slice(0, 16);
// an outlet, from its story link's site (nieuwsblad.be and "Het Nieuwsblad" are one outlet; en.yna.co.kr and yna.co.kr too)
export function site(u) {
  const m = /^https?:\/\/([^\/?#:]+)/i.exec(String(u || "")); if (!m) return "";
  const p = m[1].toLowerCase().split(".");
  return p.slice(/^(co|com|net|org|gov|ac|edu|or|ne|go)$/.test(p[p.length - 2] || "") && p.length > 2 ? -3 : -2).join(".");
}

function pc(x) { x = x - ((x >>> 1) & 0x55555555); x = (x & 0x33333333) + ((x >>> 2) & 0x33333333); return (((x + (x >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24; }

// every story of the archive in index order: { refs: [ref], words: Uint32Array of [p hi, p lo, d hi, d lo] of the whole view, n }
export function flatten(arch, per) {
  const ids = [...arch.shards.keys()].sort(), refs = [], bins = [];
  for (const id of ids) {
    const s = arch.shards.get(id); if (s.bins.length > 1) s.bins = [Buffer.concat(s.bins)];
    for (const r of s.refs) refs.push(r);
    bins.push(s.bins[0] || Buffer.alloc(0));
  }
  const words = new Uint32Array(refs.length * 4);
  let k = 0;
  for (const b of bins) {
    const n = Math.floor(b.length / (16 * per));
    for (let i = 0; i < n; i++, k++) { const o = i * 16 * per; for (let w = 0; w < 4; w++) words[k * 4 + w] = b.readUInt32BE(o + w * 4); }
  }
  return { refs, words, n: Math.min(k, refs.length) };
}

export function emptyReuse() { return { rules: RULES, done: 0, lead: {} }; }

// Leader grouping, never chained: a story joins the group of the FIRST earlier story it matches that leads a group (a story that
// joined no group leads its own). Every story in a group therefore matches the group's first story directly; a chain of near
// matches (A like B, B like C) never pulls unlike pictures together. Compares stories done..n-1 until budgetMs runs out.
// Returns { compared, matched, done, n }.
export function scan(reuse, flat, budgetMs, now = Date.now) {
  const { words: W, n } = flat, lead = reuse.lead, t0 = now(), fol = new Uint8Array(n);
  for (const k of Object.keys(lead)) if (+k < n) fol[+k] = 1;
  let compared = 0, matched = 0, i = reuse.done;
  for (; i < n; i++) {
    if ((i & 63) === 0 && now() - t0 > budgetMs) break;
    const ph = W[i * 4], pl = W[i * 4 + 1], dh = W[i * 4 + 2], dl = W[i * 4 + 3];
    for (let j = 0; j < i; j++) {
      if (fol[j]) continue;
      const o = j * 4, dp = pc(W[o] ^ ph) + pc(W[o + 1] ^ pl);
      if (dp > P_MAX) continue;
      if (strongEnough(dp, pc(W[o + 2] ^ dh) + pc(W[o + 3] ^ dl))) { lead[i] = j; fol[i] = 1; matched++; break; }
    }
    compared++;
  }
  reuse.done = i;
  return { compared, matched, done: i, n };
}

const dateOk = (d) => /^(19|20)\d\d-\d\d-\d\d/.test(String(d || "")) && String(d) >= "2000";
export function groups(reuse, flat) {
  const by = new Map();
  for (const [k, g] of Object.entries(reuse.lead)) {
    const i = +k; if (i >= flat.n || g >= flat.n) continue;
    if (!by.has(g)) by.set(g, [g]);
    by.get(g).push(i);
  }
  const out = new Map();
  for (const [g, list] of by) {
    // one story link once (the same story read from two pages)
    const seen = new Set(), mem = [];
    for (const i of list) { const ref = flat.refs[i]; if (!ref || seen.has(ref[3])) continue; seen.add(ref[3]); mem.push(i); }
    if (mem.length < 2) continue;
    mem.sort((a, b) => { const da = flat.refs[a][0], db = flat.refs[b][0], oa = dateOk(da), ob = dateOk(db); return oa !== ob ? (oa ? -1 : 1) : da < db ? -1 : da > db ? 1 : a - b; });
    const outlets = new Map();
    for (const i of mem) { const o = site(flat.refs[i][3]) || String(flat.refs[i][2] || "").toLowerCase(); outlets.set(o, (outlets.get(o) || 0) + 1); }
    const top = Math.max(...outlets.values());
    const std = mem.length >= STD_MIN && top / mem.length >= STD_SHARE ? 1 : 0;
    out.set(g, { mem, n: mem.length, o: outlets.size, std });
  }
  return out;
}

const clip = (s, n) => String(s == null ? "" : s).replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, n);
export function write(reuse, flat, out) {
  const G = groups(reuse, flat), K = {}, GG = {};
  let stories = 0;
  for (const [g, v] of G) {
    const b = (g % 256).toString(16).padStart(2, "0");
    (GG[b] = GG[b] || {})[g] = { n: v.n, o: v.o, std: v.std, m: v.std ? [] : v.mem.slice(0, GROUP_LIST).map((i) => { const r = flat.refs[i]; return [clip(r[0], 16), clip(r[1], 12), clip(r[2], 80), r[3], clip(r[5] || r[4], 200), r[7] || ""]; }) };
    for (const i of v.mem) { const k = storyKey(flat.refs[i][3]), kb = k.slice(0, 2); (K[kb] = K[kb] || {})[k] = g; stories++; }
  }
  fs.mkdirSync(path.join(out, "u", "k"), { recursive: true }); fs.mkdirSync(path.join(out, "u", "g"), { recursive: true });
  // every bucket file is written, empty or not, so the page can tell "no group" from "file missing"
  for (let b = 0; b < 256; b++) {
    const h = b.toString(16).padStart(2, "0");
    fs.writeFileSync(path.join(out, "u", "k", h + ".json"), JSON.stringify(K[h] || {}));
    fs.writeFileSync(path.join(out, "u", "g", h + ".json"), JSON.stringify(GG[h] || {}));
  }
  return { rules: RULES, k: "u/k/", g: "u/g/", done: reuse.done, n: flat.n, groups: G.size, stories };
}
