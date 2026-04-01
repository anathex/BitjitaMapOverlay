const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("bitjitaProxy", {
  get: () => ipcRenderer.invoke("proxy:get"),
  set: (value) => ipcRenderer.invoke("proxy:set", value)
});

contextBridge.exposeInMainWorld("bitjitaWindowLock", {
  get: () => ipcRenderer.invoke("window-lock:get"),
  toggle: () => ipcRenderer.invoke("window-lock:toggle")
});

contextBridge.exposeInMainWorld("bitjitaRemember", {
  get: () => ipcRenderer.invoke("remember:get"),
  toggle: () => ipcRenderer.invoke("remember:toggle")
});

contextBridge.exposeInMainWorld("bitjitaWindowActions", {
  minimize: () => ipcRenderer.invoke("window:minimize")
});
