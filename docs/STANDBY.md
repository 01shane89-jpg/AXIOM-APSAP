# Read-only standby

**Status: written and tested on a development machine. Not deployed. It has never held real account data.** Deploying it costs $5 a month (Cloudflare Workers Paid) and is the owner's decision. The backup (`docs/BACKUP.md`) comes first, because the standby's account list comes from it.

## What people get
The app at its own address, signed in by a code sent to the account's email, with the plan they have. The same gate, plan rules and embargo block run as on Netlify; `standby/worker.mjs` only answers who someone is.

- **Off for everyone, the owner included:** owner-only features (404).
- **Off until Netlify is back (503):** new accounts, passwords, checkout, Terms agreement, teams, cases, reviews, QA notes, AI answers, alerts, Protected mode's relay, live aircraft and ship relays.
- **Still needs GitHub:** the data comes from there, as on Netlify.
- An account that has not agreed to the current Terms cannot do so here and stays at that question.
- After the switch back, a device that signed in only on the standby signs in again.

## Turning it on (owner)
1. Make the bucket `osap-standby`, with objects deleted after 8 days. Let the backup's R2 token write to it too.
2. Run `node tools/make_backup_key.mjs standby` and commit `tools/backup-key.json`. In Netlify add `BACKUP_R2_STANDBY_BUCKET` = `osap-standby`.
3. Move the domain's DNS from Squarespace to Cloudflare. Copy and compare every record first, the Google mail records above all.
4. Build and deploy: `node standby/build.mjs`, then `wrangler deploy` in `standby/`. A deploy has the app as it was that day, so repeat it after big releases.
5. Type the secrets into Cloudflare yourself: `OSAP_TIER_KEY`, `STANDBY_SECRET` (40 or more random characters), `STANDBY_LIST_KEY`, `STRIPE_READ_KEY` (a restricted key, Subscriptions: read), `OSAP_MAIL_USER`, `OSAP_MAIL_PASS` (a new app password), `OSAP_MAIL_FROM` (all three as in `tools/mail.mjs`) and `WATCH_TO` (where to email you). Add `STRIPE_PRICE_MID` and `STRIPE_PRICE_FULL` as in Netlify. **Never add `OSAP_OWNER_KEY`.**
6. Try it on a test address first, with `STANDBY_OPEN` = `on`: signed out, Free, paid, canceled, seat, locked.

## Switching
The standby looks at the main site every minute. Five bad minutes in a row send an email. Most outages end within two hours, so wait an hour unless Netlify says it will be long.
1. Set `STANDBY_OPEN` to `on`.
2. In Cloudflare DNS, point `osap` at the standby.
3. Point `WATCH_URL` at the main site's own Netlify address, or the watch only sees the standby.

## Switching back
Wait for the email that the main site has been steady for an hour. Point `osap` back at Netlify and set `STANDBY_OPEN` to `off`. Stripe sends the notices it could not deliver again for up to three days; check the Stripe webhook page for any left.

## Tests
`node tests/standby.test.mjs` runs the whole worker with stand-ins. Not tried yet: a real deploy, email sent from Cloudflare, a real Stripe key, the DNS switch.
