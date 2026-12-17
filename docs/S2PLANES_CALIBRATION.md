# Satellite rainbow planes: calibration against broadcasting aircraft (locked)

Owner only (`docs/LOCKED_FEATURES.md`: "satplanes", "planeref"). Shane, 16 Dec 2026: "Run tests on the rainbow images and actual aircraft broadcasting. I want to refine accuracy and technique on known positions", and "create a database of the rainbow reading matched to the actual aircraft. This will enhance identifying type of AC".

## What was measured, and how an analyst repeats it in OSAP

The truth is every aircraft that was broadcasting its position (ADS-B, adsb.lol day files) and was airborne inside a Sentinel-2 pass's footprint at the moment the pass imaged it. Each was predicted onto the picture and matched to a rainbow find (within 1.5-2.5 km and 40-50 m/s of the expected apparent motion; a control with every prediction moved 20 km gave about 3 % chance matches at the loosest gate).

In OSAP the same steps are: Satellite before/after > Planes in the air (calibrated rules) on a pass, then "Check this pass" (the panel thread's matcher, which pulls the broadcasts for that pass) to match finds to broadcasts; the matches can be counted by aircraft class the same way (the reference database, a separate locked feature, keeps them and shows the hit rate). The one-off bench that produced them (scripts, kept out of the repository) did the same steps over many passes at once.

Passes: 126 Sentinel-2 L2A tiles, 1,085 heard aircraft in their footprints (892 over clear ground or sea with a trace point within 60 s):

| Set | Passes | Where, when |
|---|---|---|
| Tuning | 64 | Taiwan Strait 9 Oct, 31 Oct, 13-15 Dec; Gulf of Mexico 20 Oct 2026 |
| Held out (never used to tune) | 62 | Madrid, Nevada, Southern California, UAE, Cairo 13 Dec; Arizona 9 Dec; Tokyo, Korea 27 Nov 2026 |

## 1. Where and when the pass saw the aircraft (`s2place-v1`, `assets/osap-planes-lib.js` `s2Time`, `s2Shift`)

The item's time is not the moment every line was imaged, and a high aircraft is seen displaced by the viewing angle. Fitted on 339 matched aircraft:

- A pixel row (from the top of the 10 m tile grid) is imaged 1.443 ms later per row (the satellite's ground speed); odd and even detector strips are about 3.1 s apart (time of the smear middle = item time + 0.50 s + a + 1.443 ms x row, a = -6.69 s on odd strips, -9.80 s on even strips).
- Viewing parallax: an aircraft h metres up appears h x tan(view zenith) away from the satellite (opposite the viewing azimuth in granule_metadata.xml); fitted scale 1.00.

| Placement | Median error | 90 % within |
|---|---|---|
| Item time, no parallax (before) | about 1,010 m | 5,600 m |
| Line time + parallax, one offset | 274 m | 700 m |
| `s2place-v1` (odd/even strips apart) | 190 m | 500 m |

What is left is mostly along the aircraft's own track (about 1 s of timing scatter in the broadcasts and the interpolation).

## 2. Speed, height, direction

- Apparent speed of the smear against the broadcast's prediction: median 6.8 m/s off, 90 % within 16.5 m/s.
- Height from the picture when the ground speed is known: median 924 ft low, 80 % between 5,100 ft low and 1,500 ft high. The fitted parallax constant is 8.9-9.2 m/s per km against 9.47 in the rules; broadcast heights are pressure heights, which read high over cold winter air, so the constant is left as it is.
- Which way along the line, from the detector strip (`s2dir-v1`): right 221, wrong 0, left open 79 (strip overlaps).

## 3. Detection: rules `s2planes-g2` (calibrated) against `s2planes-v1`

`s2planes-g2` searches wider (peak floor 0.02, spread 6 sigmas, cap 0.08, looser fit and brightness checks), then keeps a find only if it looks like one small solid object: every picture at least 0.03 above its background (0.05 when only three pictures show it), brightest at most 4 times the faintest, fit within 0.5 px (0.3 px with three pictures), and the blue, green and red images each no bigger than 8 pixels above half their peak (median of the three). Grey mode (three pictures when near-infrared shows nothing) is included. The rules were chosen on the tuning passes and checked on the held-out passes. One exception, stated plainly: the 0.05 floor for three-picture finds was added after the held-out check showed city roofs (Los Angeles, Tokyo) passing three-picture tests; it removed half of the held-out unexplained finds and no held-out match, so the held-out count of unexplained finds below is no longer fully independent.

Heard aircraft over clear ground or sea (trace point within 60 s), found by each rule set; "unexplained" = finds no broadcast explains (receiver gaps, aircraft without ADS-B, birds, clutter):

| Class | Tuning passes, v1 | Tuning, g2 | Held-out passes, v1 | Held-out, g2 |
|---|---|---|---|---|
| Airliners (widebody, narrowbody) | 38 / 41 | 39 / 41 | 144 / 235 | 169 / 235 |
| Regional | 10 / 14 | 11 / 14 | 26 / 58 | 41 / 58 |
| Business jets | 2 / 7 | 5 / 7 | 2 / 39 | 6 / 39 |
| Turboprop / small | 0 / 1 | 1 / 1 | 0 / 36 | 2 / 36 |
| Light | 2 / 24 | 4 / 24 | 2 / 264 | 2 / 264 |
| Large military (C-17, C-130J) | 0 / 7 | 7 / 7 | 0 / 3 | 0 / 3 |
| Fighters / trainers | 1 / 20 | 1 / 20 | none heard | none heard |
| Type not broadcast | 0 / 13 | 0 / 13 | 9 / 142 | 12 / 142 |
| **All** | **53 / 127** | **68 / 127** | **183 / 777** | **232 / 777** |
| Unexplained finds | 882 | 122 | 128 | 101 |

The v1 columns are real runs of the v1 detector. The g2 columns come from one loose search of each pass with the g2 acceptance checks applied afterwards, which is what the g2 detector does in one step (checked against the detector itself on 6 held-out passes, two of them cities: the same finds except one extra in 67).

All 126 passes, calibrated rules, by class (aircraft over clear ground or sea):

| Class | Found / heard | Over sea | Over vegetation | Over desert or city |
|---|---|---|---|---|
| Widebody | 43 / 49 | 20 / 20 | 12 / 14 | 9 / 12 |
| Narrowbody | 165 / 227 | 38 / 42 | 47 / 55 | 77 / 119 |
| Regional | 52 / 72 | 16 / 16 | 10 / 10 | 25 / 44 |
| Business jet | 11 / 46 | 4 / 5 | 4 / 11 | 3 / 28 |
| Turboprop / small | 3 / 37 | 1 / 4 | 1 / 6 | 1 / 26 |
| Light | 6 / 288 | 5 / 13 | 1 / 48 | 0 / 224 |
| Large military (C-17, C-130J) | 7 / 10 | | 7 / 7 | 0 / 3 |
| Fighter / trainer | 1 / 20 | 1 / 8 | 0 / 10 | 0 / 2 |

By height: above 25,000 ft 120 of 152, 10,000-25,000 ft 91 of 150, below 10,000 ft 89 of 590 (mostly light aircraft over desert and cities).

What would make it lie: a bright desert or city background hides white aircraft (narrowbodies over desert or city 77 of 119 against 38 of 42 over sea); light aircraft and fighters are below what it can see; grey paint reads about half as bright as white. **No find never means no aircraft**, and an unexplained find is not by itself an aircraft that switched its transponder off (it can be an aircraft in a receiver gap).

## 4. Reference database and look-alikes (`planeref-v1`)

The matched finds from the calibrated rules form the sealed seed (`data/locked/planeref-seed.json`, `tools/planeref_seed.mjs`); "Check this pass" adds more (`/api/osap-planeref`, owner only). For a find nobody's broadcast explains, `likely()` returns the classes of its 11 nearest rows by brightness (blue, green, red summed excess), apparent speed and number of pictures. Held out by region:

| Trained on | Tested on | Top class right | Right class in top two | Always "narrowbody" |
|---|---|---|---|---|
| Taiwan + Gulf of Mexico | the 8 new regions (212) | 69 % | 90 % | 57 % of all rows |
| the 8 new regions | Taiwan + Gulf of Mexico (69) | 57 % | 83 % | |

It tells widebodies from small aircraft well and confuses narrowbody with regional; with grey paint an aircraft looks a class smaller. It is a proposal of look-alikes and never an identification: a person decides.
