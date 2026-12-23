# Possible explosions on seismometers: scorecard

Rules `seis-v1` (`tools/seis_lib.mjs`), owner only, MASINT section. Re-run with `node tools/seis_score.mjs [start] [end]`.

**Question:** do three plain clues (working hours by local sun time, a weekday, very shallow) pick out blasts better than chance?

**Answer key:** the five US regional networks that type their own blasts in USGS ComCat (explosion, quarry blast, mining
explosion). The rule was written by hand before this check and nothing was fitted to these numbers, so every network is held out.

**Result (run 14 Dec 2026):**

Rules seis-v1, events M1+ from 2025-06-01 to 2026-12-14, flag at score 4.5 of 4.5. Chance = AUC 0.50; precision by chance = the blast share.

| Network | Events | Typed blasts | Blast share (chance) | AUC | Flagged | Precision | Recall |
|---|---|---|---|---|---|---|---|
| uw Pacific Northwest | 3258 | 1091 | 0.335 | 0.95 | 1114 | 0.86 | 0.88 |
| nc Northern California | 17452 | 208 | 0.012 | 0.92 | 2292 | 0.08 | 0.93 |
| ci Southern California | 13455 | 808 | 0.060 | 0.98 | 1090 | 0.68 | 0.91 |
| uu Utah | 4472 | 11 | 0.002 | 0.87 | 478 | 0.02 | 0.73 |
| nn Nevada | 4208 | 85 | 0.020 | 0.92 | 193 | 0.22 | 0.49 |

**Reading it:** better than chance on all five (AUC 0.87 to 0.98 against 0.50). Where blasts are common (Pacific Northwest,
Southern California) most flags are blasts; where they are rare (Northern California, Utah) most flags are still earthquakes,
even though the flag is 4 to 11 times more likely than chance to be a blast. So a flag is a pointer, never a finding.

**Limits, said plainly:**
- The answer key is only US networks. Nobody has checked the clues abroad.
- Most events outside the US and Europe carry a fixed 10 km depth, so the shallow clue cannot fire and they are rarely flagged.
  Coverage is strongest in the US and Europe.
- The clues find routine blasting (mines and quarries). A real explosion at night or on a Sunday scores low. This is not a
  strike, test or attack detector.
- EMSC types are not used: no blast code was seen in a month of EMSC events.

**Known-event check (Beirut port, 4 Aug 2020, 15:08 UTC):** USGS typed it "explosion" (us6000b9bx, M3.3, depth 0), so the
layer would have listed it. EMSC carried the same event as a known earthquake (depth 0) and the clues score it 2.5 of 4.5: it
happened at 17:30 local sun time, just past working hours. Network typing caught it; the clues alone would not have. That is
the expected shape of this layer: it is strong on routine daytime blasting and weak on one-off events.
