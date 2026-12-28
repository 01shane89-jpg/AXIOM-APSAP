# Find the place in a photo (photoplace-v1)

Drop a photo in, move the map to the rough area, press "Find this place". OSAP looks for the spot in satellite imagery whose lines fit
the photo. Owner only (docs/LOCKED_FEATURES.md, id `photoplace`). Code: `assets/osap-photoplace.js` (the panel),
`assets/osap-photoplace-lib.js` (the matcher), `assets/osap-photoplace-worker.js` (runs it off the page's own thread).

Every answer is a proposal. Nothing is saved, no point is made and no report changes until the analyst does it. A match shows where the
photo was taken, not what happened there.

## What it does

1. Reads the file. If it carries a GPS position, the panel says so and offers to move the map there. A file's GPS can be edited or old.
2. The analyst says whether the photo was taken from above or from the ground. Ground photos go to Skyline match, which uses hills; this
   matcher cannot place a street photo.
3. The analyst drags over labels, arrows and logos to leave them out, and gives a rough width of ground in the photo ("Not sure" tries
   600, 300 and 150 m).
4. OSAP gets satellite tiles for a box of 1, 2 or 4 km round the middle of the map.
5. It turns both pictures into the direction of their edges (roofs, roads, quays), so a dark roof in one and a bright roof in the other
   still agree. It tries 72 turns and 6 sizes at every spot in the box and keeps the best places.
6. It looks at those places again at twice the detail.
7. The check: the photo is cut into 24 pieces and each piece looks for itself around the place. A piece agrees when its own best fit lands
   where the whole photo says it should. The panel works out how likely that many would agree by luck.
8. The answer is strong, possible or none, with the two pictures side by side and the agreeing pieces numbered, so the analyst can check
   them by eye.

The same steps can be done by hand: turn and size the photo until roads and roofs line up, then check features one by one.

## Grades

| Grade | Rule |
|---|---|
| Strong | odds of luck under 1 in about 30,000 (4.5 on the log scale) and a clear lead of 1.5 over the next place |
| Possible | odds under 1 in 1,000 (3), or strong odds without the clear lead |
| None | anything else |

The odds are for one spot; many spots are tried, which is why the bar is high and the lead is needed too. They were fixed before the runs below and not changed after them.

## What was measured, 28 December 2026

Ten US cities (Boise, Denver, Fresno, Gary, Houston, Mobile, Norfolk, Reno, Savannah, Tulsa). The "photo" was a crop of a 2014 satellite
picture at a random turn; the search used today's picture, a 2 km box and a width guess wrong by up to 20%. Each photo was also searched
for in a city where it was not.

| Ground in the photo | Found, graded strong | "No match" | Wrong place given | Photo from another city, "no match" |
|---|---|---|---|---|
| 600 m | 8 of 10, 1 to 4 m off | 2 | 0 | 10 of 10 |
| 300 m | 5 of 10, 1 to 3 m off | 5 | 0 | 10 of 10 |

At 150 m only two were tried and both came back "no match".

This is satellite against satellite, straight down, in American cities. It says nothing about drone photos taken at a slant, and zero
wrong in 40 searches does not mean zero wrong for ever.

Two real photos that were placed by eye the same day, overhead pictures covering about 41 m and 27 m of ground, were also tried in a 500 m
box known to hold the right spot. Both came back "no match", and the right spot was not among the best five. Photos that close hold a few
roofs and vehicles, and the satellite picture is too coarse. They still need an analyst.

## When it says no, or stays off

- Close-ups, slanted views, forest, water, sand, rows of identical houses, and places rebuilt since the satellite picture.
- The right place is outside the box. "No match" means not found in this box, not that the photo is fake.
- Any box touching an active war zone (the list in the radar site tool). It also stays off if that list has not loaded.

## Privacy

The photo is read on the device and never sent. The map host sees which area's tiles were asked for. A photo of a private person's home
can be placed with this too, which is one reason it is locked.

## Tests

- `tests/photoplace.test.mjs`: a made-up town is found within a few meters; another town and a blank picture give no match.
- `tests/photoplace_smoke.mjs`: the panel in a browser, including no photo upload, the war zone stop and an account that is refused it.
- `tests/locked.test.mjs`: the three files are not served to anyone else.
