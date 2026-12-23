# MASINT section: scorecard, "what would make it lie", planted case

Standing rules (owner, 16 Dec 2026, CEO brief "Action all suggestions"):

1. **No new MASINT row without a scorecard and a "what would make it lie" line.** A row that has neither gets one here before
   anything else is added to the section. The open sensors are public layers and stay unlocked, but inside MASINT they are
   shown beside measurements, so they carry the same line.
2. **Planted cases.** Every detector proves on a schedule that it can fire: a known positive is replayed through the live rule,
   and no flag means the job goes red. Fixtures and outputs stay server-side, owner and radar group only. Each detector's
   owner-only help gets a "Last proved able to fire on &lt;date&gt;" line. Until a detector has its planted case, this table says
   **not yet**, and a quiet day cannot be told from a broken rule.

The radar-emitter rows below sit in the ELINT section since 16 Dec 2026 (its own button on the map); the rules here apply to both sections.

A scorecard here means a held-out check against chance whose numbers are re-run by a job or a named script. "None" means
there is no such check yet; the row then says so in its own help.

## Locked rows

| Row | Scorecard | What would make it lie | Planted case |
|---|---|---|---|
| Possible radar emitters, C band (Sentinel-1 RFI) | `score-v1` daily in refresh-rfi (log line `scorecard score-v1:`): refound on held-out days vs a 250 km shifted chance, per grade, with excess; reference radars La Dôle and Weissfluhgipfel; error-ellipse check `tools/rfi_calcheck.mjs` (odd/even halves) | Other satellites and ground links that share 5.35-5.47 GHz; airborne radars and beacons near large airports (the scorecard counts this); thin coverage, which looks like quiet (few passes, one orbit); a wide east-west ellipse that wanders along its long axis (the 1-in-10 miss of 25 km or more). A refound site shows the signal repeats, not what made it | `proof-v1` (`tools/rfi_proof.mjs`): the passes of a public in-band weather radar, frozen once in the sealed state the first time the live rules flag it, replayed through `findSites` + `fixSites` every refresh-rfi run; red when no site lands within 35 km. Log line `proof proof-v1:`; the emitter row shows "Last proved able to fire on &lt;date&gt;" |
| Possible L-band emitters (NISAR) and their grade | `nisar-v1` + `lgr-v2` daily in refresh-nisar: refound vs chance with excess; stronger sites held out (45% vs 17% on 16 Dec) | Aviation beacons (DME/TACAN, counted in the scorecard); the chance rate climbs as the window fills, so weaker sites sit at chance; few looks in thin-coverage areas (hatched) | not yet |
| History and patterns (hist-v1) | Probe 15 Dec: weekday test fires on 2% of real sites vs 2% of shuffled ones (no weekday habit at scale); orbit test 31% real vs 5% shuffled, mostly look-angle geometry | Few passes per orbit (median 14 passes, 2 orbits per site), so most tests have little power; an orbit "pattern" is usually how that orbit looks at the site, not the emitter's schedule | not yet (fixture `tests/rfihist_smoke.mjs` tests the panel, not the live rule) |
| GPS interference (aircraft NACp/NIC) | None held out yet | An aircraft's own faulty equipment; few aircraft means no data, not no jamming; spoofing is not detected. Ground stations do not confirm it: on 15 Dec, 1,190 US and 89 European reference stations saw no area jamming at all (they sit below a jammer's line of sight) | not yet |
| Ships gone quiet | None held out yet (15 Dec product: 1 flag in 5 h, and that ship was still sending ID messages) | Coverage gaps in the AIS feed look like a ship switching off; a stale sanctions list; position jumps can be receiver errors | not yet (brief: a recorded ship that went silent) |
| Aircraft gone quiet | None held out yet (15 Dec product: 10 flags, none was a transponder switched off) | Feed and receiver gaps look like a stop; a timing bug can silence the rule while the feed is full (found 15 Dec: airdark-v1 FRESH_S); airdark-v2's airfield test (25 nm from any airfield or heliport, any height) ruled out most flights over land: three real stops on 14 Dec (over Romania, Syria and the Gulf of Oman) could never be flagged. airdark-v3 (16 Dec) replaced it with a possibly-landing test (descending with an airport in reach, or low and close to a large or medium one); 14 Dec backtest: aircraft heard again still flying kept 50% -> 89%, real landings nearby wrongly kept 1 -> 5 of 42 | Planted cases replayed every refresh-air run, red if any is not flagged, sealed `live-air/dark-proof.json`: a 14 Dec Gulf stop at sea (since 1218) and a 14 Dec Levant stop over land (since airdark-v3) |
| Planes in satellite passes (Sentinel-2 s2planes-v1, Landsat 8/9 l89planes-v1) | Landsat, 25 Nov 2026 Gulf pass (LC08 162/042) against adsb.lol truth: 13 finds, 10 matched to broadcasting aircraft by position and speed, 1 more after height correction, 2 moving objects with no broadcast; 9 of 13 eligible broadcasting aircraft found (wide-bodies over clear water 6 of 7); 0 finds on 5 still bright objects (fixtures `tests/fixtures/satplanes-landsat/`). Sentinel-2: all white business jets and larger seen, grey military 0 of 9 (Gulf of Mexico 20 Oct) | Bright desert, cloud and coast hide aircraft; narrow-bodies are faint at 30 m; grey military paint is about half as bright and mostly missed, so a pass can never say "no fighters"; speed mixes with height, so the speed is a range; strip order can flip the direction; Landsat data arrives about 8 days late; a find with no broadcast is not a switched-off transponder, because receiver gaps look the same; Check this pass only knows passes over the two watch areas, and its matching tolerances come from two days of passes | Landsat: a recorded A380 (`assets/osap-planes-proof.js`) runs through the live rule before every search; no find = the search is refused. Check this pass (match-v1): the recorded 25 Nov Gulf pass is replayed through the matcher every refresh-satpass run (11 of 13 matched, the 2 unheard stay unmatched), red if not, and the panel shows no matches when that result is not "ok". Sentinel-2 detection: not yet |
| Possible explosions on seismometers (seis-v1) | `docs/SEIS_SCORECARD.md`: five US networks held out, AUC 0.87-0.98 vs 0.50 | Earthquakes at working hours, on weekdays and shallow look like blasts; outside the US and Europe most depths are a fixed 10 km, so the shallow clue cannot fire; a real explosion at night or on a Sunday scores low | not yet (brief: a known quarry blast replayed daily) |
| North Korean underground facilities | None (a list of published source claims, CSIS and 38 North) | It shows what two sources claim, not what OSAP measured; old claims are not re-checked | not applicable (no detector) |
| Where Sentinel-1 never looked | Built from the public catalogue footprints, so it is a count, not a guess | Catalogue footprints can lag new scenes by days; "never looked" means no scene in the window, not no radar | not applicable (no detector) |
| Radar coverage, best radar spots (terrain tools) | Each terrain profile has its held-out test card (`tools/radar_site_prior.py`) | Terrain-only: buildings, trees and the real antenna height are unknown; a profile trained on one site type does not fit others | not applicable (no detector) |

