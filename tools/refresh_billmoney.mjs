// Refresh of the money trail (tools/billmoney_lib.mjs): committee money to each current member of Congress this two-year cycle,
// from the FEC bulk files (keyless, U.S. Government work) and the members list of the congress-legislators project (public domain).
// Downloads the cycle's committee-to-candidate file (pas2, about 10 MB zipped) and committee master (cm), unpacks them with the
// system's unzip, and writes data/live/congress/money.json. Runs at most every EVERY_H hours (FORCE=1 to run anyway); the FEC
// rebuilds these files about once a week, so a daily look is plenty.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { readCommittees, addGifts, readMembers, memberRecords, cycleOf, TOP_N } from "./billmoney_lib.mjs";

const UA = "AXIOM-OSAP/1.0 (open-source situational awareness; +https://01shane89-jpg.github.io/AXIOM-APSAP/)";
const EVERY_H = 20, FEC = "https://www.fec.gov/files/bulk-downloads/";
const MEMBERS = "https://unitedstates.github.io/congress-legislators/legislators-current.json";
const OUT = "data/live/congress/money.json", now = new Date(), cycle = cycleOf(now), yy = String(cycle).slice(2);
const stamp = now.toISOString().slice(0, 16).replace("T", " ") + "Z";

async function get(url, as, timeout = 180000) {
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), timeout);
  try {
    const r = await fetch(url, { headers: { "user-agent": UA }, signal: ctl.signal });
    if (!r.ok) throw new Error("HTTP " + r.status + " " + url);
    return as === "json" ? await r.json() : Buffer.from(await r.arrayBuffer());
  } finally { clearTimeout(t); }
}
const old = (() => { try { return JSON.parse(fs.readFileSync(OUT, "utf8")); } catch { return null; } })();
if (!process.env.FORCE && old && old.asof && (now - Date.parse(old.asof.replace(" ", "T"))) / 36e5 < EVERY_H) { console.log("bill money: kept, read", old.asof); process.exit(0); }

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "fec-"));
async function unzipped(name, inner) {
  const zip = path.join(tmp, name);
  fs.writeFileSync(zip, await get(FEC + cycle + "/" + name, "buf"));
  execFileSync("unzip", ["-q", "-o", zip, inner, "-d", tmp], { stdio: "ignore" });
  return fs.readFileSync(path.join(tmp, inner), "latin1");
}
try {
  const members = readMembers(await get(MEMBERS, "json"));
  const want = new Set(Object.values(members).flatMap((m) => m.fec));
  const committees = readCommittees(await unzipped("cm" + yy + ".zip", "cm.txt"));
  const gifts = {}, n = addGifts(gifts, await unzipped("pas2" + yy + ".zip", "itpas2.txt"), want);
  const recs = memberRecords(members, gifts, committees);
  const nm = Object.keys(recs).length, withMoney = Object.values(recs).filter((r) => r.nc).length;
  if (nm < 400 || withMoney < 200) throw new Error("too few members (" + nm + ") or members with committee money (" + withMoney + "); kept the last file");
  const out = { asof: stamp, cycle, top: TOP_N,
    src: "FEC bulk files pas2" + yy + " (contributions from committees to candidates) and cm" + yy + " (committee master), fec.gov; members from the congress-legislators project",
    note: "Direct contributions (FEC types 24K and 24Z) from committees to each member's campaign in the " + (cycle - 1) + "-" + cycle + " cycle, refunds netted. Not tied to any bill. Money from individual people is not included.",
    members: recs };
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  // one member per line, so a refresh that changes one member changes one line
  const body = "{" + ["asof", "cycle", "top", "src", "note"].map((k) => JSON.stringify(k) + ":" + JSON.stringify(out[k])).join(",") + ",\"members\":{\n" +
    Object.keys(recs).sort().map((b) => JSON.stringify(b) + ":" + JSON.stringify(recs[b])).join(",\n") + "\n}}\n";
  // written on every run (at most once in EVERY_H hours) so asof says when the FEC files were last read
  const same = old && JSON.stringify(old.members) === JSON.stringify(recs);
  fs.writeFileSync(OUT, body);
  if (process.env.SAMPLE) for (const b of Object.keys(recs).slice(0, 3)) console.log("sample", b, JSON.stringify(recs[b]).slice(0, 400));
  console.log("bill money:", Buffer.byteLength(body), "bytes;", nm, "members,", withMoney, "with committee money;", n.kept, "of", n.read, "lines counted;", same ? "same records, new read time" : "records changed", OUT);
} catch (e) { console.log("bill money: failed (" + e.message + ")"); process.exitCode = 0; }
finally { fs.rmSync(tmp, { recursive: true, force: true }); }
