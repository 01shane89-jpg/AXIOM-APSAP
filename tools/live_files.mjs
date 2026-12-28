// The public live layers (netlify/edge-functions/osap-live.js): files the refresh jobs publish on their own live-* branches,
// which the page reads as live/<branch>/<file> on OSAP's own address. The page never names where they are stored, so the store
// can move by changing one setting (OSAP_LIVE_ORIGIN) without a new app version.
// Deny by default: only the files the page reads are listed. A job's working files (state.json) and every owner-only file
// (tools/locked.mjs) are not, and an owner-only file is refused even if a pattern here ever came to match it.
import { lockedLive } from "./locked.mjs";

export const LIVE_ORIGIN = "https://raw.githubusercontent.com/01shane89-jpg/AXIOM-APSAP";
const PRINTS = [/^index\.json$/, /^p\/\d{4}-\d\d\.bin$/, /^r\/\d{4}-\d\d\/\d{1,6}\.json$/, /^u\/[kg]\/[0-9a-f]{2}\.json$/];
export const LIVE_FILES = {
  "live-air": [/^index\.json$/, /^a\/-?\d{1,3}_-?\d{1,3}\.json$/, /^t\/[0-9a-f]{2}\.json$/],   // refresh-air.yml
  "live-drones": [/^drones\.json$/],                                                           // refresh-drones.yml
  "live-rad": [/^rad\.json$/],                                                                 // refresh-rad.yml
  "live-shake": [/^shake\.json$/],                                                             // refresh-shake.yml
  "live-avwx": [/^c\/-?\d{1,3}_-?\d{1,3}\.json$/],                                             // refresh-avwx.yml
  "live-prints": PRINTS, "live-prints-test": PRINTS,                                           // refresh-prints.yml (?prints=test)
};

/** "/live/<branch>/<file>" as { branch, file } when it is a public live file, else null */
export function liveFile(pathname) {
  const m = /^\/live\/(live-[a-z-]+)\/([A-Za-z0-9_./-]+)$/.exec(String(pathname));
  if (!m || !Object.hasOwn(LIVE_FILES, m[1]) || lockedLive(m[1], m[2])) return null;
  return LIVE_FILES[m[1]].some((r) => r.test(m[2])) ? { branch: m[1], file: m[2] } : null;
}

/** where the live files are stored: OSAP_LIVE_ORIGIN when it is an https address, else the repository's branches */
export function liveOrigin(v) {
  try { const u = new URL(String(v || "").trim()); if (u.protocol === "https:" && !u.username && !u.search && !u.hash) return u.href.replace(/\/+$/, ""); } catch { /* not set */ }
  return LIVE_ORIGIN;
}
