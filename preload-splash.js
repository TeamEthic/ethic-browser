// Мост для окна-заставки: текст статуса и прогресс скачивания.
const { contextBridge, ipcRenderer } = require('electron')
contextBridge.exposeInMainWorld('splash', {
  onStatus: (fn) => ipcRenderer.on('splash:status', (_e, s) => fn(s))
})
