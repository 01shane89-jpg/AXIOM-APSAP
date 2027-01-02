// The weekly Easter egg hunt (owner 1 Jan 2027: "weekly on osap and its always available to every account. users will be graded on how
// quickly they find the answers and which tools they use. their account will keep their score and badges earned", "the hunt begins when the
// user clicks on that egg", and five new cases every week). Each egg is one real case. Five open on a Friday, for every plan, and stay open.
//   - The server starts the clock when the person opens the egg, gives out the hints, checks the answers and works out the score, so a
//     score never comes from the page. One thing does: which of OSAP's tools were used, which only the page can see.
//   - Cases and answers are packed (tools/hunt_cases.mjs) because this repository is public. That avoids spoilers; it is not security.
//     There is no prize, and the leaderboard and shared scores (tools/board.mjs) are for fun, so nothing of value hangs on it.
//   - The echo (a case with "echo": true, one a week) has no fixed answer: it is worked out from the story the person opened, by the rules of assets/osap-lineage.js.
//   - Kept per account, in the Netlify Blobs store "osap-hunt", key a/<hash of the account id>: for each case when it was opened and
//     solved, hints, wrong tries, tools used and points; and the badges with their day. Never what was typed. Deleted with the account.
// Score (score-v1), out of 100: 50 for the solved case, up to 25 for speed, up to 25 for using the tools the case needs, less 5 a hint.
// Pure functions: netlify/functions/osap-hunt.mjs calls them, tests/hunt.test.mjs runs them without Netlify.
import "../assets/osap-geo.js";
import lineage from "../assets/osap-lineage.js";
import { PACKED } from "./hunt_cases.mjs";

export const RULES = "score-v1", SCHEMA = "osap-hunt/1", WEEK = 7 * 864e5, MAX_WRONG = 30, WRONG_MS = 36e5, MAX_TYPED = 80;
export const unpack = (b) => JSON.parse(Buffer.from(b, "base64").toString("utf8"));
export const CASES = unpack(PACKED);
// OSAP's tools that a case can ask for, all on the Free plan
export const TOOLS = { search: "Search", sat: "Satellite base map", topo: "Topographic base map", measure: "Measure", heat: "Heat detections by date", photo: "Photo check", trail: "Follow the trail" };
export const BADGES = {
  first: ["First egg", "For solving a case"], nohint: ["No hints", "For solving a case without a hint"], quick: ["Quick trail", "For solving a case within 30 minutes"],
  kit: ["Right tools", "For using every tool a case needs"], sweep: ["Full basket", "For solving all five cases of one week"], weeks: ["Four weeks running", "For solving a new case four weeks in a row"],
};
export class HuntError extends Error { constructor(status, message) { super(message); this.status = status; } }

