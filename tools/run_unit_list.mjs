// Runs every test named in tests/unit.txt, one after another, and fails when any of them fails or is missing.
// Why a list and not a step in .github/workflows/check-index.yml: the merge bot's token may not touch workflow files, so a fix that
// added its own step there could never ride in a bundle (tools/bundle_merge.mjs) or be merged by the bot at all.
// Run: node tools/run_unit_list.mjs
import { readFileSync, existsSync } from "node:fs";
import { spawnSync } from "node:child_process";

/** The tests in the list, checked: only tests/<name>.test.mjs, each once, each there. */
export function readList(text, there = existsSync) {
  const list = text.split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("#"));
  const bad = [];
  if (!list.length) bad.push("the list is empty");
  list.forEach((f, i) => {
    if (!/^tests\/[\w.-]+\.test\.mjs$/.test(f)) bad.push("not a unit test path: " + f);
    else if (list.indexOf(f) !== i) bad.push("listed twice: " + f);
    else if (!there(f)) bad.push("no such file: " + f);
  });
  return { list, bad };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { list, bad } = readList(readFileSync("tests/unit.txt", "utf8"));
  for (const b of bad) console.log("::error file=tests/unit.txt::" + b);
  const failed = bad.length ? [] : list.filter((f) => { console.log("\n== " + f); return spawnSync(process.execPath, [f], { stdio: "inherit" }).status !== 0; });
  for (const f of failed) console.log(`::error file=${f}::${f} failed`);
  if (!bad.length) console.log(`\n${list.length - failed.length} of ${list.length} listed unit tests passed`);
  process.exit(bad.length || failed.length ? 1 : 0);
}
