// Sam beside OSAP: a panel for the person's own Axiom AI Engine, when it is set up on this computer.
// - Without the AI Engine's data folder nothing here runs: no strip, no panel, the window is as it always was.
// - Sam's page is opened from this computer (127.0.0.1) as a page of its own in a separate, unsaved session that can
//   reach nothing but her. It is never a frame inside OSAP, and OSAP's page has no way to call her or this panel.
// - She can ask for a place or a public layer on the map (sam-map.js) only in the sandbox (sandbox.js), one at a time, while
//   the panel is open. The real map never hears her. Her own setting for it is off by default, and each move is in the chat.
// - OSAP's screen is read only when the person presses "Add what's open". The text goes straight to her panel, whose
//   chats stay on this computer (the AI Engine marks them private before the first word). Nothing is saved here but
//   whether the panel was open.
"use strict";
const { WebContentsView, ipcMain, session } = require("electron");
const path = require("node:path");
const fs = require("node:fs");
const os = require("node:os");
const { LAYERS, check, act } = require("./sam-map.js");
const { makeSandbox } = require("./sandbox.js");

const STRIP = 36, PANEL = 380, BAR = 44, BAND = 40, MIN_MAP = 480, RETRY_MS = 2500;

// The AI Engine's own rule for its data folder (data_home in its config.py).
function samHome(env = process.env, home = os.homedir()) {
  if ((env.AXIOM_AI_ENGINE_HOME || "").trim()) return env.AXIOM_AI_ENGINE_HOME.trim();
  return env.LOCALAPPDATA ? path.join(env.LOCALAPPDATA, "AxiomAIEngine") : path.join(home, ".axiom-ai-engine");
}
function samPort(home) {
  try {
    const port = JSON.parse(fs.readFileSync(path.join(home, "panel.json"), "utf8")).port;
    return Number.isInteger(port) && port > 0 && port < 65536 ? port : 0;
  } catch { return 0; }
}

// Where each part goes: the map never gets narrower than MIN_MAP, so in a small window the panel lies over it.
function layout(width, height, open) {
  const side = open ? Math.min(PANEL, width) : STRIP;
  const beside = width - side >= MIN_MAP || !open;
  return {
    osap: { x: 0, y: 0, width: beside ? Math.max(0, width - side) : width, height },
    shell: { x: width - side, y: 0, width: side, height },
    sam: { x: width - side + 1, y: BAR, width: Math.max(0, side - 1), height: Math.max(0, height - BAR) },
  };
}

// Runs in the OSAP page, in a world of its own. The words the person has selected, or else the text that is showing:
// an open box first, then the Today page, or the map popup and the list beside the map.
function readOpen() {
  const LIMIT = 40000;
  // Showing means on top as well: OSAP keeps the map and its list under the Today page.
  const seen = (n) => {
    const r = n.getBoundingClientRect(), s = getComputedStyle(n);
    const x0 = Math.max(r.left, 0), x1 = Math.min(r.right, innerWidth), y0 = Math.max(r.top, 0), y1 = Math.min(r.bottom, innerHeight);
    if (x1 - x0 < 40 || y1 - y0 < 12 || s.visibility === "hidden" || s.display === "none") return false;
    return [.1, .3, .5, .7, .9].some((fx) => [.1, .3, .5, .7, .9].some((fy) => n.contains(document.elementFromPoint(x0 + (x1 - x0) * fx, y0 + (y1 - y0) * fy))));
  };
  // A filter's whole list of choices is noise: only the one chosen stays.
  const words = (n) => [...n.querySelectorAll("select")].reduce((t, s) => (s.innerText ? t.replace(s.innerText, () => s.selectedOptions[0]?.text || "") : t), n.innerText || "");
  const textOf = (n) => words(n).replace(/[ \t\u00a0]+/g, " ").replace(/\n\s*\n\s*(\n\s*)+/g, "\n\n").trim();
  const headOf = (n) => { const h = [...n.querySelectorAll("h1,h2,h3,b,strong")].find(seen); return h ? textOf(h).split("\n")[0] : ""; };
  const place = document.title.replace(/^AXIOM OSAP\s*[·:|-]?\s*/, "").trim();
  const picked = String(getSelection() || "").trim();
  if (picked) return { title: "Selected in OSAP" + (place ? ": " + place : ""), text: picked.slice(0, LIMIT) };
  const found = [];
  const take = (list) => { for (const n of list) if (seen(n) && !found.some((f) => f.contains(n))) { for (let i = found.length - 1; i >= 0; i--) if (n.contains(found[i])) found.splice(i, 1); found.push(n); } };
  take([...document.querySelectorAll('[role="dialog"]')].filter((n) => !n.closest("#map")));
  const box = found.length > 0;
  take(document.querySelectorAll(".leaflet-popup-content"));
  if (!box) take(document.querySelectorAll('#today,#brief,#rv,[id^="rail-"]'));
  const parts = found.map(textOf).filter(Boolean);
  const text = parts.join("\n\n").trim();
  if (!text) return { title: "", text: "" };
  const title = [place, headOf(found.find((n) => textOf(n)))].filter(Boolean).join(", ") || "OSAP";
  return { title, text: (place ? "OSAP page: " + place + "\n\n" : "") + text.slice(0, LIMIT) };
}

