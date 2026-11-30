const { contextBridge, ipcRenderer, webUtils } = require("electron");

contextBridge.exposeInMainWorld("sb", {
  act: (name, payload) => ipcRenderer.invoke("act", name, payload),
  on: (channel, fn) => {
    if (!["materials"].includes(channel)) return;
    ipcRenderer.on(channel, (_e, payload) => fn(payload));
  },
  // Dropped files: Electron no longer exposes file.path, so ask for it here.
  pathFor: (file) => webUtils.getPathForFile(file),
});
