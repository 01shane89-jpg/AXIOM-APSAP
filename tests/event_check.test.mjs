// The nightly check on source counts (tools/event_check.mjs, netlify/functions/osap-source-count.mjs, docs/SOURCE_COUNT_CHECK.md):
// what the sample is drawn from, what a night's record must hold, when the count gives way to the list of outlets and comes back,
// who may read and write what. Planted: a failing week turns the list on, so the switch is known to fire.
// Run from the repo root: node tests/event_check.test.mjs   (needs netlify/node_modules)
import assert from "node:assert/strict";
import { population, drawSample, makeNight, counts, weekOf, showNow, sourceCountCard, CheckError, PER_NIGHT } from "../tools/event_check.mjs";
let n = 0; const t = (m, f) => { f(); n++; console.log("ok " + m); };
const DAY = 864e5, NOW = Date.parse("2026-12-29T18:30:00Z"), rnd = (k) => Math.floor(Math.random() * k);

// ---- what is sampled ----
const words = (i) => ["alpha", "bravo", "delta"].map((w) => w + i + "x").join(" ");
const evsum = { asof: "2026-12-29 18:00", items: {} };
const ref = (source, i, ts = "2026-12-29 10:00") => ({ source, title: words(i), url: "https://" + source.toLowerCase() + ".test/" + i, ts });
for (let i = 0; i < 12; i++) evsum.items["e" + i] = { cc: "us", seen: evsum.asof, refs: [ref("A", i), ref("B", i)] };
evsum.items.old = { cc: "us", seen: evsum.asof, refs: [ref("A", 90, "2026-12-27 10:00"), ref("B", 90, "2026-12-27 11:00")] };
evsum.items.gone = { cc: "us", seen: "2026-12-28 18:00", refs: [ref("A", 91), ref("B", 91)] };
evsum.items.one = { cc: "us", seen: evsum.asof, refs: [ref("A", 92), ref("A", 93)] };
evsum.items.e0.refs[0].title = "Report from A, not translated yet";
const src = (o, i) => [o, "other", "dom", "", "2026-12-29T09:00", "https://" + o + ".test/s" + i, words(100 + i), 0, 0];
const story = (i, o = {}) => ({ id: "s" + i, n: 2, d: "2026-12-29T09:00", src: [src("C", i), src("D", i)], ...o });
const stories = [{ cc: "us", asof: "2026-12-29T18:00", stories: [...Array(20).keys()].map((i) => story(i)).concat(story(50, { n: 1 }), story(51, { d: "2026-12-27T09:00" })) },
  { cc: "ca", asof: "2026-12-29T18:00", stories: [story(3)] }];
const pop = population({ evsum, stories, headlines: new Map([["https://a.test/0", "The outlet's own headline"]]) });
t("only events with two or more sources and a report in the last day are sampled", () => {
  assert.deepEqual(pop.page.map((e) => e.id), [...Array(12).keys()].map((i) => "e" + i));
  assert.equal(pop.story.length, 20);
});
t("a stand-in title gives way to the outlet's own headline", () => assert.equal(pop.page[0].reports[0].title, "The outlet's own headline"));
t("a night is five events from each grouping and one planted event joining two unrelated ones", () => {
  for (let k = 0; k < 50; k++) {
    const { items, planted } = drawSample(pop, rnd), real = items.filter((e) => e.no !== planted), fake = items[planted - 1];
    assert.equal(real.length, PER_NIGHT); assert.equal(new Set(real.map((e) => e.kind + e.id)).size, PER_NIGHT);
    assert.equal(real.filter((e) => e.kind === "page").length, 5);
    assert.equal(new Set(fake.reports.map((r) => r.title)).size, 2);
    assert.ok(!real.some((e) => e.reports.some((r) => fake.reports.some((f) => f.url === r.url))));
  }
});
t("too few events is an error, never a short sample", () => assert.throws(() => drawSample({ page: pop.page.slice(0, 3), story: pop.story }, rnd), /too few/));

// ---- a night's record ----
const body = (mixed = 0, o = {}, cant = 0, ms = NOW) => ({ day: new Date(ms).toISOString().slice(0, 10), commit: "a".repeat(40), asof: "x", control: "mixed",
  items: [...Array(10).keys()].map((i) => ({ kind: i < 5 ? "page" : "story", id: "i" + i, cc: "us", title: "T" + i, url: "https://a.test/" + i, claims: 4, opened: 1,
    verdict: i < mixed ? "mixed" : i < mixed + cant ? "cant_tell" : "same", strays: i < mixed ? 1 : 0, why: "All the reports name the same event." })), ...o });
const bad = (m, f) => t("refused: " + m, () => { const b = body(1); f(b); assert.throws(() => makeNight(b, NOW), CheckError); });
t("counts are worked out here, not taken from the sender", () => { const x = makeNight({ ...body(2), same: 10, mixed: 0 }, NOW); assert.deepEqual([x.same, x.mixed, x.cant_tell], [8, 2, 0]); });
bad("another day's record", (b) => { b.day = "2026-12-28"; });
bad("nine events", (b) => { b.items.pop(); });
bad("the same event twice", (b) => { b.items[1].id = b.items[0].id; });
bad("an unknown answer", (b) => { b.items[3].verdict = "yes"; });
bad("a mixed event with no stray source", (b) => { b.items[0].strays = 0; });
bad("an answer with no reason", (b) => { b.items[4].why = " "; });
bad("no answer on the planted event", (b) => { delete b.control; });
bad("all ten from one grouping", (b) => { b.items.forEach((x) => { x.kind = "page"; }); });

