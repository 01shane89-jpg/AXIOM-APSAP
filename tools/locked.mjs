// Owner-only features (owner 2026-12-01: "lock any type of SIGINT or MASINT tech that OSAP has ... Only allow me to have it",
// "This includes the radar", and the standing rule "If it can be used for more than just awareness it gets locked and goes on a
// list of locked features"). This file is that list for the code; docs/LOCKED_FEATURES.md is the same list for people.
//
// How the lock works (deny by default):
//   - Data: every file a locked job writes is sealed (tools/seal_lib.mjs format) for the OWNER key before it leaves the job
//     (tools/seal_owner.mjs). The public half is tools/owner-key.json; the private half is only the Netlify environment
//     variable OSAP_OWNER_KEY and the GitHub Actions secret of the same name (so a job can read its own earlier state). The
//     public repository, its live-* branches and GitHub Pages therefore only ever hold ciphertext.
//   - Serving: netlify/edge-functions/osap-locked.js answers /locked/<branch>/<file> and the locked app files below, and
//     netlify/edge-functions/osap-data.js the locked data paths. Both open a file only for a signed-in account that
//     tools/owner.mjs isOwner() accepts (the "owner" Identity role or a confirmed email in OSAP_OWNERS). Everyone else, signed
//     in or not, any plan, early access or not, gets 404 as if nothing were there.
//   - The page: a locked app file is never sent to anyone else, so its layer, tool, Watch alerts and pop-ups never appear.
//     The service worker does not precache them (tests/locked.test.mjs checks).
// Named access (owner 2026-12-03: "Give analyst A and analyst B the radar feature ... And the dark aircraft tracking"): the owner can
// let a named account open chosen locked features, and nothing else. It is decided on the server, per feature, by exact
// account, and never makes anyone the owner:
//   - an Identity role "locked:<id>" on that account (Netlify > Identity > the user > Roles; removing it ends access at once), or
//   - the Netlify environment variable OSAP_LOCKED_GRANTS, "email: id id; email: id" (a confirmed email only; read at deploy).
// A grant names a feature id or a whole group (each feature lists its `groups`): "radar" or "geoint" covers every locked
// feature in that group, including ones added later (owner 2026-12-04: "analyst A can have access to all radar work",
// "Anything geoint she has access to"). GRANTABLE limits what can be handed out this way; everything else stays owner-only
// whatever a role or the variable says. A new locked feature must state its groups (tests/locked.test.mjs checks).
// Everything at once (owner 2026-12-22: "yes turn on all locked features for her", for the owner's own assistant account): the
// grant word "all" (Identity role "locked:all", or "all" in OSAP_LOCKED_GRANTS) opens every locked feature except NOT_IN_ALL,
// including ones added later. It is still named access: it never makes the account the owner, so admin pages, other accounts,
// codes and plans stay the owner's, the owner-only free sources (licence: the owner's own unsold account only) stay off, and
// the owner's registers (dark fleet, rainbow reference) are read-only for it: their decision records stay the owner's.
// Adding a feature: add it here, to docs/LOCKED_FEATURES.md, to the edge function's path list when it has app files, and seal
// its job outputs with tools/seal_owner.mjs. tests/locked.test.mjs checks the pieces agree.

