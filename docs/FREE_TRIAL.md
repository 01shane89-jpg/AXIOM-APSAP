# The 14-day free trial of Full

Owner, 29 December 2026: 14 days of Full with no card; then back to Free with no charge; one for each account, for new and current
Free accounts; a reminder on day 11 with the yearly price first; count how many turn into paid plans and review after the first 20.

- **The record** is `app_metadata.osap_trial = { at, until, reminded?, tries? }` (`tools/trial.mjs`). Only the server writes it, and it
  is never taken off, which is what keeps it to one. Signing up again with another email is accepted for now.
- **The plan** is worked out on every read (`planOf` in `tools/owner.mjs`), so the trial ends by itself and no job has to run
  (one exception, below: while checkout is paused). The data
  gate keeps a token's plan for a minute, so Full closes within about a minute of the end.
- **It is Full and nothing more.** Owner-only features ask who the account is, not its plan, so they stay locked.
- **Starting it**: Settings > Plan and sign-in > Start my 14 days, which is `POST /api/osap-account { trial: "start" }`. The server
  refuses an unconfirmed email, an account that has not agreed to the Terms, one on any other plan, and a second trial.
- **Buying during a trial** works as for a Free account. Mid bought early keeps Full until the trial ends, then is Mid.
  `planWithoutTrial` is the plan without the trial; buying and the reminder go by that.
- **The reminder**: `netlify/functions/osap-trial-remind.mjs`, hourly at :37, one email from support@ from the start of day 11. It needs
  `OSAP_MAIL_USER` and `OSAP_MAIL_PASS` (`tools/mail.mjs`). Today shows the same reminder in the app with or without the email.
  When paid plans are not on sale, neither one offers a plan.
- **The count**: Settings > Users (owner), and `latest.trials` in the CEO snapshot (docs/CEO_METRICS.md). Our own and test
  accounts are left out.
- **Beta testers** are separate (docs/QA_NOTES.md): their code keeps Full for as long as they send QA notes. Someone on a trial can still
  use a tester code, and the code then decides.
- **In the Google Play app** the trial is not offered, because nothing is sold there. A trial started on the website works in it.

## While checkout is paused

Owner, 31 December 2026: a trial that would end while checkout is paused (`STRIPE_CHECKOUT=off`, docs/STRIPE.md) runs on until checkout is
open again, and then ends after seven days' notice. At all other times it ends after 14 days.

- `pauseStep` in `tools/trial.mjs` decides, and the hourly job (`osap-trial-remind.mjs`) writes it, with or without the mailbox. The record
  gains `held` (when it was first kept on) and `was` (its first end date); once released, `released` takes the place of `held`.
- **Which trials**: one that reaches its end during the pause. The job acts from three hours before the end, so one missed run ends nobody
  early, and up to two hours after it, for a trial that ended between the pause starting and the job's first run. So a trial that ends
  within three hours of checkout opening, or up to two hours before the pause, is also kept on. All others keep their date.
- **While held**, `until` is a safety stop that the job keeps six to seven days ahead, and no screen shows it as the end. If the job
  stopped for good, the trial would still end by itself.
- **When checkout opens** (the switch is off and Full can really be bought), the next hourly run sets the end seven days ahead, sends the notice
  by email if the mailbox is set up, and Today shows it, also to someone who had closed the day 11 note.
- **No reminder goes out during a pause**, because its date might not hold. A trial past day 11 gets its reminder when checkout opens.
- New trials can still be started during a pause. The offer says what happens if plans are still closed after 14 days.
- A changed switch takes effect on the next deploy, and this rule follows it within an hour.

## Undo

Set `OSAP_TRIAL=off` in the Netlify environment (Production, Functions) and deploy. No new trial starts and the offer is gone.
Trials already running go on to their end date, as the Terms say.
