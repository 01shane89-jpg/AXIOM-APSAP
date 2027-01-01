// Unit test for the weekly Easter egg hunt (tools/hunt.mjs, netlify/functions/osap-hunt.mjs): every case that OSAP can work out is solved
// here with OSAP's own tools; the clock, the score and the badges are the server's; each account has its own record. Netlify is a stand-in.
// Fixtures: real NASA GIBS heat squares for everything south of 54 S on one case's day, from all three satellites (public domain).
// Run: node tests/hunt.test.mjs
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import * as H from "../tools/hunt.mjs";
import { register } from "node:module";
import { answers } from "../tools/hunt_pack.mjs"; // the answers stay packed: this repository is public
// the unit job has no packages installed: Netlify Blobs is a stand-in (tests/backup.test.mjs)
const stub = "data:text/javascript," + encodeURIComponent("export const getStore = () => null;");
register("data:text/javascript," + encodeURIComponent(`export async function resolve(s, c, n) { return s === "@netlify/blobs" ? { url: ${JSON.stringify(stub)}, shortCircuit: true } : n(s, c); }`));
const F0 = await import("../netlify/functions/osap-hunt.mjs"), fn = F0.default;
const req = createRequire(import.meta.url), P = req("../assets/osap-photocheck.js"), F = req("../assets/osap-heatdates.js");
const G = globalThis.OSAP_GEO, K = answers(), c = (id) => H.CASES.find((x) => x.id === id), say = (id, v) => H.check(c(id), v), SET = Object.keys(K.right);
let fails = 0; const ok = (v, m) => { console.log((v ? "PASS " : "FAIL ") + m); if (!v) fails++; };
console.log = ((l) => (...a) => { if (!/^osap hunt/.test(String(a[0]))) l(...a); })(console.log);
/* ---------- the cases ---------- */
const weeks = Object.values(H.CASES.reduce((o, x) => ({ ...o, [x.open]: [...(o[x.open] || []), x] }), {}));
ok(new Set(H.CASES.map((x) => x.id)).size === H.CASES.length && weeks.every((w) => w.length === 5 && w.filter((x) => x.echo).length === 1), weeks.length + " week(s) of five cases, one of them the echo");
ok(H.CASES.every((x) => { const d = new Date(x.open); return d.getUTCDay() === 5 && d.toISOString().endsWith("T00:00:00.000Z") && d >= Date.UTC(2027, 0, 15); }), "each week opens on a Friday, 9 AM in Tokyo, from 15 January 2027");
ok(H.CASES.every((x) => x.q && x.hints.length === 3 && x.go.label && x.learn && x.parts.length >= 3 && new Set(x.parts.map((p) => p.k)).size === x.parts.length && x.tools.length && x.tools.every((t) => H.TOOLS[t]) && (x.echo || (x.won && x.src.length && x.src.every((s) => /^https:\/\//.test(s[1]))))), "every case asks for several answers and has three hints, the tools it needs, what it teaches and a source");
ok(H.CASES.filter((x) => !x.echo).every((x) => x.parts.length === 5 && x.parts.some((p) => p.kind === "mgrs") && SET.includes(x.id)), "each fixed case asks for five things, a grid among them, and is tested below");
for (const id of SET) {
  const R = K.right[id], W = K.wrong[id], ks = c(id).parts.map((p) => p.k), r = say(id, R);
  ok(r.ok && r.won, id + ": a full identification solves it" + (r.ok ? "" : " " + Object.keys(r.no)));
  ok(ks.every((k) => { const x = say(id, { ...R, [k]: W[k] }); return !x.ok && x.no[k] && Object.keys(x.no).length === 1 && x.right.length === 4; }), id + ": one wrong answer is marked, by itself");
  ok(ks.every((k) => { const x = say(id, { ...R, [k]: " " }); return !x.ok && !x.no[k] && !x.wrong; }) && !say(id, {}).ok && !say(id, Object.fromEntries(ks.map((k) => [k, "<b>x</b>"]))).ok, id + ": one left empty does not solve it, and is not called wrong");
  ok(say(id, { ...R, ...(K.also[id] || {}) }).ok, id + ": other ways to write the same answers are accepted");
}
ok(H.days("5 Sept. 1950").join() === "1950-9-5" && H.days("May 3rd, 1950").join() === "1950-5-3" && H.days("1950-05-03").join() === "1950-5-3" && H.days("3/5/1950").length === 2 && !H.days("1950").length && !H.days("soon").length, "dates are read however they are written");
ok(/digits/.test(say("w1-ship", { grid: K.right["w1-ship"].grid.slice(0, 6) }).no.grid) && /Write it like/.test(say("w1-ship", { grid: K.wreck.join(", ") }).no.grid), "a grid too short, or a latitude and longitude, is asked for again");
const heat = F.SATS.slice(0, 3).flatMap((s) => [0, 1, 2].flatMap((i) => { const b = readFileSync(new URL(`./fixtures/hunt/${s.id}-${i}.mvt`, import.meta.url)); return F.readTile(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)).map((p) => F.dot(p, s)).filter((p) => p && p.la < -62).map((p) => ({ ...p, sat: s.id })); }));
ok(heat.length > 5 && new Set(heat.map((p) => p.sat)).size === 3 && heat.every((p) => !say("w1-fire", { grid: G.mgrs(p.la, p.lo, 5) }).no.grid), heat.length + " detections from three satellites, all in one place, and the grid of each is accepted");
const sun = P.solar(Date.parse(K.day + "T" + K.time + ":00" + K.off), ...K.place);
ok(say("w1-sun", { ...K.right["w1-sun"], up: sun.elApp.toFixed(1), az: sun.az.toFixed(1) }).ok, "what Photo check works out is accepted");
// the echo reads the story the player opened
const row = (o, u) => [o, "", "", "", "", u, "headline"], story = { id: "abc123def", rows: [row("Agency A", "https://a.example/1"), row("Paper B", "https://b.example/1"), row("Paper C", "https://c.example/1"), row("Paper D", "https://d.example/1")], lin: { o: 4, k: [2, 1], a: [[1, "n", "Agency A", 0, "", ""], [2, "n", "Agency A", 0, "", ""], [3, "c", "Paper B", 1, "", ""]] } };
const E = H.CASES.find((x) => x.echo), tr = (t, v) => H.check(E, v, t), good = { who: "The Agency A", n: "2", one: "paper c" };
ok(tr(story, good).ok && /^2 outlets lead back to Agency A/.test(tr(story, good).won), "echo: the outlet, how many repeat it, and one that does");
ok(["who", "n", "one"].every((k) => { const x = tr(story, { ...good, [k]: k === "n" ? "3" : "Paper D" }); return !x.ok && x.no[k] && Object.keys(x.no).length === 1; }) && !tr(story, { ...good, one: "" }).ok, "echo: each is checked by itself");
ok(/fewer than two/.test(tr({ rows: [row("X", "https://x.example")], lin: { o: 1, k: [0, 0], a: [] } }, good).say) && /Open a story/.test(tr(null, good).say), "echo: a story with too few repeats, or none opened, says so");

/* ---------- the clock, the score and the badges, through the function ---------- */
function memory() { const m = new Map(); let n = 0; return { m, get: async (k) => (m.has(k) ? structuredClone(m.get(k).v) : null), getWithMetadata: async (k) => (m.has(k) ? { data: structuredClone(m.get(k).v), etag: m.get(k).e } : null),
  setJSON: async (k, v, o = {}) => { const h = m.get(k); if ((o.onlyIfNew && h) || (o.onlyIfMatch && (!h || h.e !== o.onlyIfMatch))) return { modified: false }; m.set(k, { v: structuredClone(v), e: "e" + ++n }); return { modified: true }; }, delete: async (k) => void m.delete(k) }; }
const DB = memory(), T0 = Date.UTC(2027, 0, 15), MIN = 6e4; let now = T0 + 5 * MIN, me = { id: "u-a", email: "a@example.com" };
globalThis.Netlify = { env: { get: (k) => ({ OSAP_OWNERS: "boss@example.com", OSAP_HUNT_TESTERS: "tess@example.com,id:u-t2" })[k] || "" } };
F0.useStore(() => DB); F0.useWho(async () => me); F0.useNow(() => now); F0.useStory(async (r, s) => (s && s.id === story.id ? story : null));
const api = async (body, q = "") => { const r = await fn(new Request("https://x.example/api/osap-hunt" + q, { method: body ? "POST" : "GET", headers: { authorization: "Bearer t" }, body: body ? JSON.stringify(body) : undefined })); return { s: r.status, ...(await r.json()) }; };
const at = (j, id) => j.cases.find((x) => x.id === id), ALL = (id) => c(id).tools, solve = (id, tools = ALL(id)) => api(id === E.id ? { answer: id, v: good, tools, story: { cc: "us", id: story.id } } : { answer: id, v: K.right[id], tools });
let j = await api();
ok(j.s === 200 && j.cases.length === 5 && j.cases.every((x) => !x.q && !x.parts && !x.hints) && j.score === 0, "before an egg is opened only its title is sent: no question, no hint");
ok((await api({ answer: "w1-ship", v: K.right["w1-ship"], tools: [] })).s === 409, "an egg that was not opened cannot be answered");
j = await api({ start: "w1-ship" }); let x = at(j, "w1-ship");
ok(x.s === now && x.q && x.parts.length === 5 && !x.hints.length && !x.go && !JSON.stringify(j).includes(c("w1-ship").won) && x.parts.every((p) => Object.keys(p).sort().join() === "ask,k,kind"), "opening an egg starts its clock on the server and sends the question, never an answer or a hint");
ok(j.cases.filter((y) => y.s).length === 1, "the other eggs' clocks do not start");
now += 10 * MIN; ok(at(await api({ start: "w1-ship" }), "w1-ship").s === now - 10 * MIN, "opening it again does not restart the clock");
j = await api({ answer: "w1-ship", v: { ...K.right["w1-ship"], ...{ name: K.wrong["w1-ship"].name } }, tools: ["sat"] });
ok(!j.result.ok && j.result.no.name && j.result.right.length === 4 && !at(j, "w1-ship").d, "a wrong answer is marked and the clock goes on");
now += 2 * MIN; j = await solve("w1-ship", ["measure", "nonsense", 7]); x = at(j, "w1-ship");
ok(j.result.ok && x.points.total === 100 && x.points.speed === 25 && x.points.tools === 25 && x.won && x.src.length, "solved in 12 minutes, no hint, both tools: 100 points, and the sources open");
ok(["First egg", "No hints", "Quick trail", "Right tools"].every((b) => j.result.earned.includes(b)) && !j.result.earned.includes("Full basket"), "its badges are earned");
now += MIN; await api({ start: "w1-isle" }); await api({ hint: "w1-isle" }); j = await api({ hint: "w1-isle" });
ok(at(j, "w1-isle").hints.length === 2 && at(j, "w1-isle").left === 1 && at(j, "w1-isle").go, "hints come one at a time"); await api({ hint: "w1-isle" }); ok(at(await api({ hint: "w1-isle" }), "w1-isle").hints.length === 3, "and stop at three");
now += 45 * MIN; x = at(await solve("w1-isle", ["sat"]), "w1-isle"); ok(x.points.speed === 15 && x.points.hints === -15 && x.points.tools === Math.round(25 / c("w1-isle").tools.length) && x.points.total === 50 + 15 + x.points.tools - 15, "slower, three hints and one tool of two: fewer points");
j = await solve("w1-isle"); ok(at(j, "w1-isle").points.total === x.points.total, "a solved case cannot be solved again for more");
ok([1, 16, 31, 61, 1441].map((m) => H.speed(m * MIN)).join() === "25,20,15,10,5", "the speed steps");
for (const id of ["w1-fire", "w1-sun", E.id]) await api({ start: id });
ok(!(await api({ answer: E.id, v: good, tools: [], story: { cc: "us", id: "other1234" } })).result.ok, "echo: the server reads the story itself, so one that is not there does not count");
await solve("w1-fire"); await solve("w1-sun"); j = await solve(E.id);
ok(j.result.earned.join() === "Full basket" && j.solved === 5 && j.score === j.cases.reduce((n, y) => n + y.points.total, 0) && /Agency A/.test(at(j, E.id).won), "all five of the week: the basket badge, and the score is their sum");
ok((await api()).score === j.score && (await api()).badges.filter((b) => b.at).length === 5, "score and badges are kept on the account");
const kept = JSON.stringify([...DB.m]).replace(/"w":"[^"]*"/g, "").toLowerCase(); ok(![me.id, me.email, good.one, ...SET.flatMap((id) => Object.values(K.right[id])).filter((v) => /\D/.test(v) && v.length > 5)].some((v) => kept.includes(String(v).toLowerCase())), "the record holds no typed answer, email or account id");
me = { id: "u-b", email: "b@example.com" }; j = await api(); ok(j.score === 0 && j.cases.every((y) => !y.s) && DB.m.size === 1, "another account sees none of it");
await api({ start: "w1-sun" }); let last; for (let i = 0; i <= H.MAX_WRONG; i++) last = await api({ answer: "w1-sun", v: K.wrong["w1-sun"], tools: [] }); ok(last.s === 429, "guessing stops after " + H.MAX_WRONG + " wrong tries in an hour"); now += 61 * MIN; ok((await solve("w1-sun")).result.ok, "and opens again after the hour");
await H.forget(DB, "u-b"); ok(DB.m.size === 1 && (await api()).score === 0, "deleting the account deletes its record, and only its own");
now = T0 - MIN; j = await api(); ok(j.cases.length === 0 && j.next === new Date(T0).toISOString() && !JSON.stringify(j).includes(c("w1-ship").t), "before the day there is no egg, not even a title");
ok((await api({ start: "w1-ship" })).s === 404 && (await api({ start: "w1-ship" }, "?early=1")).s === 404 && (await api(null, "?early=1")).cases.length === 0, "nobody can open one early by asking");
me = { id: "u-o", email: "boss@example.com", confirmed_at: "2026-10-01T00:00:00Z" }; ok((await api(null, "?early=1")).cases.length >= 5 && (await api()).cases.length === 0, "the owner can look early");
const env0 = globalThis.Netlify; globalThis.Netlify = { env: { get: (k) => (k === "OSAP_STEPUP" ? "on" : env0.env.get(k)) } };
ok((await api(null, "?early=1")).cases.length === 0, "the owner's password alone, without the second step, cannot"); globalThis.Netlify = env0;
for (const t of [{ id: "u-t", email: "tess@example.com", confirmed_at: "2026-10-01T00:00:00Z" }, { id: "u-t2", email: "x@example.com" }]) { me = t; ok((await api(null, "?early=1")).cases.length >= 5 && (await api({ start: "w1-ship" }, "?early=1")).s === 200 && (await api()).cases.length === 0, "a tester can play early"); }
me = { id: "u-f", email: "tess@example.com" }; ok((await api(null, "?early=1")).cases.length === 0, "an unconfirmed account with a tester's email cannot");
me = null; ok((await api()).s === 401 && (await api({ start: "w1-ship" })).s === 401, "signed out: refused"); me = { id: "u-a", email: "a@example.com" }; now = T0 + 9 * MIN;
ok((await api({ start: "nope" })).s === 404 && (await api({ grant: 100 })).s === 404 && (await api({ answer: "w1-ship", v: "x".repeat(5000) })).s === 413, "odd requests are refused");
// four weeks running, on made-up weeks
const W = [0, 1, 2, 3, 4].flatMap((w) => [0, 1].map((i) => ({ id: w + "-" + i, open: new Date(T0 + w * H.WEEK).toISOString(), tools: ["sat"] }))), rec = (ids) => ({ b: {}, c: Object.fromEntries(ids.map(([id, late]) => { const o = Date.parse(W.find((y) => y.id === id).open) + (late ? H.WEEK : 0) + MIN; return [id, { s: o, d: o + MIN, h: 0, t: [] }]; })) });
ok(H.badges(rec([["0-0"], ["1-0"], ["2-1"], ["3-0"]]), W).weeks && !H.badges(rec([["0-0"], ["1-0"], ["3-0"], ["4-0"]]), W).weeks && !H.badges(rec([["0-0"], ["1-0", 1], ["2-0"], ["3-0"]]), W).weeks, "four weeks running: each new case in its own week, with none missed");
ok(H.badges({ ...rec([]), b: { kit: 5 } }, W).kit === 5, "a badge once earned is kept");

/* ---------- what the page holds ---------- */
const src = readFileSync(new URL("../assets/osap-hunt.js", import.meta.url), "utf8"), guide = readFileSync(new URL("../assets/osap-guide.js", import.meta.url), "utf8");
ok(!/PACKED|atob|hunt_cases/.test(src), "the page holds no case and no answer");
ok(!/OSAP_LOCKED_TAG|locked\/|osap-(rfi|radar|gnss|airdark|darkships)/.test(src), "no locked tool is used");
ok(!/Notification|OSAP_PUSH|showNotification/.test(src) && guide.includes("HUNT.on && HUNT.asked"), "it never opens by itself and sends nothing to the player");
console.log(fails ? fails + " failed" : "all passed"); process.exit(fails ? 1 : 0);
