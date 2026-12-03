// Attention gap (rules attn-v1): people in need of humanitarian aid against their country's share of OSAP's headlines.
// This file holds the stakes side, read by tools/refresh_more.mjs once a day into data/live/needs.js (window.ASAP_NEEDS);
// the ranking itself runs on the page (assets/osap-attention.js, OSAP_ATTN_CORE.rank) against data/live/spikes.js, so it is
// always as fresh as the headline counts. Pure functions only, for tests/attention.test.mjs.
//
// Stakes: the UN's coordinated humanitarian plans for the year (OCHA HPC Tools public plan summary, the source behind the Global
// Humanitarian Overview and fts.unocha.org): each plan's "people in need" (the plan-level caseload). Only plans for one country
// are used (humanitarian needs and response plans, flash appeals, other plans in the GHO). Regional refugee plans (3RP, RRP,
// RMRP, JRP) are left out: they count refugees again in the countries hosting them. Where a country has two plans (a response
// plan and a flash appeal), the larger figure is kept, never the sum, because they overlap.
// What the figure is: the UN country team's planning estimate, often built with the government's numbers. A claim, shown with
// its plan name, year and link, never as OSAP's own count.
export const RULES = "attn-v1";
export const HPC_URL = "https://api.hpc.tools/v2/public/planSummary?includeCaseloads=true&year=";
export const SOURCE = { name: "UN OCHA HPC Tools (Global Humanitarian Overview plans)", url: "https://humanitarianaction.info/", nc: false,
  lic: "UN OCHA public humanitarian planning data; credit OCHA" };
const REGIONAL = /regional/i;

/* planData from the HPC plan summary; a3 -> OSAP country id (geo_cc ccFromA3). Returns { cc: { pin, plan, type, year, id, url } } */
export function needsFromPlans(planData, a3ToCc) {
  const out = {};
  for (const p of planData || []) {
    if (!p || REGIONAL.test(p.planType || "") || (p.planCountries || []).length !== 1) continue;
    const a3 = (p.planFocusCountry && p.planFocusCountry.iso3) || (p.planCountries[0] && p.planCountries[0].iso3);
    const cc = a3 && a3ToCc(a3); if (!cc) continue;
    const c = (p.caseloads || []).find((x) => x && x.caseloadType === "plan");
    const pin = c && Number.isFinite(+c.inNeed) && +c.inNeed > 0 ? Math.round(+c.inNeed) : 0; if (!pin) continue;
    const row = { pin, plan: String(p.name || p.shortName || "").slice(0, 140), type: String(p.planType || "").slice(0, 60), year: +p.planYear || null, id: p.planId,
      url: "https://humanitarianaction.info/plan/" + encodeURIComponent(p.planId) };
    if (!out[cc] || pin > out[cc].pin) out[cc] = row;
  }
  return out;
}
