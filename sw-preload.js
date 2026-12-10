'use strict'
// Предзагрузка для фоновых service worker расширений MV3: недостающие в Electron API (например chrome.commands)
const { ipcRenderer, contextBridge } = require('electron')
function shim () {
  const ev = () => ({ addListener () {}, removeListener () {}, hasListener () { return false }, hasListeners () { return false } })
  const asyncFn = (v) => function (...a) { const cb = typeof a[a.length - 1] === 'function' ? a.pop() : null; const p = Promise.resolve(v); if (cb) p.then(cb); return p }
  const stubs = { commands: { getAll: asyncFn([]), onCommand: ev() } }
  const desc = Object.getOwnPropertyDescriptor(globalThis, 'chrome')
  const patch = (c) => { if (c && typeof c === 'object') for (const k of Object.keys(stubs)) if (!c[k]) { try { Object.defineProperty(c, k, { value: stubs[k], configurable: true, writable: true, enumerable: true }) } catch (e) {} } return c }
  patch(globalThis.chrome)
  // запасной путь: если объект chrome пересоздаётся, недостающие API берутся из прототипа
  for (const k of Object.keys(stubs)) {
    if (Object.prototype.hasOwnProperty(k)) continue
    try { Object.defineProperty(Object.prototype, k, { configurable: true, enumerable: false, get () { return (this && typeof this === 'object' && Object.prototype.hasOwnProperty.call(this, 'runtime') && Object.prototype.hasOwnProperty.call(this, 'storage')) ? stubs[k] : undefined }, set (v) { Object.defineProperty(this, k, { value: v, writable: true, configurable: true, enumerable: true }) } }) } catch (e) {}
  }
  // некоторые сборки пересоздают объект chrome — подстрахуемся геттером
  try {
    if (desc && desc.get) Object.defineProperty(globalThis, 'chrome', { configurable: true, enumerable: desc.enumerable, get () { return patch(desc.get.call(this)) }, set: desc.set })
    else if (desc && 'value' in desc) { let cur = desc.value; Object.defineProperty(globalThis, 'chrome', { configurable: true, enumerable: desc.enumerable, get () { return patch(cur) }, set (v) { cur = v } }) }
  } catch (e) {}
  return 'desc=' + (desc ? (desc.get ? 'getter' : 'value') + (desc.configurable ? ',conf' : ',nonconf') : 'none') + ' commands=' + typeof (globalThis.chrome && globalThis.chrome.commands)
}
let info = 'ctxIso=' + process.contextIsolated
try {
  info += ' local[' + shim() + ']'
  if (process.contextIsolated && contextBridge.executeInMainWorld) info += ' main[' + contextBridge.executeInMainWorld({ func: shim }) + ']'
} catch (e) { info += ' err=' + e.message }
try { ipcRenderer.send('ethic:sw-log', info) } catch {}
