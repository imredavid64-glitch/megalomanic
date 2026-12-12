/**
 * Preload script - secure IPC bridge between renderer and main process.
 * Uses contextBridge to expose only safe APIs.
 */
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('bridgekit', {
  getVersion: () => ipcRenderer.invoke('get-version'),
  getBridgekitUrl: () => ipcRenderer.invoke('get-bridgekit-url'),
  restartBridgekit: () => ipcRenderer.send('restart-bridgekit'),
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