// The standby's files: the same build as the live site (tools/netlify_build.mjs), with every owner-only file taken out.
//   node standby/build.mjs      writes _standby
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { LOCKED_ASSETS } from "../tools/locked.mjs";
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), ".."), out = path.join(root, "_standby");
if (spawnSync(process.execPath, ["tools/netlify_build.mjs"], { cwd: root, stdio: "inherit" }).status !== 0) process.exit(1);
fs.rmSync(out, { recursive: true, force: true }); fs.renameSync(path.join(root, "_site"), out);
for (const a of LOCKED_ASSETS) fs.rmSync(path.join(out, a.replace(/^\/+/, "")), { force: true });
console.log("standby: built without " + LOCKED_ASSETS.length + " owner-only files");
