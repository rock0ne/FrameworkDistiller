// Preload for the main app window (1.0.4): lets the Settings page open the key window.
// Exposes only this one action; reading or saving keys stays in the key window's preload.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('distillerApp', {
  openKeySettings: () => ipcRenderer.invoke('key:open'),
});
