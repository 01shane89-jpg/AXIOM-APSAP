// Free sources on the owner's account, part 2 (docs/LOCKED_FEATURES.md, "Free sources on the owner's account"; Shane 16 Dec
// 2026). The paid version's refresh jobs take non-commercial (nc) records out before they commit (tools/nc_strip.mjs). The
// owner's account is not sold, so the owner job (.github/workflows/refresh-ownerfree.yml) builds those layers again in its own
// checkout, with nothing stripped, and this script keeps a sealed copy of every file that holds nc records:
//   node tools/owner_twin.mjs --out <dir> [--prev <dir>] <file|dir>...
// - A file goes in when the nc sweep would change or delete it (an nc record in it, or the whole file is from an nc source). When a
//   layer's index.json is itself nc (nc_strip deletes that whole folder, e.g. OpenAIP airspace, Ookla coverage), every file in
//   the folder goes in with it.
// - Each copy is sealed for the owner key (tools/seal_owner.mjs; needs no secret) at the same path under <dir>. A file whose
//   content did not change keeps its sealed copy from --prev (the branch's last push), so an unchanged layer pushes nothing new.
// - <dir>/_manifest.json (plain) lists the paths and when they were built; netlify/edge-functions/osap-data.js serves a listed
//   path's sealed copy, opened, to the owner's account only, and the public file to everyone else.
// - Never: a file from a source whose terms bar company use even internally (DENY: OpenSky, SIPRI). Finding one is an error, so a
//   wrong job setting cannot publish it even sealed.
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { parseData, collectIds, stripText } from "./nc_strip.mjs";
import { sealFiles } from "./seal_owner.mjs";

export const SCHEMA = "osap-ownerfree/1";
export const MANIFEST = "_manifest.json";
/** Sources kept off even on the owner's account (their terms bar company use even internally; licence ledger, 16 Dec 2026). */
export const DENY = [
  { re: /(^|\/)milref\/sipri\//i, why: "SIPRI (internal business tools count as commercial use)" },
  { re: /opensky-network\.org|"(?:id|f|feed|src)":"opensky"/i, why: "OpenSky Network (any for-profit use, even internal, needs a written licence)" },
];
const isNc = (v) => !!v && typeof v === "object" && !Array.isArray(v) && v.nc === true;

function walk(p, acc = []) {
  if (!fs.existsSync(p)) return acc;
  if (fs.statSync(p).isDirectory()) for (const e of fs.readdirSync(p).sort()) walk(path.join(p, e), acc);
  else if (/\.(js|json|geojson)$/.test(p)) acc.push(p);
  return acc;
}
const rel = (f) => path.relative(process.cwd(), path.resolve(f)).split(path.sep).join("/");

/** The files under paths that hold nc records (relative to the working directory), and the reason a denied one was found. */
export function twinList(paths) {
  const all = [...new Set(paths.flatMap((p) => walk(p)))];
  const ids = new Set();
  for (const f of all) {
    const t = fs.readFileSync(f, "utf8");
    if (!/"nc":\s*true/.test(t)) continue;
    const p = parseData(t);
    if (p && !isNc(p.value) && !(p.value && isNc(p.value.source))) collectIds(p.value, ids);
  }
  const out = new Set();
  for (const f of all) {
    const t = fs.readFileSync(f, "utf8");
    const r = stripText(t, new Set(ids));
    if (!r || !r.removed) continue;
    if (r.drop && path.basename(f) === "index.json") walk(path.dirname(f)).forEach((x) => out.add(rel(x)));
    else out.add(rel(f));
  }
  const list = [...out].sort(), denied = [];
  for (const f of list) {
    const head = fs.readFileSync(f, "utf8").slice(0, 200000);
    for (const d of DENY) if (d.re.test(f) || d.re.test(head)) denied.push(f + ": " + d.why);
  }
  return { list, denied };
}

/** Copies and seals the twins into out; returns the manifest. prevDir: the branch's last push, to keep unchanged copies. */
export async function writeTwins(list, out, { prevDir = null, built = new Date().toISOString(), pub = undefined } = {}) {
  fs.mkdirSync(out, { recursive: true });
  const files = [];
  for (const f of list) {
    const dest = path.join(out, f);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(f, dest);
    files.push(dest);
  }
  const prev = prevDir ? (f) => { const p = path.join(prevDir, path.relative(out, f)); try { return fs.readFileSync(p, "utf8"); } catch (e) { return null; } } : null;
  await sealFiles(files, pub, { prev });
  const manifest = { schema: SCHEMA, built, files: list };
  fs.writeFileSync(path.join(out, MANIFEST), JSON.stringify(manifest));
  return manifest;
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) {
  const args = process.argv.slice(2), take = (k) => { const i = args.indexOf(k); return i < 0 ? null : args.splice(i, 2)[1]; };
  const out = take("--out"), prevDir = take("--prev");
  if (!out || !args.length) { console.error("usage: node tools/owner_twin.mjs --out <dir> [--prev <dir>] <file|dir>..."); process.exit(2); }
  const { list, denied } = twinList(args);
  if (denied.length) { console.error("owner_twin: refused, a source that stays off even on the owner's account:\n" + denied.join("\n")); process.exit(1); }
  const m = await writeTwins(list, out, { prevDir });
  console.log("owner_twin: " + m.files.length + " files sealed for the owner's account into " + out);
}
