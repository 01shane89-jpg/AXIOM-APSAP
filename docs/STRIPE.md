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
| `STRIPE_PRICE_MID` | `monthly_price_id,yearly_price_id` (the plan card offers Yearly, then Monthly; a yearly button shows only when a second price is set) |
| `STRIPE_PRICE_FULL` | `monthly_price_id,yearly_price_id` |
| `STRIPE_MANAGED` | `on` |
| `STRIPE_TEAMS` | leave unset; `off` closes team checkout without touching Mid and Full |
| `OSAP_TEST_ACCOUNTS` | email addresses of payment test accounts, comma separated (see Payment test accounts below). Set it in every context. Never put the addresses in the repo |
| `STRIPE_TOS` | leave unset; `on` adds Stripe's own "I agree to the Terms of Service" box to every checkout, as a second record. First set the Terms URL in the Stripe Dashboard (Settings > Public details), or Stripe refuses the checkout |

Sandbox keys go in the **Deploy Previews** context only, so the live site never offers a test checkout. Live keys go in
**Production** when the live test purchase has passed.

## Products

Each product needs the tax code `txcd_10103000` (Software as a service, personal use) to be eligible for Managed Payments.

| Plan | Monthly | Yearly |
|---|---|---|
| OSAP Mid | $5 | $50 |
| OSAP Full | $10 | $100 |

## Changing plan (no second subscription)

Since 2026-12-08 an account that already pays is never sent to a second checkout. Before that, a Mid subscriber who chose Full
got a second subscription and Mid kept billing beside it. `/api/stripe-checkout` now reads the account's live personal
subscription first (the one its plan records, plus a Stripe Search on `metadata['osap_uid']`):

- **Mid to Full**: the page asks once, then the same subscription's item moves to the Full price (monthly stays monthly, yearly
  stays yearly). `proration_behavior=always_invoice` charges the difference now; `payment_behavior=pending_if_incomplete` keeps
  the change only if that payment goes through, otherwise the account stays on Mid and is told so.
- **Full to Mid, or monthly to yearly**: not done here. The answer points to Manage or cancel plan (the customer portal) or support,
  which change the existing subscription. For the portal to offer it, Stripe > Settings > Billing > Customer portal must allow
  switching plans between the Mid and Full prices.
- **Already on two live subscriptions** (bought before this fix): nothing is charged; the answer sends them to support.

The webhook also ignores an event for another subscription that would lower the plan, so canceling the extra subscription
of a double-billed account does not take away the plan the remaining one pays for.

## Webhook

Endpoint `https://<site>/api/stripe-webhook`, events `customer.subscription.created`, `customer.subscription.updated`,
`customer.subscription.deleted` and `checkout.session.completed` (the paid pilot is a one-off payment, not a subscription).
Its signing secret is `STRIPE_WEBHOOK_SECRET`.

## Teams

Nothing to set up in the Stripe catalog: the function (`netlify/functions/osap-teams.mjs`) writes each line's price into the
Checkout Session from `tools/tiers.mjs` (Team US$39 a seat a month or US$390 a year, 3 seats at least; Organization
US$12,000 a year for 25 seats plus US$400 a seat; pilot US$2,500 once), with tax code `txcd_10103001` (SaaS,
business use: teams buy for their company; from 2026-12-17, before that the personal-use code). The personal plans keep
`txcd_10103000`. Both codes are eligible for Managed Payments; the split changes the US sales tax Stripe works out. The launch offer and
the pilot credit are one-use coupons made at checkout. The subscription's metadata (`osap_team`, `osap_plan`, `osap_seats`)
tells the webhook which team paid; seat changes from the team page update the subscription (prorated, invoiced at once).
Customers manage cards, receipts and canceling at the customer portal link in Settings > Plan.

## Claim Trail Reports (research for hire): Stripe Invoicing, not Managed Payments

A Claim Trail Report is research a person writes for one client, so Stripe treats it as a professional service. Managed
Payments covers only fully automated digital products and excludes professional services
(docs.stripe.com/payments/managed-payments/eligibility), so reports are **never** sold through the OSAP checkout or with
`managed_payments` on. Axiom is the seller of record for them and handles any tax itself (ask the CPA before the first sale;
Washington B&O applies to service income).

From 2026-12-17 the buyer asks from OSAP (Settings > Commission a report, or `?report=request`; assets/osap-commission.js)
and the invoice is made by the server (tools/report_requests.mjs, netlify/functions/osap-report-requests.mjs):

1. The buyer, signed in with a confirmed email, sends one claim, up to 5 questions (PIRs) with the decision each supports,
   area, period, deadline and use, and ticks the limits and the report terms (`REPORT_TERMS_VERSION`). Nothing is charged.
2. The owner reviews it in the same window: ask for more, decline, or accept with a written scope. Every step is a decision
   record (actor, from, to, reason, version, time) and the owner's note is shown to the buyer. Accepting is refused past the
   weekly cap (`OSAP_REPORTS_WEEK`, default 1, owner 2026-12-15).
