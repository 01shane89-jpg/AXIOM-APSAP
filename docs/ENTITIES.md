# Entities named in a report

owner, 21 Dec 2026: "when we are on the full page report I also want all the entities named in the report listed and the analyst can then see all the reports that name that entity", and "this is a full only feature".

## What it does

A full-page report has a panel, **Named in this report**: people in public office, armed forces and groups, organizations, places, ships, aircraft and weapons. Tapping a name shows every report naming it, newest first, a 30-day timeline, a map of the countries those reports are filed under, and on request the Archive back to 2013.

## Parts

| Part | File | What it is |
|---|---|---|
| The list | `data/entities/catalogue.json` | The one record of each entity: id, name, other names, kind, source, day read. From Wikidata (CC0) and the Deep South reference list. Built by hand with `tools/build_entities.mjs`; hand corrections in `tools/entities_extra.json` |
| The rules | `assets/osap-entity-lib.js` (entname-v1) | Exact names and listed other names only, longest first. One copy for the page, the job, the builder and the tests |
| The index | `tools/refresh_entities.mjs`, branch `live-entities` | Hourly. A projection of the 30-day news index; delete it and the next run rebuilds it |
| Decisions | `tools/entity_decisions.mjs`, `/api/osap-entities` | An analyst's confirm, not an entity, same as, take back. Per account, each with a decision record |
| The page | `assets/osap-entities.js` | Reads the above; holds nothing of its own |

## Rules it keeps

- **Full plan, on the server.** The gate (`netlify/edge-functions/osap-data.js`) refuses the list and the index below Full, and the function checks the plan on every call. The index branch is public, so its files are sealed there and opened only by the gate. The list itself is public-domain facts and is readable in this repository.
- **Nothing locked goes in.** The job reads the public news index and nothing else, and holds no key. An entity known only from a locked feature (`LOCKED_FEATURES.md`) cannot appear, for anyone. Joining entities to those features would be a new, owner-only feature.
- **Named is not a finding.** The page says so. No score, no risk grade, no link drawn between two entities.
- **People.** The list holds people by public office only. A name OSAP cannot place may be a private person: it is counted, never listed. A suggested name has no index of its own.
- **OSAP proposes, the analyst decides.** Suggested names are marked until confirmed. OSAP never merges two names, however alike. A merge needs a reason and can be taken back.
- **The report being read stays on the device.** Names are matched on the page; no server is told which report is open. Tapping a name fetches that name's file (one of 64), and searching the Archive sends the name.

## How often a match is right

Measured 21 Dec 2026 on 1,240,791 headlines, read by the assistant that built it, not by an independent reader:

- Matches drawn at random (what a reader meets): about 196 of 200 right.
- Entities drawn at random (rare names weigh as much as common ones): about 186 of 200 right, before the wrong names found in that reading were removed.

- Family names alone (Rubio, Modi, Macron), added 22 Dec 2026 as a hand-kept list because the 90% rule missed them: they link 23,000 more headlines, and 99 of 100 drawn at random were right.

A person is on the list only while they hold the office. Somebody who has left it (Netanyahu, Viktor Orbán) is not named by the panel, however often the news names them.

What would make it lie: a short name that is also a family name, a club or another country's body ("Barrett", "Sturm", "Congress" in India); a foreign-language word that is also a name; a machine-translated headline that changes the name. Counts cover headlines, not article text, so they are a floor.

## When something is wrong

Add the name to `drop`, `skip` or `local` (a family name: the word beside it that means somebody else, under `surname`) in `tools/entities_extra.json`, run `node --max-old-space-size=8000 tools/build_entities.mjs`, and run `node tests/entity_reports.test.mjs`. Rebuild the list when governments change. The job fails, and leaves the last good index up, if it reads too little, names too few entities or misses its planted headline.
