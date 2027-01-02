# Report builder: design note and milestones

owner, 2026-11-18: analysts have good information but no time to build the product. OSAP should turn clips into a finished,
correctly formatted product, with map rules (north arrow, scale, legend), source referencing per item, a built-in map snip
tool, and later projects (for example the Iran war) that build the workstation and timeline and suggest leads.

## Decision

Build the report builder on what OSAP already has, as one more consumer of the same records, not a second data model.

| Piece | What it is | Built on |
| --- | --- | --- |
| Map snip | A clip of the map: the drawn area, the base map and every item inside it, each with title, link, publisher, publish time, capture time, claim status and SHA-256. Stored as data; the picture is drawn from it. | `assets/osap-areareport.js` collect, map and key code (now exposed as `_snipMap`, `_mark`) |
| Sandbox | The open workspace's snips and sources (`localStorage "osap-rb"`), carried with workspaces, teams and cases | `assets/osap-ws.js`, `assets/osap-sync.js` key lists |
| Sources | Snip items (cited `[F1.I3]`; the builder lists each number with its title under the figure) and standalone sources (`[S1]`), including saved items from My work with their fingerprints and grades | `assets/osap-work.js` |
| Product | SITREP template: handling line, number, as-of DTG, BLUF, situation, key judgments, figures, gaps, outlook, sources, annexes | `assets/osap-rb-core.js` |
| QC check | Fixed rules, no AI. Blocks stop export unless the analyst states an override reason; warnings must be acknowledged; unapproved AI text can never be overridden | `assets/osap-rb-core.js` `qc`, `release` |
| Export | One PDF path | `assets/osap-pdf.js` |

### Epistemic rules kept

- A snip is a reference, not evidence. Nothing in the builder changes a record, claim status or grade.
- Source claims, observations and analyst judgments are labelled separately in the product. Government statements print as
  claims.
- Key judgments carry an ICD 203 likelihood word and a separate confidence level, and must cite.
- Every text block records its origin (`analyst` or `ai`). AI text must be approved by the analyst before release, with no
  override. (AI drafting itself is milestone 3; the rule ships first.)
- Each export is a release record: version, time, author, QC counts, override reason, findings and a SHA-256 over the
  canonical product content and the snips it shows. It is printed in the QC annex. The store is the analyst's browser, so it
  is attributable, not tamper-proof; server-side release records belong with AXIOM cases.
- Re-render makes a new snip version that names the one it replaces; the old one is kept.

## QC rules (milestone 1)

Header: title, product number, as-of DTG (not in the future), handling line; area and author warn.
Analysis: BLUF present (4 sentences, 700 characters, cited: warn); at least one key judgment; each with likelihood,
confidence and citations (block), no hedging words or contradicting likelihood words (warn); gaps and outlook (warn).
Sourcing: every citation resolves (block); sources have title (block), link, type, publish time and SHA-256 (warn), and are
cited (warn); casualty and count figures in the situation are cited (warn).
Maps: caption, area, base map credit, capture time (block); the key lists exactly the symbols drawn (block); more than 120
marks, items cut at 300, empty map, snip older than 24 h before the as-of time, figure never cited (warn).

## Data set SITREP ("Make sitrep")

owner, 2026-12-23: "I want to have an option for data sets like this to create a sitrep based on the information in the
details pane and on the map". The button sits beside Summarize on a data set tab (`assets/osap-viewrep.js`); the draft is a
second template, `dataset` (`OSAP-DS-…`), with its own editor and one-page layout (`assets/osap-dssit.js`). Rules in
`assets/osap-rb-core.js`, tested in `tests/rb_core.test.mjs`:

- **Information only.** No key judgments, likelihood or outlook; words that read as a judgment warn (I1).
- **Two kinds of item, never counted together.** R = records already in the data set; H = headlines, both the news pool's and
  the ones sorted into the layer automatically (`lf`), which nobody has reviewed.
- **The whole period is read first**, and the page prints days read of days wanted. Records dated before the period are
  offered, not ticked. The age of the newest record is printed.
