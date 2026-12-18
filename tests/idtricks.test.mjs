// Identity tricks, rules idtrick-v1 (tools/idtricks_lib.mjs, the air and ship sweeps, assets/osap-idtricks.js): each trick fires,
// the innocent look-alikes do not, the identity memory, keeping events, the planted case and its control, the ship sweep writes
// ids.json, the lock, and the page escapes what sources send. Run: node tests/idtricks.test.mjs
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import { spawnSync, execFileSync } from "node:child_process";
import * as I from "../tools/idtricks_lib.mjs";
import { LOCKED, lockedAsset, lockedLive, GRANTABLE, featureOf } from "../tools/locked.mjs";

let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
const T = 1797230000;
const row = (h, cs, la, lo, alt, t, src = 0, fl = 0) => [h, cs, null, "B738", null, la, lo, alt, 450, 90, t, src, null, null, fl];
const M = (...rs) => new Map(rs.map((x) => [x[0], x]));

/* ---------- aircraft ---------- */
{
  const two = I.airSweep([row("a00020", "X1", 25, 55, 33000, T, 0), row("a00020", "X1", 26.5, 56.5, 33000, T + 30, 1)], null, null, T + 40, ["adsb.lol", "OpenSky"]);
  ok(two.length === 1 && two[0].k === "two_places" && two[0].nm > 100 && two[0].a[3] === "adsb.lol" && two[0].b[3] === "OpenSky", "aircraft: one address at two places 30 s apart is flagged, with each source named");
  ok(I.airSweep([row("a00020", "X1", 25, 55, 33000, T), row("a00020", "X1", 25.2, 55.2, 33000, T + 30, 1)], null, null, T).length === 0, "aircraft: two sources a few miles apart (normal lag) are not flagged");
  ok(I.airSweep([row("a00020", "X1", 25, 55, 33000, T), row("a00020", "X1", 27, 57, 33000, T + 30, 1, 2)], null, null, T).length === 0, "aircraft: an MLAT position is never one of the two places");
  ok(I.airSweep([row("a00020", "X1", 25, 55, 33000, T), row("a00020", "X1", 27, 57, 33000, T + 600, 1)], null, null, T).length === 0, "aircraft: positions ten minutes apart are not 'at once'");
  const jump = I.airSweep([], M(row("a00021", "J1", 30, 50, 35000, T)), M(row("a00021", "J1", 33, 55, 35000, T + 300)), T + 300);
  ok(jump.length === 1 && jump[0].k === "jump" && jump[0].kt > 1300, "aircraft: a move faster than any aircraft between sweeps is a jump (" + (jump[0] && jump[0].kt) + " kt)");
  ok(I.airSweep([], M(row("a00021", "J1", 30, 50, 35000, T)), M(row("a00021", "J1", 30.5, 51, 35000, T + 600)), T).length === 0, "aircraft: an ordinary move is not a jump");
  const cs = I.airSweep([], M(row("a00022", "ABC1", 30, 50, 35000, T)), M(row("a00022", "XYZ2", 30, 50.5, 35000, T + 300)), T);
  ok(cs.length === 1 && cs[0].k === "cs_change" && cs[0].from === "ABC1" && cs[0].to === "XYZ2", "aircraft: a call sign changed in the air is flagged with from and to");
  ok(I.airSweep([], M(row("a00022", "ABC1", 30, 50, 3000, T)), M(row("a00022", "XYZ2", 30, 50.1, 3000, T + 300)), T).length === 0, "aircraft: a call sign change below 10,000 ft (on approach or the ground) is not flagged");
  ok(I.airSweep([], M(row("a00022", null, 30, 50, 35000, T)), M(row("a00022", "XYZ2", 30, 50.5, 35000, T + 300)), T).length === 0, "aircraft: a call sign appearing from blank is not a change");
  ok(I.airSweep([], M(row("a00022", "ABC1", 30, 50, 35000, T)), M(row("a00022", "XYZ2", 30, 55, 35000, T + 3600)), T).length === 0, "aircraft: a change after a long gap between sweeps is not flagged (not mid-trip as seen)");
  ok(I.airSweep([row("ZZZZZZ", "Q", 1, 1, 1, T), row("~abc12", "Q", 5, 5, 1, T)], null, null, T).length === 0, "aircraft: non-ICAO addresses are ignored");
}

