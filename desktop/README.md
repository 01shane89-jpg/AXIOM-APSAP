# AXIOM OSAP desktop program

A small Electron program that opens the live OSAP site (`APP_URL` in `main.js`) in its own window. It holds no data of its
own: the site's service worker saves the app and its data on the computer, so after one start with internet it opens
offline, and it updates itself whenever the website does. Rebuild the program only when this folder changes.

- Links to other sites open in the normal browser; the window only ever shows OSAP.
- OSAP may use location, clipboard, notifications, offline storage and full screen; every other permission is refused.
- First start with no internet shows `offline.html`, which retries when the connection is back.
- The package holds only `main.js`, `offline.html` and the icon. `package-check.mjs` fails the build if anything else gets in,
  so site code, data and locked features can never ship inside the program (the server decides what each account sees).

## Build and release

`.github/workflows/desktop.yml` builds Windows (`.exe`), Mac (`.dmg`, Apple silicon and Intel) and Linux (`.AppImage`,
`.deb`) on free GitHub runners. To publish a release, open Actions > Desktop program > Run workflow on `main` and enter a
version such as `0.1.0` (or push a tag `desktop-v0.1.0`). A version with a hyphen (`0.1.0-preview.1`) makes a pre-release. The installers are not code-signed, so Windows and
macOS warn on first start (the release notes say how to get past it).

Release files have fixed names, so these links always give the newest release (the company website uses them):
`https://github.com/01shane89-jpg/AXIOM-APSAP/releases/latest/download/` + `AXIOM-OSAP-Windows.exe`,
`AXIOM-OSAP-Mac-Apple-silicon.dmg`, `AXIOM-OSAP-Mac-Intel.dmg`, `AXIOM-OSAP-Linux.AppImage`, `AXIOM-OSAP-Linux.deb`.

## Local

```
cd desktop && npm ci && npm start                          # run against the live site
OSAP_URL=http://127.0.0.1:8000/ npm start                  # run against a local copy (python3 -m http.server in the repo root)
xvfb-run -a node test.mjs                                  # checks: links, permissions, offline start (Linux)
npx electron-builder --linux --publish never               # build installers into desktop/dist/
```