## Open sensors switchable inside MASINT (public layers, not locked)

| Row | Scorecard | What would make it lie |
|---|---|---|
| Radiation near nuclear sites (Safecast) | None | Volunteer sensors that drift and are not calibrated against each other; rain washes radon down and raises the dose for hours; a sensor near a site is not at the site; a missing sensor is no data, not a normal reading |
| Gas plumes, SO2 and NO2 (Sentinel-5P) | None | It measures the whole air column, not the air at the ground; cloud, snow and a low winter sun spoil the reading; cities, roads and shipping make NO2 look like a plume, and volcanoes make SO2 look like industry; one pass a day misses a short release, and wind smears it away from its source |
| Satellite heat (NASA VIIRS fire and heat) | None | A fire, a gas flare and a hot roof look alike from orbit, and cloud or smoke hides all three; the pixel is about 375 m, so it says where in a block, not which building; the satellites pass at set hours, so a short fire between passes is missed |
| Night lights by date (NASA Black Marble) | None | Cloud, moonlight, snow and aurora change the brightness from night to night; a dark night can be cloud, a curfew or a power cut, not damage; a missing night is a gap in the product, not a blackout |

## How a row gets its planted case

Pick one recorded known positive, kept server-side and sealed like the job's own data. Replay it through the live rule
inside the job, every run or once a day. If the rule does not flag it, the job exits red. Write the date of the last
successful replay into the job's sealed output and show it in the row's owner-only help as "Last proved able to fire on
&lt;date&gt;". One detector at a time, locked ones first, as part of the daily radar run.
