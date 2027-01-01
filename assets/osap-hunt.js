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
  /* "8:31 pm", "20:31", "2031Z" as minutes of the day, or null */
  function mins(v) { var m = /^\s*(\d{1,2})[:.h ]?(\d\d)\s*(am|pm|a\.m\.|p\.m\.|z|utc|l)?\s*$/i.exec(String(v || "")); if (!m) return null;
    var h = +m[1], q = (m[3] || "").toLowerCase().charAt(0); if (h > 23 || +m[2] > 59) return null;
    if (q === "p" && h < 12) h += 12; if (q === "a" && h === 12) h = 0; return h * 60 + +m[2]; }
  /* what is compared: a time to the nearest 5 minutes, a width to the nearest 10 meters, a date as it is */
  function norm(kind, v) {
    if (kind === "time") { var t = mins(v); return t === null ? "" : "t" + Math.round(t / 5) * 5; }
    if (kind === "meters") { var n = parseFloat(String(v || "").replace(",", "")); return isFinite(n) ? "m" + Math.round(n / 10) * 10 : ""; }
    if (kind === "date") return /^\d{4}-\d\d-\d\d$/.test(v || "") ? "d" + v : "";
    return "";
  }
  /* the clues, packed so that the public repository gives nothing away: read or change them with tools/hunt_pack.mjs */
  function unpack(b) { return JSON.parse(decodeURIComponent(escape(atob(b)))); }
  var CLUES = unpack("W3siaWQiOiJtb29uIiwidCI6IlRoZSBtb29uIG92ZXIgTm9ybWFuZHkiLCJraW5kIjoidGltZSIsImFzayI6IlRpbWUgb2YgbW9vbnJpc2UsIFVUQyIsInBoIjoiSEg6TU0iLCJxIjoiT24gdGhlIG5pZ2h0IG9mIDUgSnVuZSAxOTQ0LCBBbGxpZWQgYWlyYm9ybmUgdHJvb3BzIHdlbnQgaW50byBOb3JtYW5keSBieSBtb29ubGlnaHQuIFdlbGwta25vd24gYm9va3Mgc2F5IHRoZSBwbGFubmVycyB3YW50ZWQgYSDigJxsYXRlLXJpc2luZ+KAnSBtb29uLiBUaGUgc2t5IGNhbiBzdGlsbCBiZSBjaGVja2VkLiBBdCBQZWdhc3VzIEJyaWRnZSAoNDkuMjQyMiwgLTAuMjc0NSksIHdoYXQgdGltZSBkaWQgdGhlIG1vb24gcmlzZSBvbiB0aGUgZXZlbmluZyBvZiA1IEp1bmUgMTk0ND8iLCJoaW50IjoiT1NBUCB3b3JrcyBvdXQgdGhlIHN1biBhbmQgbW9vbiBmb3IgYW55IG5pZ2h0LCBhdCBhbnkgcGxhY2UuIE9wZW4gTmlnaHQgaWxsdW1pbmF0aW9uLCBwYXN0ZSB0aGUgcG9zaXRpb24sIGFuZCBzZXQgdGhlIGZpcnN0IG5pZ2h0IHRvIDUgSnVuZSAxOTQ0LiBVbmRlciBNb29ucmlzZSwgdGhlIGJvbGQgdGltZSBpcyBVVEMuIiwiZ28iOiJPcGVuIE5pZ2h0IGlsbHVtaW5hdGlvbiIsIndvbiI6IlRoZSBtb29uIHJvc2UgYWJvdXQgYW4gaG91ciBhbmQgYSBoYWxmIGJlZm9yZSBzdW5zZXQsIHNvIGl0IHdhcyBub3QgbGF0ZS1yaXNpbmcuIFNreSAmIFRlbGVzY29wZSB0cmFjZWQgdGhlIHBocmFzZSB0byB0d28gd2VsbC1rbm93biBib29rcyBhbmQgZm91bmQgdGhlIHNhbWUuIiwibGVhcm4iOiJBIGxpbmUgY2FuIGJlIHJlcGVhdGVkIGZvciBkZWNhZGVzIGFuZCBzdGlsbCBiZSBjaGVja2VkIGluIGEgbWludXRlLiIsInNyYyI6W1siU2t5ICYgVGVsZXNjb3BlOiBhc3Ryb25vbXkgb2YgRC1EYXkiLCJodHRwczovL3d3dy5za3lhbmR0ZWxlc2NvcGUuY29tL2FzdHJvbm9teS1uZXdzL2FzdHJvbm9teS1kLWRheS1zdW4tbW9vbi10aWRlcyJdXSwiYXQiOls0OS4yNDIyLC0wLjI3NDUsIlBlZ2FzdXMgQnJpZGdlIl19LHsiaWQiOiJjYW5hbCIsInQiOiJUaGUgc2hpcCB0aGF0IGRpZCBub3QgZml0Iiwia2luZCI6Im1ldGVycyIsImFzayI6IldpZHRoIG9mIHRoZSB3YXRlciwgaW4gbWV0ZXJzIiwicGgiOiJtZXRlcnMiLCJxIjoiT24gMjMgTWFyY2ggMjAyMSB0aGUgY29udGFpbmVyIHNoaXAgRXZlciBHaXZlbiByYW4gYWdyb3VuZCBhbmQgYmxvY2tlZCB0aGUgU3VleiBDYW5hbC4gUGFuYW1hJ3MgaW52ZXN0aWdhdG9ycyBnaXZlIGl0cyBsZW5ndGggYXMgMzk5Ljk4IG1ldGVycyBhbmQgYSBwb3NpdGlvbiB0aGF0IHJlYWRzIDM2UiBWVSA1OTUxIDIwODEgYXMgYSBncmlkLiBGaW5kIHRoYXQgc3BvdCBvbiBhIHNhdGVsbGl0ZSBwaWN0dXJlLiBIb3cgd2lkZSBpcyB0aGUgd2F0ZXIgdGhlcmUsIHN0cmFpZ2h0IGFjcm9zcyBmcm9tIGJhbmsgdG8gYmFuaz8iLCJoaW50IjoiUGFzdGUgdGhlIGdyaWQgaW4gU2VhcmNoLCBjaG9vc2UgU2F0ZWxsaXRlIGluIEJhc2UgbWFwLCB0aGVuIHByZXNzIE1lYXN1cmUgYW5kIHRhcCBvbmUgYmFuayBhbmQgdGhlIG90aGVyLiIsImdvIjoiVGFrZSBtZSB0byB0aGUgZ3JpZCIsIndvbiI6IlRoZSB3YXRlciBpcyByb3VnaGx5IDMyMCBtZXRlcnMgYWNyb3NzIG9uIHJlY2VudCBwaWN0dXJlcy4gVGhlIGludmVzdGlnYXRvcnMnIHJlcG9ydCBzYXlzIGFib3V0IDMxMy4gQSA0MDAgbWV0ZXIgc2hpcCB0dXJuZWQgc2lkZXdheXMgY291bGQgbm90IHBhc3MsIGFuZCBpdCBkaWQgbm90LiIsImxlYXJuIjoiQSBwb3NpdGlvbiBpbiBhIHJlcG9ydCBpcyBzb21ldGhpbmcgeW91IGNhbiBnbyBhbmQgbG9vayBhdC4iLCJzcmMiOltbIlBhbmFtYSBNYXJpdGltZSBBdXRob3JpdHk6IGZpbmFsIGludmVzdGlnYXRpb24gcmVwb3J0IChQREYpIiwiaHR0cHM6Ly9nY2FwdGFpbi5jb20vd3AtY29udGVudC91cGxvYWRzLzIwMjMvMDcvRmluYWwtSW52ZXN0aWdhdGlvbi1SZXBvcnQtRXZlci1HaXZlbi0yMy1NYXJjaC0yMDIxLnBkZiJdXSwiYXQiOlszMC4wMTc2NSwzMi41ODAxN119LHsiaWQiOiJsYXZhIiwidCI6IlRoZSBmaXJzdCBnbG93Iiwia2luZCI6ImRhdGUiLCJhc2siOiJGaXJzdCBkYXkgd2l0aCBoZWF0IChVVEMpIiwicGgiOiIiLCJxIjoiSWNlbGFuZCdzIHdlYXRoZXIgb2ZmaWNlIHNheXMgYW4gZXJ1cHRpb24gYmVnYW4gbmVhciBGYWdyYWRhbHNmamFsbCBhdCBhcm91bmQgMjA6NDUgVVRDIG9uIDE5IE1hcmNoIDIwMjEuIFNhdGVsbGl0ZXMgdGhhdCBkZXRlY3QgaGVhdCBwYXNzIG92ZXIgSWNlbGFuZCBzZXZlcmFsIHRpbWVzIGEgZGF5LiBHbyB0byA2My44ODksIC0yMi4yNzAuIE9uIHdoaWNoIGRhdGUgZG8gdGhleSBmaXJzdCBzaG93IGhlYXQgdGhlcmU/IiwiaGludCI6Ik9wZW4gRGF0YSBzZXRzID4gTmF0dXJhbCBkaXNhc3RlcnMgPiBIZWF0IGRldGVjdGlvbnMgYnkgZGF0ZS4gU2hvdyBvbmUgZGF5IGF0IGEgdGltZSwgc3RhcnQgYXQgMTkgTWFyY2ggMjAyMSBhbmQgc3RlcCBmb3J3YXJkLiIsImdvIjoiT3BlbiBoZWF0IGRldGVjdGlvbnMgdGhlcmUiLCJ3b24iOiJUaGUgZmlyc3QgZGV0ZWN0aW9ucyBhcmUgZnJvbSAwMzoxMiBVVEMgb24gMjEgTWFyY2gsIG1vcmUgdGhhbiBhIGRheSBhZnRlciB0aGUgZXJ1cHRpb24gYmVnYW4uIE5BU0EncyBvd24gbmlnaHQgcGljdHVyZSBmcm9tIDIxIE1hcmNoIHdhcyB0YWtlbiB0aHJvdWdoIHRoaW4gY2xvdWQsIGFuZCBjbG91ZCBjYW4gaGlkZSBoZWF0IGZyb20gYSBzYXRlbGxpdGUuIiwibGVhcm4iOiJBbiBlbXB0eSBtYXAgZG9lcyBub3QgbWVhbiBub3RoaW5nIGhhcHBlbmVkLiIsInNyYyI6W1siSWNlbGFuZGljIE1ldGVvcm9sb2dpY2FsIE9mZmljZSIsImh0dHBzOi8vZW4udmVkdXIuaXMvYWJvdXQtaW1vL25ld3MvZWFydGhxdWFrZS1zd2FybS1pbi1yZXlramFuZXMtcGVuaW5zdWxhIl0sWyJOQVNBIEVhcnRoIE9ic2VydmF0b3J5IiwiaHR0cHM6Ly9zY2llbmNlLm5hc2EuZ292L2VhcnRoL2VhcnRoLW9ic2VydmF0b3J5L3ZvbGNhbmljLWVydXB0aW9uLWxpZ2h0cy11cC1pY2VsYW5kLTE0ODA3OS8iXV0sImF0IjpbNjMuODg5LC0yMi4yN10sInNwYW4iOlsiMjAyMS0wMy0wMSIsIjIwMjEtMDQtMzAiXX0seyJpZCI6InNoYWRvdyIsInQiOiJUaGUgYmlnZ2VzdCBzdW5kaWFsIGluIFdhc2hpbmd0b24iLCJraW5kIjoidGltZSIsImFzayI6IlRpbWUgaW4gV2FzaGluZ3RvbiIsInBoIjoiSEg6TU0iLCJpbWciOiJhc3NldHMvaHVudC9zaGFkb3cuanBnIiwiYWx0IjoiU2F0ZWxsaXRlIHBpY3R1cmUgb2YgdGhlIE5hdGlvbmFsIE1hbGwsIG5vcnRoIGF0IHRoZSB0b3AuIFRoZSBXYXNoaW5ndG9uIE1vbnVtZW50J3MgbG9uZyBzaGFkb3cgcG9pbnRzIGEgbGl0dGxlIHdlc3Qgb2Ygbm9ydGggYW5kIGVuZHMgYXQgQ29uc3RpdHV0aW9uIEF2ZW51ZS4iLCJjYXAiOiIzIERlY2VtYmVyIDIwMjUuIE5vcnRoIGlzIHVwLiBDb250YWlucyBtb2RpZmllZCBDb3Blcm5pY3VzIFNlbnRpbmVsIGRhdGEgMjAyNS4iLCJxIjoiQSBzYXRlbGxpdGUgdG9vayB0aGlzIHBpY3R1cmUgb2YgV2FzaGluZ3RvbiwgRC5DLiBvbiAzIERlY2VtYmVyIDIwMjUuIFRoZSBXYXNoaW5ndG9uIE1vbnVtZW50J3Mgc2hhZG93IHJlYWNoZXMgQ29uc3RpdHV0aW9uIEF2ZW51ZS4gV2hhdCB0aW1lIHdhcyBpdCBpbiBXYXNoaW5ndG9uPyIsImhpbnQiOiJPcGVuIFBob3RvIGNoZWNrLCBzZXQgdGhlIGRhdGUgdG8gMyBEZWNlbWJlciAyMDI1IGFuZCB0aGUgVVRDIG9mZnNldCB0byAtMDU6MDAuIFByZXNzIERyYXcgdGhlIHNoYWRvdyBvbiB0aGUgbWFwLCB0YXAgdGhlIGZvb3Qgb2YgdGhlIE1vbnVtZW50LCB0aGVuIHRhcCB3aGVyZSB0aGUgdGlwIGZhbGxzIGluIHRoaXMgcGljdHVyZS4gVGhlIGJhc2UgbWFwJ3Mgb3duIHNoYWRvd3MgYXJlIGZyb20gYW5vdGhlciBkYXkuIiwiZ28iOiJPcGVuIFBob3RvIGNoZWNrIHRoZXJlIiwid29uIjoiSXQgd2FzIDExOjEyIGluIHRoZSBtb3JuaW5nLiBUaGUgc2F0ZWxsaXRlJ3Mgb3duIHJlY29yZCBzYXlzIDE2OjEyIFVUQy4iLCJsZWFybiI6IkEgc2hhZG93IGNhbiB0ZXN0IHRoZSB0aW1lIHNvbWVvbmUgZ2l2ZXMgZm9yIGEgcGljdHVyZS4iLCJzcmMiOltbIlNlbnRpbmVsLTIgcmVjb3JkIGZvciB0aGlzIHBpY3R1cmUiLCJodHRwczovL2VhcnRoLXNlYXJjaC5hd3MuZWxlbWVudDg0LmNvbS92MS9jb2xsZWN0aW9ucy9zZW50aW5lbC0yLWwyYS9pdGVtcy9TMkNfMThTVUpfMjAyNTEyMDNfMF9MMkEiXV0sImF0IjpbMzguODkwOCwtNzcuMDM1Ml0sInBob25lIjpbMzguODg3OCwtNzcuMDM1Ml0sImZvb3QiOlszOC44ODk0OCwtNzcuMDM1MjRdfSx7ImlkIjoidHJhaWwiLCJ0IjoiV2hvIGlzIHJlcGVhdGluZyB3aG9tPyIsImtpbmQiOiJvdXRsZXQiLCJhc2siOiJUaGUgb3V0bGV0IG1vc3QgcmVwb3J0cyBsZWFkIGJhY2sgdG8iLCJwaCI6Ik91dGxldCBuYW1lIiwicSI6IlRoZSBsYXN0IG9uZSBpcyB0b2RheSdzIG5ld3MsIGFuZCB5b3UgY2hvb3NlIGl0LiBPcGVuIGEgc3RvcnkgdGhhdCBtYW55IG91dGxldHMgY2FycnkgYW5kIGZvbGxvdyBpdHMgdHJhaWwuIFNvbWUgb2YgdGhvc2Ugb3V0bGV0cyBhcmUgcmVwZWF0aW5nIGFub3RoZXIgb25lLiBXaGljaCBvdXRsZXQgZG8gdGhlIG1vc3QgcmVwb3J0cyBsZWFkIGJhY2sgdG8/IiwiaGludCI6Ik9uIFRvZGF5LCBwcmVzcyBGb2xsb3cgdGhlIHRyYWlsIG9uIGEgc3RvcnksIHRoZW4gb3BlbiBBbGwgcmVwb3J0cy4g4oCcV2hvIHJlcG9ydGVkIGl0LCB3aG8gcmVwZWF0ZWQgaXTigJ0gaXMgYXQgdGhlIHRvcC4gSWYgYSBzdG9yeSBoYXMgbm8gdHJhaWwgb3Igbm8gcmVwZWF0cywgdHJ5IGFub3RoZXIuIFR5cGUgdGhlIG91dGxldCBoZXJlIHdoaWxlIHRoZSBzdG9yeSBpcyBvcGVuIG9yIGp1c3QgYWZ0ZXIuIiwiZ28iOiJPcGVuIFRvZGF5IiwibGVhcm4iOiJUZW4gb3V0bGV0cyByZXBlYXRpbmcgb25lIHJlcG9ydCBpcyBzdGlsbCBvbmUgcmVwb3J0LiJ9XQ==");
  /* the accepted answers, as hashes (made by tests/hunt.test.mjs --make, which solves each clue with OSAP's own tools) */
  var OK = {"moon":["nde31p3czw","wwn9mw9awr","22gyi1wi20r","1pobz55jg1u","8z11rqi7f5","3ympar503u"],"canal":["23kth3ahk8j","14wg2r1v0ox","287mrbrumo8","22568tnhhpo","17z2b1il8m6","13jw9gpryzi","23h4phvcxwi","13arrf7b9t4","gg76gvb7il"],"lava":["11yhtg0f6g0"],"shadow":["uxyx2hca8i","1paccyx26f6","1ix4tcwyi4c","2bm9aiab7s6","rh4gluh4lw","1aa80ps5evc","2crcpzpnl8f","144cxk19who","oicqr4pbuo","osj2qnrdx4","18lksv5elhi","2b4emcy51po","1x6qvg0gj0b","1s2polsbmh0","yoxc9eklpe","7r8dfmayjv"]};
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
    if (!k) return { say: c.kind === "time" ? "Type a time, such as 14:05." : c.kind === "date" ? "Pick a date." : "Type a number of meters." };
    return (OK[c.id] || []).indexOf(hash(c.id + k)) >= 0 ? { ok: true, won: c.won } : { say: "Not quite. Look again." };
  }
  var CORE = { CLUES: CLUES, OK: OK, hash: hash, norm: norm, mins: mins, check: check, plain: plain };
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
  function shut() { if (heat) { heat = false; W.OSAP_DISASTERX.set("heat", false); }  if (W.OSAP_ILLUM && W.OSAP_ILLUM.close) W.OSAP_ILLUM.close(); if (W.OSAP_PHOTOCHECK && W.OSAP_PHOTOCHECK.close) W.OSAP_PHOTOCHECK.close(); }
  var GO = {
    moon: function (c) { shut(); W.OSAP_ILLUM.open({ pt: { lat: c.at[0], lon: c.at[1], name: c.at[2] } }); },
    canal: function (c) { shut(); view(c.at[0], c.at[1], 16); if (W.OSAP_BASEMAP) W.OSAP_BASEMAP.set("sat"); },
    lava: function (c) { shut(); view(c.at[0], c.at[1], 10); if (!W.OSAP_DISASTERX.list().some(function (x) { return x.id === "heat" && x.on; })) heat = true; W.OSAP_DISASTERX.set("heat", true); },
    shadow: function (c) { var ph = W.innerWidth < 700; shut(); view((ph ? c.phone : c.at)[0], c.at[1], ph ? 16 : 17); /* on a phone Photo check covers the lower half */ W.OSAP_PHOTOCHECK.open({ lat: c.foot[0], lon: c.foot[1] }); },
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
    var h = "<h3>" + (S.at + 1) + ". " + esc(c.t) + "</h3>" + (c.img ? '<figure><a href="' + c.img + '" target="_blank" rel="noopener"><img src="' + c.img + '" alt="' + esc(c.alt) + '"></a><figcaption>' + esc(c.cap) + "</figcaption></figure>" : "") + "<p>" + esc(c.q) + "</p>";
    if (d) return h + '<div class="huntwon"><b>Solved.</b> ' + esc(msg && msg.won || c.won || "You found who the reports lead back to.") + '<p class="huntlearn">' + esc(c.learn) + "</p></div>" + srcs(c) +
      '<div class="huntb"><button type="button" class="pri" data-hunt="next">' + (count() === CLUES.length ? "See my badge" : "Next clue") + "</button></div>";
    return h + '<form><label>' + esc(c.ask) + '<input name="a" type="' + (c.kind === "date" ? "date" : "text") + '"' + (c.kind === "date" ? ' min="' + c.span[0] + '" max="' + c.span[1] + '"' : ' placeholder="' + esc(c.ph) + '"') + (c.kind === "meters" ? ' inputmode="decimal"' : "") + ' autocomplete="off" maxlength="80"></label><button type="submit" class="pri">Check</button></form>' +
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
    var f = box.querySelector(r.ok ? "[data-hunt=next]" : "input"); if (f) { if (!r.ok) f.value = v; f.focus({ preventScroll: true }); }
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
    else if (k === "go") { try { GO[CLUES[S.at].id](CLUES[S.at]); if (W.innerWidth < 700 || S.at === 0) { S.small = true; draw(); } } catch (x) { msg = { say: "That tool is not ready yet. Try again in a moment." }; draw(); } }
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
      "#hunt figure{margin:8px 0}#hunt img{display:block;width:100%;max-height:230px;object-fit:cover;object-position:50% 50%;border-radius:8px}#hunt figcaption{font-size:12px;color:var(--muted,#56626f)}" +
      "#hunt form{display:flex;gap:8px;align-items:flex-end;margin:8px 0 0}#hunt label{flex:1;min-width:0;font-weight:600;font-size:13px}#hunt input{display:block;width:100%;box-sizing:border-box;min-height:44px;margin-top:3px;padding:6px 10px;font:inherit;font-size:16px;font-weight:400;border:1px solid var(--line,#c9d1da);border-radius:8px;background:var(--surface,#fff);color:inherit}" +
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
