// The WHO disease outbreak job (tools/refresh_more.mjs, ONLY=who) against a stand-in for WHO's server (no network). The stand-in
// does what the real one did from 25 Dec 2026: a request for 100 whole notices is a 500, a request that names its fields is answered
// with those fields and nothing else. Usage: node tests/who_outbreaks.test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url)), dir = fs.mkdtempSync(path.join(os.tmpdir(), "who-"));
fs.writeFileSync(path.join(dir, "who.mjs"), `
const day = (n) => new Date(Date.now() - n * 864e5).toISOString();
const row = (Title, n, UrlName) => ({ Title, PublicationDate: day(n), PublicationDateAndTime: day(n), DateCreated: day(n), UrlName, ItemDefaultUrl: "/" + UrlName, Response: "long text" });
const all = [row("Cholera - Kenya", 2, "2026-DON900"), row("Avian influenza - Viet Nam", 3, "2026-DON899"), row("Measles - Kenya", 500, "2025-DON100")];
globalThis.fetch = async (u) => {
  u = new URL(String(u));
  if (u.hostname !== "www.who.int") return new Response("not in this test", { status: 599 });
  const f = u.searchParams.get("$select");
  if (!f) return new Response("<!DOCTYPE html><title>404</title>", { status: 500 });
  return Response.json({ value: all.map((r) => Object.fromEntries(f.split(",").map((k) => { if (!(k in r)) throw new Error("no such field " + k); return [k, r[k]]; }))) });
};`);
fs.mkdirSync(path.join(dir, "data"));
for (const d of ["tools", "data/basemap", "index.html"]) fs.symlinkSync(path.join(root, d), path.join(dir, d));
const r = spawnSync(process.execPath, ["--import", path.join(dir, "who.mjs"), path.join(root, "tools/refresh_more.mjs")], { cwd: dir, env: { ...process.env, ONLY: "who" }, encoding: "utf8", timeout: 60000 });
const f = path.join(dir, "data/live/outbreaks.js");
assert.ok(fs.existsSync(f), "no outbreaks file was written:\n" + r.stdout + r.stderr);
const j = JSON.parse(fs.readFileSync(f, "utf8").replace(/^window\.\w+=/, "").replace(/;\s*$/, ""));
assert.equal(j.items.length, 2, "two notices in the last 365 days: " + r.stdout + r.stderr);
assert.deepEqual(j.items.map((i) => [i.title, i.ccs[0], i.link]), [
  ["Cholera - Kenya", "ke", "https://www.who.int/emergencies/disease-outbreak-news/item/2026-DON900"],
  ["Avian influenza - Viet Nam", "vn", "https://www.who.int/emergencies/disease-outbreak-news/item/2026-DON899"]]);
fs.rmSync(dir, { recursive: true, force: true });
console.log("who_outbreaks: ok");
