// Owner-only features (Shane 2026-12-01: "lock any type of SIGINT or MASINT tech that OSAP has ... Only allow me to have it",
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
// Adding a feature: add it here, to docs/LOCKED_FEATURES.md, to the edge function's path list when it has app files, and seal
// its job outputs with tools/seal_owner.mjs. tests/locked.test.mjs checks the pieces agree.

export const LOCKED = [
  {
    id: "rfi", name: "Possible radar emitters (Sentinel-1 RFI), triangulation, new-emitter Watch alerts, radar heard at sea + AIS check, standing border and Ream watch",
    kind: "SIGINT", assets: ["assets/osap-rfi.js"],
    live: { "live-rfi": ["rfi.json", "rfi-new.json", "state.json.gz"] },
    jobs: [".github/workflows/refresh-rfi.yml"],
  },
  {
    id: "radarcov", name: "Radar coverage and blind spots",
    kind: "SIGINT / planning", assets: ["assets/osap-radarcov.js"], live: {}, jobs: [],
  },
  {
    id: "gnss", name: "GPS interference (jamming) map",
    kind: "SIGINT (EW detection)", assets: ["assets/osap-gnss.js"],
    live: { "live-air": ["gnss-state.json"] }, data: [/^data\/live\/gnss\//],
    jobs: [".github/workflows/refresh-air.yml"],
  },
  {
    id: "darkships", name: "Ships gone quiet near chokepoints, AIS position jumps (possible spoofing)",
    kind: "SIGINT / MASINT", assets: ["assets/osap-darkships.js"],
    live: { "live-ais": ["darkships.json", "state.json", "sanctions.json"] },
    jobs: [".github/workflows/refresh-darkships.yml"],
  },
  {
    id: "airdark", name: "Aircraft gone quiet mid-flight near hot spots",
    kind: "SIGINT / MASINT", assets: ["assets/osap-airdark.js"],
    live: { "live-air": ["dark.json", "dark-state.json"] },
    jobs: [".github/workflows/refresh-air.yml"],
  },
  {
    id: "orbits", name: "Aircraft orbit and racetrack finder (milpat-v1)",
    kind: "SIGINT / MASINT", assets: [],
    live: { "live-drones": ["orbits.json"] },
    jobs: [".github/workflows/refresh-drones.yml"],
  },
  {
    id: "satplanes", name: "Planes found in Sentinel-2 passes",
    kind: "MASINT / IMINT", assets: ["assets/osap-satplanes.js", "assets/osap-planes-lib.js", "assets/osap-planes-worker.js"],
    live: {}, jobs: [],
  },
  {
    id: "quiet", name: "Nobody's reporting this (places two of the locked sensors above flagged while no headline names them)",
    kind: "SIGINT / MASINT", assets: ["assets/osap-quiet.js"],
    live: { "live-quiet": ["quiet.json", "heat-days.json.gz"] },
    jobs: [".github/workflows/refresh-quiet.yml"],
  },
];

export const LOCKED_ASSETS = LOCKED.flatMap((f) => f.assets || []);
const LIVE_FILES = {};
for (const f of LOCKED) for (const [b, files] of Object.entries(f.live || {})) (LIVE_FILES[b] = LIVE_FILES[b] || new Set()) && files.forEach((x) => LIVE_FILES[b].add(x));
export const LOCKED_BRANCHES = Object.keys(LIVE_FILES);
/** Is <branch>/<file> a locked live file (the only things /locked/ will fetch)? */
export function lockedLive(branch, file) { return !!(LIVE_FILES[branch] && LIVE_FILES[branch].has(file)); }
/** Is this site path ("data/…" or "/data/…") locked data? */
export function lockedData(p) {
  const rel = String(p).replace(/^\/+/, "");
  return LOCKED.some((f) => (f.data || []).some((re) => re.test(rel)));
}
/** Is this site path ("assets/…" or "/assets/…") a locked app file? */
export function lockedAsset(p) { return LOCKED_ASSETS.includes(String(p).replace(/^\/+/, "").replace(/[?#].*$/, "")); }
