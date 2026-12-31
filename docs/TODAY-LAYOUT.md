# Today page layout

Today opens news first, the way news front pages are laid out (owner decision 2026-12-19, option A of the Today layout study).

1. Header: brand, country, location, Archive, map button, account chip, Settings.
2. Search the news.
3. Front page (`#td-body`): Top stories in the wide column, with Warnings, Weather, key dates and quick facts in the rail beside them (one column on a phone, stories first).
   - The first story leads: a 16:9 picture across the card and a larger title.
   - Every story has a picture. The outlet's own picture loads through OSAP's picture relay. Under it there is always a locator map cut from `assets/world-watermark.svg`, with a dot on the story's place. The map shows when the outlet gives no picture or its picture fails.
   - Last in the rail, after the warnings, one small card links to our Claim Trail newsletter on Substack (owner 2026-12-31). The same link is in Settings.
   - Source headlines are never rewritten. Titles stand out by size and weight only, and every label (Unverified report, State media, Official statement) stays.
4. Daily summary, then Asia security shortcuts where they apply.
5. OSAP finds band: Nobody's reporting this, Reporting level, What the news is missing, Story coverage.
6. Tools band: Check a photo, Ask about this country, Your sky, Home vs abroad.
7. Footer (`#td-foot`).

A band heading shows only while one of its cards does.

Planned next steps: a coverage bar on every story, then a jump bar under the header.

## Story pictures and the picture relay

Each story's picture loads through `/api/pic?u=<outlet picture>` (netlify/edge-functions/osap-pic.js). The relay's answer
carries `Netlify-Vary: query=u` so the CDN keeps each picture under its own address. Without it the CDN kept one copy for
every `u`, and every story on Today showed the same picture (19 Dec 2026, PR #1295; tests/picrelay.test.mjs checks the header). The page asks for `/api/pic?v=2&u=...`
(PR #1297): the new address makes browsers drop the wrong copies they had saved for a day.
