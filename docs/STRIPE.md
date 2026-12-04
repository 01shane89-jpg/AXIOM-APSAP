# Stripe checkout (Mid and Full)

OSAP takes payment for the personal plans through Stripe, its only payment processor (`tools/stripe.mjs`,
`netlify/functions/stripe-checkout.mjs`, `netlify/functions/stripe-webhook.mjs`). Live since 2026-12-03; Paddle was removed
2026-12-04. The account uses **Stripe Managed Payments**: Stripe is the merchant of record and handles sales tax and VAT.
Team, Organisation and pilot checkout is not open yet: the team page shows the prices and says payment opens soon.

Early access (every signed-in account on Full) ends with `OSAP_EARLY_ACCESS=off`, set on Production.

## Netlify environment variables

| Variable | Value |
|---|---|
| `STRIPE_SECRET_KEY` | `sk_test_…` (sandbox) or `sk_live_…` (live). Secret: paste straight into Netlify. |
| `STRIPE_WEBHOOK_SECRET` | `whsec_…` from the webhook endpoint below. Secret. |
| `STRIPE_PRICE_MID` | `monthly_price_id,yearly_price_id` (the first opens checkout) |
| `STRIPE_PRICE_FULL` | `monthly_price_id,yearly_price_id` |
| `STRIPE_MANAGED` | `on` |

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
`customer.subscription.deleted`. Its signing secret is `STRIPE_WEBHOOK_SECRET`.

## Test purchase

On a deploy preview with the sandbox keys: sign in, choose Mid or Full, pay with card `4242 4242 4242 4242`, any future
expiry, any CVC. Back on OSAP the plan switches on within a few seconds (the webhook sets the plan role in Netlify Identity).
