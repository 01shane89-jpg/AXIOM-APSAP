// OSAP subscription tiers (paywall thread, owner 2026-10-17: "a free portion and then a mid portion and the full version").
// One list, read by the Netlify edge gate (netlify/edge-functions/osap-data.js), the account function
// (netlify/functions/osap-account.mjs) and, through that function, the page (assets/osap-tier.js).
// The page only shows locks; the edge gate is what refuses a file. On GitHub Pages there is no gate and everything stays open.
// Order matters: the first rule that matches a path wins. A data path no rule names needs DATA_DEFAULT.
// Two plans since 2026-12-30 (owner: "Should we change to just free and paid? Cut out the mid?"): Free and Full.
export const TIERS = ["free", "full"];
// Mid is no longer sold or shown. An account that still holds it (a "mid" role from Stripe, or an old free plan of Mid) has Full: it
// never drops to Free by the change. Its Stripe price stays known (STRIPE_PRICE_MID) until the last such subscription has ended.
export const LEGACY = { mid: "full" };
/** the plan a stored plan name stands for now */
export const canon = (t) => (Object.hasOwn(LEGACY, t) ? LEGACY[t] : t);
// mid is only a name for the old plan a subscription was bought as
export const NAMES = { free: "Free", mid: "Mid", full: "Full" };
// Shown on the plans sheet. Proposed 2026-10-17; the charge itself is whatever the Stripe price says, so change both together.
// owner 2026-10-18: "start at 100$/year for full access and tier the rest off that with a 14 day free trial". The prices
// charged are set in Stripe (docs/STRIPE.md); these are the US-dollar prices shown.
export const PRICES = { free: "US$0, free account", full: "US$100 a year or US$10 a month" };
// Days free inside a Stripe checkout: 0, none (owner 2026-12-04: "remove the free trial"). The 14-day trial of Full since 2026-12-29
// needs no card and never touches checkout (tools/trial.mjs). Keep this 0: a page kept on a device from before would say it on its buy buttons.
export const TRIAL_DAYS = 0;
export const DATA_DEFAULT = "full";

