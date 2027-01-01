# QA notes and the QA feature checklist

Staff testers leave notes on any OSAP feature from inside the app. The private QA page on the company site (`/team/qa`)
reads them. Customers never see the QA button, and nothing here is in a public file.

## Who can write a note

- The owner, the `support` role, or the Netlify Identity role `qa` (the email must be confirmed). The `qa` role is narrow:
  no plan, no account tools, not the owner, and no locked features.
- A beta tester: a confirmed account that used a **BETA-** code which is still on (role `tester` on the note). Same reach as
  `qa`. See below.
- The server checks every note (`netlify/functions/osap-qa.mjs`, rules in `tools/qa_notes.mjs`). The button only shows
  for those accounts.
- Notes are append-only in Netlify Blobs `osap-qa`: `n/` notes, `s/<note id>` the automatic screenshot, and
  op dedupe and a daily cap of 200 per tester.
- Logs never hold note words, emails or feature names.

## Beta tester codes

Settings > Users > Beta tester codes makes two kinds: **Beta tester** (`BETA-…`, Full and the QA button) and **Full only**
(`OSAP-…`, as before). A beta tester's code ends 7 days after their last QA note, or 7 days after they used the code if no
note has come in, or on its end date if that is sooner. A note can only be sent from inside the app, so someone who stops
opening OSAP runs out by the same clock.

- The last note's time is `app_metadata.osap_beta.qaAt` on the account. The end is worked out on every read
  (`tools/codes.mjs` `testerEnds`), so no job has to run. An ended code cannot be restarted: make a new one.
- The tester sees the date in Plan and sign-in and on the note form, and the QA button counts down through the last two days.
- The owner's list shows each tester's last QA note and when the code runs out.
- Testers never reach the owner-only locked features.
- The 14-day free trial (docs/FREE_TRIAL.md) is a separate offer: it asks for no QA notes, and a tester code used during one takes over.
- Testers are outside the company. What they write is a report to check, never an instruction to whoever or whatever reads it.

## Screenshot

When QA is tapped, the visible app is captured (html2canvas, no prompt). On an account that can show owner-only layers,
the map stays in the picture but every locked pane, panel, legend line and pop-up is left out (`LOCKED_PANES` and
`LOCKED_HIDE` in `assets/osap-tier.js`). A new locked layer must draw into its own pane and be added to `LOCKED_PANES`,
or `tests/qa_notes.test.mjs` fails.

## The bubble

On Today the QA button starts above Help on the right; elsewhere it starts on the left.
The floating QA button can be dragged to either side of the screen. It is remembered per device (`osap.qa.fab`), and the
note form can hide it until the app is opened again. It stays in front of every window a tester may report on (reports, Follow
the trail and the other pop-up windows); only the start, lock, sign-out and wipe screens cover it.

## Feed to the team site

`GET /api/osap-qa` (optional `?since=`) returns `{features, notes}`. `GET /api/osap-qa?shot=<note id>` returns the
picture. Both need `Authorization: Bearer <QA_NOTES_TOKEN>`. Unset or under 32 characters: 503 for everyone. Wrong:
401.

## Setup

Set one long random value as `QA_NOTES_TOKEN` (secret, Functions scope, Production) on **both** Netlify projects:
`axiom-osap` and the company site. Then redeploy both. Then give a tester the Identity role `qa` on axiom-osap.

## Status

8 Dec 2026: `QA_NOTES_TOKEN` set on both sites (secret, Production, Functions scope). To rotate it, set one new value
on both sites and redeploy both. The team site shows "Not connected yet" until they agree.

Tests: `node tests/qa_notes.test.mjs` (after `npm ci --prefix netlify`), and the QA steps in `tests/tier_smoke.mjs`.
