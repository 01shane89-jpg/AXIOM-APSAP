# Host an OSAP ship receiver

Ships broadcast their position, speed and name on two marine radio channels (AIS). A small radio receiver near the coast hears
every ship within about 15 to 40 nautical miles, further with a high antenna. Your station sends what it hears to OSAP once a
minute. This is how MarineTraffic and every other public ship tracker gets most of its data: volunteers like you.

## What you need

- A USB radio receiver (an RTL-SDR, for example the RTL-SDR Blog V4).
- A marine VHF antenna, as high as you can put it, with a clear view of the water. A window works; a roof or mast works far better.
- A computer that stays on: a Raspberry Pi, a mini PC, or a Windows, Mac or Linux machine.
- AIS-catcher, free and open source (GPL 3): https://github.com/jvde-github/AIS-catcher

## Set it up

1. Install AIS-catcher for your system from its releases page and check it hears ships: run `AIS-catcher -v 10` and watch the
   message count go up. Its own map is at http://localhost:8100 once the settings file below is in use.
2. OSAP sends you a **station id** and a **station key**. The key is shown to OSAP only once; keep it private, like a password.
3. Copy `aiscatcher.json` from this folder. Put your station id in place of `STATION_ID` (twice) and your key in place of
   `STATION_KEY`. Leave everything else as it is.
4. Start it: `AIS-catcher -C aiscatcher.json`. On a Raspberry Pi or Linux, run it as a service so it starts again after a power cut
   (AIS-catcher's install script sets that up).
5. Check your station: `curl -u STATION_ID:STATION_KEY "https://osap.axiom-intelligence-systems.com/api/ais-stations?me=1"` shows
   when OSAP last heard from it, how many ships it heard in the last hour, its uptime over 24 hours and how far out it hears.

## What OSAP does with your data

- It keeps only the newest report of each ship your station heard, for an hour, and checks it (real ship numbers, real positions,
  no impossible jumps).
- It never shows where your station is. OSAP's owner sees the position you gave; everyone else, including other hosts, sees at most
  a rough area name.
- Your station key, and nothing else, proves a post came from you. If a key leaks, OSAP replaces it and the old one stops at once.

## Good to know

- Posts are capped (one a minute is right; more often than every 15 seconds is refused) and sized for a busy port.
- Only ships are kept. Buoys, coast stations and handheld radios are left out.
- If your station stops, nothing breaks: OSAP marks the area as not watched rather than showing zero ships.

Host terms: see `HOST-TERMS-DRAFT.md` (a draft, not yet in force).
