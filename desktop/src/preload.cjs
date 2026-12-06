const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('distillerKey', {
  status: () => ipcRenderer.invoke('key:status'),
  save: (key) => ipcRenderer.invoke('key:save', key),
  skip: () => ipcRenderer.invoke('key:skip'),
});
