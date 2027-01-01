# Betting-market watch (rules `bets-v1`)

Owner, 31 Dec 2026: "we need to monitor polymarket for indicators and analysis on leaked info and insider [trading]"; "lets add that to OSAP and we can compare major bets or bet clusters to what is happening in geopolitics".

Where: Data sets > Betting markets. Full plan.

## What it does

1. **Reads public trades** every 2 hours (`refresh-bets.yml`, `tools/refresh_bets.mjs`): every trade of $100 or more in the last 7 days on Polymarket's world-events markets. Markets that count words said, prices or ship transits are skipped.
2. **Marks three kinds of bet** by fixed rules (`tools/bets_lib.mjs`), only on outcomes priced from 2% to 40%:
   - **Large bet from a new account**: $5,000 or more, from an account whose first trade was at most 7 days earlier.
   - **Burst of new accounts**: 5 or more accounts at most 2 days old put $100 or more each on the same outcome within 48 hours, at least 3 times the pace of the days before. With less than 48 hours watched beforehand there is no pace to compare with, so nothing is marked.
   - **Very large bet**: $50,000 or more from an older account. Kept for context.
3. **Sets each beside the reports OSAP held**: headlines naming the same country and the same kind of event, from 3 days before the first bet to 3 days after the last. When the market names a country besides the United States, that country must be in the headline.
4. **Keeps the result**: marks stay 90 days, with whether the outcome came true. OSAP's own running count is shown once markets end.

A person can do every step by hand: open the market, sort its trades by size, open an account's page to see its first trade, and search the News for the days before. No AI is used.

## What it never says

- That information leaked, or that anyone broke a rule. A mark is a reason to look.
- Who is behind an account. An account is an address. No profile name is read into the file or shown, and OSAP does not try to work out who owns one.
- That a bet should be made. OSAP has no account, no wallet, places no bets and gives no betting advice.

## The test on past markets (31 Dec 2026)

Replayed day by day on 1,120 ended Yes/No markets about strikes, wars, ceasefires and leaders ($300,000 to $40 million traded each), with no look-ahead. `tools/bets_score.mjs` repeats it.

| Mark | Past marks (events) | Odds said | Came true | Difference |
|---|---|---|---|---|
| New account, $10,000 or more | 213 (69) | 26% | 48% | +22 points, ±15: better than the odds |
| New account, $5,000 to $10,000 | 254 (77) | 23% | 27% | +4, ±11: not shown |
| Burst of new accounts | 210 (118) | 21% | 23% | +3, ±7: not shown |
| Older account, $50,000 or more | 73 (23) | 24% | 27% | +4, ±20: not shown |

So only the first kind has beaten the odds, and about half of those were still wrong. The screen says this beside every mark. The rules were chosen on the same markets, so the first row may flatter them: OSAP's own running count is the fair test, from 31 Dec 2026 on: the first run read back 30 days, and some of those markets are in the test above. Leaving out every Cuba market gives the same picture for that row (26% against 47%).

A burst was seen before the US strike on Cuba of 28 Dec 2026. It began on 26 Dec at 0725Z, after 102 matching reports in the 48 hours before it. The screen would have said "Yes, heavily" under "Was it already in the news?".

## What would make it lie

- **The news got there first.** Most bursts follow headlines. The screen shows the count of matching reports before the first bet, and says so when it is high.
- **OSAP did not hold the report.** "No matching report" means none that OSAP holds. Social media is not read here.
- **A new account is not a new person**, and one person can open many accounts, which makes a crowd look bigger.
- **Hedges.** A large bet can offset another one OSAP cannot see.
- **Headline matching is by words.** Some matched reports are about something else, and some markets match none.
- **A few large events weigh heavily** in the test: 213 marks come from 69 events.

The job proves itself on every run: it stops red and writes nothing unless it finds its planted bets (`tools/bets_planted.mjs`), or when the markets or trades could not be read.

## Source and terms (read 31 Dec 2026)

| Source | Terms |
|---|---|
| Polymarket public data service (Gamma and Data API v2) | No key. The [developer pages](https://docs.polymarket.com) invite people to build on it. The [Terms of Use](https://polymarket.com/tos) (11 Aug 2026) forbid scraping with robots and forbid selling or passing on the data to capital-market firms and market data distributors without written agreement. How that applies to a paid product is not settled: owner's decision, recorded in the pull request |
| Headlines | Already held by OSAP. Headline, outlet and link only |

OSAP shows its own marks and a link to each market, not a copy of Polymarket's data. The job keeps well inside the published request limits and waits when asked to. A bill passed by Congress in December 2026 may close US markets on war and death; if it does, the number of markets drops and the job stops red under 200.

## Locked features check

Read against `docs/LOCKED_FEATURES.md`. The owner decided on 31 Dec 2026: "not locked". It arranges public trades and public headlines that anyone can open, detects nothing by sensor, and names no person. Adding anything that links an account to a person, a unit or a place would need the check again.
