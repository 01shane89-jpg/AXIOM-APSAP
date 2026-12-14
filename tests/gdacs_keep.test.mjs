import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { readPrevGdacs, keepFailedTypes } from "../tools/gdacs_keep.mjs";
const NOW = Date.parse("2026-12-14T20:28:00Z");

const prev = { asof: "2026-12-14 20:12Z", events: [
  { id: "TC-1-1", type: "TC", name: "Storm A", track: [[1, 2]] }, { id: "DR-2-1", type: "DR", name: "Drought B" },
  { id: "FL-3-1", type: "FL", name: "Flood C" }, { id: "WF-4-1", type: "WF", name: "Fire D" }] };

// 14 Dec 2026 20:28Z: TC, DR and WF timed out, FL and VO answered with nothing; the old TC, DR and WF alerts stay
let events = [];
assert.deepEqual(keepFailedTypes(events, ["TC", "DR", "WF"], prev, NOW), ["TC", "DR", "WF"]);
assert.deepEqual(events.map((e) => e.id), ["TC-1-1", "DR-2-1", "WF-4-1"]);
assert.deepEqual(events[0].track, [[1, 2]], "a kept cyclone keeps its track");
assert.equal(events[0].keptSince, "2026-12-14 20:12Z", "a kept event says since when");

// kept again on the next failure, it still counts from the first time; after 24 h it is dropped
let later = [];
assert.deepEqual(keepFailedTypes(later, ["TC"], { asof: "2026-12-15 10:00Z", events }, Date.parse("2026-12-15T10:00:00Z")), ["TC"]);
assert.equal(later[0].keptSince, "2026-12-14 20:12Z");
later = [];
assert.deepEqual(keepFailedTypes(later, ["TC"], { asof: "2026-12-15 21:00Z", events }, Date.parse("2026-12-15T21:00:00Z")), []);

// a type that answered is never refilled from the old file: an ended flood stays gone
events = [];
keepFailedTypes(events, ["TC"], prev, NOW);
assert.ok(!events.some((e) => e.type === "FL"));

// nothing failed, no old file, or an old file without that type: nothing kept
events = [{ id: "VO-5-1", type: "VO" }];
assert.deepEqual(keepFailedTypes(events, [], prev, NOW), []);
assert.deepEqual(keepFailedTypes(events, ["TC"], null, NOW), []);
assert.deepEqual(keepFailedTypes(events, ["VO"], prev, NOW), []);
assert.equal(events.length, 1);

// an id already present is not added twice
events = [{ id: "TC-1-1", type: "TC", name: "Storm A (new)" }];
assert.deepEqual(keepFailedTypes(events, ["TC"], prev, NOW), []);
assert.equal(events.length, 1);

// reads the file the refresh writes ("window.ASAP_GDACS={...};"), escaped "<\/" included; a missing or broken file gives null
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gdacs-")), f = path.join(dir, "gdacs.js");
fs.writeFileSync(f, "window.ASAP_GDACS=" + JSON.stringify({ ...prev, events: [{ id: "x", type: "TC", desc: "<b>a</b>" }] }).replace(/<\//g, "<\\/") + ";\n");
assert.equal(readPrevGdacs(f).events[0].desc, "<b>a</b>");
assert.equal(readPrevGdacs(path.join(dir, "none.js")), null);
fs.writeFileSync(f, "window.ASAP_GDACS={broken");
assert.equal(readPrevGdacs(f), null);
console.log("gdacs keep: all passed");
