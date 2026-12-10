const { contextBridge, ipcRenderer } = require('electron')
contextBridge.exposeInMainWorld('setup', {
  info: () => ipcRenderer.invoke('info'),
  install: () => ipcRenderer.invoke('install'),
  launch: () => ipcRenderer.invoke('launch'),
  close: () => ipcRenderer.invoke('close'),
  minimize: () => ipcRenderer.invoke('minimize'),
  onProgress: (cb) => ipcRenderer.on('progress', (e, p) => cb(p))
})
