// The community chat board and the Easter egg hunt's leaderboard (owner 2 Jan 2027 in Tokyo: "On the OSAP community page we should start
// an OSINT chat board. And we can have the leader board for the Easter egg hunt posted there"; on the leaderboard: "Yes they have to opt in").
//   - Signed-in accounts only, on every plan, to read as well as to write. Others see the name a person picked and what they posted,
//     never an email or an account id.
//   - A chat room: every message appears at once, from the first, and nobody reviews it (owner 3 Jan 2027: "I do t want to review every
//     community board post- it supposed to be a chat room"). What protects it asks nothing of the owner: a message that two people report
//     is hidden, and there are limits on speed, on repeats, and on links from people new to the board. The owner can still show or delete a
//     message, and stop an account from posting, which also hides what it posted.
//   - Topics cover the kinds of open-source work (owner 3 Jan 2027: "let's have chat folders like conversation topics that cover the OSINT categories").
//   - The leaderboard lists only people who chose to be on it: name, total points and place. Scores are never copied: they are read
//     from the hunt's own store (tools/hunt.mjs) each time. A case opened before its opening day (the early testers) does not count.
//   - "Share my score" (owner 3 Jan 2027: "Yeah add the button"): only when the player presses it, never by itself. The words are written here from
//     the hunt's record: total points and how many cases, never which. It is a score for fun, not a checked one: tools/hunt.mjs says why.
//   - Everything is in one record, "board", in the Netlify Blobs store "osap-board", so a name is taken, a message added or an account
//     removed in one step: { p: { <hash of the account id>: person }, m: [message] }
//       person   { n: name, at: when picked, f: when first picked, ban: 1, lead: the hunt's key when opted in, t: [times of the last day's posts] }
//       message  { id, r: room, w: writer, at, x: words, re: the message it answers, s: 1 hidden, rep: [who reported it], seen: 1 the owner kept it, g: the points in a shared score }
// Pure functions: netlify/functions/osap-board.mjs calls them, tests/board.test.mjs runs them without Netlify.
import { cleanText, privacyProblem } from "./reviews.mjs";
import { CASES, accountKey, points } from "./hunt.mjs";

export const ROOMS = { general: "General", geo: "Geolocation", imagery: "Satellite imagery", transport: "Ships and aircraft", conflict: "Conflict and security", social: "Social media", cyber: "Cyber", methods: "Tools and methods", hunt: "Easter egg hunt" };
export const MAX_TEXT = 1000, KEEP_MS = 365 * 864e5, MAX_KEPT = 2000, SHOWN = 200, NEWEST = 20, GAP_MS = 3e3, A_DAY = 200, REPORTS = 2, NAME_MS = 864e5, TOP = 50;
/** someone's first day on the board: one link in a message and five messages with a link. And nobody posts the same words twice in an hour. */
export const NEW_MS = 864e5, NEW_LINKS = 1, NEW_LINKED = 5, SAME_MS = 36e5;
const LINK = /https?:\/\/\S+/gi, links = (t) => (t.match(LINK) || []).length, roomOf = (m) => (Object.hasOwn(ROOMS, m.r) ? m.r : "general");
const TAKEN = /^(axiom|osap|admin|administrator|moderator|mod|staff|support|owner|official|system)|axiom|osap/;
export class BoardError extends Error { constructor(status, message) { super(message); this.status = status; } }

async function hash(s) { const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)); return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 32); }
export const personKey = (uid) => hash("osap-board:" + uid);
/** what two names that look the same have in common */
const fold = (s) => String(s).normalize("NFKD").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
const empty = () => ({ schema: "osap-board/1", p: {}, m: [] });

