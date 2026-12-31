# Cyber attack trail (rules `cyber-v1`)

Owner, 29 Dec 2026: "let's aim it towards being able to pattern out cyber attacks and such by following the trail."

Where: Data sets > Cyber and internet outages > Cyber attacks: follow the trail. Full plan.

## What it does

1. **Collects documents** every 6 hours (`refresh-cyber.yml`, `tools/refresh_cyber.mjs`): press, breach registers and filings, official advisories, security researchers, and companies' own status pages. The list, and what was left out and why, is in `tools/cyber_sources.json`. Headline, link and date are kept. An outlet's text may be read to find a flaw or a group's name and is never stored.
2. **Groups them into attack records** by the victim's name and date (45 days between documents).
3. **Marks traits** with fixed word rules: flaw used, supplier, attacker named, method, kind of victim. Every trait keeps the documents it was read from.
4. **Shows what attacks share**, closest first, with how common the trait is, the document on each side, and what does not match.

A person can do every step by hand: open the documents, read the names, and pick a trait to list the attacks that show it. No AI is used.

## What it never says

- Who did an attack. A group's name is what a document says.
- That two attacks are linked. A shared trait is a reason to check.
- That a record is one attack. Two attacks on one victim inside 45 days share a record. Coinbase in December 2026 is a real example: a supplier's breach and a theft of company funds, days apart.
- That nothing happened, when a source could not be read or a search finds nothing.

## When two attacks are listed as sharing something

One of these must hold: the same flaw, supplier or named attacker; one is the other's supplier; two weaker traits together, at least one a method; or one method shown by at most 5% of the attacks held, with the first documents within 30 days (marked "One shared trait only: weak on its own").

## What would make it lie

- A headline in a shape the rules do not know: the attack is missing, or joins no record. On 29 Dec 2026 about 4 in 10 of the 279 specialist headlines OSAP held named a victim the rules could read; most of the rest name none.
- Two organizations with the same name, or a company named by an ordinary word.
- "Keys, tokens or passwords stolen or reset" is also true of a company that reset its keys as a precaution.
- The registers cover California, Washington and SEC filers, so the United States is over-represented. The status pages are a hand-kept list.
- Newer weeks hold more press reports than older ones, so a rise at the right edge can be OSAP's own coverage.

The job stops red and publishes nothing when a planted attack (`tools/cyber_planted.mjs`) is not found, when no press feed or no register could be read, or when more than half the status pages fail.

## Sources and terms (checked 29 Dec 2026)

| Source | Terms |
|---|---|
| CISA exploited flaws catalog | CC0 |
| Have I Been Pwned breach list | CC BY 4.0, named on the page |
| MITRE ATT&CK groups | Commercial use allowed with MITRE's notice, shown on the page |
| CERT-FR | Licence Ouverte 2.0 |
| UK NCSC | Open Government Licence v3 |
| SEC EDGAR | U.S. Government work |
| California and Washington Attorney General lists | Public records; Washington's dataset names no license |
| Press, researchers, company status pages | Headline and link only |

Left out because their terms limit commercial use: Microsoft Security, Unit 42, Check Point Research, AWS bulletins, Huntress, SANS ISC, Cisco Talos. Left out because robots.txt or the site refuses: Securelist, CERT-EU, SentinelOne, justice.gov feeds, Okta and Perplexity status pages. Sensitive sites in Have I Been Pwned, and people who practice under their own name in the state registers, are not published.

## Locked features check

Read against `docs/LOCKED_FEATURES.md`: not locked. It arranges public reports that anyone can open. It holds no IP addresses, indicators, exploit code or links to it, leak-site links, or lists of systems still exposed, and it detects nothing itself. Adding any of those would need the check again.
