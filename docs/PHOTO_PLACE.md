# Find the place in a photo (photoplace-v1, at a slant: photoplace-slant-v1, by eye: photoplace-eye-v1)

Drop a photo in, move the map to the rough area, press "Find this place". OSAP looks for the spot in satellite imagery whose lines fit
the photo. Owner only (docs/LOCKED_FEATURES.md, id `photoplace`). Code: `assets/osap-photoplace.js` (the panel),
`assets/osap-photoplace-lib.js` (the matcher), `assets/osap-photoplace-worker.js` (runs it off the page's own thread).

Every answer is a proposal. Nothing is saved, no point is made and no report changes until the analyst does it. A match shows where the
photo was taken, not what happened there.

## What it does

1. Reads the file. If it carries a GPS position, the panel says so and offers to move the map there. A file's GPS can be edited or old.
2. The analyst says how the photo was taken: straight down, from the air at a slant (see below), or from the ground. Ground photos go to
   Skyline match, which uses hills, or to marking building corners; this matcher cannot place a street photo.
3. The analyst drags over labels, arrows and logos to leave them out, and gives a rough width of ground in the photo ("Not sure" tries
   900, 600, 400, 270, 180 and 120 m, so no width in between is skipped). More tries give luck more chances, so with "Not sure"
   the bars below stand 0.3 higher.
4. OSAP gets satellite tiles for a box of 1, 2 or 4 km round the middle of the map, or for an area the analyst draws by hand (see below).
5. It turns both pictures into the direction of their edges (roofs, roads, quays), so a dark roof in one and a bright roof in the other
   still agree. It tries 72 turns and 6 sizes at every spot in the box and keeps the best places.
6. It looks at those places again at twice the detail.
7. The check: the photo is cut into 24 pieces and each piece looks for itself around the place. A piece agrees when its own best fit lands
   where the whole photo says it should. The panel works out how likely that many would agree by luck.
8. The answer is strong, possible or none, with the two pictures side by side and the agreeing pieces numbered, so the analyst can check
   them by eye.

The same steps can be done by hand: turn and size the photo until roads and roofs line up, then check features one by one.

## From the air, at a slant (photoplace-slant-v1, owner, 31 December 2026)

Most drone and aircraft photos look forward, not straight down. Near ground is large in them and far ground small, so they cannot be laid
over a satellite picture as they are. On flat ground the fix is plain geometry, and an analyst can do every step:

1. Set the camera. If the horizon shows, drag along it: the camera looks down by the angle between the horizon and the middle of the photo,
   and the line's slope is the lean. If it does not show, move Tilt until the picture beside it, the ground laid flat, looks like a map:
   square corners square, straight roads the same width all along. Lens view comes from the file when it is there; 70 degrees fits most
   drones and phones.
2. Give the camera height if known. "Not sure" tries 100, 150, 65, 225 and 340 m, with the bars 0.7 higher.
3. OSAP lays the ground flat, out to 4 camera heights (farther for a zoomed-in photo of far ground), and searches with that.
4. A tilt read off a photo is a few degrees out, so for the best places OSAP also adjusts the tilt (up to 5 degrees), lean (3), lens (15%) and
   height until the fit is best, then runs the same check of 24 pieces.
5. The answer shows the photo beside the satellite picture drawn from the same camera, the ground the photo covers, and about where the
   camera was. The camera spot is worked out from the tilt, so it is rougher than the ground.

More freedom gives luck more chances, so the grade is stricter. To the odds of the pieces it adds 10 times the log of how far the whole photo's
fit stands above the next best place: 4.2 or more is possible, 6 or more with the clear lead of 1.5 is strong.

Match by eye works on the flat ground too, once the camera is set.

### How well it does (31 December 2026)

Found means graded possible or strong within 60 m of the known spot for the real photos (24 m for the simulated ones). Half of each set was
used while the method was built; the other half was set aside and scored once, with nothing changed afterward.

| Photos | Practice half | Set aside | Wrong places |
|---|---|---|---|
| Real slanted drone photos | 13 of 32 found | 10 of 32 found | 0 |
| The same photos, searched in another city | "no match" 32 of 32 | "no match" 32 of 32 | 0 |
| Simulated slant, 25 degrees from straight down | not run on the final version | 20 of 34 found | 0 |
| Simulated slant, 45 degrees from straight down | 26 of 34 found | 26 of 34 found | 0 |

The straight-down search alone, on the same 32 real photos set aside, found 2.

What these numbers do not show:

- All the real photos come from a handful of places in China (the AnyVisLoc research set, used only for testing, not kept here), with the
  camera's tilt, height and lens known. The search started from those real values nudged by up to 3 degrees of tilt and 8 percent of lens. A tilt set by hand
  could be further off, and that was not measured.
- 6 of the 32 set-aside photos had a test map too narrow to hold the ground they show, so nothing could be searched. They count as not found.
- The satellite pictures searched were the ones that come with each set, not the live imagery the tool fetches, so live results can differ.
- The known spot is rough on hills, which is why 60 m is allowed.
- The simulated photos are flat drone maps from around the world (OpenAerialMap) drawn at a slant, so they have no tall buildings leaning.
- In 8 more of the set-aside real photos the right spot came first but was graded "no match", because the fit could have been luck. The
  panel's list of places to compare by eye is there for that.
- "Not sure" has higher bars because it tries more sizes. Those bars were reasoned, not measured on this set.
- Low light, snow, water, forest and bare fields give the search little to hold on to.

## An area drawn by hand (owner, 30 December 2026)

"Draw by hand", "Draw point by point" and "Draw a square" start the map's own Area tool, so the line can be changed with its handles, and an
area that is already drawn can be used. OSAP cuts it into squares of about 1.4 km (150 m of ground in the photo), 2.7 km (300 m) or 4 km
(600 m and more), overlapping by one and a half photo widths so a photo on a seam lies whole inside one of them, and searches them from the
middle outward. All pieces of one photo width are searched before an answer, because a second place that fits just as well matters.

- One search covers at most 150 pieces. That is roughly 200 km² for a photo 150 m across, 750 km² at 300 m and 1,400 km² at 600 m. Beyond
  that the panel says the area is too big and asks for no pictures. A piece took 37 seconds on a slow four-core test machine (faster with more
  cores, up to eight are used), so the largest areas can take over an hour. The panel shows the time left, and the first press of Stop
  ends after the piece in hand with the best so far, never graded above possible because the rest was not looked at.
- More ground gives luck more chances. The grades were tested on boxes of up to 4 km a side, so past 16 km² both bars rise by the log of how
  many times bigger the area is: 160 km² needs 4 for possible and 5.5 for strong. The record says which bar was used.
- A place counts only if the middle of the photo is inside the line or within half a photo of it.
- A drawn area does not make a ground photo easier. The limits below stay as they are.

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
roofs and vehicles, and the satellite picture is too coarse. They need an analyst: see Match by eye below.

## Match by eye (photoplace-eye-v1)

For close-ups the search cannot place. It follows how two published overhead photos of Havana were placed on 28 December 2026: the caption
named the shipyard, the map gave the yard, and roofs, curbs and walls were compared side by side. The analyst does the looking; OSAP does
the measuring.

1. Narrow it down. Type the name on the photo or in the news (place search), or list the named military, industrial, port, rail and
   power sites within 3 km of the middle of the map (OpenStreetMap). Sites sharing a word with the clue come first.
2. Turn, size and move the satellite picture until it looks like the photo. Dragging along something of known length (a car, a truck, a
   container, a road, a rail track) sets the size. The photo can be laid over the satellite picture.
3. Mark the same feature on both pictures, one after another, and say what each is.
4. OSAP finds the one turn, size and shift that carries the photo marks onto the satellite marks. Each mark is tested against where the
   other marks put it, so a mark cannot vouch for itself.

| Answer | Rule |
|---|---|
| Good lead | 6 or more marks, the worst within 8% of the photo's ground width (at least 1.5 m), spread over at least 12% of the photo |
| Possible | 4 or 5 marks, same limits |
| No place given | fewer than 4 marks, a worse miss, or marks bunched together |

It is never called a confirmation. The analyst chose the marks, so a good fit shows they agree with each other, not that nowhere else looks the
same: rows of identical roofs can fit too, and the panel says to check the neighbors.

Checked 29 December 2026 in the real panel with live satellite tiles, the marks clicked by the developer:

| Photo | Marks | Worst miss | Ground across | Against the spot placed by eye the day before |
|---|---|---|---|---|
| Truck | 6 | 0.9 m | 43 m | 1.4 m |
| Boat | 7 | 1.4 m | 25 m | 6 m |
| Truck photo marked on the boat's spot | 6 | 13.7 m | none given | refused: the marks do not fit |

Those are not blind tests: the site was already known, and the earlier spots were placed by eye too. They show that the steps
work and give the same place, not how often a new photo will be found. In 20,000 sets of six random marks none was accepted.

When the search says "no match" it now also offers up to three spots to compare by eye, called "not matches"; they are not drawn on the map
or saved as proposals.

## A photo taken from the ground (photoplace-stand-v1, owner, 1 January 2027)

Satellite pictures show roofs, not walls, so OSAP does not search for a street photo. If the town or street is known, the analyst presses
"Mark building corners", clicks an upright edge on the photo (a building corner, a pole, a tower) and then the foot of it on the satellite
picture. OSAP works out where the camera stood and which way it looked.

- With the camera held about level, an upright edge's place across the photo gives its direction from the camera, whatever its height. The
  spot, the direction and the lens are set so all directions fit. The lens starts from the file's own value when it is there.
- Each edge is tested against the spot the OTHER edges give, so an edge cannot vouch for itself. The limit is 3 m to the side, or 6 percent
  of the average distance if that is more.
- Five edges are at most "possible", seven or more can be a "good lead". No answer when the marks do not fit, span under a fifth of the photo,
  fit two different spots, or do not pin the spot down.
- "Within about" is one and a half times the farthest the spot moves when one edge is left out, and at least 3 m. It assumes the marks are right.
- A fit is not proof of the street. Along a straight street the corners line up, and another street's corners often fit too. So OSAP moves the
  marks along the look direction by up to 30 percent of their distance, 24 times, as if the houses had other widths. When more than 10 percent
  of those fit, the answer is "possible" at most and says so.
- When an edge leans in the photo, mark it where it crosses eye level.
- Limits: a camera tilted well up or down, a cropped photo and a very wide lens bend the directions. Satellite roofs lean away from the
  camera above, so mark the foot of an edge, not the roof. Streets with the same layout fit the same.

### Tested on real street photos

Panoramax street photos from Amiens, Nantes and Nancy with positions good to about 2 m, 95 degree lens. Claude marked corners by eye on open
aerial pictures from IGN France, without seeing the position. The area shown was 220 m across, so this tests the measuring and not the finding of a town.

| Set | Photos looked at | Enough corners to mark | Placed | Error | Refused |
|---|---|---|---|---|---|
| Practice | 3 | 2 | 2 | 1.0 and 5.5 m | 1 (five marks, right spot) |
| Set aside, scored once | 16 | 5 | 3 | 1.0, 1.1 and 2.7 m | 2 (one or two bad marks each) |

- The other 11 had too few corners: trees, a bare road, or rows of equal houses. Most street photos will not work.
- The "other streets fit too" test was added after this score, because of what the next test showed. It changes none of the spots. Of the three
  placed set-aside photos one stays a "good lead" and two, on straight streets, are now "possible". In practice one of each.
- Made-up streets, eight marks. Wrong street, corners paired side by side and in order (the hardest case): before, 88 of 150 passed as a good
  lead; now 6 of 110 do, 69 are "possible" and 35 are refused. Right street: 7 good leads, 98 "possible", 5 refused.
- Made-up places with corners well spread: right place, 97 of 110 a good lead; wrong place, 7 of 110 a good lead and 103 refused.
  So a good lead still needs a look at the house fronts.
- Marks of one real photo put on another photo's place: 168 tries, 2 "possible", no good lead.
- Few photos, all French towns, one camera type. A phone photo may do worse.

## Suggestions from Claude or Sam (photoplace-suggest-v1, owner, 1 January 2027)

The analyst pastes in text written by Claude or Sam about the photo: up to five places, each with a reason, how near it should be, and
up to 20 marks (where on the photo, and latitude and longitude). It is data, never an answer.

- There is no automatic link. OSAP sends nothing to Claude or Sam, and neither gets a way into this tool.
- The text must carry the SHA-256 hash of the same file. A wrong hash, a number out of range or another form is refused. Names and reasons
  are shown as text. What the text says about its own confidence is shown, and changes no grade.
- A place opens the satellite picture there. OSAP measures the marks with the same tests as the analyst's own (ground photos as above,
  straight-down photos as in Match by eye). Marks on a slanted photo are not used yet. A place wider than 2 km is only looked at. No search starts by itself.
