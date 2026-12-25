// Keeps the desktop program itself up to date. (The OSAP site inside the window already updates on its own; this is
// only for the small wrapper: Electron, the window and its security settings.)
// - Windows installer and Linux AppImage: a newer release downloads in the background and installs when the program
//   closes. When it is ready, one prompt offers to restart now.
// - Mac and Linux .deb: these cannot replace themselves (the Mac build is not code-signed, the .deb needs root), so the
//   program only says a new version is out and opens the right download for this computer.
// The feed is the newest GitHub Release (latest.yml / latest-linux.yml, written by electron-builder). The installer's
// SHA-512 in that file is checked before anything installs. A failed check (offline, feed down) is logged and ignored;
// it never gets in the way of using OSAP.
"use strict";
const { app, dialog, shell, net } = require("electron");
const path = require("node:path");
const fs = require("node:fs");

// OSAP_UPDATE_URL points the check at another feed, for testing an update end to end.
const FEED = (process.env.OSAP_UPDATE_URL || "https://github.com/01shane89-jpg/AXIOM-APSAP/releases/latest/download/").replace(/\/?$/, "/");
const FIRST_CHECK_MS = 15 * 1000;
const EVERY_MS = 6 * 60 * 60 * 1000;

// Which download a person on this computer needs, for the "new version is out" prompt.
function downloadFile(platform = process.platform, arch = process.arch) {
  if (platform === "darwin") return arch === "arm64" ? "AXIOM-OSAP-Mac-Apple-silicon.dmg" : "AXIOM-OSAP-Mac-Intel.dmg";
  if (platform === "win32") return "AXIOM-OSAP-Windows.exe";
  return "AXIOM-OSAP-Linux.deb";
}

// "1.2.3" or "1.2.3-preview.1" -> compare as numbers; a pre-release sorts before its release.
function newer(a, b) {
  const p = (v) => { const [main, pre] = String(v).trim().split("-", 2); return { n: main.split(".").map((x) => parseInt(x, 10) || 0), pre }; };
  const x = p(a), y = p(b);
  for (let i = 0; i < 3; i++) if ((x.n[i] || 0) !== (y.n[i] || 0)) return (x.n[i] || 0) > (y.n[i] || 0);
  if (x.pre && !y.pre) return false;
  if (!x.pre && y.pre) return true;
  return false;
}

