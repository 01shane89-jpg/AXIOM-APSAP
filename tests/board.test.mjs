// Unit test for the community chat board and the Easter egg hunt's leaderboard (tools/board.mjs, netlify/functions/osap-board.mjs): nothing
// without a sign-in, off until switched on, no email or account id ever sent, the first message waits, two reports hide a message, only the
// owner moderates, the leaderboard is opt in and reads the hunt's own scores, and deleting an account takes everything. Netlify is a stand-in.
// Run: node tests/board.test.mjs
import { register } from "node:module";
import { readFileSync } from "node:fs";
const stub = "data:text/javascript," + encodeURIComponent("export const getStore = () => null; export default {};");
register("data:text/javascript," + encodeURIComponent(`export async function resolve(s, c, n) { return ["@netlify/blobs", "nodemailer"].includes(s) ? { url: ${JSON.stringify(stub)}, shortCircuit: true } : n(s, c); }`));
const B = await import("../tools/board.mjs"), H = await import("../tools/hunt.mjs"), F = await import("../netlify/functions/osap-board.mjs");
let fails = 0; const logs = [], log = console.log, ok = (v, m, x) => { log((v ? "PASS " : "FAIL ") + m + (v || x === undefined ? "" : " " + JSON.stringify(x))); if (!v) fails++; };
console.log = (...a) => logs.push(a.join(" "));
function memory() { const m = new Map(); let n = 0; return { m, get: async (k) => (m.has(k) ? structuredClone(m.get(k).v) : null), getWithMetadata: async (k) => (m.has(k) ? { data: structuredClone(m.get(k).v), etag: m.get(k).e } : null),
  setJSON: async (k, v, o = {}) => { const h = m.get(k); if ((o.onlyIfNew && h) || (o.onlyIfMatch && (!h || h.e !== o.onlyIfMatch))) return { modified: false }; m.set(k, { v: structuredClone(v), e: "e" + ++n }); return { modified: true }; }, delete: async (k) => { m.delete(k); } }; }
const DB = { "osap-board": memory(), "osap-hunt": memory() }, MIN = 6e4, DAY = 864e5, OPEN = Math.min(...H.CASES.map((c) => Date.parse(c.open)));
let now = OPEN + 2 * DAY, who = null; const mails = [], ENV = { OSAP_OWNERS: "boss@example.com", OSAP_BOARD: "on", OSAP_MAIL_USER: "boss@example.com", OSAP_MAIL_PASS: "x".repeat(16) };
globalThis.Netlify = { env: { get: (k) => ENV[k] || "" } };
F.useStore((n) => DB[n]); F.useWho(async () => who); F.useNow(() => now); F.useTransport(() => ({ sendMail: async (m) => { mails.push(m); } }));
const P = (n, x = {}) => ({ id: "uid-" + n, email: n + ".private@example.com", confirmed_at: "2026-01-01", ...x }), ANA = P("ana"), BEN = P("ben"), CAT = P("cat"), DAN = P("dan"), BOSS = P("boss", { email: "boss@example.com" });
const api = async (u, body, q = "") => { who = u; const r = await F.default(new Request("https://x.example/api/osap-board" + q, { method: body ? "POST" : "GET", body: body ? JSON.stringify(body) : undefined })); const t = await r.text(); return { s: r.status, t, ...JSON.parse(t) }; };
const post = (u, text, re, room = "general") => { now += 11e3; return api(u, { post: { room, text, re } }); }, find = (j, x) => (j.msgs || []).find((m) => m.x === x);

/* ---------- who gets in ---------- */
ok((await api(null)).s === 401 && (await api(null, null, "?lead=1")).s === 401 && (await api(null, { name: "Ana" })).s === 401, "signed out: no message, no leaderboard, no name");
ENV.OSAP_BOARD = ""; ok((await api(ANA)).off && (await api(ANA, { name: "Ana" })).off && (await api(ANA, null, "?lead=1")).off && !DB["osap-board"].m.size && !(await api(BOSS)).off, "not switched on: only the owner sees it, and nothing is kept about anyone else");
ENV.OSAP_BOARD = "ana.private@example.com,id:uid-ben"; ok(!(await api(ANA)).off && !(await api(BEN)).off && (await api(CAT)).off, "a list of testers opens it for them only"); ENV.OSAP_BOARD = "on";

