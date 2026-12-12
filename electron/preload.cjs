/**
 * Preload script - secure IPC bridge between renderer and main process.
 * Uses contextBridge to expose only safe APIs.
 */
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('megalomanic', {
  getVersion: () => ipcRenderer.invoke('get-version'),
  getMegalomanicUrl: () => ipcRenderer.invoke('get-megalomanic-url'),
  restartMegalomanic: () => ipcRenderer.send('restart-megalomanic'),
  installUpdate: () => ipcRenderer.send('install-update'),
  onLog: (callback) => {
    ipcRenderer.on('log', (_e, line) => callback(line));
    return () => ipcRenderer.off('log', callback);
  },
  onUpdateReady: (callback) => {
    ipcRenderer.on('update-ready', (_e, version) => callback(version));
    return () => ipcRenderer.off('update-ready', callback);
  },
});