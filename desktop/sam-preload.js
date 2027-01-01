// The strip's three messages to the program, and the one it hears back. Loaded only in sam.html.
"use strict";
const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("samPanel", {
  toggle: () => ipcRenderer.send("sam:toggle"),
  add: () => ipcRenderer.send("sam:add"),
  onState: (fn) => { ipcRenderer.on("sam:state", (_e, s) => fn(s)); ipcRenderer.send("sam:ready"); },
});
