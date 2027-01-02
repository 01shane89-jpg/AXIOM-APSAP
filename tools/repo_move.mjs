// Points OSAP at another GitHub repository: node tools/repo_move.mjs <owner>/<name>
// Rewrites tools/repo_home.mjs and every file it lists in STATIC. Nothing is pushed; review and commit it as any change.
import fs from "node:fs";
import { REPO, SHAPE, STATIC, moved } from "./repo_home.mjs";

const to = process.argv[2] || "";
if (!SHAPE.test(to)) { console.error("usage: node tools/repo_move.mjs <owner>/<name>"); process.exit(1); }
for (const f of [...STATIC, "tools/repo_home.mjs"]) {
  const s = fs.readFileSync(f, "utf8"), t = moved(s, REPO, to);
  if (t !== s) { fs.writeFileSync(f, t); console.log("moved: " + f); }
}
