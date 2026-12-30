# Daily private backup

**Status: written and tested with stand-ins. Off. It has never copied real account data.** It runs only when the public key, all four storage settings and `OSAP_BACKUP=on` are there. The owner decides when.

## What it does
- `netlify/functions/osap-backup.mjs` starts a run at 17:20Z and checks at 18:20Z that it finished. If it did not, it emails support@ and tries once more.
- `netlify/functions/osap-backup-run-background.mjs` reads every account and every store in `KEEP` (`tools/backup.mjs`), seals them for the backup key and writes them to a private Cloudflare R2 bucket.
- Only the owner's private key opens a backup. Netlify, Cloudflare, GitHub and Claude cannot.
- `DONE.json` is written last. It is readable: store names, counts, sizes and hashes only.
- An email also comes when accounts fall by 30% or more, a store halves, deletion records are lost, or a store exists that is in neither list.

## What it does not cover
- **Passwords.** Netlify's account list does not include them. After a full loss everyone sets a new one by email.
- **Changes since the last run**, up to a day. Paid plans can be rebuilt from Stripe.
- **Accounts are not re-created by the restore tool.** It restores the stores and counts the accounts. Creating them in a new Identity service still has to be written and tried.
- **The team site.** Its stores belong to another Netlify project and need the same job added there.
- `ceo-secrets` (access tokens) and daily counters, on purpose.

## Turning it on (owner)
1. Email account holders about the new Privacy Policy version, as its section 11 promises. Do not start before its effective date.
2. In Cloudflare, make an R2 bucket. Add a lock rule of 30 days and a rule that deletes objects after 34 days (removal can take a day more, and the Privacy Policy says 35).
3. Make an R2 API token with Object Read & Write for that bucket only.
4. On your own computer run `node tools/make_backup_key.mjs backup`. Keep the private file in your password manager and one offline copy, then delete the file. Commit `tools/backup-key.json`.
5. In Netlify, add `BACKUP_R2_ACCOUNT`, `BACKUP_R2_BUCKET`, `BACKUP_R2_KEY_ID` and `BACKUP_R2_SECRET`, scope Functions, Production only. Add `OSAP_BACKUP` = `on` last, then deploy.
6. After the first run, do the check below. Until it passes, there is no backup to rely on.

To stop: set `OSAP_BACKUP` to `off` and deploy.

## Checking and restoring
Download one day's folder from the bucket to your computer, then:
- `node tools/backup_restore.mjs check <folder> <key file>` opens everything, compares every hash and count, and prints counts only. Do this monthly.
- `node tools/backup_restore.mjs restore <folder> <key file> <site id>` copies the stores into a new, empty Netlify project whose name starts with `osap-restore-test-`. Any other site is refused. Owner-only stores are left out unless you add `--with-locked`. Delete that project and the downloaded folder afterward.

## Privacy page wording (published in version 2026-12-31, effective 2 January 2027: no run before then, and email account holders first)
Section 6, after Netlify:

> **Cloudflare, Inc.**, which stores our encrypted daily backup of account and server records. The backup is encrypted before it is sent, and Cloudflare does not hold the key.

Section 2, below the table:

> **Backups.** We keep an encrypted daily copy of account and server records so that we can restore OSAP after a failure. Each copy is deleted within 35 days. When something is deleted from OSAP, it can remain in these copies until then. If we restore a copy, we delete again every account that was deleted before the failure, as far as our deletion records show.

The "Email address" row says encrypted backups keep it for up to 35 days more.

If the standby is turned on, also add to the Cloudflare line:

> If our main host fails, Cloudflare may run a read-only copy of OSAP. It then handles your email address, your plan and the sign-in codes we email you.