const hasSam = (home = samHome()) => fs.existsSync(home);

function attachSam(win, osap, { state, save, url, prefs, home = samHome() }) {
  let box = null; // the sandbox, while it is open; the real OSAP waits behind it, untouched
  const front = () => (box ? box.view : osap);
  win.osapPage = () => front().webContents; // for the View menu
  let open = !!state.sam, up = false, port = 0, timer = null, closed = false, filled = false;

  const shell = new WebContentsView({ webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false, preload: path.join(__dirname, "sam-preload.js"), partition: "sam-shell" } });
  const ses = session.fromPartition("sam-panel"); // no "persist:", so nothing of it is saved
  const ours = (u) => { try { return port > 0 && new URL(u).origin === `http://127.0.0.1:${port}`; } catch { return false; } };
  ses.webRequest.onBeforeRequest((d, cb) => cb({ cancel: !(ours(d.url) || d.url.startsWith("blob:") || d.url.startsWith("data:")) }));
  ses.setPermissionRequestHandler((_wc, perm, cb) => cb(perm === "clipboard-sanitized-write"));
  ses.setPermissionCheckHandler((_wc, perm) => perm === "clipboard-sanitized-write");
  const sam = new WebContentsView({ webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false, session: ses, preload: path.join(__dirname, "sam-map-preload.js") } });
  for (const v of [osap, shell, sam]) win.contentView.addChildView(v);
  sam.setVisible(false);

  function place() {
    if (closed) return;
    const [w, h] = win.getContentSize(), at = layout(w, h, open);
    if (filled) at.osap = { x: 0, y: 0, width: w, height: h };
    shell.setVisible(!filled);
    osap.setVisible(!box);
    osap.setBounds(at.osap);
    if (box) {
      const band = filled ? 0 : BAND;
      box.band.setVisible(!filled);
      box.band.setBounds({ ...at.osap, height: band });
      box.view.setBounds({ ...at.osap, y: band, height: Math.max(0, at.osap.height - band) });
    }
    shell.setBounds(at.shell); sam.setBounds(at.sam);
    sam.setVisible(open && up && !filled);
  }
  const tell = () => { if (!closed && !shell.webContents.isDestroyed()) shell.webContents.send("sam:state", { open, up, sandbox: !!box, name: up ? sam.webContents.getTitle() || "Sam" : "Sam" }); };

  // She picks a new port at every start, so look for her while the panel is open, and again after she closes.
  async function look() {
    clearTimeout(timer);
    if (closed || !open) return;
    const now = samPort(home);
    let here = false;
    if (now) here = await fetch(`http://127.0.0.1:${now}/osap.html`, { redirect: "error", signal: AbortSignal.timeout(2000) }).then(async (r) => r.ok && /<meta name="axiom-token"/.test(await r.text()), () => false);
    if (closed) return;
    if (here && (!up || now !== port)) {
      port = now;
      up = await sam.webContents.loadURL(`http://127.0.0.1:${port}/osap.html`).then(() => true, () => false);
    } else if (!here) up = false;
    if (closed) return;
    place(); tell();
    timer = setTimeout(look, RETRY_MS);
  }

  function toggle(next) {
    open = next; state.sam = open; save();
    place(); tell();
    if (open) look(); else { clearTimeout(timer); front().webContents.focus(); }
  }
  const title = () => { if (!closed) win.setTitle((box ? "Sandbox · " : "") + front().webContents.getTitle()); };
  function watch(view) {
    view.webContents.on("page-title-updated", () => setImmediate(title));
    // OSAP's own full-screen button: the whole screen is OSAP's until it ends.
    view.webContents.on("enter-html-full-screen", () => { filled = true; if (!closed) { win.setFullScreen(true); place(); } });
    view.webContents.on("leave-html-full-screen", () => { filled = false; if (!closed) { win.setFullScreen(false); place(); } });
  }
  function sandbox(next) {
    if (closed || next === !!box) return;
    if (next) {
      box = makeSandbox({ url, prefs });
      watch(box.view);
      // Under the panel, which lies over the map in a small window.
      win.contentView.addChildView(box.view, 1); win.contentView.addChildView(box.band, 2);
    } else {
      const old = box; box = null;
      for (const v of [old.view, old.band]) win.contentView.removeChildView(v);
      old.close();
      if (filled) { filled = false; win.setFullScreen(false); }
    }
    place(); tell(); title();
  }
  async function addOpen() {
    if (!up) return;
    const got = await front().webContents.executeJavaScriptInIsolatedWorld(991, [{ code: `(${readOpen})()` }]).catch(() => null);
    if (!got || !got.text) { sam.webContents.executeJavaScript(`showToast("There's no text open in OSAP. Open a report, or select some words.")`).catch(() => {}); return; }
    const taken = await sam.webContents.executeJavaScript(`AxiomOsap.add(${JSON.stringify({ title: String(got.title), text: String(got.text) })})`).catch(() => false);
    if (taken) sam.webContents.focus();
  }

  // Only the strip's own page, and the sandbox's own bar, may press their buttons.
  const from = (e) => !closed && (e.sender === shell.webContents || (!!box && e.sender === box.band.webContents));
  const onToggle = (e) => { if (from(e)) toggle(!open); };
  const onAdd = (e) => { if (from(e)) addOpen(); };
  const onReady = (e) => { if (from(e)) tell(); };
  const onSandbox = (e) => { if (from(e)) sandbox(!box); };
  const onAgain = (e) => { if (from(e) && box && box.ready()) box.fresh(); };
  ipcMain.on("sam:sandbox", onSandbox); ipcMain.on("sam:again", onAgain);
  ipcMain.on("sam:toggle", onToggle); ipcMain.on("sam:add", onAdd); ipcMain.on("sam:ready", onReady);

  // Only her own page may ask for the map, and only one thing at a time.
  let moving = false;
  const her = (e) => !closed && e.sender === sam.webContents && e.senderFrame === sam.webContents.mainFrame && ours(e.senderFrame.url);
  const NO = (text) => ({ ok: false, text });
  ipcMain.handle("sam:layers", (e) => (her(e) && box ? Object.keys(LAYERS) : []));
  ipcMain.handle("sam:map", async (e, command) => {
    const c = her(e) ? check(command) : null;
    if (!c) return NO("OSAP can't do that.");
    if (!open || !up) return NO("The panel is closed.");
    if (!box) return NO("The map only moves in the sandbox.");
    if (!box.ready()) return NO("The sandbox is still opening.");
    if (moving) return NO("The map is still busy with the last one.");
    moving = true;
    try { return (await box.view.webContents.executeJavaScriptInIsolatedWorld(991, [{ code: `(${act})(${JSON.stringify(c)})` }])) || NO("OSAP didn't answer."); }
    catch { return NO("OSAP didn't answer."); }
    finally { moving = false; }
  });

  watch(osap);
  sam.webContents.on("page-title-updated", () => tell());
  sam.webContents.on("render-process-gone", () => { up = false; place(); tell(); });
  ["resize", "maximize", "unmaximize", "enter-full-screen", "leave-full-screen", "show"].forEach((ev) => win.on(ev, place));
  win.on("closed", () => {
    closed = true; clearTimeout(timer);
    ipcMain.off("sam:toggle", onToggle); ipcMain.off("sam:add", onAdd); ipcMain.off("sam:ready", onReady);
    ipcMain.off("sam:sandbox", onSandbox); ipcMain.off("sam:again", onAgain);
    if (box) { box.close(); box = null; }
    ipcMain.removeHandler("sam:layers"); ipcMain.removeHandler("sam:map");
    for (const v of [osap, shell, sam]) if (!v.webContents.isDestroyed()) v.webContents.close();
  });
  shell.webContents.loadFile(path.join(__dirname, "sam.html"));
  place();
  if (open) look();
  return { toggle, addOpen, sandbox };
}

module.exports = { attachSam, hasSam, layout, samHome, samPort, readOpen };
