/* AXIOM OSAP: the Easter egg hunt (owner 1 Jan 2027: "Building an Easter egg hunt in OSAP could be a super way to boost us", "we use real
   news and evidence", "I want to go live mid January"). Five clues about real events, each solved with a tool on the Free plan.
   - Nothing is invented and nothing is planted: no record, story, layer or count in OSAP is added or changed for the game. A clue asks
     for something the evidence already shows, and its answer comes with the sources to open.
   - The last clue has no fixed answer: it is worked out from whichever story the player opens, by the rules of assets/osap-lineage.js.
   - It never opens by itself: no push, no email, no pop-up (the January practitioner count depends on it). Doors: User guide > Easter egg
     hunt, Search, and a link with ?hunt=1. It stays on screen only in a visit where the player opened it.
   - Kept on this device: which clues are solved ("osap-hunt"). Sent: two plain totals, "use.hunt" (opened) and "use.huntdone" (finished).
   The answers are kept as short hashes so that reading this file does not spoil the game. That is not security, and nothing of value
   hangs on it. Loaded by assets/osap-guide.js only when the hunt is opened.
   window.OSAP_HUNT { open(), close(), isOpen() }; module.exports = core (tests/hunt.test.mjs, tests/hunt_smoke.mjs) */
(function (root) {
  "use strict";
  var W = root, KEY = "osap-hunt", SHOWN = "osap-hunt-open";

  /* ---------- the clues and the checks (no page needed) ---------- */
  function hash(s) { var a = 0xdeadbeef, b = 0x41c6ce57; s = "osap-hunt|" + s;
    for (var i = 0; i < s.length; i++) { var c = s.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
    a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909); b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
    return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36); }
  /* what is compared: a distance to the nearest 10 meters, a height to the nearest degree, a name without its capitals, accents and "Mount" */
  function norm(kind, v) {
    if (kind === "meters" || kind === "deg") { var n = parseFloat(String(v || "").replace(",", "")), q = kind === "deg" ? 1 : 10; return isFinite(n) ? kind.charAt(0) + Math.round(n / q) * q : ""; }
    if (kind === "pick" || kind === "name") { var p = plain(String(v || "").replace(/^\s*(mount|mt\.?)\s+/i, "")); return p && "n" + p; }
    return "";
  }
  /* the clues, packed so that the public repository gives nothing away: read or change them with tools/hunt_pack.mjs */
  function unpack(b) { return JSON.parse(decodeURIComponent(escape(atob(b)))); }
  var CLUES = unpack("W3siaWQiOiJpc2xlIiwidCI6IlRoZSBpc2xhbmQgdGhhdCBuZXZlciBleGlzdGVkIiwia2luZCI6InBpY2siLCJhc2siOiJXaGF0IGlzIHRoZXJlPyIsImF0IjpbLTE5LjIyLDE1OS45M10sIm9wdHMiOlsiQSBzYW5keSBpc2xhbmQiLCJBIHJlZWYgd2l0aCBicmVha2luZyB3YXZlcyIsIk5vdGhpbmcgYnV0IG9wZW4gc2VhIl0sInEiOiJGb3IgbW9yZSB0aGFuIGEgY2VudHVyeSwgY2hhcnRzIHNob3dlZCBTYW5keSBJc2xhbmQgaW4gdGhlIENvcmFsIFNlYSwgYmV0d2VlbiBBdXN0cmFsaWEgYW5kIE5ldyBDYWxlZG9uaWEuIEluIE5vdmVtYmVyIDIwMTIgaXQgd2FzIHN0aWxsIG9uIEdvb2dsZSdzIG1hcHMuIEl0cyBwb3NpdGlvbiBpcyAxOS4yMiBzb3V0aCwgMTU5LjkzIGVhc3QuIEdvIHRoZXJlIG9uIGEgc2F0ZWxsaXRlIHBpY3R1cmUuIFdoYXQgZG8geW91IGZpbmQ/IiwiaGludCI6IlBhc3RlIC0xOS4yMiwgMTU5LjkzIGluIFNlYXJjaCwgdGhlbiBjaG9vc2UgU2F0ZWxsaXRlIGluIEJhc2UgbWFwLiIsImdvIjoiVGFrZSBtZSB0aGVyZSIsIndvbiI6Ik9wZW4gc2VhLiBBdXN0cmFsaWFuIHNjaWVudGlzdHMgc2FpbGVkIHRvIHRoZSBzcG90IGluIE5vdmVtYmVyIDIwMTIgYW5kIGZvdW5kIHdhdGVyIG1vcmUgdGhhbiAxLDMwMCBtZXRlcnMgZGVlcC4gQSB3aGFsaW5nIHNoaXAgaGFkIHJlcG9ydGVkIHRoZSBpc2xhbmQgaW4gMTg3NiwgYW5kIG1hcHMgd2VudCBvbiBjb3B5aW5nIGl0LiIsImxlYXJuIjoiTWFueSBtYXBzIHJlcGVhdGluZyBvbmUgbWlzdGFrZSBpcyBzdGlsbCBvbmUgbWlzdGFrZS4iLCJzcmMiOltbIlBoeXMub3JnOiBzY2llbnRpc3RzIHVuLWRpc2NvdmVyIFBhY2lmaWMgaXNsYW5kIiwiaHR0cHM6Ly9waHlzLm9yZy9uZXdzLzIwMTItMTEtYXVzc2llLXNjaWVudGlzdHMtdW4tZGlzY292ZXItcGFjaWZpYy1pc2xhbmQucGRmIl0sWyJXaWtpcGVkaWE6IFNhbmR5IElzbGFuZCIsImh0dHBzOi8vZW4ud2lraXBlZGlhLm9yZy93aWtpL1NhbmR5X0lzbGFuZCxfTmV3X0NhbGVkb25pYSJdXX0seyJpZCI6InNoaXAiLCJ0IjoiVGhlIHNoaXAgaW4gdGhlIGRlc2VydCIsImtpbmQiOiJtZXRlcnMiLCJhc2siOiJEaXN0YW5jZSBmcm9tIHRoZSB3cmVjayB0byB0aGUgc2VhLCBpbiBtZXRlcnMiLCJwaCI6Im1ldGVycyIsImF0IjpbLTIzLjk5NjIsMTQuNDU1MV0sInEiOiJPbiA1IFNlcHRlbWJlciAxOTA5IHRoZSBFZHVhcmQgQm9obGVuIHJhbiBhZ3JvdW5kIG9uIHRoZSBjb2FzdCBvZiBOYW1pYmlhLiBUaGUgd3JlY2sgaXMgc3RpbGwgdGhlcmUsIGJ1dCB0aGUgc2VhIGlzIG5vdC4gRmluZCBpdCBhdCAtMjMuOTk2MiwgMTQuNDU3NC4gSG93IGZhciBpcyB0aGUgc2hpcCBmcm9tIHRoZSB3YXRlciBub3c/IiwiaGludCI6IlBhc3RlIHRoZSBwb3NpdGlvbiBpbiBTZWFyY2ggYW5kIGNob29zZSBTYXRlbGxpdGUgaW4gQmFzZSBtYXAuIFRoZSB3cmVjayBpcyB0aGUgc21hbGwgZGFyayBzaGFwZSBpbiB0aGUgc2FuZC4gUHJlc3MgTWVhc3VyZSwgdGFwIHRoZSB3cmVjaywgdGhlbiB0YXAgdGhlIGVkZ2Ugb2YgdGhlIHN1cmYgc3RyYWlnaHQgdG8gdGhlIHdlc3QuIiwiZ28iOiJUYWtlIG1lIHRvIHRoZSB3cmVjayIsIndvbiI6IkFib3V0IDUwMCBtZXRlcnMgb24gdGhlIHBpY3R1cmUgT1NBUCBzaG93cy4gUHVibGlzaGVkIGZpZ3VyZXMgcnVuIGZyb20gbW9yZSB0aGFuIDMwMCB0byBhYm91dCA0MDAgbWV0ZXJzLCBhbmQgdGhlIHdhdGVybGluZSBtb3ZlcyB3aXRoIHRoZSB0aWRlIGFuZCB0aGUgeWVhcnMuIiwibGVhcm4iOiJXaGVuIHNvdXJjZXMgZGlzYWdyZWUgb24gYSBudW1iZXIsIG1lYXN1cmUgaXQgeW91cnNlbGYuIiwic3JjIjpbWyJBdGxhcyBPYnNjdXJhOiBFZHVhcmQgQm9obGVuIHNoaXB3cmVjayIsImh0dHBzOi8vYXRsYXNvYnNjdXJhLmNvbS9wbGFjZXMvZWR1YXJkLWJvaGxlbi1zaGlwd3JlY2siXSxbIldpa2lwZWRpYTogRWR1YXJkIEJvaGxlbiIsImh0dHBzOi8vZW4ud2lraXBlZGlhLm9yZy93aWtpL0VkdWFyZF9Cb2hsZW4iXV19LHsiaWQiOiJmaXJlIiwidCI6IlRoZSBmaXJlIGF0IHRoZSBib3R0b20gb2YgdGhlIHdvcmxkIiwia2luZCI6Im5hbWUiLCJhc2siOiJXaGF0IGlzIGJ1cm5pbmc/IiwicGgiOiJJdHMgbmFtZSIsImF0IjpbLTc3LjIsMTY3LjVdLCJxIjoiT24gMSBTZXB0ZW1iZXIgMjAyNiB0aHJlZSBzYXRlbGxpdGVzIHBpY2tlZCB1cCBoZWF0IGluIEFudGFyY3RpY2EsIHRoZSBjb2xkZXN0IHBsYWNlIG9uIEVhcnRoLiBFdmVyeSBkZXRlY3Rpb24gdGhhdCBkYXkgd2FzIGluIHRoZSBzYW1lIHNwb3QuIEZpbmQgaXQuIFdoYXQgaXMgYnVybmluZyB0aGVyZT8iLCJoaW50IjoiT3BlbiBEYXRhIHNldHMgPiBOYXR1cmFsIGRpc2FzdGVycyA+IEhlYXQgZGV0ZWN0aW9ucyBieSBkYXRlLCBhbmQgcGljayAxIFNlcHRlbWJlciAyMDI2LiBMb29rIGF0IFJvc3MgSXNsYW5kLCBuZWFyIDc3LjUgc291dGgsIDE2NyBlYXN0LiBDaG9vc2UgVG9wb2dyYXBoaWMgaW4gQmFzZSBtYXAgYW5kIHpvb20gaW4gY2xvc2UgdW50aWwgeW91IGNhbiByZWFkIHRoZSBuYW1lLiIsImdvIjoiT3BlbiBoZWF0IGRldGVjdGlvbnMgbmVhciB0aGVyZSIsIndvbiI6Ik1vdW50IEVyZWJ1cywgYSB2b2xjYW5vLiBOQVNBIHNheXMgYSBsYWtlIG9mIGxhdmEgaGFzIGJlZW4gY2h1cm5pbmcgaW4gaXRzIHN1bW1pdCBjcmF0ZXIgc2luY2UgYXQgbGVhc3QgMTk3Mi4iLCJsZWFybiI6IkhlYXQgb24gYSBtYXAgaXMgYSBxdWVzdGlvbi4gWW91IHN0aWxsIGhhdmUgdG8gZmluZCBvdXQgd2hhdCBpcyBidXJuaW5nLiIsInNyYyI6W1siTkFTQSBFYXJ0aCBPYnNlcnZhdG9yeTogRXJlYnVzIEJyZWFrcyBUaHJvdWdoIiwiaHR0cHM6Ly9zY2llbmNlLm5hc2EuZ292L2VhcnRoL2VhcnRoLW9ic2VydmF0b3J5L2VyZWJ1cy1icmVha3MtdGhyb3VnaC0xNTIxMzQiXV19LHsiaWQiOiJzdW4iLCJ0IjoiVGhlIGRheSB0aGUgc3VuIHdlbnQgb3V0Iiwia2luZCI6ImRlZyIsImFzayI6IkhlaWdodCBvZiB0aGUgc3VuLCBpbiBkZWdyZWVzIiwicGgiOiJkZWdyZWVzIiwiYXQiOls0My4zNjIzLC04LjQxMTVdLCJxIjoiT24gMTIgQXVndXN0IDIwMjYgYSB0b3RhbCBlY2xpcHNlIHR1cm5lZCB0aGUgc2t5IGRhcmsgb3ZlciBBIENvcnXDsWEsIFNwYWluLiBJdCBwZWFrZWQgYXQgMjA6MjggbG9jYWwgdGltZS4gU3VwcG9zZSBzb21lb25lIHNlbmRzIHlvdSBhIHBob3RvIG9mIGl0IHdpdGggdGhlIGJsYWNrIHN1biBoaWdoIG92ZXJoZWFkLiBDb3VsZCBpdCBiZSBmcm9tIHRoZXJlPyBIb3cgbWFueSBkZWdyZWVzIGFib3ZlIHRoZSBob3Jpem9uIHdhcyB0aGUgc3VuPyIsImhpbnQiOiJPcGVuIFBob3RvIGNoZWNrIGFuZCBnbyB0byBTdW4gYW5kIHNoYWRvdy4gU2V0IHRoZSBkYXRlIHRvIDEyIEF1Z3VzdCAyMDI2LCB0aGUgdGltZSB0byAyMDoyOCBhbmQgdGhlIFVUQyBvZmZzZXQgdG8gKzAyOjAwLCB0aGVuIHByZXNzIEVudGVyLiBSZWFkIHRoZSBlbGV2YXRpb24uIiwiZ28iOiJPcGVuIFBob3RvIGNoZWNrIHRoZXJlIiwid29uIjoiQWJvdXQgMTIgZGVncmVlcywgbG93IGluIHRoZSB3ZXN0LiBBIGJsYWNrIHN1biBoaWdoIG92ZXJoZWFkIGNvdWxkIG5vdCBiZSBmcm9tIEEgQ29ydcOxYS4gU3BhaW4ncyBuYXRpb25hbCBnZW9ncmFwaGljIGluc3RpdHV0ZSBnaXZlcyAxMiBkZWdyZWVzIHRvby4iLCJsZWFybiI6IlRoZSBza3kga2VlcHMgaXRzIG93biByZWNvcmQsIGFuZCB5b3UgY2FuIGNoZWNrIGEgcGhvdG8gYWdhaW5zdCBpdC4iLCJzcmMiOltbIkluc3RpdHV0byBHZW9ncsOhZmljbyBOYWNpb25hbDogZWNsaXBzZSBvZiAxMiBBdWd1c3QgMjAyNiIsImh0dHBzOi8vYXN0cm9ub21pYS5pZ24uZXMvZW4vZWNsaXBzZXMtZGUtc29sLXktbHVuYS9lY2xpcHNlLXRvdGFsLXNvbC1kZS0xMi1kZS1hZ29zdG8tMjAyNiJdXX0seyJpZCI6InRyYWlsIiwidCI6IlRoZSBlY2hvIiwia2luZCI6Im91dGxldCIsImFzayI6IlRoZSBvdXRsZXQgbW9zdCByZXBvcnRzIGxlYWQgYmFjayB0byIsInBoIjoiT3V0bGV0IG5hbWUiLCJxIjoiVGhlIGxhc3Qgb25lIGlzIHRvZGF5J3MgbmV3cywgYW5kIHlvdSBjaG9vc2UgaXQuIE9wZW4gYSBzdG9yeSB0aGF0IG1hbnkgb3V0bGV0cyBjYXJyeSBhbmQgZm9sbG93IGl0cyB0cmFpbC4gU29tZSBvZiB0aG9zZSBvdXRsZXRzIGFyZSByZXBlYXRpbmcgYW5vdGhlciBvbmUuIFdoaWNoIG91dGxldCBkbyB0aGUgbW9zdCByZXBvcnRzIGxlYWQgYmFjayB0bz8iLCJoaW50IjoiT24gVG9kYXksIHByZXNzIEZvbGxvdyB0aGUgdHJhaWwgb24gYSBzdG9yeSwgdGhlbiBvcGVuIEFsbCByZXBvcnRzLiDigJxXaG8gcmVwb3J0ZWQgaXQsIHdobyByZXBlYXRlZCBpdOKAnSBpcyBhdCB0aGUgdG9wLiBJZiBhIHN0b3J5IGhhcyBubyB0cmFpbCBvciBubyByZXBlYXRzLCB0cnkgYW5vdGhlci4gVHlwZSB0aGUgb3V0bGV0IGhlcmUgd2hpbGUgdGhlIHN0b3J5IGlzIG9wZW4gb3IganVzdCBhZnRlci4iLCJnbyI6Ik9wZW4gVG9kYXkiLCJsZWFybiI6IlRlbiBvdXRsZXRzIHJlcGVhdGluZyBvbmUgcmVwb3J0IGlzIHN0aWxsIG9uZSByZXBvcnQuIn1d");
  /* the accepted answers, as hashes (made by tests/hunt.test.mjs --make, which solves each clue with OSAP's own tools) */
  var OK = {"isle":["p4l5aoeh6x"],"ship":["2ahw6teoy25","13v8pvadgc2","bou2350k34","57d3qwud7u","1ryzwj4llr3","c72cjjr7u1","jnrp589cg7","1bolt7lkw3z","1esjqcce244","15okcch1y78","108vhohmuyx","sc9v2m7gm7","1bkhbqjex69","2ew5j758oos","nvnvq355gm","1tm62itq25p","19bqnpqasqu","1e948qtqaw6","16bcokzmgsg","m3ufv917qd","200xqih4y2o","1grsaadeigv","20wx5e6qv2q","26yz1d9zgvn","urqccu56di","f9xs2t2ddz","1ipspjrtx4c"],"fire":["27v0pcwivq7"],"sun":["1n7lk358dww","15tbid79zeq","1yuvvfhpy0a"]};
  function plain(s) { return String(s == null ? "" : s).toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/^the\s+/, "").replace(/\.(com|org|net)$/, "").replace(/[^\p{L}\p{N}]+/gu, ""); }
  /* the last clue, from the story opened last. groups: assets/osap-lineage.js, most repeated first */
  function outlet(t, groups, v) {
    if (!t) return { say: "Open a story's trail first, then answer here." };
    var G = groups(t, "thread"), n = function (g) { return g.n.length + g.c.length; };
    if (!G.length || !n(G[0])) return { say: "No headline in that story shows that it repeats another outlet. Try a story that more outlets carry." };
    var hit = G.filter(function (g) { return n(g) === n(G[0]) && plain(g.who) === plain(v); })[0];
    return hit && plain(v) ? { ok: true, won: n(hit) + (n(hit) === 1 ? " outlet leads" : " outlets lead") + " back to " + hit.who + " in the story you opened: they name it as the source or run the same wording. This is read from headlines, so open the reports to see what each one cites." } : { say: "Not that one, for the story you opened last. Look at “Where they lead” under All reports." };
  }
  /* { ok, won } or { say } */
  function check(c, v, story, groups) {
    if (c.kind === "outlet") return outlet(story, groups, v);
    var k = norm(c.kind, v);
    if (!k) return { say: c.kind === "pick" ? "Pick an answer." : c.kind === "name" ? "Type a name." : "Type a number." };
    return (OK[c.id] || []).indexOf(hash(c.id + k)) >= 0 ? { ok: true, won: c.won } : { say: "Not quite. Look again." };
  }
  var CORE = { CLUES: CLUES, OK: OK, hash: hash, norm: norm, check: check, plain: plain };
  if (typeof module !== "undefined" && module.exports) module.exports = CORE;
  var D = W.document; if (!D || !D.createElement) return;

  /* ---------- the card ---------- */
  var box = null, S = { done: {}, at: 0, small: false }, tries = 0, hinted = false, msg = null, back = null;
  try { var o0 = JSON.parse(localStorage.getItem(KEY)) || {}; if (o0.done && typeof o0.done === "object") CLUES.forEach(function (c) { if (o0.done[c.id] === 1) S.done[c.id] = 1; }); } catch (e) { /* first use */ }
  function save() { try { localStorage.setItem(KEY, JSON.stringify({ done: S.done })); } catch (e) { /* private window: this visit only */ } }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function count() { return CLUES.filter(function (c) { return S.done[c.id]; }).length; }
  function first() { for (var i = 0; i < CLUES.length; i++) if (!S.done[CLUES[i].id]) return i; return CLUES.length; }
  function leaveToday() { if (W.OSAP_TODAY && W.OSAP_TODAY.isOpen && W.OSAP_TODAY.isOpen()) W.OSAP_TODAY.hide(); }
  function view(lat, lon, z) { leaveToday(); var m = W.__asapMap; if (m) m.setView([lat, lon], z, { animate: false }); }
  var heat = false;   /* the heat layer was switched on here, so it is switched off when the player moves on */
  function shut() { if (heat) { heat = false; W.OSAP_DISASTERX.set("heat", false); }  if (W.OSAP_PHOTOCHECK && W.OSAP_PHOTOCHECK.close) W.OSAP_PHOTOCHECK.close(); }
  var GO = {
    isle: function (c) { shut(); view(c.at[0], c.at[1], 9); if (W.OSAP_BASEMAP) W.OSAP_BASEMAP.set("sat"); },
    ship: function (c) { shut(); view(c.at[0], c.at[1], W.innerWidth < 700 ? 16 : 17); if (W.OSAP_BASEMAP) W.OSAP_BASEMAP.set("sat"); },
    fire: function (c) { shut(); view(c.at[0], c.at[1], 5); if (W.OSAP_BASEMAP) W.OSAP_BASEMAP.set("topo"); /* it names the place, close up */ if (!W.OSAP_DISASTERX.list().some(function (x) { return x.id === "heat" && x.on; })) heat = true; W.OSAP_DISASTERX.set("heat", true); },
    sun: function (c) { shut(); view(c.at[0], c.at[1], 12); W.OSAP_PHOTOCHECK.open({ lat: c.at[0], lon: c.at[1] }); },
    trail: function () { shut(); if (W.OSAP_TODAY && W.OSAP_TODAY.show) W.OSAP_TODAY.show(); }
  };
  function dots() { return '<ol class="huntdots" aria-label="Clues">' + CLUES.map(function (c, i) { var d = S.done[c.id];
    return '<li><button type="button" data-hunt="at" data-i="' + i + '"' + (i === S.at ? ' aria-current="step"' : "") + ' class="' + (d ? "d" : "") + '" aria-label="Clue ' + (i + 1) + (d ? ", solved" : "") + '">' + (d ? "&#10003;" : i + 1) + "</button></li>"; }).join("") + "</ol>"; }
  function srcs(c) { return c.src ? '<p class="huntsrc">Sources: ' + c.src.map(function (x) { return '<a href="' + esc(x[1]) + '" target="_blank" rel="noopener noreferrer">' + esc(x[0]) + "</a>"; }).join(" · ") + "</p>" : ""; }
  function body() {
    if (S.at >= CLUES.length) return "<h3>You followed the trail</h3><p>Five real cases, five answers from the evidence. Save your badge, or share it on LinkedIn: save the picture first, then add it to your post.</p>" +
      '<canvas class="huntbadge" width="1200" height="1200" role="img" aria-label="Badge: I followed the trail. Five real cases checked against the evidence in AXIOM OSAP."></canvas>' +
      '<div class="huntb"><button type="button" class="pri" data-hunt="save">Save the badge</button><button type="button" data-hunt="share">Share on LinkedIn</button></div><p class="huntmsg" role="status">' + esc(msg && msg.say || "") + "</p>";
    var c = CLUES[S.at], d = S.done[c.id];
    var h = "<h3>" + (S.at + 1) + ". " + esc(c.t) + "</h3>" + "<p>" + esc(c.q) + "</p>";
    if (d) return h + '<div class="huntwon"><b>Solved.</b> ' + esc(msg && msg.won || c.won || "You found who the reports lead back to.") + '<p class="huntlearn">' + esc(c.learn) + "</p></div>" + srcs(c) +
      '<div class="huntb"><button type="button" class="pri" data-hunt="next">' + (count() === CLUES.length ? "See my badge" : "Next clue") + "</button></div>";
    return h + '<form><label>' + esc(c.ask) + (c.kind === "pick" ? '<select name="a"><option value="">Choose</option>' + c.opts.map(function (o) { return "<option>" + esc(o) + "</option>"; }).join("") + "</select>" : '<input name="a" type="text" placeholder="' + esc(c.ph) + '"' + (c.kind === "meters" || c.kind === "deg" ? ' inputmode="decimal"' : "") + ' autocomplete="off" maxlength="80">') + '</label><button type="submit" class="pri">Check</button></form>' +
      '<p class="huntmsg" role="status">' + esc(msg && msg.say || "") + "</p>" +
      (hinted ? '<p class="hunthint">' + esc(c.hint) + '</p><div class="huntb"><button type="button" data-hunt="go">' + esc(c.go) + "</button></div>" : '<div class="huntb"><button type="button" data-hunt="hint">Give me a hint</button></div>');
  }
  function draw() {
    if (!box) return;
    box.classList.toggle("small", S.small); box.classList.toggle("left", S.at === 3);   /* Photo check opens on the right */
    box.innerHTML = '<div class="hunthead"><b>Easter egg hunt</b><span>' + count() + " of " + CLUES.length + '</span><button type="button" data-hunt="small" aria-expanded="' + !S.small + '" aria-label="' + (S.small ? "Show the clue" : "Make it small") + '">' + (S.small ? "+" : "&minus;") + '</button><button type="button" data-hunt="close" aria-label="Close the hunt">&times;</button></div>' +
      (S.small ? "" : '<div class="huntbody">' + dots() + body() + '<p class="huntfoot">Real events and real evidence. Nothing in OSAP was added or changed for this game.</p></div>');
    var cv = box.querySelector("canvas"); if (cv) badge(cv);
  }
  function to(i) { S.at = Math.max(0, Math.min(CLUES.length, i)); tries = 0; hinted = false; msg = null; draw(); var b = box.querySelector(".huntbody"); if (b) b.scrollTop = 0; }
  function answer(v) {
    var c = CLUES[S.at], T = W.OSAP_THREADSQ, Q = W.OSAP_LINEAGE, r = check(c, v, T && T.last ? T.last() : null, Q && Q._t ? Q._t.groups : function () { return []; });
    if (r.ok) { var was = count() === CLUES.length; S.done[c.id] = 1; save(); msg = r; if (!was && count() === CLUES.length && W.OSAP_USE) W.OSAP_USE("use.huntdone"); }
    else { msg = r; if (++tries >= 2) hinted = true; }
    draw();
    var f = box.querySelector(r.ok ? "[data-hunt=next]" : "[name=a]"); if (f) { if (!r.ok) f.value = v; f.focus({ preventScroll: true }); }
  }
  /* the badge: words and the OSAP mark only, no name and no score, so it claims nothing about the person */
  function badge(cv) {
    var x = cv.getContext("2d"), F = "'IBM Plex Sans',system-ui,sans-serif";
    x.fillStyle = "#0d1b2a"; x.fillRect(0, 0, 1200, 1200); x.strokeStyle = "#3fa7d6"; x.lineWidth = 6; x.strokeRect(48, 48, 1104, 1104);
    x.textAlign = "center"; x.fillStyle = "#fff"; x.font = "700 104px " + F; x.fillText("I followed the trail", 600, 590);
    x.fillStyle = "#c9d8e6"; x.font = "400 46px " + F; x.fillText("Five real cases, checked against the evidence", 600, 680);
    for (var i = 0; i < 5; i++) { var px = 320 + i * 140; if (i) { x.strokeStyle = "#3fa7d6"; x.lineWidth = 5; x.beginPath(); x.moveTo(px - 102, 830); x.lineTo(px - 38, 830); x.stroke(); }
      x.fillStyle = "#3fa7d6"; x.beginPath(); x.ellipse(px, 830, 30, 39, 0, 0, 7); x.fill(); x.strokeStyle = "#0d1b2a"; x.lineWidth = 7; x.beginPath(); x.moveTo(px - 13, 831); x.lineTo(px - 3, 843); x.lineTo(px + 15, 817); x.stroke(); }
    x.fillStyle = "#fff"; x.font = "600 50px " + F; x.fillText("AXIOM OSAP Easter egg hunt", 600, 985);
    x.fillStyle = "#c9d8e6"; x.font = "400 36px " + F; x.fillText("osap.axiom-intelligence-systems.com", 600, 1050);
    var im = new Image(); im.onload = function () { var s = Math.min(300 / im.width, 300 / im.height); x.drawImage(im, 600 - im.width * s / 2, 290 - im.height * s / 2, im.width * s, im.height * s); }; im.src = "assets/icons/icon-512.png";
  }
  function saveBadge() { var cv = box.querySelector("canvas"); if (cv) cv.toBlob(function (b) { if (!b) return; var a = D.createElement("a"); a.href = URL.createObjectURL(b); a.download = "osap-easter-egg-hunt.png"; a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 5000); }, "image/png"); }
  function click(e) {
    var b = e.target.closest && e.target.closest("[data-hunt]"); if (!b) return;
    var k = b.getAttribute("data-hunt");
    if (k === "close") close();
    else if (k === "small") { S.small = !S.small; draw(); var s = box.querySelector("[data-hunt=small]"); if (s) s.focus(); }
    else if (k === "at") to(+b.getAttribute("data-i"));
    else if (k === "next") { shut(); to(first()); }
    else if (k === "hint") { hinted = true; draw(); var g = box.querySelector("[data-hunt=go]"); if (g) g.focus({ preventScroll: true }); }
    else if (k === "go") { try { GO[CLUES[S.at].id](CLUES[S.at]); if (W.innerWidth < 700) { S.small = true; draw(); } } catch (x) { msg = { say: "That tool is not ready yet. Try again in a moment." }; draw(); } }
    else if (k === "save") saveBadge();
    else if (k === "share") W.open("https://www.linkedin.com/sharing/share-offsite/?url=" + encodeURIComponent("https://osap.axiom-intelligence-systems.com/?hunt=1"), "_blank", "noopener");
  }
  function style() {
    if (D.getElementById("hunt-css")) return;
    var s = D.createElement("style"); s.id = "hunt-css";
    s.textContent = "#hunt{position:fixed;right:12px;bottom:84px;z-index:100002;width:min(360px,calc(100vw - 24px));max-height:min(620px,calc(100dvh - 160px));display:flex;flex-direction:column;box-sizing:border-box;background:var(--surface,#fff);color:var(--ink,#1a2129);border:1px solid var(--line,#c9d1da);border-radius:12px;box-shadow:0 8px 30px rgba(0,0,0,.35);font-size:14px;line-height:1.45}" +
      "#hunt.small{width:auto}@media (min-width:701px){#hunt.left{right:auto;left:12px}}#hunt .hunthead{display:flex;align-items:center;gap:8px;padding:4px 4px 4px 14px}#hunt .hunthead span{flex:1;color:var(--muted,#56626f)}#hunt .hunthead button{width:44px;height:44px;border:0;background:none;color:inherit;font-size:24px;line-height:1;cursor:pointer}" +
      "#hunt .huntbody{overflow:auto;padding:5px 14px 12px}#hunt h3{margin:10px 0 6px;font-size:16px}#hunt p{margin:6px 0}" +
      "#hunt .huntdots{display:flex;gap:6px;list-style:none;margin:0;padding:0}#hunt .huntdots button{width:36px;height:40px;border:1px solid var(--line,#c9d1da);border-radius:50%/58% 58% 42% 42%;background:none;color:inherit;font:inherit;cursor:pointer}#hunt .huntdots .d{background:var(--accent,#1d5a86);border-color:var(--accent,#1d5a86);color:var(--on-accent,#fff)}#hunt .huntdots [aria-current]{outline:2px solid var(--accent,#1d5a86);outline-offset:2px}" +
      "#hunt form{display:flex;gap:8px;align-items:flex-end;margin:8px 0 0}#hunt label{flex:1;min-width:0;font-weight:600;font-size:13px}#hunt input,#hunt select{display:block;width:100%;box-sizing:border-box;min-height:44px;margin-top:3px;padding:6px 10px;font:inherit;font-size:16px;font-weight:400;border:1px solid var(--line,#c9d1da);border-radius:8px;background:var(--surface,#fff);color:inherit}" +
      "#hunt .huntb{display:flex;flex-wrap:wrap;gap:8px;margin:8px 0}#hunt .huntb button,#hunt form button{min-height:44px;padding:0 14px;border:1px solid var(--accent,#1d5a86);border-radius:8px;background:none;color:var(--accent,#1d5a86);font:inherit;font-weight:600;cursor:pointer}#hunt button.pri{background:var(--accent,#1d5a86)!important;color:var(--on-accent,#fff)!important}" +
      "#hunt .huntmsg{min-height:20px;font-weight:600}#hunt .hunthint,#hunt .huntwon{background:var(--surface2,#e7ebf0);border-left:3px solid var(--accent,#1d5a86);padding:8px 10px}#hunt .huntlearn{font-weight:600}#hunt .huntsrc a{color:var(--accent,#1d5a86)}#hunt .huntbadge{display:block;width:100%;height:auto;border-radius:8px}#hunt .huntfoot{font-size:12px;color:var(--muted,#56626f)}" +
      "@media (max-width:700px){#hunt{max-height:55dvh}}@media print{html body>#hunt{display:none!important}}";
    D.head.appendChild(s);
  }
  function open() {
    style(); back = D.activeElement;
    if (!box) { box = D.createElement("section"); box.id = "hunt"; box.setAttribute("aria-label", "Easter egg hunt"); box.addEventListener("click", click);
      box.addEventListener("submit", function (e) { e.preventDefault(); answer(e.target.elements.a.value); });
      /* typing here never reaches the map's own key shortcuts */
      box.addEventListener("keydown", function (e) { if (e.key !== "Escape") e.stopPropagation(); });
      D.body.appendChild(box); if (W.OSAP_USE && !seen()) W.OSAP_USE("use.hunt"); }
    try { sessionStorage.setItem(SHOWN, "1"); } catch (e) { /* this page only */ }
    S.small = false; to(first());
  }
  function seen() { try { return sessionStorage.getItem(SHOWN) === "1"; } catch (e) { return false; } }
  function close() { if (!box) return; box.remove(); box = null; try { sessionStorage.removeItem(SHOWN); } catch (e) { /* nothing kept */ } if (back && back.focus) try { back.focus({ preventScroll: true }); } catch (e) { /* gone */ } }
  W.OSAP_HUNT = { open: open, close: close, isOpen: function () { return !!box; } };
})(typeof window !== "undefined" ? window : globalThis);
