// Reader for the DoD Section 1260H list as the Federal Register prints it (tools/fr1260h.mjs, used by
// tools/refresh_cnpresence.mjs). The fixture copies the layout quirks of the June 2026 notice (FR Doc 2026-11571):
// a company name on the line right after the previous basis bullet, and a basis bullet on the line right after its company,
// both with no blank line (COSCO SHIPPING and China Unicom were lost that way); a page break inside a subsidiary list;
// "Co., Ltd." and "SMIC, Americas" commas inside names; a bullet that
// runs on over a page break, and the "removed" list after the designations.
// Run from the repo root: node tests/presence_1260h.test.mjs
import { cleanFr, parse1260h, splitTop } from "../tools/fr1260h.mjs";

let fails = 0;
const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
const html = `<html><body><pre>
    The Deputy Secretary of Defense has determined that the following 
entities qualify for designation as \`\`Chinese military companies,'' and 
operate directly or indirectly in the United States in accordance with 
section 1260H:

Alpha Aviation Corporation of China, Ltd. (AAC) (and AAC 
subsidiaries: Align Test LLC, Alpha Airborne Systems Co., Ltd., Alpha 
Heavy Machinery Company Limited (Alpha Heavy), Beta Aircraft Industries 

[[Page 35190]]

(Group) Co., Ltd., and Gamma Design Institute)

    <bullet> AAC is directly owned and controlled by SASAC (Section 
1260H(g)(2)(B)(i)(I)).

    <bullet> AAC is a military-civil fusion contributor because it is 
affiliated with 

[[Page 35191]]

SASTIND (Section 1260H(g)(3)(B)).
China Test SHIPPING Corporation Limited (TS SHIPPING) (and TS 
SHIPPING subsidiaries: Test Ocean Shipping Company Ltd., TS SHIPPING 
(North America) Inc.)
    <bullet> TS SHIPPING is directly owned by SASAC (Section 
1260H(g)(2)(B)(i)(I)).

Semiconductor Test International Corporation (STIC) (and STIC 
subsidiaries: STIC Holdings Limited, STIC, Americas)

    <bullet> STIC is affiliated with MIIT (Section 1260H(g)(2)(B)(i)(I)).
    The Deputy Secretary of Defense has determined that the following 
previously listed entities should be removed from the most recent 
Section 1260H List announced on January 7, 2025:

Removed Example Co., Ltd.
</pre></body></html>`;
const { rows } = parse1260h(cleanFr(html));
const names = rows.map((r) => r.plain);
ok(rows.length === 3, "three listed companies: " + names.join(" | "));
ok(names.includes("China Test SHIPPING Corporation Limited"), "a company printed right after a bullet with no blank line is read");
ok(!names.some((n) => /Removed Example/.test(n)), "the removed list is not read as listed");
const a = rows.find((r) => /^Alpha Aviation/.test(r.plain));
ok(a && a.subs.length === 5, "page break inside the subsidiary list: five subsidiaries (" + (a && a.subs.join(" ; ")) + ")");
ok(a && a.subs.includes("Alpha Airborne Systems Co., Ltd.") && a.subs.includes("Beta Aircraft Industries (Group) Co., Ltd."), "\"Co., Ltd.\" stays inside one name across the page break");
ok(a && /SASAC/.test(a.basis) && /affiliated with SASTIND/.test(a.basis) && !/China Test SHIPPING/.test(a.basis), "both basis bullets kept, joined across the page break, next company not swallowed");
const t = rows.find((r) => /SHIPPING/.test(r.plain));
ok(t && t.subs.length === 2 && /directly owned by SASAC/.test(t.basis), "the recovered company keeps its subsidiaries and basis");
const st = rows.find((r) => /^Semiconductor Test/.test(r.plain));
ok(st && st.subs.join(" ; ") === "STIC Holdings Limited ; STIC, Americas", "\"STIC, Americas\" is one subsidiary");
ok(JSON.stringify(splitTop("A Co., Ltd., B (and C, D), and E Inc.")) === JSON.stringify(["A Co., Ltd.", "B (and C, D)", "E Inc."]), "splitTop keeps parentheses and suffixes");
let threw = false; try { parse1260h("no list here"); } catch { threw = true; }
ok(threw, "a page with no list is refused, not read as empty");
console.log(fails ? fails + " FAILED" : "all passed");
process.exit(fails ? 1 : 0);
