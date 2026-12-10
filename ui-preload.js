'use strict'
const { contextBridge, ipcRenderer } = require('electron')
const { injectBrowserAction } = require('electron-chrome-extensions/browser-action')

// <browser-action-list> — иконки расширений в панели
injectBrowserAction()

contextBridge.exposeInMainWorld('ethic', {
  invoke: (cmd, ...args) => ipcRenderer.invoke('ui', cmd, ...args),
  on: (ch, cb) => {
    const fn = (e, data) => cb(data)
    ipcRenderer.on('ui:' + ch, fn)
    return () => ipcRenderer.removeListener('ui:' + ch, fn)
  }
})