/* ---------- ships ---------- */
{
  const f = (mmsi, la, lo, t, name = "", imo = "", src = "a") => ({ mmsi, la, lo, t: t * 1000, name, imo, src });
  const mem = {};
  const two = I.shipSweep([f("230000001", 60, 25, T, "SHIP A"), f("230000001", 60, 26, T + 120, "SHIP A", "", "b")], mem, (T + 200) * 1000);
  ok(two.length === 1 && two[0].k === "two_places" && two[0].km > 40, "ships: one MMSI 55 km apart two minutes later is flagged");
  ok(I.shipSweep([f("230000002", 60, 25, T), f("230000002", 60, 25.05, T + 120, "", "", "b")], {}, T * 1000).length === 0, "ships: two sources 3 km apart are not flagged");
  ok(I.shipSweep([f("230000003", 60, 25, T), f("230000003", 60, 26, T + 4 * 3600)], {}, T * 1000).length === 0, "ships: far apart hours later is not 'at once'");
  ok(I.shipSweep([f("123456789", 60, 25, T), f("123456789", 61, 26, T + 60)], {}, T * 1000).length === 0, "ships: non-ship MMSIs (not 2 to 7) are ignored");
  const m2 = {};
  I.shipSweep([f("230000004", 60, 25, T, "Nordic  Star", "9111111")], m2, T * 1000);
  ok(I.shipSweep([f("230000004", 60, 25.1, T + 3600, "NORDIC STAR", "9111111")], m2, (T + 3600) * 1000).length === 0, "ships: the same name in other spacing or case is not a change");
  const ch = I.shipSweep([f("230000004", 60, 25.2, T + 7200, "SEA WOLF", "9222222")], m2, (T + 7200) * 1000);
  ok(ch.length === 1 && ch[0].k === "id_change" && ch[0].changes.length === 2 && ch[0].changes[0][1] === "NORDIC STAR", "ships: renamed and IMO changed on one MMSI, both listed");
  ok(I.shipSweep([f("230000004", 60, 25.2, T + 9 * 86400, "OTHER", "")], m2, (T + 9 * 86400) * 1000).length === 0, "ships: an identity older than 7 days is forgotten, not compared");
  const m3 = {};
  I.shipSweep([f("230000005", 60, 25, T, "A", "9333333")], m3, T * 1000);
  const two2 = I.shipSweep([f("230000006", 55, 20, T + 600, "B", "9333333")], m3, (T + 600) * 1000);
  ok(two2.length === 1 && two2[0].k === "imo_two_mmsi" && two2[0].others[0][0] === "230000005", "ships: one IMO from two MMSIs is flagged, naming the other");
  // idtrick-v2: a pair is flagged once, not again every sweep while both stay heard (the noise seen once Open Waters joined)
  ok(I.shipSweep([f("230000005", 60, 25, T + 900, "A", "9333333")], m3, (T + 900) * 1000).filter((e) => e.k === "imo_two_mmsi").length === 0, "ships: the same IMO pair heard again is not flagged a second time");
  ok(I.shipSweep([f("230000006", 55, 20, T + 1500, "B", "9333333"), f("230000005", 60, 25, T + 1500, "A", "9333333")], m3, (T + 1500) * 1000).filter((e) => e.k === "imo_two_mmsi").length === 0, "ships: both MMSIs heard in the same later sweep: still not flagged again");
  const third = I.shipSweep([f("230000007", 50, 10, T + 2100, "C", "9333333")], m3, (T + 2100) * 1000).filter((e) => e.k === "imo_two_mmsi");
  ok(third.length === 1 && third[0].others.length === 2, "ships: a third MMSI on that IMO is a new pair and is flagged, naming both others");
  ok(I.shipSweep([f("230000005", 60, 25, T + 8 * 86400, "A", "9333333"), f("230000006", 55, 20, T + 8 * 86400, "B", "9333333")], m3, (T + 8 * 86400) * 1000).filter((e) => e.k === "imo_two_mmsi").length === 1, "ships: a pair reported over 7 days ago can be flagged again");
  const pad = {};
  I.shipSweep([f("230000008", 60, 25, T, "TSIRKON", "")], pad, T * 1000);
  ok(I.shipSweep([f("230000008", 60, 25, T + 300, "TSIRKON 0", "")], pad, (T + 300) * 1000).length === 0 && I.shipSweep([f("230000008", 60, 25, T + 600, "TSIRKON@@@", "")], pad, (T + 600) * 1000).length === 0, "ships: AIS name padding from another source ('TSIRKON 0', 'TSIRKON@@@') is not a rename");
  const num = {};
  I.shipSweep([f("230000009", 60, 25, T, "MSC 10", "")], num, T * 1000);
  ok(I.shipSweep([f("230000009", 60, 25, T + 300, "MSC 1", "")], num, (T + 300) * 1000).filter((e) => e.k === "id_change").length === 1, "ships: a real number change at the end of a name ('MSC 10' to 'MSC 1') is still a rename");
}

