// Build the possible-explosions file (rules seis-v1, tools/seis_lib.mjs) from USGS ComCat's 7-day feed and EMSC's last 7 days.
// Writes <out>/seis.json; the workflow seals it for the owner (tools/seal_owner.mjs) before it leaves the job.
// A catalogue that fails is named in the file (down[]) and the other one is still used; both failing exits 1 so the
// previous file stays in place. Run: node tools/refresh_seis.mjs <outdir>
import { mkdir, writeFile } from "node:fs/promises";
import { build, fromUsgs, fromEmsc, USGS_WEEK, EMSC_URL, KEEP_DAYS } from "./seis_lib.mjs";
import { clientFor } from "./client_name.mjs";
const out = process.argv[2] || "/tmp/seis-out";
async function get(u) {
  const ac = new AbortController(), t = setTimeout(() => ac.abort(), 60e3);
  try { const r = await fetch(u, { signal: ac.signal, headers: { "user-agent": clientFor(u) } }); if (!r.ok) throw new Error("HTTP " + r.status); return await r.json(); }
  finally { clearTimeout(t); }
}
const now = Date.now(), down = [];
let us = [], em = [];
try { us = (await get(USGS_WEEK)).features.map(fromUsgs).filter(Boolean); } catch (e) { down.push("usgs: " + e.message); }
try { em = (await get(EMSC_URL(new Date(now - KEEP_DAYS * 864e5).toISOString().slice(0, 19)))).features.map(fromEmsc).filter(Boolean); } catch (e) { down.push("emsc: " + e.message); }
if (!us.length && !em.length) { console.error("both catalogues failed: " + down.join("; ")); process.exit(1); }
const j = build(us, em, now);
j.down = down; j.read = { usgs: us.length, emsc: em.length };
await mkdir(out, { recursive: true });
await writeFile(out + "/seis.json", JSON.stringify(j));
console.log(`seis: read usgs ${us.length}, emsc ${em.length}; checked ${j.checked}; listed ${j.items.length} (${j.typed} typed by the network, ${j.flagged} by the clues)` + (down.length ? "; down: " + down.join("; ") : ""));
