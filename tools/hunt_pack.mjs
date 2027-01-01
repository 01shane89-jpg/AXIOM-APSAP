// The Easter egg hunt's words and test answers, packed so that this public repository does not show the clues or their answers to someone
// browsing it. This is only to avoid spoilers: it is plain base64, not security.
//   node tools/hunt_pack.mjs clues                 prints the clues (assets/osap-hunt.js) as JSON
//   node tools/hunt_pack.mjs clues new.json        writes them back
//   node tools/hunt_pack.mjs answers [new.json]    the same for the tests' answers (tests/fixtures/hunt/answers.txt)
// After a change run node tests/hunt.test.mjs --make and put its line in OK in assets/osap-hunt.js.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
const HUNT = new URL("../assets/osap-hunt.js", import.meta.url), ANS = new URL("../tests/fixtures/hunt/answers.txt", import.meta.url), RE = /(unpack\(")([A-Za-z0-9+/=]*)("\))/;
const un = (b) => JSON.parse(Buffer.from(b, "base64").toString("utf8")), pack = (o) => Buffer.from(JSON.stringify(o), "utf8").toString("base64");
export const answers = () => un(readFileSync(ANS, "utf8"));
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [what, file] = process.argv.slice(2), src = readFileSync(HUNT, "utf8");
  if (what !== "clues" && what !== "answers") { console.error("clues or answers?"); process.exit(2); }
  if (!file) console.log(JSON.stringify(what === "clues" ? un(RE.exec(src)[2]) : answers(), null, 2));
  else { const o = JSON.parse(readFileSync(file, "utf8")); if (what === "clues") writeFileSync(HUNT, src.replace(RE, (m, a, b, c) => a + pack(o) + c)); else writeFileSync(ANS, pack(o) + "\n"); }
}
