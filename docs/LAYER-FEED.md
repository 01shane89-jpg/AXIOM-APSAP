# Layer feed

Design note, 2026-10-01. Gap 6 of the data density review (hand-researched layers never refresh).

## Problem

The map layers (flood, border, insurgency, crime, scam, aml, weather, infra, transport, safety, health) come from
`data/layers/<cc>/<layer>.js`. These are researched records, written once per research pass. No job updates them. Outside
Thailand's Deep South, every layer stops at the research date (about 26 Sep 2026). The 170 countries outside the original
28 have a median of 6 records, and 1 in the last 30 days. Most of those countries show only 3 or 4 layers at all.

Meanwhile the news pool (`data/live/news-index/`, refreshed every 15 minutes) already tags each headline with the tabs it
belongs to (`tools/view_reports.json`), and the news job already matches a place for about half of the headlines
(`data/history/<cc>.js`, field `geo`).

## Decision

Show those tagged headlines inside the layers as **automatic reports**. Keep them strictly apart from researched records.

- `tools/refresh_layerfeed.mjs` runs after `tools/news_index.mjs` in the refresh workflow. It reads the last 30 days of the
  index and writes `data/live/layerfeed/<cc>.js` (`window.OSAP_LAYERFEED`). Each layer keeps its 40 newest headlines, and up to
  20 older ones that name a place, so a busy news week does not empty the map.
  Each headline goes to one layer only: the first of its tabs in the order insurgency, border, crime, scam, aml, safety,
  health, transport, infra, flood, weather.
- The file is a projection. It is rebuilt from the index and history on every run, holds nothing of its own, and a country
  with nothing tagged loses its file.
- A pin is the place the news job already matched. Where there is none, it is a town or region the headline itself names inside the
  country, by the same rules (`placeIn` in `tools/gazetteer.mjs`), and nothing is inferred beyond that. Until 29 Dec 2026 only the
  first was used. The file it is read from keeps an area's newest 800 stories, about a day for a country in the news, so older
  reports lost their pins: Cuba had 10 on 549 reports.
- Thailand's insurgency layer is skipped because the Deep South job already feeds it.

On the page (`index.html`, `addLayerFeed()`):

- Records have type `report`, or `claim` for state media, and category "Automatic report (not reviewed)". Each one carries
  a note saying it was sorted by machine from the headline's words and placed only where the text names a place.
- They never count. Violent-incident counts, killed and injured totals, and the "Records" figure on a researched layer all
  leave them out. A layer that has only automatic reports says so in its status, and its one figure is labelled
  "Automatic reports (not reviewed)".
- A link already used by a researched record, or by the Deep South feed, is skipped.
- A layer with automatic reports but no researched file gets an empty layer definition, so it opens like any other layer.
  A layer an area hides on purpose (`AREA_NAMES` set to `null`) stays hidden.

## Issue data sets (23 Dec 2026)

Owner, 23 Dec 2026: countries with a specific issue "get their own data set that will continue to auto update". The general
sort above is too loose for that (Thailand's scam layer held exam fraud and a transport website outage beside scam compounds).

An issue data set is one entry in `tools/issue_sets.json`: the country and layer it belongs to, the countries whose headlines it
reads (a compound across the border is still Thailand's subject), its own word rule, and headlines the rule must and must not
match. `tools/refresh_layerfeed.mjs` runs it on every news refresh, into the same `data/live/layerfeed/<cc>.js` file (`q: 1`).

- It replaces the general sort for that layer, and keeps 90 days (a set can say otherwise with `days`: Okinawa keeps 30). The index holds about 30, so earlier matches are carried from the
  last file and tested against the rule again on every run. `tools/issue_backfill.mjs` reads the days before that from the news
  archive once, into `tools/issue_seed/<id>.json`.
- On the page the reports are "Reported, not yet checked": their own list, their own checkbox and their own count, never part of the
  researched figures, bars or places. They never clear the researched record's STALE mark; only a researched record does.
- The panel says when the last check ran, how many headlines it read and what it holds. A rule that fails its own planted headlines,
  a check with nothing to read and a check that has not run for 3 hours each say so there. The first two also turn data health amber
  (`tools/health.json`, one row per set).
- A set can read its neighbors' press without filing their domestic news: with `place`, a neighbor's headline must name somewhere in
  this country, and with `elsewhere`, this country's own press is left out when it is about another country. Cambodia, Myanmar and
  Laos use both; Thailand's set covers all four countries on purpose.
- To add one: an entry in `tools/issue_sets.json`, a row in `tools/health.json`, then
  `node tools/issue_backfill.mjs <id> <folder of archive days>`. `tests/issue_sets.test.mjs` checks the entry.
- Limits: a search engine can list an old story under a new date, several reports can be about one event, and the rule reads
  headlines only.

For every researched layer, not only these: a period with no researched record shows a dash and "Nothing collected in this period"
instead of zeros, and automatic reports no longer make the layer look fresh. Until this change Thailand's live gauge refresh also
removed every automatic report and other live record from the page; it now replaces only its own gauge and rain records.

## Why not AI, and why not write into `data/layers/`

- GitHub Models cannot be used from the runners, so there is no model to extract fields. Word rules are explainable and
  run in milliseconds.
- `data/layers/` is the researched record set. Writing machine-sorted headlines into it would erase the line between a
  discovery and a record someone read and checked. The feed stays in `data/live/` like every other live source.

## Limits

- Sorting by words makes mistakes. For example, "Nigeria, US deepen military ties to combat terrorism" lands in
  insurgency. This is why every record says it is automatic and none of them count.
- Headlines are the same ones the Local news tab already shows, so the same rules apply: no private names are added, and
  any name in a headline comes from the outlet.
- Most reports have no pin (about three in four on 29 Dec 2026), because their headline names no town or region. They appear in the layer list and the timeline, but not on the map.
- File size: about 2 MB across all countries, and only the open country's file loads (10 to 30 KB).

## Later

- A reviewed path: an analyst promotes an automatic report to a researched record (an explicit action, recorded with
  who did it and when). This belongs to AXIOM's evidence admission, not to OSAP.
- Feed UCDP, GDACS and official warnings into the same layers the same way. UCDP already reaches the insurgency, border
  or safety layer for every country (PR #217).
