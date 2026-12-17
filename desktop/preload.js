const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('jot', {
  isElectron: true,
  platform: process.platform,
  getConfig: () => ipcRenderer.invoke('config:get'),
  setConfig: (cfg) => ipcRenderer.invoke('config:set', cfg),
  openMain: () => ipcRenderer.invoke('window:openMain'),
  hideWidget: () => ipcRenderer.invoke('widget:hide'),
  toggleWidget: () => ipcRenderer.invoke('widget:toggle'),
  onConfigChanged: (cb) => {
    const handler = (_e, cfg) => cb(cfg);
    ipcRenderer.on('config:changed', handler);
    return () => ipcRenderer.removeListener('config:changed', handler);
  },
});
