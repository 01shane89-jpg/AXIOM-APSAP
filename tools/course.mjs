// The OSAP course: short video lessons, each tied to the plan of the feature it teaches (owner 2026-12-07: "we can include
// those with mid and full and team according to what features the plan includes"; card 2026-12-07 14:37Z: "Intro free,
// rest by feature" = lesson 1 is free for everyone, every other lesson needs Full; there is no plan between them since 2026-12-30).
// One list, read by the edge gate (netlify/edge-functions/osap-course.js), the account function (rules for the page) and the
// user guide's Course section (assets/osap-guide.js). The guide only shows locks; the gate is what refuses a video.
// Lessons are public material: no owner-only feature (tools/locked.mjs) may appear in one, and the planning tools waiting on
// the lock ruling (docs/LOCKED_FEATURES.md) stay out until they are ruled on.
// ready: false until the lesson is reviewed and OK'd (owner 2026-12-07: the ops lead reviews them). A lesson that is not ready is
// listed as coming soon and its video answers 404 for everyone but the owner.
// The video files are not in the repository (they would bloat every clone): they sit on the GitHub release named below, and
// the gate streams them to an account whose plan allows the lesson. OSAP_COURSE_ORIGIN overrides where they are fetched from.
import { rank } from "./tiers.mjs";

export const COURSE_ORIGIN = "https://github.com/01shane89-jpg/AXIOM-APSAP/releases/download/course-v1";

// tier: the plan the lesson needs. team: true marks a lesson about the Team workspace (a Team seat gives Full).
export const COURSE = [
  { id: "a1-today", n: 1, title: "Start with Today", tier: "free", mins: "1:46", about: "Country, data freshness, news search, the small tags, reporting level, key dates and Story coverage.", ready: false },
  { id: "a2-map", n: 2, title: "Find your way on the map", tier: "full", mins: "1:35", about: "The toolbar, the grid strip, search by place, grid or tool, data sets, the map and list together, and weather.", ready: false },
  { id: "a3-reading", n: 3, title: "Read what you see", tier: "full", mins: "1:34", about: "Reported and Observed, whose claim it is, approximate places, figures as given, the record fingerprint and Zulu time.", ready: false },
  { id: "b1-trail", n: 4, title: "Follow a story back through the reporting", tier: "full", mins: "1:58", about: "Go deeper, All reports, Check it, Play on the map and the claim ledger.", ready: false },
  { id: "b4-area", n: 5, title: "Summarize and watch an area", tier: "full", mins: "1:14", about: "Draw an area, Summarize this area, and a Watch that tells you when a new report lands there.", ready: false },
  { id: "c2-report", n: 6, title: "Build a SITREP", tier: "full", mins: "1:37", about: "Snip an area, write the product, pass the QC check and export a numbered PDF.", ready: false },
];

const ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const lesson = (id) => COURSE.find((l) => l.id === id) || null;

/** The lesson and kind a request path names: "api/course/<id>.mp4" (the video) or "api/course/<id>.jpg" (its poster). */
export function coursePath(p) {
  const m = /^\/?api\/course\/([a-z0-9-]+)\.(mp4|jpg)$/.exec(String(p || ""));
  if (!m || !ID.test(m[1])) return null;
  const l = lesson(m[1]);
  return l ? { lesson: l, kind: m[2] === "mp4" ? "video" : "poster" } : null;
}

/**
 * What the gate answers for one request: { status } to refuse, or { fetch: file name } to stream it.
 * who = { signedIn, tier, owner }. Posters need only a sign-in (they show what a lesson is); videos need the lesson's plan.
 * A lesson that is not ready is 404 for everyone but the owner, as if it were not there.
 */
export function courseAnswer(path, who) {
  const c = coursePath(path);
  if (!c) return { status: 404 };
  if (!c.lesson.ready && !(who && who.owner)) return { status: 404 };
  if (!who || !who.signedIn) return { status: 401 };
  if (c.kind === "video" && !(who.owner || rank(who.tier) >= rank(c.lesson.tier))) return { status: 402, need: c.lesson.tier };
  return { fetch: c.lesson.id + (c.kind === "video" ? ".mp4" : ".jpg") };
}

/** The list the page shows (no files, no origin): what each lesson is and the plan it needs. */
export function courseForPage() {
  return COURSE.map(({ id, n, title, tier, mins, about, ready, team }) => ({ id, n, title, tier, mins, about, ready: !!ready, team: !!team }));
}
