# Locked features (owner only)

Standing rule (Shane, 1 Dec 2026): **if a capability can be used for more than awareness, it is locked to the owner's account and listed here.** This covers every SIGINT and MASINT-type capability, radar included.

Second standing rule (Shane, 7 Dec 2026): **tools, not targets.** OSAP builds tools for understanding an area, not target lists, whether the feature is locked or not. Locking decides who sees a feature; this rule decides what a feature may produce at all. In practice:

- **Active war zones are shown coarse and late** (rules `wz-v2`, `tools/warzones.json`, `tools/rfi_warzone.mjs`, `tools/refresh_nisar.py`). Inside a zone the radar jobs write only what they would have shown 30 days ago, as rings of 15 km or more centred on a 0.1-degree grid point (wz-v2, Shane 7 Dec 2026 "as close as possible on the rings"; 15 km is about the tools' typical accuracy and the floor never goes lower in an active war zone; wz-v1 was 30 km on a 0.25-degree grid): no fix, no pass lines, no outline, no pass list, no Watch alert for a new site, no single-pass flag at sea. This happens in the sealed job before anything is written, so nothing precise or recent from a zone reaches `rfi.json`, `rfi-new.json` or `nisar.json`. The page says why in the pop-up, and the terrain tools (Narrow the search, Best radar spots) refuse to run inside a zone (`assets/osap-radarsite.js`, copied zones kept in step by `tools/sync_warzones.mjs`). The first zone is Ukraine with the Russian border regions, Crimea and the Sea of Azov. Adding or removing a zone is Shane's decision.
- **No profiles or models built from positions in an active war** (6 Dec 2026: the mobile air-defence site profile was declined on this basis). A customer can train its own profile on its own data, in its own environment.
- **Identification stays with a person.** OSAP's tools point at ground worth checking; they do not name a specific structure as a military target.

Each MASINT row's scorecard, its "what would make it lie" line, and its planted case are in `docs/MASINT_CHECKS.md` (Shane 16 Dec 2026: no new MASINT row without them).

The code's copy of this list is `tools/locked.mjs`, and `tests/locked.test.mjs` checks that the two agree.

## How the lock works

- **Deny by default.** Every other account gets `404 not found`: signed in or not, on any plan, during early access, team seats and beta codes included. The exceptions are named access (below) and the owner's account, which `tools/owner.mjs` `isOwner()` decides on the server. That's an Identity account with the `owner` role, or a confirmed email listed in `OSAP_OWNERS`.
- **Staff are not the owner.** The support role (`tools/support.mjs`, Settings > Support) is a separate Identity role that `isOwner()` never reads, so support staff get the same `404` as everyone else. `tests/support.test.mjs` checks this. The same goes for the `qa` role that staff testers hold for QA notes (`tools/qa_notes.mjs`); `tests/qa_notes.test.mjs` checks it.
- **Pictures of the screen.** A QA note's screenshot leaves every owner-only pane, panel, legend line and pop-up out (`LOCKED_HIDE` in `assets/osap-tier.js`). The map picture (camera on the map's readout strip, `assets/osap-mapshot.js`) uses the same list: an owner-only layer is in the picture only on an account that can show it (the server sent it the layer), with a red "Owner-only layers shown. Do not share or publish." line in the caption and a "Leave out owner-only layers" box; for anyone else the list is always left out. The picture is made on the device and sent nowhere. `tests/mapshot_smoke.mjs` checks both.
- **Data is sealed before it leaves the job.** Each locked job encrypts its outputs and state with the owner key (`tools/seal_owner.mjs`, format `tools/seal_lib.mjs`). The repository, its `live-*` branches and GitHub Pages are public, so they only ever hold ciphertext. The public half of the key is `tools/owner-key.json`. The private half exists only as `OSAP_OWNER_KEY`, in the Netlify environment and in the GitHub Actions secrets.
- **Serving.** `netlify/edge-functions/osap-locked.js` serves `/locked/<branch>/<file>` and the locked app files, and `netlify/edge-functions/osap-data.js` serves the locked `data/` paths. Both open files for the owner only.
- **The page.** A locked app file is never sent to anyone else, so its layer, tools, Watch alerts and pop-ups never appear for them. The service worker never saves locked files (`OWNER_ONLY` in `sw.js`).
- **Not used in public outputs.** The public Sensor picture beside strike reports no longer pairs GPS interference or ships gone quiet with reports. The open-data layer no longer carries OSAP's own GPS interference map. Today cards, share pictures and reels must not use locked features.