/* ---------- keeping ---------- */
{
  const e = (t, id) => ({ k: "jump", kind: "air", id, t });
  const k = I.keep([e(T - 80 * 3600, "a"), e(T, "b")], [e(T, "b"), e(T + 10, "c")], T + 10);
  ok(k.length === 2 && k[0].id === "c" && k[1].id === "b", "keep: repeats dropped, older than 72 h dropped, newest first");
}

/* ---------- planted case ---------- */
{
  const p = I.proof();
  ok(p.ok && Object.values(p.fired).every(Boolean) && p.control_flags === 0 && p.extra === 0, "planted case: all six tricks fire, the control flags nothing " + JSON.stringify(p.fired));
  const r = spawnSync(process.execPath, ["tools/idtricks_proof.mjs"], { encoding: "utf8" });
  ok(r.status === 0 && /fired/.test(r.stdout), "tools/idtricks_proof.mjs exits 0 when it fires");
  // a rule that loses a trick fails the planted case
  const src = fs.readFileSync("tools/idtricks_lib.mjs", "utf8").replace("export const TWO_AIR_NM = 60", "export const TWO_AIR_NM = 6000");
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "idt-")); fs.writeFileSync(path.join(tmp, "lib.mjs"), src);
  const B = await import(path.join(tmp, "lib.mjs"));
  ok(!B.proof().ok && !B.proof().fired.air_two_places, "planted case: a broken threshold fails it");
  fs.rmSync(tmp, { recursive: true, force: true });
}

