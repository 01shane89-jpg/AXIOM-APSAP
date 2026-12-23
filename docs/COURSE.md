# The OSAP course

Short video lessons on using OSAP, played in the user guide's **Course: video lessons** section.

## Who gets which lesson

owner, 7 Dec 2026: lessons come with the plans "according to what features the plan includes". His pick on the card was **Intro free, rest by feature**:

- Lesson 1 is free for every signed-in account.
- Every other lesson needs Mid at least. A lesson needs Full when the feature it teaches needs Full (`tools/tiers.mjs`).
- A Team, Organization or pilot seat gives Full, so a seat holder gets every lesson. A lesson about the Team workspace sets `team: true`, and the guide labels it Team.

The list is in `tools/course.mjs`. The guide only draws the locks. `netlify/edge-functions/osap-course.js` is what refuses a video:

| Request | Answer |
|---|---|
| Signed out | 401 |
| Lesson not published (`ready: false`), anyone but the owner | 404 |
| Poster (`.jpg`) of a published lesson, signed in | 200 |
| Video of a lesson the plan does not include | 402, with `x-osap-tier-needed` |
| Video the plan includes | 200 or 206 (Range passes through, so seeking works) |

The service worker never saves anything under `/api/`, and lessons are sent `private, no-store`.

## Content rules

Lessons are public. They must not show or name an owner-only feature (`tools/locked.mjs`). They also leave out the planning tools that are waiting on the lock ruling (Med plan, Evac, Comms, landing zones, DZ and dive planning). Record them with every locked app file blocked, the way a non-owner account sees the app. `tests/course.test.mjs` checks the titles and descriptions.

## Where the videos are kept

The videos are not in the repository, because they would bloat every clone. The 720p web copies go on the GitHub release **course-v1** as `<lesson id>.mp4`, with a poster `<lesson id>.jpg`. The gate streams them from there (`COURSE_ORIGIN`). The Netlify variable `OSAP_COURSE_ORIGIN` points the gate somewhere else if they move.

The release download links are public, in the same way the unsealed paid data files on GitHub Pages are public today. The plan gate controls what the app offers and streams. It does not hide the files from someone who finds the release. Lessons are training material, never case data. If they need to be private later, move them to a Netlify Blobs store and point the gate there.

## Publishing a lesson

1. The lesson is reviewed and OK'd. The ops lead reviews them, as owner asked on 7 Dec. Her task is on the team board.
2. Upload the 720p MP4 and the poster to the `course-v1` release, named by lesson id.
3. Set `ready: true` for the lesson in `tools/course.mjs`, then open a PR.

Source files, scripts and 1080p masters are in the project folder `osap-course/`.
