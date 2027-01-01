// What Sam may do to the OSAP map, and nothing else: go to a place, or put one of these public layers on or off.
// - She sends one small command; check() drops anything that isn't exactly one of these.
// - LAYERS is fixed here. Each is a public switch from assets/osap-layersync.js (sam.test.mjs checks), so no owner-only or
//   named-access layer can be asked for; a switch in a locked section, or one the plan leaves out, is never pressed.
// - act() presses the same buttons a person would: OSAP's own Search places, and the layer's own switch.
// Whether she gets to ask at all is a setting in the AI Engine, off by default ("osap_map" in its config.py).
"use strict";

const LAYERS = {
  "power plants": "pwr:plants", "transmission lines": "pwr:lines", "data centers": "dc:all", "radiation near nuclear sites": "rad:on",
  "airfields and heliports": "inf:af", "ports and harbors": "inf:port", "dams": "inf:dam", "submarine cables": "inf:cable",
  "railways and stations": "inf:rail", "bridges and tunnels": "inf:bridge", "refineries and pipelines": "inf:fuel",
  "military installations": "mm:on", "road closures": "roads:1", "embassies and consulates": "evac:posts", "cameras": "cam:on",
  "population density": "pop:1", "night lights": "rl:night", "land cover": "rl:land", "contour lines": "tl:contour", "slope": "tl:slope",
  "earthquake shaking": "eq:shake", "fault lines": "eq:faults", "air traffic": "trf:air", "ships": "trf:sea", "shipping chokepoints": "choke:on",
  "sea warnings": "wg:sea", "airspace warnings": "wg:air", "country borders": "bd:countries", "rain radar": "wxl:radar",
  "satellite clouds": "wxl:ir", "wind": "wxl:flow", "tropical cyclones": "wxl:tc", "weather warnings": "wxl:warn",
};
const MAX_PLACE = 80;

// The command as the map will get it, or null.
function check(c) {
  if (!c || typeof c !== "object") return null;
  if (c.action === "go") {
    const place = typeof c.place === "string" ? c.place.replace(/[\s\u0000-\u001f]+/g, " ").trim() : "";
    return place.length >= 2 && place.length <= MAX_PLACE ? { place } : null;
  }
  if ((c.action === "show" || c.action === "hide") && typeof c.layer === "string" && Object.hasOwn(LAYERS, c.layer)) {
    const [attr, value] = LAYERS[c.layer].split(":");
    return { layer: c.layer, attr, value, on: c.action === "show" };
  }
  return null;
}

// Runs in the OSAP page, in a world of its own.
async function act(c) {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (fn, ms) => { for (const end = Date.now() + ms; ;) { const v = fn(); if (v || Date.now() > end) return v; await wait(100); } };
  const line = (n) => (n ? n.textContent : "").replace(/\s+/g, " ").trim().slice(0, 120);
  const today = document.getElementById("today");
  if (today && !today.hidden) { document.querySelector(".tdmap")?.click(); await wait(100); } // the map is under the Today page
  if (c.attr) {
    const find = () => [...document.querySelectorAll(`#ml-panel input[type=checkbox][data-${c.attr}="${c.value}"]`)].find((i) => !i.disabled && !i.closest("#ml-elint,#ml-locked,[data-osap-locked],[data-tier-need]"));
    const box = await until(find, 3000);
    if (!box) return { ok: false, text: `The ${c.layer} layer isn't available here.` };
    if (box.checked === c.on) return { ok: true, text: `The ${c.layer} layer was already ${c.on ? "on" : "off"}.` };
    box.click();
    await wait(200);
    const now = find();
    return now && now.checked === c.on ? { ok: true, text: `Turned the ${c.layer} layer ${c.on ? "on" : "off"}.` } : { ok: false, text: `OSAP didn't turn the ${c.layer} layer ${c.on ? "on" : "off"}.` };
  }
  const panel = () => { const n = document.getElementById("srch"); return n && !n.hidden && n; };
  if (!panel()) document.querySelector('[data-atk="search"]')?.click();
  const box = await until(panel, 8000);
  if (!box) return { ok: false, text: "OSAP's place search didn't open." };
  await wait(50);
  const input = box.querySelector("#srch-q");
  input.value = c.place;
  input.dispatchEvent(new Event("input", { bubbles: true }));
  // Countries, tools and settings are listed too (data-g); only a place will do.
  const hit = await until(() => box.querySelector("li[data-i]:not([data-g])") || (/^No places found|did not answer/.test(line(box.querySelector(".srch-st"))) && "none"), 13000);
  if (!hit || hit === "none") { box.querySelector("[data-sx]")?.click(); return { ok: false, text: "OSAP's place search found no such place." }; }
  const name = [line(hit.querySelector("b")), line(hit.querySelector("span"))].filter(Boolean).join(", ");
  hit.click();
  return { ok: true, text: `Moved the map to ${name}.` };
}

module.exports = { LAYERS, check, act };