/** the name as it will be shown, or a BoardError that says what is wrong with it */
export function cleanName(v, { mod = false, email = "" } = {}) {
  const n = cleanText(v).replace(/\s+/g, " ");
  if (n.length < 2 || n.length > 24 || !/^[\p{L}\p{N}][\p{L}\p{M}\p{N} ._'-]*$/u.test(n) || !/\p{L}/u.test(n)) throw new BoardError(400, "Use 2 to 24 letters, numbers, spaces, dots or dashes, with a letter in it.");
  if (privacyProblem(n)) throw new BoardError(400, "Pick a name without an email address, phone number or web address.");
  if (email && fold(n) === fold(email.split("@")[0])) throw new BoardError(400, "That is the first part of your email address. Pick another name.");
  if (!mod && TAKEN.test(fold(n))) throw new BoardError(400, "That name could be taken for Axiom's own. Pick another.");
  return n;
}
/** links are welcome, they are the sources; email addresses and phone numbers are not */
export function textProblem(t) {
  if (!t) return "Write a message first.";
  if (t.length > MAX_TEXT) return `Keep it to ${MAX_TEXT} characters.`;
  const p = privacyProblem(t.replace(LINK, " ")); return /links/.test(p) ? "" : p;
}

/* ---------- what the page is shown ---------- */
/** One topic's messages, and for every topic who wrote its newest ones and when, so the page can count what is new. me: the account's
    key. mod: the owner. A hidden message goes only to its writer and the owner. */
export function view(d, me, mod, now, room = "general") {
  const P = d.p, mine = P[me] || null, live = d.m.filter((m) => now - m.at < KEEP_MS && P[m.w]), by = new Map(live.map((m) => [m.id, m])), out = [], newest = {}, hidden = {};
  if (!Object.hasOwn(ROOMS, room)) room = "general"; let n = 0;
  for (let i = live.length - 1; i >= 0; i--) {
    const m = live[i], r = roomOf(m), own = m.w === me, off = m.s || P[m.w].ban; if (off && !own && !mod) continue;
    if (!own && !off && (newest[r] = newest[r] || []).length < NEWEST) newest[r].push([m.at, m.w]);
    if (m.s && mod && !P[m.w].ban) hidden[r] = (hidden[r] || 0) + 1;
    if (r !== room || (!(mod && m.s) && ++n > SHOWN)) continue;   // the owner sees every hidden message, however old
    const o = { id: m.id, n: P[m.w].n, who: m.w, at: m.at, x: m.x }; if (own) o.mine = 1; if (m.s) o.hid = 1; if (m.g) o.score = 1; if (P[m.w].mod) o.team = 1;
    if (m.re) { const q = by.get(m.re); o.re = q && !q.s && !P[q.w].ban ? { n: P[q.w].n, x: q.x.slice(0, 120) } : { n: "", x: "" }; }
    if (mod) { o.reports = (m.rep || []).length; if (P[m.w].ban) o.ban = 1; } else if ((m.rep || []).includes(me)) o.told = 1;
    out.push(o);
  }
  return { rooms: Object.entries(ROOMS), room, me: { name: mine ? mine.n : "", ban: !!(mine && mine.ban), lead: !!(mine && mine.lead), mod }, msgs: out.reverse(), newest, ...(mod ? { hidden } : {}) };
}

/** Points and solved cases, from the hunt's own record of one account. A case opened before its opening day (the early testers) does not count. */
export function tally(rec, now, cases = CASES) {
  const open = cases.filter((c) => Date.parse(c.open) <= now), done = rec && rec.c ? open.filter((c) => rec.c[c.id] && rec.c[c.id].d && rec.c[c.id].s >= Date.parse(c.open)) : [];
  return { pts: done.reduce((s, c) => s + points(c, rec.c[c.id]).total, 0), done: done.length, of: open.length };
}
export const scoreText = (t) => `I have ${t.pts} points in the Easter egg hunt, with ${t.done} of ${t.of} cases solved.`;

/** The leaderboard. scoreOf(key): that account's record in the hunt's store. Only people on it, with a point, and equal points share a place. */
export async function leaders(d, me, scoreOf, now, cases = CASES) {
  const on = Object.entries(d.p).filter(([, p]) => p.lead && !p.ban);
  const all = (await Promise.all(on.map(async ([k, p]) => {
    return { k, n: p.n, pts: tally(await scoreOf(p.lead), now, cases).pts };
  }))).filter((x) => x.pts > 0).sort((a, b) => b.pts - a.pts || (a.n < b.n ? -1 : 1));
  let place = 0; all.forEach((x, i) => { if (!i || x.pts !== all[i - 1].pts) place = i + 1; x.place = place; });
  const row = (x) => ({ place: x.place, n: x.n, pts: x.pts, who: x.k, ...(x.k === me ? { mine: 1 } : {}) }), own = all.find((x) => x.k === me);
  const first = cases.map((c) => Date.parse(c.open)).sort((a, b) => a - b)[0];
  return { rows: all.slice(0, TOP).map(row), own: own ? row(own) : null, players: all.length, opens: first > now ? first : null };
}

/* ---------- the record ---------- */
export async function read(store) { return (await store.get("board", { type: "json" })) || empty(); }
/** change the record in one step; f changes a copy and returns what to send back. false from f: nothing to save. */
async function change(store, f) {
  for (let i = 0; i < 8; i++) {
    const got = await store.getWithMetadata("board", { type: "json" }), d = got && got.data ? structuredClone(got.data) : empty(), out = await f(d);
    if (out === false) return d;
    const w = await store.setJSON("board", d, got ? { onlyIfMatch: got.etag } : { onlyIfNew: true });
    if (!w || w.modified !== false) return d;
  }
  throw new BoardError(503, "Many people are posting just now. Try again.");
}
const drop = (d, k) => { delete d.p[k]; d.m = d.m.filter((m) => m.w !== k); d.m.forEach((m) => { if (m.rep) m.rep = m.rep.filter((x) => x !== k); }); };
/** Delete my account: the name, the messages, the reports and the leaderboard entry go with it. */
export async function forget(store, uid) { const k = await personKey(uid); await change(store, (d) => (d.p[k] || d.m.some((m) => m.w === k || (m.rep || []).includes(k)) ? drop(d, k) : false)); }

/** Once a day (netlify/functions/osap-board-tidy.mjs): messages a year old are deleted, also on a board nobody visits. Returns how many. */
export async function tidy(store, now = Date.now()) { let n = 0; await change(store, (d) => { const m = d.m.filter((x) => now - x.at < KEEP_MS); n = d.m.length - m.length; if (!n) return false; d.m = m; }); return n; }

/** One request from the signed-in account u. Returns the record after it. score: that account's tally, for { share }. */
export async function run(store, u, body, { now = Date.now(), mod = false, score = null } = {}) {
  const k = await personKey(u.id), b = body && typeof body === "object" ? body : {}, S = (v) => (typeof v === "string" ? v : "");
  const hunt = b.lead === true ? await accountKey(u.id) : null, owner = () => { if (!mod) throw new BoardError(403, "Only the owner can do that."); };
  return change(store, (d) => {
    const p = d.p[k], msg = (id) => { const m = d.m.find((x) => x.id === S(id)); if (!m) throw new BoardError(404, "That message is gone."); return m; };
    const may = () => { if (!p) throw new BoardError(409, "Pick a name first."); if (p.ban) throw new BoardError(403, "This account can no longer post here. Write to support@axiom-intelligence-systems.com if you think that is a mistake."); };
    const add = (r, x, more) => {   // one more message, within the limits everyone has
      p.t = (p.t || []).filter((t) => now - t < 864e5);
      if (!mod) {
        if (p.t.length && now - p.t[p.t.length - 1] < GAP_MS) throw new BoardError(429, "Wait a moment between messages.");
        if (p.t.length >= A_DAY) throw new BoardError(429, `That is ${A_DAY} messages in a day, the most for one person. Come back tomorrow.`);
        const own = d.m.filter((m) => m.w === k), n = links(x);
        if (own.some((m) => now - m.at < SAME_MS && fold(m.x) === fold(x) && x.length > 11)) throw new BoardError(409, "You posted that already.");
        if (n && now - (p.f || p.at) < NEW_MS) {
          if (n > NEW_LINKS) throw new BoardError(400, "On your first day here, use one link in a message.");
          if (own.filter((m) => links(m.x)).length >= NEW_LINKED) throw new BoardError(429, `On your first day here, ${NEW_LINKED} messages can have a link. You can still post without one.`);
        }
      } else p.mod = 1;
      p.t.push(now); d.m.push({ id: "m" + crypto.randomUUID().replace(/-/g, "").slice(0, 16), r, w: k, at: now, x, ...more });
    };
    if (b.name !== undefined) {
      if (p && p.ban) may();
      const n = cleanName(S(b.name), { mod, email: u.email || "" });
      if (p && p.n === n) return false;
      if (p && !mod && now - p.at < NAME_MS) throw new BoardError(429, "A name can be changed once a day.");
      if (Object.entries(d.p).some(([x, q]) => x !== k && fold(q.n) === fold(n))) throw new BoardError(409, "Someone has that name. Pick another.");
      d.p[k] = { ...(p || {}), n, at: now, f: (p && (p.f || p.at)) || now, ...(mod ? { mod: 1 } : {}) };
    } else if (b.lead !== undefined) {
      if (b.lead === true) { may(); p.lead = hunt; } else if (p && p.lead) delete p.lead; else return false;
    } else if (b.post) {
      may();
      const x = cleanText(S(b.post.text)), why = textProblem(x), r = S(b.post.room), re = S(b.post.re); if (why) throw new BoardError(400, why);
      if (!Object.hasOwn(ROOMS, r)) throw new BoardError(400, "Pick a room.");
      add(r, x, re && d.m.some((m) => m.id === re && roomOf(m) === r && !m.s) ? { re } : {});
    } else if (b.share === true) {
      may(); if (!score || !(score.pts > 0)) throw new BoardError(400, "Solve a case first. Cases opened before their opening day do not count.");
      const x = scoreText(score); if (d.m.some((m) => m.w === k && m.g && m.x === x)) throw new BoardError(409, "You already shared this score. Solve another case to share a new one.");
      add("hunt", x, { g: score.pts });
    } else if (b.remove) {
      const m = msg(b.remove); if (m.w !== k) owner(); d.m = d.m.filter((x) => x !== m);
    } else if (b.report) {
      const m = msg(b.report); may(); if (m.w === k || m.s || (m.rep || []).includes(k)) return false;
      m.rep = [...(m.rep || []), k]; if (!(d.p[m.w] || {}).mod && !m.seen && m.rep.length >= REPORTS) m.s = 1;
    } else if (b.show) { owner(); const m = msg(b.show); delete m.s; delete m.rep; m.seen = 1;
    } else if (b.ban || b.unban) {
      owner(); const q = d.p[S(b.ban || b.unban)]; if (!q) throw new BoardError(404, "That person is gone."); if (q.mod) throw new BoardError(400, "That is the owner's account.");
      if (b.ban) { q.ban = 1; delete q.lead; } else delete q.ban;
    } else throw new BoardError(400, "That is not a request the page makes.");
    d.m = d.m.filter((m) => now - m.at < KEEP_MS).slice(-MAX_KEPT);
  });
}
/** who the board is open to (the setting OSAP_BOARD in Netlify): "on" is everyone signed in; before that, the owner and the testers it names */
export const isOpen = (set, u, owners, test) => String(set || "").trim().toLowerCase() === "on" || test(u, owners) || test(u, String(set || "").trim());
