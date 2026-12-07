# Stripe checkout (Mid, Full, Team, Organization, pilot)

OSAP takes payment for the personal plans through Stripe, its only payment processor (`tools/stripe.mjs`,
`netlify/functions/stripe-checkout.mjs`, `netlify/functions/stripe-webhook.mjs`). Live since 2026-12-03; Paddle was removed
2026-12-04. The account uses **Stripe Managed Payments**: Stripe is the merchant of record and handles sales tax and VAT.
Team, Organization and the paid pilot are sold through Stripe too (from 2026-12-06): see "Teams" below.

Early access (every signed-in account on Full) ends with `OSAP_EARLY_ACCESS=off`, set on Production.

## Netlify environment variables

| Variable | Value |
|---|---|
| `STRIPE_SECRET_KEY` | `sk_test_…` (sandbox) or `sk_live_…` (live). Secret: paste straight into Netlify. |
| `STRIPE_WEBHOOK_SECRET` | `whsec_…` from the webhook endpoint below. Secret. |
| `STRIPE_PRICE_MID` | `monthly_price_id,yearly_price_id` (the first opens checkout) |
| `STRIPE_PRICE_FULL` | `monthly_price_id,yearly_price_id` |
| `STRIPE_MANAGED` | `on` |
| `STRIPE_TEAMS` | leave unset; `off` closes team checkout without touching Mid and Full |
| `STRIPE_TOS` | leave unset; `on` adds Stripe's own "I agree to the Terms of Service" box to every checkout, as a second record. First set the Terms URL in the Stripe Dashboard (Settings > Public details), or Stripe refuses the checkout |

Sandbox keys go in the **Deploy Previews** context only, so the live site never offers a test checkout. Live keys go in
**Production** when the live test purchase has passed.

## Products

Each product needs the tax code `txcd_10103000` (Software as a service, personal use) to be eligible for Managed Payments.

| Plan | Monthly | Yearly |
|---|---|---|
| OSAP Mid | $5 | $50 |
| OSAP Full | $10 | $100 |

## Webhook

Endpoint `https://<site>/api/stripe-webhook`, events `customer.subscription.created`, `customer.subscription.updated`,
`customer.subscription.deleted` and `checkout.session.completed` (the paid pilot is a one-off payment, not a subscription).
Its signing secret is `STRIPE_WEBHOOK_SECRET`.

## Teams

Nothing to set up in the Stripe catalog: the function (`netlify/functions/osap-teams.mjs`) writes each line's price into the
Checkout Session from `tools/tiers.mjs` (Team US$39 a seat a month or US$390 a year, 3 seats at least; Organization
US$12,000 a year for 25 seats plus US$400 a seat; pilot US$2,500 once), with tax code `txcd_10103000`. The launch offer and
the pilot credit are one-use coupons made at checkout. The subscription's metadata (`osap_team`, `osap_plan`, `osap_seats`)
tells the webhook which team paid; seat changes from the team page update the subscription (prorated, invoiced at once).
Customers manage cards, receipts and canceling at the customer portal link in Settings > Plan.

## Test purchase (team)

On a deploy preview with the sandbox keys: Settings > Plan and sign-in > Team plans, set up a Team (3 seats), Pay for the
team, card `4242 4242 4242 4242`. Back on OSAP the team turns paid and the admin's seat gives Full within a few seconds.

## Test purchase

On a deploy preview with the sandbox keys: sign in, choose Mid or Full, pay with card `4242 4242 4242 4242`, any future
expiry, any CVC. Back on OSAP the plan switches on within a few seconds (the webhook sets the plan role in Netlify Identity).

## Terms agreement

Every account ticks "I have read and agree to the Terms of Service, Privacy Policy and Refund Policy" (tools/terms.mjs): at
sign-up, or, for an account made before this, on the Terms screen the next time it opens OSAP. The server writes
`app_metadata.osap_terms = { version, at, recorded, via }`; the owner's Users list shows the date. Both checkouts
(`/api/stripe-checkout` and team checkout) refuse an account that has not agreed to the current version (403). When the
Terms, Privacy or Refunds pages change what someone agrees to, change `TERMS_VERSION` in tools/terms.mjs: every account is
asked again.