// Only "version: x.y.z" is needed from the feed file, so no YAML parser is loaded for it.
function feedVersion(text) {
  const m = /^version:\s*['"]?([0-9]+\.[0-9]+\.[0-9]+(?:-[0-9A-Za-z.]+)?)['"]?\s*$/m.exec(text || "");
  return m ? m[1] : null;
}

// Programs that can install their own update: the Windows installer build and an AppImage.
function canSelfInstall() {
  return process.platform === "win32" || (process.platform === "linux" && !!process.env.APPIMAGE);
}

// Protected mode (the site's assets/osap-protect.js, kept in the page's localStorage): the person asked that no outside
// service sees this computer, and the update feed is on GitHub. So each check first asks the OSAP page, and goes ahead only on
// a clear "off". On, or not known yet (the page still loading, the offline page, another address), nothing is fetched: on
// waits for the next round, not known asks again in a minute.
const RETRY_MS = 60 * 1000;
async function protectedMode(win, appOrigin) {
  try {
    if (!win || win.isDestroyed() || win.webContents.isLoading() || new URL(win.webContents.getURL()).origin !== appOrigin) return null;
    const v = await win.webContents.executeJavaScript('(function(){try{return localStorage.getItem("osap-protect")==="1"?"on":"off"}catch(e){return ""}})()');
    return v === "on" ? true : v === "off" ? false : null;
  } catch { return null; }
}
/** check() only when Protected mode is known to be off; answers whether it ran */
async function guarded(check, getWindow, appOrigin, again = (f) => setTimeout(f, RETRY_MS)) {
  const on = await protectedMode(getWindow(), appOrigin);
  if (on === null) { again(() => guarded(check, getWindow, appOrigin, again)); return false; }
  if (on) { log("not checked: Protected mode is on"); return false; }
  await check();
  return true;
}

function log(msg) { console.log(`OSAP update: ${msg}`); }

function startSelfInstall(getWindow, appOrigin) {
  const { autoUpdater } = require("electron-updater");
  autoUpdater.logger = null;
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.allowPrerelease = false;
  autoUpdater.setFeedURL({ provider: "generic", url: FEED });
  if (process.env.OSAP_UPDATE_URL) autoUpdater.forceDevUpdateConfig = true;
  let offered = null;
  autoUpdater.on("error", (e) => log(`check failed: ${e && e.message ? e.message.split("\n")[0] : e}`));
  autoUpdater.on("update-available", (i) => log(`downloading ${i.version}`));
  autoUpdater.on("update-not-available", (i) => log(`up to date (${app.getVersion()}, feed ${i.version})`));
  autoUpdater.on("update-downloaded", async (i) => {
    log(`ready ${i.version}`);
    if (process.env.OSAP_UPDATE_AUTOINSTALL === "1") { autoUpdater.quitAndInstall(true, true); return; } // tests only
    if (offered === i.version) return;
    offered = i.version;
    const win = getWindow();
    const opts = {
      type: "info", buttons: ["Restart now", "Later"], defaultId: 0, cancelId: 1, noLink: true,
      title: "AXIOM OSAP update", message: `AXIOM OSAP ${i.version} is ready.`,
      detail: "Restart to finish the update. If you choose Later, it installs the next time you close AXIOM OSAP.",
    };
    const r = await (win ? dialog.showMessageBox(win, opts) : dialog.showMessageBox(opts));
    if (r.response === 0) setImmediate(() => autoUpdater.quitAndInstall(false, true));
  });
  const check = () => autoUpdater.checkForUpdates().catch(() => {});
  const go = () => guarded(check, getWindow, appOrigin);
  setTimeout(go, FIRST_CHECK_MS);
  setInterval(go, EVERY_MS);
}

function startNotifyOnly(getWindow, appOrigin) {
  // A version the person said "Not now" to is not offered again; the next one is.
  const seenFile = path.join(app.getPath("userData"), "update-dismissed.txt");
  const dismissed = () => { try { return fs.readFileSync(seenFile, "utf8").trim(); } catch { return ""; } };
  const feedFile = process.platform === "linux" ? "latest-linux.yml" : "latest.yml";
  let busy = false;
  const check = async () => {
    if (busy) return;
    busy = true;
    try {
      const res = await net.fetch(FEED + feedFile, { cache: "no-store" });
      if (!res.ok) { log(`check failed: HTTP ${res.status}`); return; }
      const v = feedVersion(await res.text());
      if (!v) { log("check failed: no version in feed"); return; }
      if (!newer(v, app.getVersion()) || v === dismissed()) { log(`up to date (${app.getVersion()}, feed ${v})`); return; }
      log(`new version ${v}`);
      const win = getWindow();
      const opts = {
        type: "info", buttons: ["Download", "Not now"], defaultId: 0, cancelId: 1, noLink: true,
        title: "AXIOM OSAP update", message: `AXIOM OSAP ${v} is out.`,
        detail: `You have ${app.getVersion()}. Download the new version and install it over this one; your sign-in and saved data stay.`,
      };
      const r = await (win ? dialog.showMessageBox(win, opts) : dialog.showMessageBox(opts));
      if (r.response === 0) shell.openExternal(FEED + downloadFile());
      else try { fs.writeFileSync(seenFile, v); } catch {}
    } catch (e) {
      log(`check failed: ${e && e.message ? e.message : e}`);
    } finally { busy = false; }
  };
  const go = () => guarded(check, getWindow, appOrigin);
  setTimeout(go, FIRST_CHECK_MS);
  setInterval(go, EVERY_MS);
}

// Called once the app is ready. Does nothing when running from source (npm start), in the build smoke test, or with
// OSAP_NO_UPDATE=1, unless OSAP_UPDATE_URL names a test feed.
function startUpdates(getWindow, appOrigin) {
  if (process.env.OSAP_NO_UPDATE === "1" || process.env.OSAP_SMOKE === "1") return;
  if (!app.isPackaged && !process.env.OSAP_UPDATE_URL) return;
  if (canSelfInstall()) startSelfInstall(getWindow, appOrigin);
  else startNotifyOnly(getWindow, appOrigin);
}

module.exports = { startUpdates, newer, feedVersion, downloadFile, canSelfInstall, protectedMode, guarded };