- The analyst accepts or rejects. Only a place whose marks fit can be accepted, and changing a mark takes the decision back. The record says who
  made each mark, who suggested the place, what was decided, and "proposal, not verified".

```
{"format":"photoplace-suggest-v1","by":"Claude, through Sam","made":"2027-01-01T03:00:00Z","photo_sha256":"<64 hex digits>",
 "view":"above | slant | ground","clues":["..."],
 "places":[{"name":"...","why":"...","lat":0.1,"lon":0.1,"within_m":200,"sure":"low | medium | high",
            "marks":[{"what":"corner","x":0.2,"y":0.5,"lat":0.1,"lon":0.1}]}]}
```

x and y run from 0 to 1 from the top left of the photo shown upright.

## When it says no, or stays off

- Close-ups, slanted views over hills or among tall buildings, fog, forest, water, sand, rows of identical houses, and places rebuilt since the satellite picture.
- The right place is outside the box. "No match" means not found in this box, not that the photo is fake.

It works inside active war zones too. The first version refused them; the owner took that limit out on 29 December 2026 for this tool, which
only the owner's account can open. The other placing tools keep theirs. If this tool is ever opened to anyone else, put the limit back first.

## Privacy

OSAP reads the photo on the device and never sends it. A copy the analyst gives to Claude or Sam outside this tool goes where that program sends it: with Claude, to Anthropic. A name typed in Match by eye goes to the place search (Photon, or Open-Meteo when it does not
answer), and OpenStreetMap's servers see which area is asked about. The map host sees which area's tiles were asked for. A photo of a private person's home
can be placed with this too, which is one reason it is locked.

## Tests

- `tests/photoplace.test.mjs`: a made-up town is found within a few meters; another town and a blank picture give no match.
- `tests/photoplace_smoke.mjs`: the panel in a browser, including no photo upload, a search inside a war zone and an account that is refused it.
- `tests/photoplace_slant_smoke.mjs`: a slanted photo in the browser: the horizon, the flat ground, the answer, another town, a phone.
- `tests/photoplace_ground_smoke.mjs`: building corners on a ground photo and pasted suggestions: refused, measured, accepted, rejected, a phone.
- `tests/locked.test.mjs`: the three files are not served to anyone else.
