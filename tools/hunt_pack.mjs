// Reads and changes the Easter egg hunt's cases (tools/hunt_cases.mjs) and its tests' answers (tests/fixtures/hunt/answers.txt), which are
// packed so that this public repository does not show them to someone browsing it. Plain base64, to avoid spoilers, not security.
//   node tools/hunt_pack.mjs cases                 prints the cases as JSON
//   node tools/hunt_pack.mjs cases new.json        writes them back
//   node tools/hunt_pack.mjs answers [new.json]    the same for the tests' answers
// Each case has "open", the moment it opens (Fridays 00:00 UTC, 9 AM in Tokyo). After a change run node tests/hunt.test.mjs.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
const CAS = new URL("./hunt_cases.mjs", import.meta.url), ANS = new URL("../tests/fixtures/hunt/answers.txt", import.meta.url);
const un = (b) => JSON.parse(Buffer.from(b, "base64").toString("utf8")), pack = (o) => Buffer.from(JSON.stringify(o), "utf8").toString("base64");
export const answers = () => un(readFileSync(ANS, "utf8"));
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [what, file] = process.argv.slice(2);
  if (what !== "cases" && what !== "answers") { console.error("cases or answers?"); process.exit(2); }
  if (!file) console.log(JSON.stringify(what === "cases" ? un(/PACKED = "([^"]*)"/.exec(readFileSync(CAS, "utf8"))[1]) : answers(), null, 2));
  else { const o = JSON.parse(readFileSync(file, "utf8")); if (what === "cases") writeFileSync(CAS, '// The hunt\'s cases, packed: read or change them with tools/hunt_pack.mjs\nexport const PACKED = "' + pack(o) + '";\n'); else writeFileSync(ANS, pack(o) + "\n"); }
}
