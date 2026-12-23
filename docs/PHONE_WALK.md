# The phone walk

After every deploy, `.github/workflows/phone-walk.yml` walks the live site at an ordinary phone's size and speed (`tools/phone_walk.mjs`, rules phonewalk-v1). The keeper starts it within about 15 minutes of a new deploy.

It opens a plan link signed out and checks the plan and price, signs in, checks the plans open, opens Today on the United States, checks the page settles, opens a story, goes back, and opens a story's tools. It presses no purchase button and saves nothing. A tap must be answered within a second on a processor slowed four times; a slow tap gets one more try, and both times are printed.

When it fails, the OSAP health channel gets one message and the pull request merged last before the deploy gets one comment.

## The account it uses

1. Create a **Free** OSAP account for it on the live site. Do not use a real person's account, and give it no plan, role or team.
2. Confirm the email, sign in once and accept the Terms. When the Terms change, sign in and accept them again.
3. In the repository's Settings > Secrets and variables > Actions, add `WALK_EMAIL` and `WALK_PASSWORD`.

Without them only the signed-out part runs, and the run is red and says why.

## Proof that it can fail

Weekly, and on pull requests that change the walk, it runs on the build of 21 December 2026 that froze phones (`58c6bcbc`). That build must fail the settle step, or the proof is red.
