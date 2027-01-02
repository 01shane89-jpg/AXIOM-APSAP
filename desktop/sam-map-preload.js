// Sam's own page asks for the map here, and gets back one line on what happened (sam-map.js). Loaded only in her view.
"use strict";
const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("samMap", {
  layers: () => ipcRenderer.invoke("sam:layers"),
  run: (command) => ipcRenderer.invoke("sam:map", command),
});