3. Accepting makes a Stripe invoice on the standard API (no Managed Payments version header): customer by email (made if
   none), `collection_method=send_invoice`, `days_until_due` = `OSAP_REPORTS_DAYS_DUE` (default 7), one line of US$1,200
   (update US$350) with tax code `txcd_20030000`, card + ACH, metadata `axiom_report=<request id>`, `axiom_line`. It is
   finalized and sent; the buyer pays on Stripe's hosted invoice page, linked from their request. Every call has an
   idempotency key from the request id, and the record changes only with its etag, so two presses make one invoice. Only
   ids and amounts go to Stripe, never the claim or the PIR text.
4. `invoice.paid` (add it to the webhook endpoint's events) moves the request to paid, once per invoice. Work starts then;
   delivery is 3 business days. The owner marks it delivered. Cancel voids an open invoice; a paid one is refunded by hand.
5. Fee credit toward OSAP Team or Organization (within 60 days): a one-use coupon for the amount paid, applied by hand on that
   team's first checkout, until the team page takes a credit code.

No Stripe products are needed for this (the line is an amount with a tax code). Settings > Billing > Invoices: card and ACH
Direct Debit on, footer "Axiom Intelligence Systems L.L.C., Washington".

**The ethics hold.** Buyers are refused (503) until `OSAP_REPORTS=on`. While held, only the owner can send a request (marked
test), and accepting is refused unless the Stripe key is a test key, so no live invoice can go out. Before switching it on:
the written ethics reply covers paid reports, the attorney-reviewed report terms are published at `terms.html#reports` (the
tick links there), and `invoice.paid` is on the webhook.


## A team seat replaces a personal plan

When someone's seat on a paid Team, Organization or pilot starts (they accept an invite, or their team is paid), the seat gives
them Full, so their own Mid or Full is not needed. `writeSeats` (tools/teams.mjs) calls `seatReplacesPlan` (tools/stripe.mjs)
for each seat that starts, from both the team function and the Stripe webhook:

- It reads the subscription named in the account's `app_metadata.osap_plan` and acts only if that subscription is live, carries
  this account's `osap_uid`, has no `osap_team`, and is on a Mid or Full price.
- It cancels it at once (`DELETE /v1/subscriptions/{id}`), then refunds the unused part of the last paid invoice, in proportion
  to the days left in the period (`POST /v1/refunds`, `reason=requested_by_customer`, metadata `osap_reason=team_seat`). Both
  calls carry idempotency keys (`osap-retire-<sub>`, `osap-retire-refund-<sub>`), so a repeat does nothing twice.
- Stripe (Link) emails the cancel and refund receipts. OSAP writes `app_metadata.osap_notice` and the page shows it once.
- If Stripe refuses, the seat still stands and the function log says `osap seat: personal plan NOT canceled, check by hand`.
  Search the logs for that line and cancel and refund in the dashboard.

Only the account that takes the seat is checked. A person who joins with a different login than the one that pays for Mid or
Full keeps that plan: cancel it by hand. After a Mid to Full switch, the last invoice is only the difference, so the refund is
the unused part of that difference. Handle a larger refund by hand if the customer asks (refunds.html: the 14-day guarantee
still applies).

### A paid plan on another OSAP login

When the seat starts, OSAP also looks in Stripe for customers whose billing email is the joining account's confirmed email
and whose live Mid or Full belongs to a *different* OSAP account (`otherPlansByEmail`). It never cancels those by itself: it
writes `app_metadata.osap_offer` and the page asks once ("Cancel it and refund" / "Keep it"). On a yes,
`POST /api/osap-account { offer: "cancel" }` checks each subscription again (live, personal, another account, billed to
this account's own confirmed email) and cancels and refunds it the same way (refund metadata `osap_reason=team_seat_other_login`).
"Keep it" clears the question. A failed cancel stays in the offer and logs `check by hand`.

### Handing back a launch-offer place

The launch offer has a limited number of places (`LAUNCH.customers`). A team holds a place once its paid subscription carries
`osap_launch=1`. To take the discount off and free the place, remove the discount from the subscription in the dashboard and
set its metadata `osap_launch` to `0`. The next subscription event (the metadata edit sends one) frees the place.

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

## Payment test accounts

For checking the payment path again and again without real money (owner 2026-12-25). Netlify Identity and the Blobs stores
are shared by every copy of the site, so a sandbox payment used to turn on a real plan on the live site and take a real
launch-offer place. Now:

- Accounts listed in `OSAP_TEST_ACCOUNTS` are payment test accounts. They pay only on a copy of OSAP running on sandbox keys
  (the test copy), with Stripe's test card 4242 4242 4242 4242. The live site refuses their checkout.
- Their checkout carries metadata `osap_test` = `1` on the Checkout Session and the subscription (the pilot: its payment).
  Counts of real buyers leave out anything with `osap_test` = `1` or `livemode` false.
- The webhook ignores a sandbox event (`livemode` false) unless it carries `osap_test` = `1`, so nobody else's sandbox payment
  turns a plan on. A test or sandbox payment never takes a launch-offer place.
- The owner's Users list marks the account `test`.
- Reset: on the test copy, Plan and sign-in shows **Reset test account** (netlify/functions/osap-test-reset.mjs). It cancels
  the account's sandbox subscriptions, takes down its test team (only if everyone on it is a test account) and deletes the
  account, so the next run starts again at sign-up with the same email. It refuses with a live key.

