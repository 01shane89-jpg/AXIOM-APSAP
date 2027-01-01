// What the strip's and the sandbox's buttons tell the program, and the one thing they hear back. Loaded only in sam.html
// and sandbox.html.
"use strict";
const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("samPanel", {
  toggle: () => ipcRenderer.send("sam:toggle"),
  add: () => ipcRenderer.send("sam:add"),
  sandbox: () => ipcRenderer.send("sam:sandbox"),
  again: () => ipcRenderer.send("sam:again"),
  onState: (fn) => { ipcRenderer.on("sam:state", (_e, s) => fn(s)); ipcRenderer.send("sam:ready"); },
});