/* ---------- names ---------- */
ok((await post(ANA, "hello")).s === 409, "no posting before a name is picked");
for (const [n, why] of [["a", "too short"], ["x".repeat(25), "too long"], ["ana@home.org", "an email address"], ["12345", "no letter"], ["555 123 4567x", "a phone number"], ["Axiom help", "Axiom's own"], ["0SAP\u200b <b>", "markup"], ["Moderator", "a moderator"], ["Ana Private", "the start of their email address"]]) ok((await api(ANA, { name: n })).s === 400, "a name that is refused: " + why);
let j = await api(ANA, { name: "  Trail   Walker " }); ok(j.s === 200 && j.me.name === "Trail Walker" && !j.me.ok && !j.me.lead, "a name is tidied and kept; the leaderboard stays off");
ok((await api(BEN, { name: "trail-walker" })).s === 409 && (await api(BEN, { name: "Ben K." })).s === 200, "a name that looks the same is taken");
ok((await api(ANA, { name: "Other" })).s === 429, "a name changes once a day");

/* ---------- the first message waits ---------- */
j = await post(ANA, "First: see https://example.org/report?a=1"); const first = find(j, "First: see https://example.org/report?a=1");
ok(first && first.wait && first.mine, "the writer sees their first message, marked as waiting");
ok(!(await api(BEN)).msgs.length && (await api(BOSS)).waiting === 1, "nobody else does, but the owner");
ok(mails.length === 1 && !/First|Trail|private@/.test(mails[0].text + mails[0].subject), "the owner gets one email with a count: no words, no name");
ok((await post(ANA, "Second")).s === 409, "one waiting message at a time");
ok((await api(BEN, { show: first.id })).s === 403 && (await api(BEN, { ban: first.who })).s === 403 && (await api(BEN, { remove: first.id })).s === 403, "only the owner shows, stops, or deletes another person's message");
ok((await api(BOSS, { show: first.id })).s === 200 && find(await api(BEN), first.x), "shown by the owner: everyone sees it");
j = await post(ANA, "Second"); ok(!find(j, "Second").wait && find(await api(BEN), "Second"), "after that, messages appear at once");
j = await api(BEN); ok(!/uid-|private@|example\.com/.test(j.t) && Object.keys(j.msgs[0]).every((k) => ["id", "r", "n", "who", "at", "x", "re", "mine", "team", "told"].includes(k)), "no account id or email is sent to anyone");
ok(!/private@|uid-/.test((await api(BOSS)).t) && !/private@|uid-/.test(JSON.stringify([...DB["osap-board"].m])), "nor to the owner, nor kept in the record");

/* ---------- what is refused ---------- */
ok((await post(ANA, "write to me: a@b.com")).s === 400 && (await post(ANA, "call +66 81 234 5678")).s === 400 && (await post(ANA, "  ")).s === 400 && (await post(ANA, "y".repeat(1001))).s === 400 && (await api(ANA, { post: { room: "constructor", text: "x" } })).s === 400, "an email address, a phone number, nothing, too much, or no such room");
await post(ANA, "fast"); ok((await api(ANA, { post: { room: "general", text: "faster" } })).s === 429, "ten seconds between messages");
for (let i = 0; i < 40; i++) j = await post(ANA, "n" + i); ok(j.s === 429 && /in a day/.test(j.error), "thirty a day");
ok((await api(ANA, { lead: "yes" })).s === 409 || !(await api(ANA)).me.lead, "the leaderboard is joined only by a plain yes");

/* ---------- replies, reports, versions ---------- */
now += DAY; const sec = find(await api(ANA), "Second"); j = await post(BOSS, "Welcome", sec.id); ok(j.s === 409, "the owner picks a name too"); await api(BOSS, { name: "Axiom team" });
j = await post(BOSS, "Welcome", sec.id); let w = find(await api(BEN), "Welcome"); ok(w.team && w.re.n === "Trail Walker" && w.re.x === "Second", "the owner's messages carry the Axiom mark, and a reply quotes what it answers");
await api(ANA, { remove: sec.id }); w = find(await api(BEN), "Welcome"); ok(w.re.n === "" && w.re.x === "" && !(await api(BEN)).t.includes("Second"), "a deleted message is gone from the replies to it too");
ok((await api(BEN, null, "?v=" + (await api(BEN)).v)).same, "nothing new: nothing is sent");
await api(CAT, { name: "Cat" }); await api(DAN, { name: "Dan" }); const n3 = find(await api(BEN), "n3");
await api(BEN, { report: n3.id }); await api(BEN, { report: n3.id }); ok(find(await api(CAT), "n3") && find(await api(BEN), "n3").told, "one person's report, sent twice, hides nothing");
await api(CAT, { report: n3.id }); ok(!find(await api(DAN), "n3") && find(await api(BOSS), "n3").reports === 2, "two people's reports hide it until the owner looks");
await api(BOSS, { show: n3.id }); await api(BEN, { report: n3.id }); await api(CAT, { report: n3.id }); ok(find(await api(DAN), "n3"), "one the owner kept is not hidden by reports again");
ok(!(await api(ANA)).t.includes('"reports"'), "the writer is not told of reports");

