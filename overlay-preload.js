'use strict'
const { contextBridge, ipcRenderer } = require('electron')
contextBridge.exposeInMainWorld('overlay', {
  onShow: (cb) => ipcRenderer.on('overlay:show', (e, d) => cb(d)),
  result: (token, value) => ipcRenderer.send('overlay:result', token, value)
})
