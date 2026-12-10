'use strict'
// Встроенный блокировщик рекламы и трекеров (Ghostery adblocker), с отключением по сайтам
const fs = require('fs')
const path = require('path')
const { ipcMain } = require('electron')

let blocker = null
const counts = new Map() // webContentsId -> число заблокированных на текущей странице
let opts = null
let preloadPath = null

function hostOfWC (wc) { try { return new URL(wc.getURL()).hostname } catch { return '' } }
// Сервисы, которые ломаются от блокировки (учебные платформы): не фильтруем ни сами страницы, ни их запросы
const BUILTIN_ALLOW = ['foxford.ru', 'foxford.io', 'ngcdn.ru']
function isAllowedHost (host) {
  if (!host) return false
  const list = [...BUILTIN_ALLOW, ...opts.getAllowlist()]
  return list.some(h => host === h || host.endsWith('.' + h))
}
function hostOfUrl (u) { try { return new URL(u).hostname } catch { return '' } }

async function init (o) {
  opts = o // { sessions, cacheDir, getAllowlist, isEnabled, onCount }
  const preload = preloadPath = require.resolve('@ghostery/adblocker-electron-preload')
  ipcMain.handle('@ghostery/adblocker/inject-cosmetic-filters', (e, url, msg) => {
    if (!blocker || !opts.isEnabled() || isAllowedHost(hostOfWC(e.sender))) return
    return blocker.onInjectCosmeticFilters(e, url, msg)
  })
  ipcMain.handle('@ghostery/adblocker/is-mutation-observer-enabled', () => blocker ? blocker.config.enableMutationObserver : false)
  for (const ses of opts.sessions) attach(ses, preload)
  if (!opts.isEnabled()) for (const ses of attached) detachHooks(ses)
  try {
    const { ElectronBlocker } = require('@ghostery/adblocker-electron')
    const cache = path.join(opts.cacheDir, 'adblock-engine.bin')
    blocker = await ElectronBlocker.fromPrebuiltAdsAndTracking(fetch, {
      path: cache,
      read: (p) => fs.promises.readFile(p),
      write: (p, buf) => fs.promises.writeFile(p, buf)
    })
  } catch (e) {
    console.error('adblock init failed', e && e.message)
  }
}

const attached = new Set()
function detachHooks (ses) { try { ses.webRequest.onBeforeRequest(null); ses.webRequest.onHeadersReceived(null) } catch {} }
function attach (ses, preload) {
  attached.add(ses)
  try { ses.registerPreloadScript({ id: 'ethic-adblock', type: 'frame', filePath: preload }) } catch {}
  ses.webRequest.onBeforeRequest({ urls: ['<all_urls>'] }, (d, cb) => {
    if (d.resourceType === 'mainFrame' && d.webContentsId) { counts.set(d.webContentsId, 0); opts.onCount(d.webContentsId, 0) }
    if (!blocker || !opts.isEnabled() || d.resourceType === 'mainFrame' || !/^https?:/.test(d.url)) return cb({})
    const wc = d.webContents
    if ((wc && isAllowedHost(hostOfWC(wc))) || isAllowedHost(hostOfUrl(d.url))) return cb({})
    blocker.onBeforeRequest(d, (r) => {
      if ((r.cancel || r.redirectURL) && d.webContentsId) {
        const n = (counts.get(d.webContentsId) || 0) + 1
        counts.set(d.webContentsId, n); opts.onCount(d.webContentsId, n)
      }
      cb(r)
    })
  })
  ses.webRequest.onHeadersReceived({ urls: ['<all_urls>'] }, (d, cb) => {
    if (!blocker || !opts.isEnabled()) return cb({})
    const wc = d.webContents
    if ((wc && isAllowedHost(hostOfWC(wc))) || isAllowedHost(hostOfUrl(d.url))) return cb({})
    blocker.onHeadersReceived(d, cb)
  })
}

// Когда блокировщик выключен, снимаем перехватчики сети целиком, чтобы работали правила расширений (declarativeNetRequest)
function setEnabled (on) { for (const ses of attached) { if (on) attach(ses, preloadPath); else detachHooks(ses) } }
module.exports = { setEnabled, attachSession: (ses) => { if (opts) { attach(ses, preloadPath); if (!opts.isEnabled()) detachHooks(ses) } }, init, count: (id) => counts.get(id) || 0, ready: () => !!blocker, isAllowedHost }