/* ---------- the ship sweep writes ids.json (offline: sold version, nothing asked) ---------- */
{
  const { SANC_SCHEMA } = await import("../tools/vessel_sanctions.mjs");
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "idt-ds-")), prev = path.join(tmp, "prev"), out = path.join(tmp, "out");
  fs.mkdirSync(prev);
  fs.writeFileSync(path.join(prev, "sanctions.json"), JSON.stringify({ schema: SANC_SCHEMA, built: new Date().toISOString(), vessels: [] }));
  const old = { schema: I.SCHEMA, events: [{ k: "id_change", kind: "sea", id: "230000009", t: Math.round(Date.now() / 1000) - 3600, changes: [["name", "A", "B"]] }] };
  fs.writeFileSync(path.join(prev, "ids.json"), JSON.stringify(old));
  const r = spawnSync(process.execPath, ["tools/refresh_darkships.mjs", out, prev], { encoding: "utf8", env: { ...process.env, OPENWATERS_TOKEN: "", AISHUB_KEY: "", OSAP_COMMERCIAL: "true", OWNER_ONLY_SWEEP: "0", DARKSHIPS_SOURCES: "openwaters" }, timeout: 60000 });
  let j = null; try { j = JSON.parse(fs.readFileSync(path.join(out, "ids.json"), "utf8")); } catch (e) {}
  const st = JSON.parse(fs.readFileSync(path.join(out, "state.json"), "utf8"));
  ok(r.status === 0 && j && j.schema === I.SCHEMA && j.proof.ok && j.events.length === 1 && j.events[0].id === "230000009", "ship sweep: ids.json written with the planted-case result, earlier events kept");
  ok(st.idt && typeof st.idt === "object", "ship sweep: the identity memory is kept in the job's state");
  ok(/identity tricks \(idtrick-v2\): 0 new, 1 kept; planted case fired/.test(r.stdout) && !/230000009/.test(r.stdout), "ship sweep log: counts only");
  fs.rmSync(tmp, { recursive: true, force: true });
}
{
  const r = spawnSync(process.execPath, ["--check", "tools/refresh_air.mjs"], { encoding: "utf8" });
  const src = fs.readFileSync("tools/refresh_air.mjs", "utf8");
  ok(r.status === 0 && /RAW\.push\(x\.slice\(\)\)/.test(src) && /idtricks\.airSweep\(RAW, prevRows, seen, nowS/.test(src) && /"ids\.json"/.test(src), "air sweep: keeps every raw row and writes ids.json");
  const wf = fs.readFileSync(".github/workflows/refresh-air.yml", "utf8"), wd = fs.readFileSync(".github/workflows/refresh-darkships.yml", "utf8");
  ok(/gnss-state\.json ids\.json[\w. -]* 2>\/dev\/null\)/.test(wf) && /seal_owner\.mjs" darkships\.json state\.json ids\.json/.test(wd) && /--check darkships\.json state\.json ids\.json/.test(wd), "both jobs seal ids.json before it is pushed");
  ok(/idtricks_proof\.mjs \|\| touch \/tmp\/la\/ids-red/.test(wf) && /idtricks_proof\.mjs \|\| touch \/tmp\/ds\/ids-red/.test(wd) && /ids-red \]; then .*exit 1/.test(wf) && /ids-red \]; then .*exit 1/.test(wd), "both jobs go red when the planted case does not fire");
}

/* ---------- lock ---------- */
{
  const f = LOCKED.find((x) => x.id === "idtricks");
  ok(f && f.groups.length === 0 && !GRANTABLE.includes("idtricks"), "locked feature idtricks: owner only, no group, not grantable");
  ok(lockedAsset("assets/osap-idtricks.js") && lockedLive("live-air", "ids.json") && lockedLive("live-ais", "ids.json"), "the app file and both ids.json files are locked");
  ok(featureOf("locked/live-air/ids.json") === "idtricks" && featureOf("locked/live-ais/ids.json") === "idtricks", "an airdark grant does not reach ids.json (its own feature)");
}

/* ---------- the page escapes ---------- */
{
  const els = {};
  const ctx = { console, Date, JSON, Math, Promise, setTimeout, clearTimeout, setInterval, clearInterval, location: { search: "" }, localStorage: { getItem: () => null, setItem: () => {} } };
  ctx.document = { getElementById: (id) => els[id] || null, querySelector: () => null, addEventListener: () => {}, createElement: () => ({ addEventListener() {}, set innerHTML(v) { this.h = v; } }) };
  ctx.window = ctx; vm.createContext(ctx);
  vm.runInContext(fs.readFileSync("assets/osap-idtricks.js", "utf8"), ctx);
  ok(!!ctx.OSAP_IDTRICKS && ctx.OSAP_IDTRICKS.list().length === 0, "page: loads with no map and shows nothing before the files load");
  const src = fs.readFileSync("assets/osap-idtricks.js", "utf8");
  ok(/proofOk\(d\)\) d\.events/.test(src) && /planted case did not fire in the last run, so its events are not shown/.test(src), "page: events are shown only when the planted case fired");
  ok(!/innerHTML = [^;]*e\.(cs|name|id)\b(?!\))/.test(src) && (src.match(/esc\(e\.(cs|name)/g) || []).length >= 2, "page: names and call signs go through esc()");
}

console.log(fails ? fails + " FAILED" : "ALL PASS");
process.exit(fails ? 1 : 0);