/* ---------- the answers ---------- */
export const plain = (s) => String(s == null ? "" : s).toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/^the\s+/, "").replace(/\.(com|org|net)$/, "").replace(/[^\p{L}\p{N}]+/gu, "");
/** a name without its accents, capitals and the words that only say what it is */
const bare = (s) => plain(String(s == null ? "" : s).replace(/\br\/v\b/gi, " ").replace(/\b(the|mount|mt|hms|ss|rv|ship|steamer|volcano|island)\b\.?/gi, " "));
/** the days a typed date can mean, as y-m-d: 5 Sep 1950, September 5 1950, 1950-09-05, and 5/9/1950 in either order */
export function days(s) {
  s = String(s || "").toLowerCase();
  const w = /([a-z]{3})[a-z]*/.exec(s.replace(/(\d)(st|nd|rd|th)\b/g, "$1").replace(/\bof\b/g, "")), n = (s.match(/\d+/g) || []).map(Number);
  if (w) { const m = "janfebmaraprmayjunjulaugsepoctnovdec".indexOf(w[1]); if (m < 0 || m % 3 || n.length !== 2) return []; return [n[0] > 31 ? `${n[0]}-${m / 3 + 1}-${n[1]}` : `${n[1]}-${m / 3 + 1}-${n[0]}`]; }
  if (n.length !== 3) return [];
  return n[0] > 31 ? [n.join("-")] : [`${n[2]}-${n[1]}-${n[0]}`, `${n[2]}-${n[0]}-${n[1]}`];
}
const num = (v) => { const n = parseFloat(String(v || "").replace(/,(?=\d{3})/g, "").replace(",", ".")); return Number.isFinite(n) ? n : null; };
/** one answer: "" when right, else what to say beside it */
function part(p, v) {
  if (p.kind === "name") return p.is.some((x) => bare(x) === bare(v)) ? "" : "Not this one.";
  if (p.kind === "date") { const d = days(v); return !d.length ? "Write it like 5 March 1950." : p.is.some((x) => d.includes(x.split("-").map(Number).join("-"))) ? "" : "Not this day."; }
  if (p.kind === "mgrs") {
    const g = globalThis.OSAP_GEO.fromMgrs(v); if (!g) return "Write it like 31U DQ 48250 11950.";
    if (g.size > Math.max(100, p.m / 5)) return "Give more digits.";
    const k = Math.PI / 180, x = (g.lon - p.near[1]) * Math.cos(p.near[0] * k), y = g.lat - p.near[0];
    return Math.hypot(x, y) * 111195 <= p.m ? "" : "Not close enough.";
  }
  const n = num(v); return n == null ? "Type a number." : n >= p.min && n <= p.max ? "" : "Not this number.";
}
/** the echo, for one story (osap-threads/1) */
function echo(t, v) {
  if (!t) return { say: "Open a story's trail first, then answer here." };
  const G = Array.isArray(t.rows) && t.lin && Array.isArray(t.lin.a) ? lineage._t.groups(t, "thread") : [], n = (g) => g.n.length + g.c.length, top = G.length ? n(G[0]) : 0;
  if (top < 2) return { say: "In the story you opened last, fewer than two outlets lead back to another one. Try a story that more outlets carry." };
  const T = G.filter((g) => n(g) === top), hit = T.find((g) => plain(v.who) && plain(g.who) === plain(v.who)), no = {};
  if (!hit) no.who = "Not the one most repeats lead back to.";
  if (num(v.n) !== top) no.n = "Not this number.";
  if (!(hit ? [hit] : T).some((g) => g.n.concat(g.c).some((r) => plain(v.one) && plain(r[0]) === plain(v.one)))) no.one = "It is not listed as repeating that outlet.";
  return { no, won: `${top} outlets lead back to ${(hit || T[0]).who.slice(0, 80)} in the story you opened: they name it as the source or run the same wording. This is read from headlines, so open the reports to see what each one cites.` };
}
/** v: { part: what was typed }. Gives { ok, won } or { ok: false, say, no: { part: why }, right: [parts] } */
export function check(c, v, story) {
  v = v && typeof v === "object" ? v : {};
  const e = c.echo ? echo(story, v) : null, no = {}, right = [];
  if (e && e.say) return { ok: false, say: e.say, no, right, wrong: 0 };
  for (const p of c.parts) {
    const t = String(v[p.k] || "").slice(0, MAX_TYPED); if (!t.trim()) continue;
    const s = e ? e.no[p.k] || "" : part(p, t); if (s) no[p.k] = s; else right.push(p.k);
  }
  if (right.length === c.parts.length) return { ok: true, won: e ? e.won : c.won };
  return { ok: false, say: `${right.length} of ${c.parts.length} right so far.`, no, right, wrong: Object.keys(no).length ? 1 : 0 };
}

/* ---------- the score ---------- */
export const speed = (ms) => (ms <= 15 * 6e4 ? 25 : ms <= 30 * 6e4 ? 20 : ms <= 36e5 ? 15 : ms <= 864e5 ? 10 : 5);
/** r: one case's record, solved. */
export function points(c, r) {
  const used = c.tools.filter((t) => r.t.includes(t)).length, s = speed(r.d - r.s), t = Math.round(25 * used / c.tools.length), h = 5 * r.h;
  return { solved: 50, speed: s, tools: t, hints: -h, total: 50 + s + t - h };
}
/** badges earned by the cases solved so far: { id: when }. One already earned keeps its day, whatever the rules become. */
export function badges(rec, cases = CASES) {
  const had = rec.b || {}, out = { ...had }, give = (id, at) => { if (!out[id]) out[id] = at; };
  const S = cases.filter((c) => rec.c[c.id] && rec.c[c.id].d).map((c) => ({ c, r: rec.c[c.id] })).sort((a, b) => a.r.d - b.r.d);
  S.forEach(({ c, r }) => { give("first", r.d); if (!r.h) give("nohint", r.d); if (r.d - r.s <= 30 * 6e4) give("quick", r.d); if (c.tools.every((t) => r.t.includes(t))) give("kit", r.d); });
  const opens = [...new Set(cases.map((c) => Date.parse(c.open)))].sort((a, b) => a - b); let run = 0, last = 0;
  for (const o of opens) { const all = cases.filter((c) => Date.parse(c.open) === o), in5 = S.filter(({ c }) => Date.parse(c.open) === o); if (in5.length === all.length) give("sweep", Math.max(...in5.map(({ r }) => r.d)));
    const w = S.filter(({ c, r }) => Date.parse(c.open) === o && r.d < o + WEEK).map(({ r }) => r.d); run = w.length ? run + 1 : 0; last = Math.max(last, ...w, 0); if (run === 4) give("weeks", last); }
  return out;
}

