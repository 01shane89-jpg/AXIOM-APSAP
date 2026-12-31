# CEO analytics snapshots

The company site's owner-only `/team/analytics` page shows revenue and usage that OSAP collects itself, so no key leaves
this site and no browser ever calls Stripe.

- `netlify/functions/ceo-snapshot.mjs` runs at minute 17 every hour (Netlify scheduled function, production deploys only).
  It reads, never writes: Stripe subscriptions and balance transactions (GET with `STRIPE_SECRET_KEY`), Netlify Identity
  accounts (counts only; the one exception is a named disagreement, see The buyers line), today's Ask count (Blobs `osap-ask`) and today's Claude spend as OSAP counts it
  (`data/live/daily.js`). It keeps `latest` and one row a UTC day (`history`, two years) in the private Blobs store
  `ceo-metrics`. A source that is not set up or fails is stored as `{ connected: false, why }`, never as zero.
- `netlify/functions/ceo-metrics.mjs` (`GET /api/ceo-metrics`) returns `{ latest, history }` only with
  `Authorization: Bearer <CEO_METRICS_TOKEN>`. Unset or under 32 characters: 503 for everyone. Wrong: 401.

## Free trials

`latest.trials` (`tools/trial.mjs` `trialSummary`) counts the 14-day free trials: `started`, `running`, `ended`, `bought`, `paying_now`,
`reminded`, and `review_due` once 20 have started. Counts only; our own and test accounts are in `left_out`. The history row has
`trials`, `trials_running` and `trials_bought`. Money kept is always the buyers line.

## The buyers line

`latest.buyers` (`tools/buyers.mjs`) counts people outside the company whose money we have kept: `buyers`, `monthly_usd`,
`tagged` (how many came through a tagged link), `by_source`, and one row a buyer (Stripe customer id, plan, source, no email).
Tests, company accounts, refunds, disputes and free codes are left out and counted in `left_out`. If anything cannot be read
it says `{ connected: false, why }`: no count, never zero. Before every count the job runs a planted set of buyers and refuses
to report if the answer is wrong.

It also compares Stripe with OSAP's accounts and teams. `agree` is false when any one differs, and `disagreements` names the
account (its email), what each side says, and whether it is an outside, test or company account. Those emails stay in the private
store and leave only through the token endpoint; the daily history holds counts alone, and nothing is logged.

| Variable (Functions scope) | Who is left out |
|---|---|
| `OSAP_TEST_ACCOUNTS` | emails used for payment tests, comma-separated. Their payments also carry the Stripe metadata `osap_test=1` |
| `OSAP_COMPANY_ACCOUNTS` | optional: staff who use a private email address, comma-separated |

Company addresses, the owner, accounts with a staff role and everyone on a team the company pays for are left out without a
list. Team checkouts do not carry a source tag, so a team buyer shows source `none`.

## Instagram (optional)

With `IG_TOKEN` set (Functions scope, Production), the snapshot also reads the Instagram account: followers, follows,
post count, the last day's account insights (reach, views, accounts engaged, interactions, link taps) and the latest 12
posts with their own insights. It only reads (GET). Two kinds of token work:

- An Instagram-login token (graph.instagram.com) with `IG_USER_ID` unset. It lasts 60 days, so the job refreshes it every
  7 days and keeps the refreshed one in the private Blobs store `ceo-secrets`; a new `IG_TOKEN` in the env replaces it.
- A Facebook-login token (graph.facebook.com) with `IG_USER_ID` set to the Instagram business account id. No refresh:
  use a long-lived Page token.

The token is never stored in `ceo-metrics`, never returned by the API, and is stripped from any error kept with the
snapshot. If the token is missing or refused, Instagram shows as not connected, with the reason.

## Setup (owner)

Make one long random value (for example a password manager's 48-character password) and set it as `CEO_METRICS_TOKEN`
(Functions scope, Production) on **both** Netlify projects: `axiom-osap` and the company site. Nothing else is needed:
Stripe's key and the price ids are the ones checkout already uses.

Tests: `node tests/ceo_metrics.test.mjs` (after `npm ci --prefix netlify`).

## Status

4 Dec 2026: `CEO_METRICS_TOKEN` set on both sites (secret, Production, Functions scope). To rotate it, set one new value on
both sites; the company site's Analytics tab says "the token on the two sites does not match" until both agree.
