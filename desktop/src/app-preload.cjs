// Preload for the main app window (1.0.4): lets the Settings page open the key window.
// Exposes only these actions; reading or saving keys stays in the key window's preload.
// 1.0.8: showWindow brings the app back from the tray when a security alert is clicked.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('distillerApp', {
  openKeySettings: () => ipcRenderer.invoke('key:open'),
  showWindow: () => ipcRenderer.invoke('app:show'),
  onTogglePlayback: (fn) => {
    const handler = () => fn();
    ipcRenderer.on('media:toggle', handler);
    return () => ipcRenderer.removeListener('media:toggle', handler);
  },
});
