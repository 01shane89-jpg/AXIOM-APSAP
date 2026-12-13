# Long-term news archive (rules newsarc-v1)

Shane, 13 Dec 2026: "be able to pull reports from years ago". The news search index keeps 30 days
(`tools/news_index.mjs`). The archive keeps every day after that.

## How it works

- **Sealing.** Each refresh run on main (news lane) runs `node tools/news_archive.mjs seal` just before the index
  step. The index day that is 29 days old becomes one gzip file,
  `news-YYYY-MM-DD.json.gz`. That file is attached to a GitHub release, so the day itself is never added to the
  repository. A sealed day is never replaced. That day is sealed then because it is still whole: the index
  starts dropping a day's rows 30 days after it began. A day missed by every run that day is recovered whole by
  the backfill below.
- **What a day holds.** The index rows exactly as they were: country, date, headline, original headline, outlet,
  link and flags. It also holds the time it was sealed and where it came from (`news-index`, or `git-history` with
  the commit). It never holds article text.
- **Provenance.** The SHA-256 of each day's JSON is in the release file's label and in the manifest. The function
  refuses a day that does not match. Each search result carries its own SHA-256 of `JSON.stringify(row)`.
- **Locked releases.** The repository has GitHub's immutable releases switched on. Once a release is published,
  none of its files can be added, changed or removed, by anyone. So each run seals its days into a draft release
  of its own and then publishes it. The release is named after its first day, for example `newsarc-2026-11-14` or
  `gdeltarc-2016-06-15`. A draft left behind by a run that stopped is never read, and a later run clears it.
  (The first design used one release per year, `news-archive-2026`. Immutable releases ruled that out, and a
  locked tag can never be reused, so the names changed.)
- **Manifest.** `data/live/news-archive/manifest.json` and `gdelt-manifest.json` hold one day per line. They are
  committed to the repository and served with the site's other data. Each one is an index that can be rebuilt,
  not a record: every sealing job rewrites it from the release listing, and only published releases count. If it
  goes missing or falls behind, the next run rewrites it.
- **Recovery.** `.github/workflows/news-archive-backfill.yml` (run by hand) recovers each day not in the archive,
  back to when the index began on 28 Sep 2026. It reads each one through the GitHub API at the newest commit before
  the index began cutting it, and seals it with that commit.
- **Search.** `GET /api/news-archive?q=…` (`netlify/functions/osap-news-archive.mjs`) needs the Full plan
  (`FEATURES.archive`; Shane chose Full on 13 Dec 2026). Each call reads up to 10 days, newest first or with
  `order=oldest` for the earliest report OSAP holds, and returns a `next` cursor. In paid mode
  (`OSAP_COMMERCIAL=true`) rows from non-commercial sources are held back and counted. Rows filed only under a
  hidden area go to the owner only. The app offers it under news search once every index day has been searched.

## GDELT article links (collection "gdelt", back to 1 Apr 2013)

Shane, 13 Dec 2026: "add links to the older files and go back as far as we can".

- **Source.** The GDELT Project's event files: GDELT 1.0 daily files from 1 Apr 2013 (the first with article links),
  and GDELT 2.0 15-minute files from 19 Feb 2015. GDELT's terms allow commercial use with a citation and a link,
  so every GDELT result names "The GDELT Project" with a link. GDELT records before April 2013 have no article links.
- **What is kept.** Each article's link, outlet domain, the time GDELT first saw it, the countries its events name
  (CAMEO actor countries) and its event root codes. Only articles with a conflict event (quad class 3 or 4) are kept.
  The event files hold no headline, so the headline is read from the link's words and flagged `u` ("Headline from
  the link" in the app). No article text is kept.
- **Job.** `.github/workflows/gdelt-archive.yml` runs hourly. Each run seals up to 60 days, newest first, from
  27 Sep 2026 back to 1 Apr 2013. Each day goes to `gdelt-<day>.json.gz` on the run's own release, which is
  published every 20 days. The job then rewrites `gdelt-manifest.json`. A day where more than 5% of its files would not download (a network error, our side) is tried again on the next run. A file GDELT answers 404 for was never published: GDELT's feed has gaps (a few files a day in late 2020 and mid-2021, and nothing at all from 15 Jun to 1 Jul 2025). That day is sealed with what exists, and its coverage (for example `cov:87/96` in the label) says how much that is. A day with no files at all is sealed empty, as a record that GDELT holds nothing for it. Search names such days under `partial`.
  Measured: a 2016 day is 96 files, about 240,000 events, 26,000 kept links and 1.7 MB, in about 2 s. A 2013 day is
  0.1 MB. All 13 years come to about 8 GB.
- **Kept apart.** GDELT days never enter OSAP's own collection. A search reads both for each day, and each result
  says which collection it came from.
- **Archived copies.** Every result, OSAP's or GDELT's, carries a Wayback Machine link near its date
  (`https://web.archive.org/web/<time>/<link>`). It is a plain address and needs no lookup, so it opens the nearest
  saved copy when the original page is gone.

## Wording

Results say "earliest report OSAP holds", never "first report". The archive holds what OSAP collected. It is not
proof of when a story first appeared.

## Cost

About 5.7 MB of gzip a day, roughly 2 GB a year, in free GitHub release storage, plus about 8 GB once for GDELT's 2013 to 2026 links. Each search call is a few
seconds of Netlify function time.

## Not locked

This is news reporting, the same data as the free 30-day news search. It passes the locked-features rule.