// ---- when the page stops showing the count ----
const nights = (list, from = NOW - 40 * DAY) => list.map((x, i) => (x == null ? null : makeNight(body(x[0], x[1], x[2], from + i * DAY), from + i * DAY))).filter(Boolean);
const rep = (k, x) => Array(k).fill(x);
t("six failing nights are not a week", () => assert.equal(showNow(nights(rep(6, [5]))).show, "count"));
t("PLANTED: a failing week turns the count into the list of outlets", () => { const s = nights(rep(7, [2])); assert.deepEqual(showNow(s), { show: "outlets", since: s[6].day }); });
t("nine in ten exactly keeps the count", () => assert.equal(showNow(nights(rep(7, [1]))).show, "count"));
t("one bad night in a good week changes nothing", () => assert.equal(showNow(nights([...rep(6, [0]), [6]])).show, "count"));
t("a later week back at nine in ten brings the count back", () => assert.equal(showNow(nights([...rep(7, [3]), ...rep(7, [0])])).show, "count"));
t("nights that stop coming leave the list on", () => assert.equal(showNow(nights([...rep(7, [3]), ...rep(12, null), ...rep(5, [0])])).show, "outlets"));
t("a night the reader missed the planted event is not counted, nor one with three undecided", () => {
  assert.equal(counts(nights([[0, { control: "same" }]])[0]), false);
  assert.equal(counts(nights([[0, {}, 3]])[0]), false);
  assert.equal(counts(nights([[0, {}, 2]])[0]), true);
  assert.equal(showNow(nights(rep(9, [5, { control: "same" }]))).show, "count");
});
t("undecided events are left out of the share", () => assert.equal(weekOf(nights(rep(7, [0, {}, 2]))).of, 56));
t("the scorecard: share, failed events, a stopped check marked late, and what would make it lie", () => {
  const s = nights(rep(7, [2]), NOW - 6 * DAY), c = sourceCountCard(s, NOW);
  assert.equal(c.totals.pass_pct, 80); assert.equal(c.week.share, 80); assert.equal(c.show, "outlets"); assert.equal(c.failed.length, 10); assert.equal(c.late, false); assert.ok(c.lie);
  assert.equal(sourceCountCard(s, NOW + 3 * DAY).late, true); assert.equal(sourceCountCard([], NOW), null);
});

// ---- the endpoint and the private scorecard ----
const m = new Map(), env = {}, store = { list: async ({ prefix }) => ({ blobs: [...m.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })) }), get: async (k) => m.get(k) || null,
  setJSON: async (k, v, o) => { if (o && o.onlyIfNew && m.has(k)) return { modified: false }; m.set(k, v); return { modified: true }; } };
globalThis.Netlify = { env: { get: (k) => env[k] } };
const { default: fn, useStore } = await import("../netlify/functions/osap-source-count.mjs"); useStore(() => store);
const TOKEN = "t".repeat(40), call = (method, b, tok) => fn(new Request("https://x.test/api/osap-source-count", { method, body: b && (typeof b === "string" ? b : JSON.stringify(b)), headers: tok ? { authorization: "Bearer " + tok } : {} }));
const today = () => body(2, {}, 0, Date.now());
assert.equal((await call("POST", today(), TOKEN)).status, 503); env.QA_RUN_TOKEN = TOKEN;
assert.equal((await call("POST", today())).status, 401); assert.equal((await call("POST", today(), "w".repeat(40))).status, 401);
assert.equal((await call("POST", "{", TOKEN)).status, 400); assert.equal((await call("DELETE", null, TOKEN)).status, 405);
assert.equal(m.size, 0); console.log("ok nothing is saved without the run token, or from a broken record");
assert.equal((await call("POST", today(), TOKEN)).status, 200);
assert.equal((await call("POST", body(0, {}, 0, Date.now()), TOKEN)).status, 409); assert.equal([...m.values()][0].mixed, 2); console.log("ok a saved night is never replaced");
for (const x of nights(rep(7, [2]), Date.now() - 7 * DAY)) m.set("n/" + x.day, x);
assert.deepEqual(await (await call("GET")).json(), { show: "outlets" }); console.log("ok anyone can read what the page shows, and nothing else");
env.OSAP_SOURCE_COUNT = "count"; assert.deepEqual(await (await call("GET")).json(), { show: "count" }); delete env.OSAP_SOURCE_COUNT; console.log("ok the site setting overrides it");
const { answer } = await import("../netlify/functions/ceo-metrics.mjs"), CT = "c".repeat(40), cm = { get: async (k) => (k === "scorecards" ? { mt: { v: "mt" } } : null) };
const ask = (tok, ns) => answer(new Request("https://x.test/api/ceo-metrics", { headers: { authorization: "Bearer " + tok } }), { token: CT, store: cm, nightStore: ns });
assert.equal((await ask(TOKEN, store)).status, 401);
const sc = (await (await ask(CT, store)).json()).scorecards; assert.equal(sc.source_count.show, "outlets"); assert.equal(sc.mt.v, "mt");
const broken = { list: async () => { throw new Error("down"); } };
assert.equal((await (await ask(CT, broken)).json()).scorecards.source_count.connected, false); console.log("ok the scorecard goes to the server token only, beside the others, and says when it can't be read");
useStore(() => broken); assert.equal((await call("GET")).status, 503); console.log("ok an unreadable store is an error, never a quiet return to the count");
console.log(n + " checks and the endpoint passed");
