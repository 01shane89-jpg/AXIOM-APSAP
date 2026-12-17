# QA notes and the QA feature checklist

Staff testers leave notes on any OSAP feature from inside the app. The private QA page on the company site (`/team/qa`)
reads them. Customers never see the QA button, and nothing here is in a public file.

## Who can write a note

- The owner, the `support` role, or the Netlify Identity role `qa` (the email must be confirmed). The `qa` role is narrow:
  no plan, no account tools, not the owner, and no locked features.
- The server checks every note (`netlify/functions/osap-qa.mjs`, rules in `tools/qa_notes.mjs`). The button only shows
  for those accounts.
- Notes are append-only in Netlify Blobs `osap-qa`: `n/` notes, `s/<note id>` the automatic screenshot, and
  op dedupe and a daily cap of 200 per tester.
- Logs never hold note words, emails or feature names.

## Screenshot

When QA is tapped, the visible app is captured (html2canvas, no prompt). On an account that can show owner-only layers,
the map stays in the picture but every locked pane, panel, legend line and pop-up is left out (`LOCKED_PANES` and
`LOCKED_HIDE` in `assets/osap-tier.js`). A new locked layer must draw into its own pane and be added to `LOCKED_PANES`,
or `tests/qa_notes.test.mjs` fails.

## The bubble

The floating QA button can be dragged to either side of the screen. It is remembered per device (`osap.qa.fab`), and the
note form can hide it until the app is opened again.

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
