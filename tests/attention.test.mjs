// Attention gap (rules attn-v1): the stakes side (tools/attention_lib.mjs needsFromPlans on made-up UN plan summaries) and the
// ranking the page runs (assets/osap-attention.js OSAP_ATTN_CORE.rank, loaded in a vm with no document). Regional refugee plans
// and plans covering several countries are left out, two plans for one country keep the larger figure (never the sum), a plan
// with no people-in-need figure is skipped, the gap is headlines per million people in need, lowest first, only the last 14 days
// count, and a country with too little headline history is left out rather than shown as zero. Run: node tests/attention.test.mjs
import fs from "node:fs";
import vm from "node:vm";
import { needsFromPlans, RULES, HPC_URL } from "../tools/attention_lib.mjs";

let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
const a3 = { SDN: "sd", MMR: "mm", SYR: "sy", TUR: "tr", UKR: "ua", HTI: "ht" };
const plan = (id, iso3, inNeed, extra = {}) => ({ planId: id, name: "Plan " + id, planType: "Humanitarian response plan", planYear: 2026,
  planCountries: [{ iso3 }], planFocusCountry: { iso3 }, caseloads: [{ caseloadType: "plan", inNeed }], ...extra });

ok(RULES === "attn-v1" && /^https:\/\/api\.hpc\.tools\//.test(HPC_URL), "rules attn-v1 and the OCHA HPC source");
{
  const by = needsFromPlans([
    plan(1, "SDN", 30000000), plan(2, "SDN", 33700000, { planType: "Flash appeal" }),
    plan(3, "SYR", 16000000, { planType: "Regional refugee and resilience plan" }),
    plan(4, "TUR", 5000000, { planCountries: [{ iso3: "TUR" }, { iso3: "SYR" }] }),
    plan(5, "MMR", 0), plan(6, "UKR", 12700000, { caseloads: [{ caseloadType: "cluster", inNeed: 9e6 }] }),
    plan(7, "XXX", 1e6), plan(8, "HTI", "6000000.4"), null
  ], (x) => a3[x]);
  ok(by.sd && by.sd.pin === 33700000 && by.sd.id === 2, `two plans for Sudan keep the larger figure, not the sum (${by.sd && by.sd.pin})`);
  ok(!by.sy && !by.tr, "regional refugee plans and multi-country plans are left out (they count refugees again)");
  ok(!by.mm, "a plan with no people-in-need figure is skipped, not shown as zero");
  ok(!by.ua, "only the plan-level caseload counts, never a cluster figure");
  ok(Object.keys(by).length === 2 && by.ht.pin === 6000000, "an unknown country code is skipped; a numeric string is read and rounded");
  ok(by.sd.url === "https://humanitarianaction.info/plan/2" && by.sd.year === 2026 && by.sd.plan === "Plan 2", "each figure keeps its plan, year and link (a claim, with its source)");
}

// the ranking, from the page script itself
const ctx = { console }; vm.createContext(ctx); vm.runInContext(fs.readFileSync("assets/osap-attention.js", "utf8"), ctx);
const { rank } = ctx.OSAP_ATTN_CORE;
ok(ctx.OSAP_ATTN_CORE.RULES === RULES, "the page and the job use the same rules version");
{
  const d = (v, old = 0) => [old, ...new Array(14).fill(v)];
  const spikes = { totals: d(10000, 99999), countries: {
    sd: { d: d(20, 5000) }, ua: { d: d(400) }, ht: { d: d(1) }, kr: { d: d(1000) }, mm: { d: [3, 3, 3] } } };
  const needs = { by: { sd: { pin: 30e6, plan: "Sudan HNRP", url: "https://humanitarianaction.info/plan/1", year: 2026 }, ua: { pin: 12e6 }, ht: { pin: 6e6 }, mm: { pin: 20e6 }, so: { pin: 6e6 }, kr: { pin: 0 } } };
  const R = rank(spikes, needs, 14);
  ok(R.rows.map((r) => r.cc).join() === "ht,sd,ua", `lowest headlines per million in need first (${R.rows.map((r) => r.cc + ":" + r.per.toFixed(1)).join(" ")})`);
  ok(R.rows[1].h === 280 && Math.abs(R.rows[1].per - 280 / 30) < 1e-9, "only the last 14 days count (the 5,000 on day 15 is left out)");
  ok(!R.rows.some((r) => r.cc === "mm" || r.cc === "so" || r.cc === "kr"), "too little headline history, no headline record or no people in need: left out, never shown as zero headlines");
  ok(R.top[0].cc === "kr" && R.top[0].h === 14000 && R.total === 140000, "for scale: the most-covered countries in the same days");
  ok(Math.abs(R.rows.reduce((s, r) => s + r.needShare, 0) - 1) < 1e-9 && R.pinAll === 48e6, "need shares add up across the ranked countries");
  ok(R.rows[1].plan === "Sudan HNRP" && R.rows[1].url && R.rows[1].year === 2026, "the plan behind each figure rides along");
  ok(rank(null, needs) === null && rank(spikes, {}) === null, "missing data gives no ranking instead of a wrong one");
  const tie = rank({ totals: d(1), countries: { a: { d: d(0) }, b: { d: d(0) } } }, { by: { a: { pin: 1e6 }, b: { pin: 9e6 } } }, 14);
  ok(tie.rows[0].cc === "b", "with no headlines at all, the larger number of people in need comes first");
}
if (fails) { console.log(fails + " failed"); process.exit(1); }
console.log("attention: all passed");