/* ---------- the leaderboard ---------- */
const C = H.CASES.filter((c) => Date.parse(c.open) === OPEN), rec = (list) => ({ c: Object.fromEntries(list.map(([c, s, d]) => [c.id, { s, d, h: 0, x: 0, t: c.tools }])), b: {} }), hunt = async (u, r) => DB["osap-hunt"].setJSON(await H.accountKey(u.id), r);
await hunt(ANA, rec([[C[0], OPEN + MIN, OPEN + 9 * MIN], [C[1], OPEN + MIN, OPEN + 9 * MIN]])); await hunt(BEN, rec([[C[0], OPEN + MIN, OPEN + 9 * MIN], [C[1], OPEN - DAY, OPEN - DAY + MIN]])); await hunt(CAT, rec([[C[0], OPEN + MIN, OPEN + 9 * MIN]])); await hunt(DAN, rec([[C[0], OPEN + MIN, undefined]]));
j = await api(DAN, null, "?lead=1"); ok(j.s === 200 && !j.rows.length && !j.players, "nobody has opted in: nobody is listed, however many points they have");
for (const u of [ANA, BEN, CAT, DAN]) await api(u, { lead: true });
j = await api(DAN, null, "?lead=1"); ok(j.rows.map((r) => [r.place, r.n, r.pts].join()).join("|") === "1,Trail Walker,200|2,Ben K.,100|2,Cat,100", "opted in: name, points and place; equal points share a place; no points, no row; a case opened before its day does not count", j.rows);
ok(!/uid-|private@/.test(j.t) && Object.keys(j.rows[0]).sort().join() === "n,place,pts,who" && !j.t.includes(C[0].id), "no account, case, time or badge is sent");
const before = JSON.stringify([...DB["osap-hunt"].m]); await api(ANA, { lead: false }); j = await api(DAN, null, "?lead=1"); ok(!j.t.includes("Trail Walker") && j.rows[0].place === 1 && !JSON.stringify([...DB["osap-board"].m]).includes(await H.accountKey(ANA.id)), "leaving takes the entry away at once, and the link to the scores");
ok(before === JSON.stringify([...DB["osap-hunt"].m]), "the hunt's own record is never changed");
const t0 = now; now = OPEN - 5; ok((await api(DAN, null, "?lead=1")).opens === OPEN, "before the first eggs open, it says when"); now = t0;

/* ---------- stopping someone, deleting an account, a year ---------- */
const cat = (await api(DAN, null, "?lead=1")).rows.find((r) => r.n === "Cat").who; await post(CAT, "cat one"); await api(BOSS, { show: find(await api(BOSS), "cat one").id });
await api(BOSS, { ban: cat }); ok(!find(await api(DAN), "cat one") && !(await api(DAN, null, "?lead=1")).t.includes("Cat") && (await post(CAT, "again")).s === 403 && (await api(CAT, { lead: true })).s === 403 && (await api(CAT, { name: "Kitty" })).s === 403, "stopped by the owner: their messages and entry go, and they cannot post, join or rename");
await api(BOSS, { unban: cat }); ok(find(await api(DAN), "cat one"), "and it can be undone");
await B.forget(DB["osap-board"], ANA.id); const raw = JSON.stringify([...DB["osap-board"].m]); ok(!raw.includes("Trail Walker") && !raw.includes(await B.personKey(ANA.id)) && raw.includes("Welcome"), "an account deleted: name, messages and reports go, others' stay");
ok(/forgetBoard\(S\.board, uid\)/.test(readFileSync("netlify/functions/osap-delete-account.mjs", "utf8")), "Delete my account does that");
ok((await B.tidy(DB["osap-board"], now)) === 0 && (await B.tidy(DB["osap-board"], now + 366 * DAY)) >= 2 && !(await B.read(DB["osap-board"])).m.length, "a year after posting, a message is deleted");
const two = await Promise.all([api(DAN, { lead: false }), post(BOSS, "at once")]); ok(two.every((x) => x.s === 200) && !(await B.read(DB["osap-board"])).p[await B.personKey(DAN.id)].lead && find(await api(DAN), "at once"), "two changes at the same moment are both kept");
ok(logs.length > 20 && logs.every((l) => /^osap board (GET|POST|name|lead|post|remove|report|show|ban|unban|unknown) (ok|\d+)$/.test(l)), "logs hold the command and the status only");

/* ---------- where it may be shown ---------- */
const toml = readFileSync("netlify.toml", "utf8"), rule = /for = "\/community\.html"[^[]*\[headers\.values\]\n([^[]*)/.exec(toml)[1];
ok(/frame-ancestors 'self' https:\/\/axiom-intelligence-systems\.com"/.test(rule) && /for = "\/\*"[\s\S]*?frame-ancestors 'self'"/.test(toml), "only the company website may frame the board, and nothing else in OSAP");
log(fails ? fails + " failed" : "all passed"); process.exit(fails ? 1 : 0);