/* ---------- what the page is shown ---------- */
/** rec: the account's record; early: the owner's look before a case's day */
export function view(rec, now, early, cases = CASES) {
  const open = cases.filter((c) => early || Date.parse(c.open) <= now), next = cases.map((c) => Date.parse(c.open)).filter((t) => t > now).sort((a, b) => a - b)[0];
  const list = open.map((c) => {
    const r = rec.c[c.id], o = { id: c.id, t: c.t, open: c.open };
    if (!r) return o;   // the clock has not started: the case is not shown
    Object.assign(o, { s: r.s, q: c.q, go: r.h || r.d ? c.go : null, hints: c.hints.slice(0, r.h), left: c.hints.length - r.h, parts: c.parts.map((p) => ({ k: p.k, kind: p.kind, ask: p.ask })) });
    if (r.d) Object.assign(o, { d: r.d, won: r.w || c.won, learn: c.learn, src: c.src || [], points: points(c, r), tools: c.tools.map((t) => [TOOLS[t], r.t.includes(t)]) });
    return o;
  });
  const done = list.filter((c) => c.d);
  return { rules: RULES, now, next: next ? new Date(next).toISOString() : null, cases: list, score: done.reduce((n, c) => n + c.points.total, 0), solved: done.length,
    badges: Object.keys(BADGES).map((id) => ({ id, name: BADGES[id][0], how: BADGES[id][1], at: (rec.b || {})[id] || null })) };
}

/* ---------- the account's record ---------- */
async function hash(s) { const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)); return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join(""); }
export const accountKey = async (uid) => "a/" + (await hash("osap-hunt:" + uid));
const empty = () => ({ schema: SCHEMA, c: {}, b: {} });
export async function read(store, uid) { return (await store.get(await accountKey(uid), { type: "json" })) || empty(); }
/** Delete my account: the scores and badges go with it. */
export async function forget(store, uid) { await store.delete(await accountKey(uid)); }

/** One request from the signed-in account: { start } opens an egg, { hint } takes the next hint, { answer, v, tools } checks the answers.
 *  story: for the echo, the story the person opened, read by the server. Returns the page's view, with { result } for an answer. */
export async function run(store, uid, body, { now = Date.now(), early = false, story = null, cases = CASES } = {}) {
  if (!uid) throw new HuntError(401, "Sign in first.");
  const cmd = ["start", "hint", "answer"].find((k) => body && typeof body[k] === "string"), c = cmd && cases.find((x) => x.id === body[cmd]);
  if (!c || (!early && Date.parse(c.open) > now)) throw new HuntError(404, "That egg is not open.");
  const k = await accountKey(uid);
  for (let i = 0; i < 5; i++) {
    const got = await store.getWithMetadata(k, { type: "json" }), d = got && got.data ? got.data : empty(), was = d.c[c.id];
    if (cmd !== "start" && !was) throw new HuntError(409, "Open the egg first.");
    if (was && (was.d || cmd === "start")) return { ...view(d, now, early, cases), ...(cmd === "answer" ? { result: { ok: true } } : {}) };   // solved once, and started once
    const r = was ? { ...was } : { s: now, h: 0, x: 0, t: [] }; let result = null;
    if (cmd === "hint") { if (r.h >= c.hints.length) return view(d, now, early, cases); r.h++; }
    if (cmd === "answer") {
      if (r.xw && now - r.xw < WRONG_MS && r.xn >= MAX_WRONG) throw new HuntError(429, "That is a lot of tries. Look at the evidence again and come back in an hour.");
      r.t = [...new Set([...r.t, ...(Array.isArray(body.tools) ? body.tools : []).filter((t) => typeof t === "string" && Object.hasOwn(TOOLS, t))])];
      const a = check(c, body.v, story);
      if (a.ok) { r.d = now; if (c.echo) r.w = a.won; } else if (a.wrong) { r.x++; if (!r.xw || now - r.xw >= WRONG_MS) { r.xw = now; r.xn = 0; } r.xn++; }
      result = a.ok ? { ok: true } : { ok: false, say: a.say, no: a.no, right: a.right };
    }
    const n = { ...d, c: { ...d.c, [c.id]: r } }; n.b = badges(n, cases);
    const w = await store.setJSON(k, n, got ? { onlyIfMatch: got.etag } : { onlyIfNew: true });
    if (w && w.modified === false) continue;
    return { ...view(n, now, early, cases), ...(result ? { result: { ...result, earned: Object.keys(n.b).filter((x) => !(d.b || {})[x]).map((x) => BADGES[x][0]) } } : {}) };
  }
  throw new HuntError(503, "Another tab was saving at the same time. Try again.");
}
