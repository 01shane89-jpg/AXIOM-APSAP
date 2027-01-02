// The sandbox: a second OSAP in the same window, to practise in and for Sam to work in. Nothing done there reaches the real one.
// - It has its own storage, apart from the real OSAP's. Starting it, and "Start again", wipe everything but its sign-in.
// - It has its own sign-in (Sam's own OSAP account is the one to use). The real OSAP's sign-in is never copied in.
// - It can look things up but not change anything: allowed() stops every request that would save, send or share, except
//   signing in and out, and OpenStreetMap's map queries, which go out as a POST but only read.
// - No notifications, location, camera or files there, and no second windows.
"use strict";
const { WebContentsView, session, shell } = require("electron");
const path = require("node:path");

const PARTITION = "persist:osap-sandbox";
const SIGN_IN = new Set(["/.netlify/identity/token", "/.netlify/identity/logout"]);
const MAP_QUERIES = new Set(["overpass-api.de", "overpass.private.coffee", "overpass.kumi.systems", "maps.mail.ru"]);

function allowed(method, address, origin) {
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") return true;
  if (method !== "POST") return false;
  let u; try { u = new URL(address); } catch { return false; }
  if (u.origin === origin) return SIGN_IN.has(u.pathname);
  return u.protocol === "https:" && MAP_QUERIES.has(u.hostname) && u.pathname.endsWith("/api/interpreter");
}

// Runs in the sandbox's own storage, on a plain file of the site, so no OSAP page is there to write things back.
function wipe() {
  const keep = localStorage.getItem("osap-auth");
  localStorage.clear(); sessionStorage.clear();
  if (keep) localStorage.setItem("osap-auth", keep);
  return true;
}

function makeSandbox({ url, prefs }) {
  const origin = new URL(url).origin, ses = session.fromPartition(PARTITION);
  ses.webRequest.onBeforeRequest((d, cb) => cb({ cancel: !allowed(d.method, d.url, origin) }));
  ses.setPermissionRequestHandler((_wc, perm, cb) => cb(perm === "clipboard-sanitized-write"));
  ses.setPermissionCheckHandler((_wc, perm) => perm === "clipboard-sanitized-write");
  const stopDownload = (e) => e.preventDefault();
  ses.on("will-download", stopDownload);
  const view = new WebContentsView({ webPreferences: { ...prefs, session: ses } });
  const band = new WebContentsView({ webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false, preload: path.join(__dirname, "sam-preload.js"), partition: "sam-shell" } });
  const page = view.webContents;
  page.setWindowOpenHandler(({ url: to }) => { if (/^https:/.test(to) && new URL(to).origin !== origin) shell.openExternal(to); return { action: "deny" }; });
  let ready = false;
  page.on("did-fail-load", (_e, code, _d, at, isMain) => { if (isMain && code !== -3 && ready && at.startsWith(origin)) page.loadFile(path.join(__dirname, "offline.html"), { query: { u: url } }).catch(() => {}); });
  async function fresh() {
    ready = false;
    const clean = await page.loadURL(new URL("sw.js", url).href).then(() => page.executeJavaScriptInIsolatedWorld(991, [{ code: `(${wipe})()` }]), () => false).catch(() => false);
    // Without the internet the sign-in can't be told from the rest, so that goes too.
    await ses.clearStorageData({ origin, storages: clean ? ["indexdb", "cookies"] : ["indexdb", "cookies", "localstorage"] });
    ready = true;
    await page.loadURL(url).catch(() => {});
  }
  band.webContents.loadFile(path.join(__dirname, "sandbox.html"));
  fresh();
  return {
    view, band, fresh, ready: () => ready,
    close() { ses.off("will-download", stopDownload); for (const v of [view, band]) if (!v.webContents.isDestroyed()) v.webContents.close(); },
  };
}

module.exports = { makeSandbox, allowed };