// Data and source files, by path from the site root.
export const DATA = [
  // Full: the analyst's material and the AI-written summaries
  [/^data\/(claims|captures|decisions|sof)\//, "full"],
  [/^data\/live\/(evsum|evsum_ai|aiwatch)\.js$|^data\/live\/evsum\//, "full"],
  // the bundle AXIOM Analyst Work Station imports (tools/axiom_bundle.mjs)
  [/^data\/axiom\//, "full"],
  // Chinese, Russian and Iranian presence for every country (tools/refresh_cnpresence.mjs, refresh_ruirpresence.mjs;
  // owner 2026-10-31: "Full only please"). Since 20 Dec 2026 owner only (tools/locked.mjs "presence"): the edge gate answers
  // these files for the owner alone, whatever the plan, and they are sealed for the owner key; the rule stays so the gate sees them
  [/^data\/(cnpresence|rupresence|irpresence)\//, "full"],
  [/^data\/live\/daily(\/|\.js$)/, "full"],
  // the entity catalogue and which reports name each entity (FEATURES.entities below)
  [/^data\/(entities|live\/entities)\//, "full"],
  [/^source\/sof\//, "full"],
  // Free: the map itself, the country picker, weather, warnings and headline news
  [/^data\/(basemap|places)\//, "free"],
  // the default view's flood map (Thailand): flooding is a warning, like the weather
  [/^data\/thailand\/(flood-live-snapshot|flood-exposure|province-alerts)\.js$/, "free"],
  [/^data\/live\/(news|news-index|wx-forecast|warnings|advisories|quakes|national-quakes|tsunami|storms|gdacs|volcano|eonet)\.js$/, "free"],
  [/^data\/live\/(news|news-index)\//, "free"],
  // the areas of the official warnings above (tools/warn_areas.mjs)
  [/^data\/live\/warn-areas\//, "free"],
  // the reporting trail behind every story, on every plan (owner 2026-12-30): Go deeper, who reported it and who repeated it, the
  // trail on the map, the fact-checks beside it and Share this trail (threads), and who owns each outlet (outlet-facts). The claim
  // ledgers (data/live/ledger) and Story coverage (data/live/stories) stay Full
  [/^data\/live\/threads\/[a-z]{2,3}\.js$/, "free"],
  // and the trail of every other report (tools/trails_lib.mjs, owner 2027-01-01 "Fix that for all reports"): the same public headlines
  [/^data\/live\/trails(?:-past)?\/[a-z]{2,3}\.js$/, "free"],
  [/^data\/outlet-facts\.js$/, "free"],
  // key dates: holidays, elections, anniversaries (owner 2026-12-30)
  [/^data\/live\/keydates\/[a-z]{2,3}\.json$/, "free"],
  // one trail a day (tools/trail_day.mjs, owner 2026-12-21): only a page kept on a device from before 2026-12-30 still asks for it
  [/^data\/live\/trail-day\.js$/, "free"],
  // the stories breaking now (tools/breaking_lib.mjs, owner 2026-12-28): headline, link and outlet count, as the news files hold
  [/^data\/live\/breaking\.js$/, "free"],
  [/^data\/live\/(health|social-relevance|translation-cache(?:-fast|-news)?)\.json$/, "free"],
  [/^source\/countries\//, "free"],
];

// Paid files sealed in the public repository for the server's tier key (tools/seal_tier.mjs, tools/tier-key.json; owner
// 2026-11-08 "Lock the paid files"): only the edge gate opens them, for a plan that allows them. Every path here must be
// Full above (tests/tier.test.mjs checks). Done folder by folder, each with its jobs.
// Only once the gate and the jobs hold the key (tools/seal_tier.mjs --verify, the gate's x-osap-tier-key header): a file sealed for
// a key the gate lacks cannot be shown to anyone. The presence data sets, first in the 8 Nov plan, became owner-only on 20 Dec 2026
// (tools/locked.mjs "presence").
export const TIER_SEALED = [
  // the daily country summaries (owner 23 Dec 2026, CEO brief: finish sealing, these first). Their index, data/live/daily.js,
  // holds only counts and methods and stays plain: jobs, health and the team pages read it
  /^data\/live\/daily\//,
  // the cyber attack records (tools/refresh_cyber.mjs, 29 Dec 2026). Their index, data/live/cyber.js, holds only counts
  /^data\/live\/cyber\//,
  // the marked bets on world-events markets (tools/refresh_bets.mjs, 31 Dec 2026). Their index, data/live/bets.js, holds only counts
  /^data\/live\/bets\//,
];

// Folders published sealed on a branch of their own (tools/paid_branch.mjs), because they change too often to be kept sealed on
// main (coordinator 25 Dec 2026, under the owner's 23 Dec go to finish sealing). The edge gate reads a file there while the branch's
// build is fresh, and otherwise its last good build. Main holds no copy of these folders: .gitignore names them, the refresh takes
// any that is there out again, and `node tools/paid_branch.mjs guard` (tier-key-check.yml, every 6 hours) goes red when one is there. To go back to open
// copies on main, revert the commit that took them out; the gate reads main again as soon as a copy is there and the branch is old.
// The trails (threads) are on every plan since 2026-12-30 and stay here: sealed, they still need a signed-in account.
export const PAID_BRANCHES = [
  { branch: "live-paid-trails", dirs: ["data/live/threads", "data/live/ledger"] },
  // where every other report's trail is: each on a branch of its own, so a job that builds one never holds back the other. hours: the
  // oldest a build may be for the 6-hourly check (default 3); trails-past is built every 6 hours
  { branch: "live-trails", dirs: ["data/live/trails"] },
  { branch: "live-trails-past", dirs: ["data/live/trails-past"], hours: 14 },
];
/** the branch that holds a path, or null */
export const paidBranchOf = (rel) => (PAID_BRANCHES.find((b) => b.dirs.some((d) => rel.startsWith(d + "/") && /^[a-z]{2,3}\.js$/.test(rel.slice(d.length + 1)))) || {}).branch || null;

// Toolbar tools (data-atk in assets/osap-atak.js). A tool not listed is free.
export const TOOLS = {
  overlays: "full", route: "full", area: "full", point: "full", watch: "full", "3d": "full",
  medplan: "full", evac: "full", comms: "full", mine: "full",
  // owner 2026-12-21 (plan tier review): making a finished product is Full. rbuild: Report builder (SITREP) and snip to report
  // (assets/osap-rb.js); osir: the OSIR (assets/osap-osir.js). Not toolbar buttons: their doors ask OSAP_TIER.tool()
  rbuild: "full", osir: "full",
  // owner 2026-12-23 (CEO brief, "action all"): the planning tools that were still open on Free are planning too, so Full. dive:
  // Dive plan; flight: Flight plan; dzso: Drop zone; survey: Site survey; sea: Sea transit medevac; lz: Landing zones; terrain:
  // Terrain analysis (its engine still serves the tools that use it, such as Comms planning)
  dive: "full", flight: "full", dzso: "full", survey: "full", sea: "full", lz: "full", terrain: "full",
};
// Planning tools left out of the menus for everyone but the owner (owner 2026-12-23, same brief: hide them, keep them for me).
// Nothing is deleted: a saved plan still opens from My places. Shown wherever there is no paywall.
export const MENU_HIDDEN = ["dive", "flight", "dzso", "survey", "sea"];
// Data sets (the ids in Data sets). A data set not listed needs SETS_DEFAULT.
export const SETS = { news: "free", alerts: "free", flood: "free", hazards: "free", weather: "free", timeline: "free", presence: "full", rupresence: "full", irpresence: "full" };
export const SETS_DEFAULT = "full";
// Features inside a tool. team: Team workspace (assets/osap-team.js), creating or joining a team; the owner always has Full.
// Like every lock on the page it is a sign only: a team's data never passes through OSAP's server.
// ask: Ask about this country (netlify/functions/osap-ask.mjs), which the server checks itself; it answers from the daily
// summary's sources, a Full data file.
// archive: searching the long-term news archive past the 30-day index (netlify/functions/osap-news-archive.mjs; owner 2026-12-13 chose Full)
// entities: the entities named in a report and every report that names one (assets/osap-entities.js; owner 2026-12-21: "this is a
// full only feature"). The data files are Full in DATA above, and netlify/functions/osap-entities.mjs checks the plan itself.
// sources: Follow it to the source (assets/osap-source-docs.js, netlify/functions/osap-source-docs.mjs; owner 2026-12-23): searching
// official documents behind a claim and reading the passage. Full, like the claim ledgers it is opened from; the function checks
// the plan itself.
export const FEATURES = { team: "full", ask: "full", archive: "full", entities: "full", sources: "full" };
// Push alerts (netlify/functions/osap-push.mjs, assets/osap-push.js): how many push watches each plan may keep on OSAP's server.
// Free has none (owner 2026-12-03: push alerts are Full). The refresh job (tools/push_watches.mjs) checks each watch with only the
// data its plan opens, so a push never carries what the plan cannot see in the app.
export const PUSH = { free: 0, full: 25 };
// all accounts' push watches together, the most one refresh job checks (oldest kept first)
export const PUSH_TOTAL = 3000;

// Team, Organisation and the paid pilot (owner 2026-10-25, the approved 90-day launch plan). These are ways to pay, not more
// tiers: every seat holder gets Full, for as long as the team has paid (tools/teams.mjs, netlify/functions/osap-teams.mjs).
// US dollars, before the launch offer. Stripe charges exactly these (tools/stripe.mjs writes them into each checkout).
//   team   US$39 a seat a month or US$390 a seat a year, 3 seats at least
//   org    US$12,000 a year for 25 seats, US$400 a year for each seat over 25
//   pilot  US$2,500 once for 60 days and up to 25 seats; the US$2,500 comes off the first Organisation year
export const BUSINESS = {
  team: { name: "Team", intervals: ["month", "year"], seat: { month: 39, year: 390 }, minSeats: 3, maxSeats: 500 },
  org: { name: "Organization", intervals: ["year"], base: 12000, included: 25, extraSeat: 400, minSeats: 25, maxSeats: 500 },
  pilot: { name: "Paid pilot", intervals: ["once"], price: 2500, days: 60, seats: 25, credit: 2500, creditDays: 30 },
};
// the launch offer: the first 10 Team or Organisation customers get 30% off their first year in return for a short testimonial
export const LAUNCH = { percent: 30, customers: 10, plans: ["team", "org"] };
// a seat stays open this many days past the paid-through date, so a card renewal a day late does not lock a team out
export const SEAT_GRACE_DAYS = 3;
const cents = (usd) => Math.round(usd * 100);
/**
 * What a Team, Organisation or pilot costs, in US cents: { plan, interval, seats, lines: [{ key, qty, unit }], subtotal,
 * discount: { cents, percent, recurIntervals, parts }, total }, or null when the plan, interval or seats are not allowed.
 * lines[].key names the price each line is charged at. launch: the launch offer applies; credit: the pilot's
 * US$2,500 is still unused (Organisation only). "First year" is 12 monthly charges or one yearly one.
 */
export function quote(plan, interval, seats, { launch = false, credit = false } = {}) {
  const P = BUSINESS[plan];
  if (!P || !P.intervals.includes(interval)) return null;
  const n = plan === "pilot" ? P.seats : Math.floor(Number(seats));
  if (plan !== "pilot" && (!Number.isFinite(n) || n < P.minSeats || n > P.maxSeats)) return null;
  const lines = plan === "team" ? [{ key: "team_" + interval, qty: n, unit: cents(P.seat[interval]) }]
    : plan === "org" ? [{ key: "org_base", qty: 1, unit: cents(P.base) }, ...(n > P.included ? [{ key: "org_seat", qty: n - P.included, unit: cents(P.extraSeat) }] : [])]
    : [{ key: "pilot", qty: 1, unit: cents(P.price) }];
  const subtotal = lines.reduce((s, l) => s + l.qty * l.unit, 0);
  const parts = [];
  const offer = launch && LAUNCH.plans.includes(plan), pilotCredit = credit && plan === "org";
  if (offer) parts.push({ kind: "launch", cents: Math.round(subtotal * LAUNCH.percent / 100) });
  if (pilotCredit) parts.push({ kind: "pilot", cents: Math.min(cents(BUSINESS.pilot.credit), subtotal - (parts[0] ? parts[0].cents : 0)) });
  const off = parts.reduce((s, x) => s + x.cents, 0);
  // a monthly Team keeps the launch percentage for 12 charges; anything yearly or once takes it off the first charge only
  const discount = off ? { cents: off, percent: offer && !pilotCredit ? LAUNCH.percent : null, recurIntervals: interval === "month" ? 12 : 1, parts } : null;
  return { plan, interval, seats: n, lines, subtotal, discount, total: subtotal - off };
}

export const rank = (t) => Math.max(0, TIERS.indexOf(canon(t)));
/** does a plan open what needs `need`? A need no plan is named for is refused, never opened */
export const allows = (have, need) => TIERS.includes(canon(need)) && rank(have) >= rank(need);
/** The tier a path needs ("data/…" or "/data/…"); null for anything that is not data. */
export function tierOfPath(p) {
  const rel = String(p).replace(/^\/+/, "");
  if (!/^(data|source)\//.test(rel)) return null;
  for (const [re, t] of DATA) if (re.test(rel)) return t;
  return DATA_DEFAULT;
}
/** A signed-in user's tier from their Identity roles (set by the Stripe webhook): the highest tier role they hold
 *  (the old Mid role counts as Full, LEGACY above).
 *  The owner role (tools/owner.mjs) has everything. */
export function tierOfRoles(roles) {
  const rs = new Set([].concat(roles || []));
  return rs.has("full") || rs.has("owner") || Object.keys(LEGACY).some((t) => rs.has(t)) ? "full" : "free";
}
/** What the page needs to draw its locks (no secrets). data is DATA as [pattern, tier] strings, so the page can leave out the
 *  files the plan cannot open instead of asking for each and being refused (assets/osap-datagate.js applies them like tierOfPath). */
export function rulesForPage() {
  return { tiers: TIERS, names: NAMES, prices: PRICES, trialDays: TRIAL_DAYS, business: BUSINESS, launch: LAUNCH, tools: TOOLS, menuHidden: MENU_HIDDEN, sets: SETS, setsDefault: SETS_DEFAULT, features: FEATURES, push: PUSH,
    data: DATA.map(([re, t]) => [re.source, t]), dataDefault: DATA_DEFAULT };
}
