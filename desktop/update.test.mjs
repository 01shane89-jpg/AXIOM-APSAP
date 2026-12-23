// Unit checks for update.js helpers that need no Electron window: node update.test.mjs (from desktop/).
// update.js requires "electron" at load, so a tiny stand-in is put in the module cache first.
import { createRequire } from "node:module";
import assert from "node:assert/strict";
const require = createRequire(import.meta.url);
require.cache[require.resolve("electron")] = { exports: { app: {}, dialog: {}, shell: {}, net: {} } };
const { newer, feedVersion, downloadFile, guarded } = require("./update.js");

let n = 0;
const t = (name, fn) => { fn(); n++; console.log(`PASS ${name}`); };

t("newer: higher patch/minor/major", () => {
  assert.equal(newer("0.1.3", "0.1.2"), true);
  assert.equal(newer("0.2.0", "0.1.9"), true);
  assert.equal(newer("1.0.0", "0.9.9"), true);
  assert.equal(newer("0.1.10", "0.1.9"), true);
});
t("newer: same or older is not newer", () => {
  assert.equal(newer("0.1.2", "0.1.2"), false);
  assert.equal(newer("0.1.1", "0.1.2"), false);
});
t("newer: a pre-release sorts before its release", () => {
  assert.equal(newer("0.1.3-preview.1", "0.1.3"), false);
  assert.equal(newer("0.1.3", "0.1.3-preview.1"), true);
});
t("feedVersion reads electron-builder's latest.yml", () => {
  assert.equal(feedVersion("version: 0.1.3\nfiles:\n  - url: AXIOM-OSAP-Windows.exe\n    sha512: abc\n"), "0.1.3");
  assert.equal(feedVersion("version: '0.2.0-preview.1'\npath: x\n"), "0.2.0-preview.1");
  assert.equal(feedVersion("<html>not found</html>"), null);
  assert.equal(feedVersion(""), null);
});
t("downloadFile picks the installer for this computer", () => {
  assert.equal(downloadFile("darwin", "arm64"), "AXIOM-OSAP-Mac-Apple-silicon.dmg");
  assert.equal(downloadFile("darwin", "x64"), "AXIOM-OSAP-Mac-Intel.dmg");
  assert.equal(downloadFile("win32", "x64"), "AXIOM-OSAP-Windows.exe");
  assert.equal(downloadFile("linux", "x64"), "AXIOM-OSAP-Linux.deb");
});
// Protected mode: nothing is fetched unless the OSAP page clearly says it is off
const page = (v, url = "https://osap.test/", loading = false) => ({ isDestroyed: () => false, webContents: { isLoading: () => loading, getURL: () => url, executeJavaScript: async () => v } });
for (const [name, win, runs, asks] of [["off: checks", page("off"), 1, 0], ["on: no check, no early retry", page("on"), 0, 0], ["storage unreadable: no check, asks again", page(""), 0, 1],
  ["page still loading: no check, asks again", page("off", "https://osap.test/", true), 0, 1], ["offline page: no check, asks again", page("off", "file:///offline.html"), 0, 1], ["no window: no check, asks again", null, 0, 1]]) {
  let ran = 0, again = 0;
  await guarded(async () => { ran++; }, () => win, "https://osap.test", () => { again++; });
  t("Protected mode " + name, () => assert.deepEqual([ran, again], [runs, asks]));
}
console.log(`all ${n} passed`);