## The list

| Feature | Kind | App files | Data | Job |
|---|---|---|---|---|
| Possible radar emitters (Sentinel-1 RFI), triangulation, new-emitter and active-again Watch alerts, area check, answer key, activity timeline, radar heard at sea with the AIS ship check, the standing Thailand-Cambodia border and Ream watch, the confidence grade on each marker, a year of crossing lines for triangulation, the daily scorecard, possible L-band emitters from NISAR and their grade, each site's history and patterns (every pass by date, weekday, orbit and on/off spell, with nearby activity; hist-v1) (#1006, #1010, #1011, #1013, watch-v1, conf-v1, fix-v2, score-v1, nisar-v1, lgr-v2, hist-v1) | SIGINT | `assets/osap-rfi.js`, `assets/osap-rfihist.js` | `live-rfi`: rfi.json, rfi-new.json, state.json.gz, score.json, rfi-hist.json; `live-nisar`: nisar.json, nisar-state.json.gz | refresh-rfi.yml, refresh-nisar.yml |
| Radar coverage and blind spots; where a radar likely sits (emitter pop-up "Narrow the search") and best radar spots (long-press > Terrain), terrain profiles, one per kind of site, each with its held-out test card (`tools/radar_site_prior.py`; site lists stay out of the repository) | SIGINT / planning | `assets/osap-radarcov.js`, `assets/osap-radarsite.js` | none (worked out on the device) | none |
| ELINT and MASINT sections (hub-v3, 16 Dec 2026, Shane "Add an ELINT button to the tool bar"; MASINT renamed from "Radar and GEOINT" 15 Dec, hub-v2): ELINT holds the possible radar emitters (C and L band) and the tools that work on them (radar coverage, best radar spots, the emitter pop-up tools); MASINT holds every other locked sensor layer and tool the account can open, plus a second switch for the public open sensors (radiation, gas plumes, satellite heat, night lights, which stay public). Each layer keeps its own on/off switch. Both sit at the top of Map overlays, ELINT first, each with its own button on the map, on a phone and a desktop, and each with its own Details-panel card (Shane 12 Dec 2026 "Put them all in one place"; 15 Dec "change the radar button to MASINT") | SIGINT / GEOINT | `assets/osap-radarhub.js` | none | none |
| GPS interference (jamming) map | SIGINT (EW detection) | `assets/osap-gnss.js` | `data/live/gnss/`, `live-air`: gnss-state.json | refresh-air.yml |
| Ships gone quiet near chokepoints, AIS position jumps (possible spoofing); dark-v2 switch-off grade (proposal) and area while dark | SIGINT / MASINT | `assets/osap-darkships.js` | `live-ais`: darkships.json, state.json, sanctions.json | refresh-darkships.yml |
| Radar ships (s1ships-v1): ships on Sentinel-1 pictures (Gulf of Finland, Hormuz, Taiwan Strait, Korea Strait), checked against AIS kept around each pass (Fintraffic for the Gulf of Finland; Open Waters AIS, owner-only and never sold, for Hormuz, Taiwan, Korea); unmatched = dark candidate (proposal) only where AIS listens; planted case | GEOINT / MASINT | (page window: next PR) | `live-s1ships`: s1ships.json, s1state.json; AIS snapshots in `live-ais` state.json | refresh-s1ships.yml |
| Aircraft gone quiet mid-flight near hot spots | SIGINT / MASINT | `assets/osap-airdark.js` | `live-air`: dark.json, dark-state.json, dark-proof.json (planted cases result; the recorded cases, one at sea and two over land, are sealed in `data/locked/airdark-proof.json`) | refresh-air.yml |
| Tip and cue: which Sentinel-2, Landsat and (ships) Sentinel-1 passes saw a gone-dark aircraft's or ship's likely area while it was dark, usable or not (share of the area, cloud), checked every hour, and the next expected passes while still dark; each pass opens in Satellite before/after (rules tipcue-v1, Shane 16 Dec 2026; planted case `tools/tipcue_planted.json` must fire every run). Owner only, no group, not grantable | SIGINT / MASINT / IMINT | `assets/osap-tipcue.js`, `assets/osap-tipcue-lib.js` | `live-tipcue`: tipcue.json, state.json | refresh-tipcue.yml |
| Answer key of known switch-offs: a hand-kept list of source claims (sanctions releases and advisories, court filings, investigations) that a named ship or aircraft turned off, manipulated or spoofed its AIS or transponder, each with its quoted sentence and link, sealed in `data/locked/answerkey.json`; every hour the flagged events are matched against it and a tally per proposed grade shows how often each grade lands on the key. Labels and counts only, never sets a grade (rules answerkey-v1, Shane 16 Dec 2026; planted case in `tools/answerkey_lib.mjs`). Owner only, no group, not grantable | SIGINT / MASINT | `assets/osap-answerkey.js` | `live-answerkey`: answerkey.json, state.json | refresh-answerkey.yml |
| Multi-sensor agreement: for each aircraft or ship flagged as gone quiet, one line per other sensor (OSAP's GPS-interference cells, identity tricks, tip-and-cue satellite passes, Sentinel-1 radar ships, the answer key) saying agree, against, clear, image to read or did not look, and the counts; it never grades or changes a grade (rules msscore-v1, Shane 16 Dec 2026; planted case in `tools/msscore_lib.mjs` must fire every run). Owner only, not grantable | SIGINT / MASINT | `assets/osap-msscore.js` | `live-msscore`: msscore.json | refresh-msscore.yml |
| Identity tricks (spoofing): the same ICAO address or MMSI at two positions too far apart for the seconds between them, impossible aircraft jumps between sweeps, call signs changed in the air, ships renamed or with a changed IMO on one MMSI, one IMO from two MMSIs; last 72 h, every sweep, with possible reasons not ranked (rules idtrick-v1, Shane 16 Dec 2026; planted case `tools/idtricks_proof.mjs` must fire in both jobs). Owner only, no group, not grantable | SIGINT / MASINT | `assets/osap-idtricks.js` | `live-air`: ids.json; `live-ais`: ids.json | refresh-air.yml, refresh-darkships.yml |
| Dark fleet register (owner's own watch list of aircraft and ships that went dark, his grades; Netlify Blobs "osap-darkfleet" through `/api/osap-darkfleet`, owner only, not grantable) | SIGINT / MASINT | `assets/osap-darkfleet.js` | none (server store) | none |
| Rainbow reference database (satellite rainbow finds matched to aircraft broadcasting ADS-B at the pass: detector measurements beside type, operator class, altitude, speed; look-alike classes proposed for finds no broadcast explains, never an identification; Netlify Blobs "osap-planeref" through `/api/osap-planeref`, owner only, not grantable; Shane 16 Dec 2026) | MASINT / IMINT | `assets/osap-planeref.js`, `assets/osap-planeref-lib.js` | `data/locked/planeref-seed.json` (sealed calibration bench rows) | none (bench: `tools/planeref_seed.mjs`) |
| Aircraft gone quiet: seven-day export for owner deep dives (Shane 15 Dec 2026). Owner only, never granted with airdark: the "Export for a deep dive" button saves the latest file and dark-history.json (every flag of the last 7 days in its latest form, one line per sweep) as one JSON in the owner's browser | SIGINT / MASINT | none (the button is in `assets/osap-airdark.js`) | `live-air`: dark-history.json | refresh-air.yml |
| Aircraft orbit and racetrack finder (Shane, 2 Dec; milpat-v2 16 Dec: long racetracks up to 300 km, trainer types and low circuits at airports left out) | SIGINT / MASINT | none (the orbit part of `assets/osap-drones.js` gets no data for anyone else) | `live-drones`: orbits.json (taken out of the public drones.json), orbits-proof.json (planted case result: a recorded orbit and long racetrack must be flagged, straight flights and training circuits must not; the recorded flights are sealed in `data/locked/milpat-proof.json`) | refresh-drones.yml |
| Planes found in Sentinel-2 passes (grey mode s2planes-g1; which way from the tile's detector strip map, rules s2dir-v1; calibrated rules s2planes-g2 and placement model s2place-v1, checked against broadcasting aircraft, `docs/S2PLANES_CALIBRATION.md`, 16 Dec 2026) and in Landsat 8 and 9 passes (l89planes-v1, 16 Dec 2026: seven 30 m bands from Microsoft Planetary Computer, looks back about 8 days; the rule is replayed on a recorded aircraft before every Landsat search); Check this pass pairs each find with a broadcasting aircraft from adsb.lol history (ODbL) | MASINT / IMINT | `assets/osap-satplanes.js`, `osap-planes-lib.js`, `osap-planes-worker.js`, `osap-planes-proof.js` (the recorded aircraft) | `live-satpass`: `satpass-tw.json`, `satpass-gulf.json` (broadcasts around each pass over the watch areas, for Check this pass, satpass-v1 / match-v1), `satpass-proof.json` (planted case), `satpass-req.json` (on-demand passes anywhere, newest 40; started only by the owner through `/api/osap-satpass`, which needs `OSAP_GH_DISPATCH_TOKEN`) | `refresh-satpass.yml`, `satpass-request.yml` |
| North Korea underground facilities as published by CSIS Beyond Parallel and 38 North (Shane, 6 Dec: "keep that one locked to me and my team"). Source claims only: each point carries its source, date, link and how it was placed; where publications differ both stay. The plain list lives outside this repository (`tools/build_ugf.mjs` seals it) | GEOINT | `assets/osap-ugf.js`, `assets/osap-ugf-data.js` (sealed) | none (the sealed data file is an app file) | none |
| Nobody's reporting this: places two of the sensors above flagged while no headline names them (Today card and map layer) | SIGINT / MASINT | `assets/osap-quiet.js` | `live-quiet`: quiet.json, heat-days.json.gz | refresh-quiet.yml |
| Possible explosions on seismometers: USGS ComCat and EMSC events of the last 7 days that the network typed as a blast, or that happened in working hours, on a weekday and very shallow (rules seis-v1, MASINT section, Shane 15 Dec 2026; scorecard in `docs/SEIS_SCORECARD.md`). Owner only, no group | MASINT | `assets/osap-seis.js` | `live-seis`: seis.json | refresh-seis.yml |
| Military aircraft tracks of the last 24 hours around Taiwan and in the Gulf (trackday-v1, Shane 16 Dec 2026 "Build it, owner-only" for the SITREP gap "no 24-hour history on the aircraft layer"); from 17 Dec each track carries the orbit finder's orbit and long-racetrack flags as dashed rings, read from the sealed live-drones orbits.json inside the job, Shane 16 Dec "Yes"). Aircraft the aggregator database marks military, as ADS-B receivers heard them, about every five minutes; nothing kept inside an active war zone; "Export the day (JSON)" button. Owner only, no group, not grantable | SIGINT / MASINT | `assets/osap-trackday.js` | `live-air`: trackday.json | refresh-air.yml |
| Free sources on the owner's account: the non-commercial map, imagery, routing, live air, ship and news archive sources the paid version leaves out, used again on the owner's own unsold account (Shane 16 Dec 2026, "Add all the free data feeds to my unsold locked account"; section below). Owner only, no group, never grantable | Licence switch | `assets/osap-ownerfree.js` | none (the relays check the owner themselves) | none |

## Free sources on the owner's account

Shane, 16 Dec 2026: "Add all the free data feeds to my unsold locked account", and "It's not sold or for sale so there is no conflict." The paid version leaves out every source whose terms do not cover a paid product (`assets/osap-sold.js`, `tools/nc_strip.mjs`, the relays). The owner's own account is not sold, so its use of those sources is non-commercial, and they are used again on it. A source stays off even there only where its written terms bar use by a company or organisation even internally.

- **Who.** The owner's account only (`isOwner()` on the server). Named access, staff (support, qa), team seats, early access and paying accounts are paid-product users and never get it, whatever a role or grant line says (`tests/ownerfree.test.mjs`).
- **App side.** `assets/osap-ownerfree.js` sets `OSAP_SOLD` to false on the owner's account. The page asks for it right after `assets/osap-sold.js`, only when signed in on the paid site; `osap-locked.js` sends it to the owner and 404 to everyone else, and the service worker never saves it. Nothing on the server trusts this flag.
- **Server side.** The live air relay (`osap-air.js`) asks adsb.fi again for the owner, and keeps the owner's answers apart from everyone else's. The ship relay (`osap-ships.js`) passes the owner's requests to Open Waters AIS with the site's token, keeping the "Vessel positions: Open Waters AIS" credit and each result's own attribution (Shane, 16 Dec 2026: "Since I'm not selling the locked version. Let's add that to my locked account"). The news archive (`osap-news-archive.mjs`) returns its non-commercial rows to the owner.
- **Not changed.** Open-Meteo stays on the site's commercial key (the better licence). The feeds the refresh jobs strip before they commit (piracy, navigational warnings, cables, airspace, PortWatch, cameras, measured coverage, non-commercial headlines) come back in a second step, as sealed owner-only copies.

| Source | Terms in short | On the owner's account |
|---|---|---|
| OpenStreetMap tile server | Tile usage policy: light use, attribution, no bulk download; no ban on companies | On |
| EOX Sentinel-2 cloudless tiles | Free for non-commercial use with attribution | On |
| OpenTopoMap, FOSSGIS OSRM and Valhalla, OSRM demo router | Fair-use policies (one request a second, no heavy use, attribution); no ban on companies | On |
| Esri public map servers, Esri Wayback, Esri land cover | Free use without revenue, with attribution | On |
| Microsoft Planetary Computer (Landsat) | Preview terms; no ban on companies | On |
| OpenSeaMap seamarks | CC BY-SA 2.0 | On |
| adsb.fi (live air relay) | "Personal, non-commercial use only"; no resale | On |
| News archive non-commercial rows | Each outlet's feed terms (personal or non-commercial use) | On |
| OpenSky Network | "Any use by a for-profit or commercial entity requires written permission and a license", including internal automated use | **Off**: permission email drafted |
| SIPRI databases | Commercial use includes "internal tools aimed at gaining a business advantage" | **Off**: permission email drafted |
| Open Waters AIS (ship layer) | Free plan for hobby, student and non-commercial research use | On (Shane's decision, 16 Dec 2026; worst case they withdraw the token or ask for a paid plan) |

### Sealed owner copies of stripped feeds

- **Job.** `.github/workflows/refresh-ownerfree.yml` runs once a day with the paid switch off. It rebuilds airspace (OpenAIP), the arms-transfer register without SIPRI (UNROCA only), the chokepoint panel with PortWatch, and measured coverage (Ookla, only when a new quarter is out; otherwise the last sealed copy carries over). `tools/owner_twin.mjs` picks every file the paid-version strip would change, seals each one for the owner key (`tools/seal_owner.mjs`) and writes `_manifest.json`. The result is force-pushed to the `live-ownerfree` branch (`live-ownerfree-test` from any other branch). Nothing plain is ever committed, and the job refuses any SIPRI or OpenSky file.
- **Serving.** `osap-data.js` serves the opened copy in place of the public file to the owner only, with `cache-control: private, no-store` and `x-osap-owner-twin: 1`; the service worker never stores it. Every other account, and the owner too when the copy is missing, unreadable or older than 72 hours, gets the public file (`tests/ownerfree_twin.test.mjs`).
- **Still to come.** Feeds that refresh every few minutes and mix non-commercial rows into shared files (piracy reports, navigational warnings, weather alerts, cameras, cables, non-commercial headlines) need a merge at the edge rather than a daily copy. That design waits for Shane's pick.

## Named access

Shane can let a named account open some locked features. He did this for two people on 3 Dec 2026 (the radar tools and aircraft gone quiet), and widened one of them on 4 Dec 2026 to "all radar work" and "anything GEOINT". It is still deny by default:

- **Groups.** Each locked feature states its `groups` in `tools/locked.mjs`. A grant can name a whole group, and then it covers every locked feature in that group, including ones added later.
  - `radar`: possible radar emitters (with triangulation, Watch alerts, radar heard at sea and the standing watches) and radar coverage.
  - `geoint`: radar coverage, planes found in Sentinel-2 passes, and North Korea underground facilities (added 6 Dec 2026; "my team" read as everyone already granted this group).
- **Only these can be granted:** the `radar` and `geoint` groups (`GRANT_GROUPS`) and aircraft gone quiet on its own (`GRANT_SINGLE`). GPS interference, ships gone quiet, the orbit finder and "Nobody's reporting this" stay owner-only, whatever a role or setting says.
- **A new locked feature** must state its groups. Put a new radar or GEOINT feature in that group and everyone granted the group gets it. `tests/locked.test.mjs` checks that every feature states its groups.
- **By exact account, on the server.** `netlify/edge-functions/osap-locked.js` gives a granted account only the files of the features it holds. Every other locked file still returns `404`. Named access never makes anyone the owner.
- **Two ways to grant, both revocable:**
  - an Identity role `locked:<feature or group>` on the account (`locked:radar`, `locked:geoint`, `locked:airdark`). Removing the role ends access at once.
  - a line in the Netlify environment variable `OSAP_LOCKED_GRANTS`, `email: radar geoint airdark; email: rfi radarcov airdark` (confirmed emails only). A change takes effect on the next deploy.
- **Logged.** Each time a granted account opens a locked file, the edge function logs `locked.granted_open` with the account id and the feature, never the email or the content.
- **Who has access** is kept in Netlify (the roles or the variable), not in this public repository.

## Waiting for Shane's ruling (planning tools)

These are under the "more than awareness" rule. Shane will rule on each one before anything is locked:

- Skyline match
- The recon-satellite count in Your sky
- Comms link planner
- DZ and jumpmaster tools
- Route planning
- Medical plan
- Evacuation

## Known limits

- Anything that was public before 1 Dec 2026 may already have been copied. That includes old commits of the `live-*` branches, the `data/live/gnss` history on `main`, and the method code itself.
- The method code is still readable in the public repository until it is sealed (the follow-up step). Locking the app files on the Netlify site keeps the screens away from other accounts. It does not hide the source on GitHub.
- The third-party gpsjam.org cells in the open-data layer are another site's public map. They are left as they are.

## Adding a locked feature

1. Add an entry to `LOCKED` in `tools/locked.mjs` and a row to the table above.
2. Add its app files to `config.path` in `netlify/edge-functions/osap-locked.js` and to `OWNER_ONLY` in `sw.js`. Leave them out of `PRECACHE`.
3. Have its job seal every file it publishes. Run `node tools/seal_owner.mjs <files>` and `--check` before the push, and `--open --drop` on its earlier output.
4. Have the page fetch its data from `locked/<branch>/<file>`, never from raw.githubusercontent.com.
5. Run `node tests/locked.test.mjs`.
