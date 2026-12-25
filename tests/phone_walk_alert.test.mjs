// Unit checks for the phone walk's alert (tools/phone_walk_alert.mjs): which pull request is named and what is said.
import { message, shippedLast, shippedWith } from "../tools/phone_walk_alert.mjs";
let fails = 0; const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
const prs = [{ number: 1, merged_at: "2026-12-21T07:00:00Z" }, { number: 3, merged_at: "2026-12-21T09:30:00Z" }, { number: 2, merged_at: "2026-12-21T07:50:00Z" }, { number: 4, merged_at: null }];
ok(shippedLast(prs, "2026-12-21T08:00:31Z").number === 2, "the last one merged before the build is named, not a later merge or a closed one");
ok(shippedLast(prs, "2026-12-20T00:00:00Z") === null && shippedLast(prs, "") === null, "nothing shipped before the build, or no build time: none is named");
const at = (number, merged_at) => ({ number, merged_at });
ok(shippedWith([at(1, "2026-12-25T05:00:00Z"), at(2, "2026-12-25T05:00:03Z"), at(3, "2026-12-25T04:00:00Z"), at(4, null)], at(2, "2026-12-25T05:00:03Z")).join() === "1" && !shippedWith([at(1, "2026-12-25T05:00:00Z")], null).length, "the others of one bundle are named with it, earlier merges are not");
const red = message({ partial: false, rows: [{ step: "a", pass: true }, { step: "Today settles", pass: false, detail: "80 redraws" }] }, 2);
ok(red.alert && red.body === "Today settles (80 redraws)\nShipped last: PR 2" && red.lines.length === 1, "a failed step is named with its measure and the pull request");
ok(message(null, null).alert, "a walk that stopped before writing its result still alerts");
ok(!message({ partial: true, rows: [{ step: "a", pass: true }] }, 2).alert, "no account set: no phone alert (the run itself is red)");
ok(message({ partial: true, rows: [{ step: "a", pass: false }] }, 2).alert, "no account set and a signed-out step failed: alert");
console.log(fails ? fails + " FAILED" : "all passed"); process.exit(fails ? 1 : 0);
