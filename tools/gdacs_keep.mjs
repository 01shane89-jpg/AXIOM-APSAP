// GDACS alerts are asked one event type per request (tools/refresh_feeds.mjs). When some types fail and others answer, the
// failed types keep their events from the last written file, so a timeout never empties the alerts of that type.
import fs from "node:fs";

// the last written alerts ({ asof, src, events }), or null when there is no readable file
export function readPrevGdacs(file = "data/live/gdacs.js") {
  try { const t = fs.readFileSync(file, "utf8"); return JSON.parse(t.slice(t.indexOf("=") + 1).trim().replace(/;$/, "")); } catch (e) { return null; }
}

// adds to events the previous file's events of each failed type (none already present by id); returns the types that kept some.
// A kept event carries keptSince (the time of the last file that had it fresh) and is dropped after MAX_KEEP_H hours, so a type
// that keeps failing does not show old alerts for days.
export const MAX_KEEP_H = 24;
export function keepFailedTypes(events, badTypes, prev, now = Date.now()) {
  const kept = [], have = new Set(events.map((ev) => ev && ev.id));
  const since = (ev) => ev.keptSince || (prev && prev.asof) || "";
  const fresh = (ev) => { const t = Date.parse(String(since(ev)).replace(" ", "T")); return !isNaN(t) && now - t <= MAX_KEEP_H * 36e5; };
  for (const t of badTypes) {
    const old = ((prev && prev.events) || []).filter((ev) => ev && ev.type === t && !have.has(ev.id) && fresh(ev));
    if (old.length) { events.push(...old.map((ev) => ({ ...ev, keptSince: since(ev) }))); kept.push(t); }
  }
  return kept;
}