- **Machine translation** prints with its original and a mark until the analyst corrects it or says it was checked.
- **Nothing owner-only**, whoever is signed in: `ownerOnly()` drops radar emitter records and the presence tabs, map markers
  from live lists are not copied, and the button is not shown on those tabs. A new owner-only record type must be added there.
- Item numbers never change, so a citation cannot come to point at another item; citing an unticked one blocks export (S1).
- One page: a new draft starts with as many stories as fit; more only warns (L3).

## War SITREP ("Make sitrep" on a war tab)

owner, 2027-01-02: "Yes please let's close the gap", on making the war SITREPs entirely inside OSAP. The button sits under Reports
on a conflict tab (`assets/osap-wksit.js`); the draft is a third template, `weekly` (`OSAP-WS-…`, Full plan). Rules in
`assets/osap-rb-core.js`, tested in `tests/rb_core.test.mjs` and `tests/war_sitrep_smoke.mjs`:

- **The person decides.** The picker offers the tab's reports for the period and, on a search, the news filed under the
  conflict's countries. It groups them by story and ranks by how many outlets carry them, which is press attention, not
  importance. No AI; nothing is added, worded or ticked by OSAP.
- **Newest articles worldwide** (`tools/newest_lib.mjs`, "Look in" and the source reader's second button): headlines GDELT read in
  the last 3 hours, from its own 15-minute files, free and without a key. Asked for only by a press; the words are matched on
  OSAP's server and never sent to GDELT. A time is the page's own or says it is when GDELT read it. Never "first".
- **Every source is opened.** Each one carries a tick, "I opened it and it says this". An item with no ticked source blocks the
  export (S7). "Read passages here" opens it in Source documents.
- **Information only.** Likelihood words (J1), relative days (J2) and headline words (J3) are flagged.
- **The map.** Positions are typed as lat/long or MGRS, or found by place name; a place known only to the province gets no
  position. Letters follow the page. Callout boxes move by mouse or arrow keys. No front line is drawn. The Crimea land border
  in the Natural Earth outlines is left out, so the peninsula is not drawn as part of Russia.
- **Timeline at the bottom**, and the next SITREP on that conflict starts where the last one stopped and can bring it in.
- **Nothing owner-only**, whoever is signed in: `ownerOnly()`, as for the data set SITREP. Posts held only as a link are
  counted, not offered. The page states how far back the tab reaches and how many news days were read.

## Data statistics

owner, 2026-11-18: "having data statistics is always good too". Section 5 of the SITREP counts what the product cites, each
item once: items, distinct sources, publish-date span, mapped and linked shares, source-type mix, top sources and items per
day for the last 14 days. QC warns when more than half the items come from one source (D1) or are official or state-media
claims (D2). Counts describe the reporting, not events, and figures inside reports are never added up.

## Milestones

1. **This PR.** Map snip (drawn area or current view) with north arrow, scale bar, key, lat/long grid, as-of stamp and base
   credit; sandbox; SITREP template; QC check; versioned PDF export. Default standard: ICD 203/206-style until owner names
   a unit SOP.
2. **Part 1 (this PR): "Send to report" on every report window story (added once, as a numbered source with its link,
   publisher, times, claim status, grade and SHA-256) and an MGRS grid option per figure (UTM lines in the centre zone,
   grid zone and 100 km square in the stamp).** Still to come in milestone 2: clip buttons on stories, events, timelines, satellite before/after and briefs ("Send to report"); MGRS grid option on
   snips; source type from OSAP's outlet ownership data (state media flagged automatically); spot report, INTSUM and
   country brief templates; PowerPoint and Word export from the same product model.
3. AI drafting through the existing AI gateway: BLUF, key judgments and gaps drafted from the product's own clips only,
   each sentence cited, marked AI, blocked from release until approved.
4. Projects: a standing project (for example the Iran war) that keeps a timeline and workstation filled from new reporting
   and proposes leads and questions as typed proposals the analyst accepts or rejects, as the link chart's auto-proposals do.
5. Hand-off to AXIOM: a released product and its snips export into an AXIOM case as a product with its references, where
   release records are kept server-side.