export const LOCKED = [
  {
    id: "rfi", name: "Possible radar emitters (Sentinel-1 RFI), triangulation, new-emitter Watch alerts, radar heard at sea + AIS check, standing border and Ream watch, confidence grade, L-band emitters from NISAR",
    kind: "SIGINT", groups: ["radar"], assets: ["assets/osap-rfi.js", "assets/osap-rfihist.js"],
    live: { "live-rfi": ["rfi.json", "rfi-new.json", "state.json.gz", "score.json", "rfi-hist.json"], "live-nisar": ["nisar.json", "nisar-state.json.gz"] },
    jobs: [".github/workflows/refresh-rfi.yml", ".github/workflows/refresh-nisar.yml"],
  },
  {
    id: "radarcov", name: "Radar coverage and blind spots, where a radar likely sits and the best radar spots (terrain model)",
    kind: "SIGINT / planning", groups: ["radar", "geoint"], assets: ["assets/osap-radarcov.js", "assets/osap-radarsite.js"], live: {}, jobs: [],
  },
  {
    id: "hub", name: "ELINT and MASINT sections (was Radar and GEOINT): the locked sensor layers and tools an account can open, each with its own switch, gathered at the top of Map overlays, ELINT (radar emitters and their tools) above MASINT (the rest), with an ELINT and a MASINT button on the map (owner 12 Dec 2026, renamed 15 Dec, ELINT 16 Dec)",
    kind: "SIGINT / GEOINT", groups: ["radar", "geoint"], assets: ["assets/osap-radarhub.js"], live: {}, jobs: [],
  },
  {
    id: "gnss", name: "GPS interference (jamming) map",
    kind: "SIGINT (EW detection)", groups: [], assets: ["assets/osap-gnss.js"],
    live: { "live-air": ["gnss-state.json"] }, data: [/^data\/live\/gnss\//],
    jobs: [".github/workflows/refresh-air.yml"],
  },
  {
    id: "darkships", name: "Ships gone quiet near chokepoints, AIS position jumps (possible spoofing)",
    kind: "SIGINT / MASINT", groups: [], assets: ["assets/osap-darkships.js"],
    live: { "live-ais": ["darkships.json", "state.json", "sanctions.json"] },
    jobs: [".github/workflows/refresh-darkships.yml"],
  },
  {
    id: "s1ships", name: "Radar ships: ships found on Sentinel-1 radar pictures, checked against AIS where a source listens (dark candidates = proposals)",
    kind: "GEOINT / MASINT", groups: [], assets: [],
    live: { "live-s1ships": ["s1ships.json", "s1state.json"] },
    jobs: [".github/workflows/refresh-s1ships.yml"],
  },
  {
    id: "darkfleet", name: "Dark fleet register: the owner's own list of aircraft and ships to watch after they went dark, with his grades (owner 16 Dec 2026)",
    kind: "SIGINT / MASINT", groups: [], assets: ["assets/osap-darkfleet.js"], live: {}, jobs: [],
  },
  {
    // its own feature, owner only and not grantable (the satellite planes grant does not reach it): owner 16 Dec 2026
    id: "planeref", name: "Rainbow reference database: satellite rainbow finds matched to broadcasting aircraft, and look-alike classes for finds no broadcast explains (owner 16 Dec 2026)",
    kind: "MASINT / IMINT", groups: [], assets: ["assets/osap-planeref.js", "assets/osap-planeref-lib.js"], live: {},
    data: [/^data\/locked\/planeref-seed\.json$/], jobs: [],
  },
  {
    // Tip and cue (owner 16 Dec 2026): points satellites at where a dark aircraft or ship likely is, so more than awareness
    id: "tipcue", name: "Tip and cue: Sentinel-2, Landsat and Sentinel-1 passes over a gone-dark aircraft's or ship's likely area while dark, checked every hour, and the next expected passes (rules tipcue-v1, owner 16 Dec 2026)",
    kind: "SIGINT / MASINT / IMINT", groups: [], assets: ["assets/osap-tipcue.js", "assets/osap-tipcue-lib.js"],
    live: { "live-tipcue": ["tipcue.json", "state.json"] },
    jobs: [".github/workflows/refresh-tipcue.yml"],
  },
  {
    // Answer key (owner 16 Dec 2026, idea 3 of 7): source claims of real switch-offs and a tally of the proposed grades against them
    id: "answerkey", name: "Answer key of known switch-offs: source claims that a named ship or aircraft turned off or spoofed its AIS or transponder, and how often the flagged events of each proposed grade land on it (rules answerkey-v1, owner 16 Dec 2026)",
    kind: "SIGINT / MASINT", groups: [], assets: ["assets/osap-answerkey.js"],
    live: { "live-answerkey": ["answerkey.json", "state.json"] },
    jobs: [".github/workflows/refresh-answerkey.yml"],
  },
  {
    // Multi-sensor agreement (owner 16 Dec 2026, idea 4 of 7): what every other sensor says about one gone-quiet event, counted
    id: "msscore", name: "Multi-sensor agreement: for each aircraft or ship flagged as gone quiet, what the other sensors (GPS interference, identity tricks, satellite passes, radar ships, answer key) say about the same silence, and how many agree or are against (rules msscore-v1, owner 16 Dec 2026)",
    kind: "SIGINT / MASINT", groups: [], assets: ["assets/osap-msscore.js"],
    live: { "live-msscore": ["msscore.json"] },
    jobs: [".github/workflows/refresh-msscore.yml"],
  },
  {
    // Identity tricks (owner 16 Dec 2026, idea 2 of 7): spoofing and ID swaps, so more than awareness
    id: "idtricks", name: "Identity tricks: the same aircraft address or MMSI in two places at once, impossible aircraft jumps, call signs changed in the air, ships renamed or with a changed IMO, one IMO from two MMSIs (rules idtrick-v1, owner 16 Dec 2026)",
    kind: "SIGINT / MASINT", groups: [], assets: ["assets/osap-idtricks.js"],
    live: { "live-air": ["ids.json"], "live-ais": ["ids.json"] },
    jobs: [".github/workflows/refresh-air.yml", ".github/workflows/refresh-darkships.yml"],
  },
  {
    // Traffic baselines (owner 16 Dec 2026, idea 5 of 7): fewer aircraft or ships heard in a watched area than usual for the hour
    id: "thinning", name: "Traffic thinning: per watched area and hour, the aircraft or ships heard against the usual for that hour, and spells where one area thins while the others hold (rules thinning-v1, owner 16 Dec 2026)",
    kind: "SIGINT / MASINT", groups: [], assets: ["assets/osap-thinning.js"],
    live: { "live-air": ["thinning.json"], "live-ais": ["thinning.json"] },
    jobs: [".github/workflows/refresh-air.yml", ".github/workflows/refresh-darkships.yml"],
  },
  {
    // Exercise warnings as cues (owner 16 Dec 2026, idea 6 of 7): military warnings as watch cues and as context on gone-quiet flags
    id: "exercues", name: "Exercise warnings as cues: military exercise, firing and missile warnings active now or soon with the watched areas they touch, and the aircraft and ships that went quiet near one active then (rules exercue-v1, owner 16 Dec 2026)",
    kind: "SIGINT / MASINT", groups: [], assets: ["assets/osap-exercues.js"],
    live: { "live-exercues": ["exercues.json"] },
    jobs: [".github/workflows/refresh-exercues.yml"],
  },
  {
    // GPS jammer locator (owner 16 Dec 2026, idea 7 of 7): where a ground jammer could be, so more than awareness
    id: "jamloc", name: "GPS jammer locator: where a ground jammer could be for the aircraft reporting poor GPS in the last hour to be above its horizon, with its reach and gone-quiet aircraft inside (rules jamloc-v1, owner 16 Dec 2026)",
    kind: "SIGINT (EW detection)", groups: [], assets: ["assets/osap-jamloc.js"],
    live: { "live-air": ["jamloc.json", "jamloc-state.json"] },
    jobs: [".github/workflows/refresh-air.yml"],
  },
  {
    id: "airdark", name: "Aircraft gone quiet mid-flight near hot spots",
    kind: "SIGINT / MASINT", groups: [], assets: ["assets/osap-airdark.js"],
    // dark-proof.json: the planted case result (tools/airdark_proof.mjs); its recorded flight is data/locked/airdark-proof.json, sealed
    live: { "live-air": ["dark.json", "dark-state.json", "dark-proof.json"] },
    jobs: [".github/workflows/refresh-air.yml"],
  },
  {
    // its own feature so a name grant of airdark does not reach it: the owner only (owner 15 Dec 2026, sealed export plan)
    id: "airdark-export", name: "Aircraft gone quiet: seven-day export for owner deep dives (dark-history.json)",
    kind: "SIGINT / MASINT", groups: [], assets: [],
    live: { "live-air": ["dark-history.json"] },
    jobs: [".github/workflows/refresh-air.yml"],
  },
  {
    id: "orbits", name: "Aircraft orbit and racetrack finder (milpat-v2)",
    kind: "SIGINT / MASINT", groups: [], assets: [],
    // orbits-proof.json: the planted case result (tools/milpat_proof.mjs); its recorded flights (an orbit, a long racetrack, two training circuits) are data/locked/milpat-proof.json, sealed
    live: { "live-drones": ["orbits.json", "orbits-proof.json"] },
    jobs: [".github/workflows/refresh-drones.yml"],
  },
  {
    id: "satplanes", name: "Planes found in Sentinel-2 and Landsat 8/9 passes (s2planes-v1, l89planes-v1), and Check this pass: broadcasts around each pass (satpass-v1, match-v1)",
    kind: "MASINT / IMINT", groups: ["geoint"], assets: ["assets/osap-satplanes.js", "assets/osap-planes-lib.js", "assets/osap-planes-worker.js", "assets/osap-planes-proof.js"],
    live: { "live-satpass": ["satpass-tw.json", "satpass-gulf.json", "satpass-proof.json", "satpass-req.json"] }, jobs: [".github/workflows/refresh-satpass.yml", ".github/workflows/satpass-request.yml"],
  },
  {
    id: "ugf", name: "North Korea underground facilities as published by CSIS Beyond Parallel and 38 North (source claims, with source, date, link and how each point was placed)",
    kind: "GEOINT", groups: ["geoint"], assets: ["assets/osap-ugf.js", "assets/osap-ugf-data.js"], live: {}, jobs: [],
  },
  {
    // owner 20 Dec 2026: "also add the chinese, russian and iran presence data layer to the locked features". Owner only, no
    // group (a radar or geoint grant does not reach it). The page code stays in index.html (display only); assets/osap-presence.js
    // is the locked key that makes the page offer the three data sets, so nobody else sees them, and the data files are sealed.
    id: "presence", name: "Chinese, Russian and Iranian presence: state-linked sites, ports, projects and listed organisations abroad for every country (source claims, Data sets > Foreign influence)",
    kind: "GEOINT / influence", groups: [], assets: ["assets/osap-presence.js"], live: {},
    data: [/^data\/(cnpresence|rupresence|irpresence)\//],
    jobs: [".github/workflows/refresh-cnpresence.yml", ".github/workflows/refresh-ruirpresence.yml"],
  },
  {
    id: "quiet", name: "Nobody's reporting this (places two of the locked sensors above flagged while no headline names them)",
    kind: "SIGINT / MASINT", groups: [], assets: ["assets/osap-quiet.js"],
    live: { "live-quiet": ["quiet.json", "heat-days.json.gz"] },
    jobs: [".github/workflows/refresh-quiet.yml"],
  },
  {
    // Free sources on the owner's account (owner 16 Dec 2026): not a sensor, a licence switch. The owner's account is not sold
    // or for sale, so the free services the paid version leaves out are used again on it alone. Owner only, no group, never
    // grantable: a granted or staff account is still a paid-product user.
    id: "ownerfree", name: "Free sources on the owner's account: the non-commercial map, imagery, routing, live air (adsb.fi) and news archive sources the paid version leaves out, used again on the owner's own unsold account (owner 16 Dec 2026)",
    kind: "Licence switch", groups: [], assets: ["assets/osap-ownerfree.js"], live: {}, jobs: [],
  },
  {
    id: "seis", name: "Possible explosions on seismometers: USGS and EMSC events typed as blasts, or daytime, weekday and very shallow (rules seis-v1, MASINT section, owner 15 Dec 2026)",
    kind: "MASINT", groups: [], assets: ["assets/osap-seis.js"],
    live: { "live-seis": ["seis.json"] },
    jobs: [".github/workflows/refresh-seis.yml"],
  },
  {
    // owner 16 Dec 2026 chose "Build it, owner-only" for the SITREP gap "no 24-hour history on the aircraft layer": a day of
    // military tracks shows patterns, more than awareness. Owner only, no group, not grantable. Nothing kept in an active war zone.
    // From 17 Dec it also carries the orbit finder's flags (ac[hex].ev), read from the sealed live-drones orbits.json in the job.
    id: "trackday", name: "Military aircraft tracks of the last 24 hours around Taiwan and in the Gulf (trackday-v1)",
    kind: "SIGINT / MASINT", groups: [], assets: ["assets/osap-trackday.js"],
    live: { "live-air": ["trackday.json"] },
    jobs: [".github/workflows/refresh-air.yml"],
  },
];

/** Groups the owner may grant as a whole, and single features grantable on their own (owner 2026-12-03: all radar tools
    and aircraft gone quiet; 2026-12-04: all radar work and anything GEOINT). */
export const GRANT_GROUPS = ["radar", "geoint"];
export const GRANT_SINGLE = ["airdark"];
/** Never opened by "all": a licence switch for the owner's own unsold account, not a feature (docs/LOCKED_FEATURES.md). */
export const NOT_IN_ALL = ["ownerfree"];
/** The feature ids "all" stands for: every locked feature but NOT_IN_ALL (read when asked, so a feature added later is in). */
export const allIds = () => LOCKED.map((f) => f.id).filter((id) => !NOT_IN_ALL.includes(id));
/** Every feature id that can be granted by name: the grantable groups' members plus the single ones. */
export const GRANTABLE = [...new Set([...LOCKED.filter((f) => (f.groups || []).some((g) => GRANT_GROUPS.includes(g))).map((f) => f.id), ...GRANT_SINGLE])];
/** The feature ids one grant word stands for ("rfi", "radar", "geoint", "all"), limited to GRANTABLE (or allIds() for "all"). */
export function grantIds(word) {
  const w = String(word || "").trim().toLowerCase();
  if (w === "all") return allIds();
  if (GRANT_GROUPS.includes(w)) return LOCKED.filter((f) => (f.groups || []).includes(w)).map((f) => f.id);
  return GRANTABLE.includes(w) ? [w] : [];
}

export const LOCKED_ASSETS = LOCKED.flatMap((f) => f.assets || []);
const LIVE_FILES = {};
for (const f of LOCKED) for (const [b, files] of Object.entries(f.live || {})) (LIVE_FILES[b] = LIVE_FILES[b] || new Set()) && files.forEach((x) => LIVE_FILES[b].add(x));
export const LOCKED_BRANCHES = Object.keys(LIVE_FILES);
/** Is <branch>/<file> a locked live file (the only things /locked/ will fetch)? */
export function lockedLive(branch, file) { return !!(LIVE_FILES[branch] && LIVE_FILES[branch].has(file)); }
/** Is this site path ("data/…" or "/data/…") locked data? */
export function lockedData(p) { return !!dataFeatureOf(p); }
/** The locked feature a data path belongs to ("data/…" or "/data/…"), or null. */
export function dataFeatureOf(p) {
  const rel = String(p).replace(/^\/+/, "");
  const f = LOCKED.find((x) => (x.data || []).some((re) => re.test(rel)));
  return f ? f.id : null;
}
/** Is this site path ("assets/…" or "/assets/…") a locked app file? */
export function lockedAsset(p) { return LOCKED_ASSETS.includes(String(p).replace(/^\/+/, "").replace(/[?#].*$/, "")); }

/** The locked feature a request path belongs to ("assets/…" or "locked/<branch>/<file>"), or null. */
export function featureOf(p) {
  const rel = String(p).replace(/^\/+/, "").replace(/[?#].*$/, "");
  const m = /^locked\/([^/]+)\/(.+)$/.exec(rel);
  for (const f of LOCKED) {
    if ((f.assets || []).includes(rel)) return f.id;
    if (m && ((f.live || {})[m[1]] || []).includes(m[2])) return f.id;
  }
  return null;
}
/** Did the owner grant this account "all" (role locked:all, or "all" on its OSAP_LOCKED_GRANTS line)? For server tools that were
    owner-only and are opened to "all" alone, not to feature or group grants (the pass check on demand). */
export function grantedAll(u, grantsVar) {
  if (!u) return false;
  if ([].concat((u.app_metadata || u.appMetadata || {}).roles || []).some((r) => String(r) === "locked:all")) return true;
  const email = u.email && (u.confirmed_at || u.confirmedAt) ? String(u.email).trim().toLowerCase() : "";
  if (!email) return false;
  return String(grantsVar || "").split(";").some((part) => { const i = part.indexOf(":");
    return i > 0 && part.slice(0, i).trim().toLowerCase() === email && part.slice(i + 1).split(/[\s,+]+/).some((w) => w.trim().toLowerCase() === "all"); });
}
/** The features a signed-in Identity user (as /.netlify/identity/user returns it) has been granted by name: roles
    "locked:<id or group>", or their confirmed email in OSAP_LOCKED_GRANTS. Only GRANTABLE ids count. */
export function grantsOf(u, grantsVar) {
  const out = new Set();
  if (!u) return out;
  const roles = [].concat((u.app_metadata || u.appMetadata || {}).roles || []);
  for (const r of roles) { const m = /^locked:([a-z0-9-]+)$/.exec(String(r)); if (m) grantIds(m[1]).forEach((id) => out.add(id)); }
  const email = u.email && (u.confirmed_at || u.confirmedAt) ? String(u.email).trim().toLowerCase() : "";
  if (email) for (const part of String(grantsVar || "").split(";")) {
    const i = part.indexOf(":");
    if (i < 0 || part.slice(0, i).trim().toLowerCase() !== email) continue;
    for (const w of part.slice(i + 1).split(/[\s,+]+/)) grantIds(w).forEach((id) => out.add(id));
  }
  return out;
}
