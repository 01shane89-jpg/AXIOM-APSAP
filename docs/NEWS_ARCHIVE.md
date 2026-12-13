# Long-term news archive (rules newsarc-v1)

Shane, 13 Dec 2026: "be able to pull reports from years ago". The news search index keeps 30 days
(`tools/news_index.mjs`). The archive keeps every day after that.

## How it works

- **Sealing.** Each refresh run on main (news lane) runs `node tools/news_archive.mjs seal` just before the index
  step. The index day that is 29 days old becomes one gzip file,
  `news-YYYY-MM-DD.json.gz`. That file is attached to the GitHub release `news-archive-YYYY`, so nothing is added
  to the repository. A sealed day is never replaced. That day is sealed then because it is still whole: the index
  starts dropping a day's rows 30 days after it began. A day missed by every run that day is recovered whole by
  the backfill below.
- **What a day holds.** The index rows exactly as they were: country, date, headline, original headline, outlet,
  link and flags. It also holds the time it was sealed and where it came from (`news-index`, or `git-history` with
  the commit). It never holds article text.
- **Provenance.** The SHA-256 of each day's JSON is in the release file's label and in the manifest. The function
  refuses a day that does not match. Each search result carries its own SHA-256 of `JSON.stringify(row)`.
- **Manifest.** `manifest.json` on the `news-archive` release is rebuilt from the release listing after each new
  seal. If it goes missing, the next run writes it again.
- **Recovery.** `.github/workflows/news-archive-backfill.yml` (run by hand) recovers each day not in the archive,
  back to when the index began on 28 Sep 2026. It reads each one through the GitHub API at the newest commit before
  the index began cutting it, and seals it with that commit.
- **Search.** `GET /api/news-archive?q=…` (`netlify/functions/osap-news-archive.mjs`) needs the Full plan
  (`FEATURES.archive`; Shane chose Full on 13 Dec 2026). Each call reads up to 10 days, newest first or with
  `order=oldest` for the earliest report OSAP holds, and returns a `next` cursor. In paid mode
  (`OSAP_COMMERCIAL=true`) rows from non-commercial sources are held back and counted. Rows filed only under a
  hidden area go to the owner only. The app offers it under news search once every index day has been searched.

## Wording

Results say "earliest report OSAP holds", never "first report". The archive holds what OSAP collected. It is not
proof of when a story first appeared.

## Cost

About 5.7 MB of gzip a day, roughly 2 GB a year, in free GitHub release storage. Each search call is a few
seconds of Netlify function time.

## Not locked

This is news reporting, the same data as the free 30-day news search. It passes the locked-features rule.
