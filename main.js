'use strict'
// Ethic Browser — главный процесс
const path = require('path')
const fs = require('fs')
const {
  app, BrowserWindow, WebContentsView, session, ipcMain, Menu, dialog, shell,
  protocol, net, nativeImage, screen, clipboard, Notification
} = require('electron')
const { pathToFileURL } = require('url')
const adblock = require('./adblock')
const passwords = require('./passwords')
const importer = require('./importer')
const updater = require('./updater')

const APP_ID = 'com.teamethic.browser'
const ROOT = __dirname
const ICON = path.join(ROOT, 'assets', 'icon.ico')
const ICON_PNG = path.join(ROOT, 'assets', 'icon.png')
const BROWSE_PARTITION = 'persist:ethic'
const MESSENGER_PARTITION = 'persist:ethic-messenger'
const MESSENGER_URL = 'https://ethicmessenger.duckdns.org:8443/'
const NEWTAB = 'ethic://newtab/'
const SEARCH = 'https://duckduckgo.com/?q='

app.setName('Ethic Browser')
const HIDDEN = process.env.ETHIC_HIDDEN === '1' // тестовый режим: окна вне экрана, без фокуса и панели задач
if (HIDDEN) { app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion'); app.commandLine.appendSwitch('disable-renderer-backgrounding'); app.commandLine.appendSwitch('disable-backgrounding-occluded-windows') }
const HIDDEN_OPTS = HIDDEN ? { x: -10000, y: -10000, skipTaskbar: true, focusable: false } : {}
app.setPath('userData', process.env.ETHIC_PROFILE || path.join(app.getPath('appData'), 'Ethic Browser'))
if (process.platform === 'win32') app.setAppUserModelId(APP_ID)

if (!app.requestSingleInstanceLock()) { app.quit(); process.exit(0) }

protocol.registerSchemesAsPrivileged([
  { scheme: 'ethic', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } }
])

// ---------- хранилище ----------
const DATA = app.getPath('userData')
const store = {
  _cache: {}, _timers: {},
  file (n) { return path.join(DATA, n + '.json') },
  get (n, def) {
    if (n in this._cache) return this._cache[n]
    let v = def
    try { v = JSON.parse(fs.readFileSync(this.file(n), 'utf8')) } catch {}
    this._cache[n] = v
    return v
  },
  set (n, v) {
    this._cache[n] = v
    clearTimeout(this._timers[n])
    this._timers[n] = setTimeout(() => this.flush(n), 400)
  },
  flush (n) {
    try {
      fs.mkdirSync(DATA, { recursive: true })
      const tmp = this.file(n) + '.tmp'
      fs.writeFileSync(tmp, JSON.stringify(this._cache[n]))
      fs.renameSync(tmp, this.file(n))
    } catch (e) { console.error('store', n, e) }
  },
  flushAll () { for (const n of Object.keys(this._cache)) { clearTimeout(this._timers[n]); this.flush(n) } }
}
const DEFAULT_SETTINGS = {
  bookmarksBar: true, sidebarOpen: false, sidebarPinned: false, sidebarWidth: 400,
  restoreTabs: true, bounds: null, maximized: false, permissions: {},
  adblock: true, adblockAllow: [], streamer: false, pwNever: [], welcomed: false, firstRunDone: false
}
const settings = () => Object.assign({}, DEFAULT_SETTINGS, store.get('settings', {}))
const setSetting = (k, v) => { const s = settings(); s[k] = v; store.set('settings', s) }
const firstRunDone = () => { const s = settings(); return !!(s.firstRunDone || s.welcomed) }
const markFirstRunDone = () => { if (!settings().firstRunDone) { setSetting('firstRunDone', true); setSetting('welcomed', true) } }

// ---------- приветствие: отдельное чистое окно без вкладок/адресной строки ----------
let welcomeWin = null
function openWelcome (hash = '', onClosed) {
  if (welcomeWin && !welcomeWin.isDestroyed()) { if (hash) welcomeWin.webContents.executeJavaScript(`location.hash=${JSON.stringify(hash)}`).catch(() => {}); if (!HIDDEN) welcomeWin.focus(); return welcomeWin }
  const parent = focusedEthic()
  welcomeWin = new BrowserWindow({
    width: 940, height: 640, minWidth: 760, minHeight: 560, resizable: true, maximizable: false, fullscreenable: false,
    frame: false, show: false, center: !HIDDEN, backgroundColor: '#000000', title: 'Добро пожаловать — Ethic',
    icon: ICON, ...HIDDEN_OPTS,
    webPreferences: { session: browserSession, sandbox: false, contextIsolation: true, nodeIntegration: false, spellcheck: false }
  })
  const ww = welcomeWin
  ww.removeMenu()
  ww.once('ready-to-show', () => { if (HIDDEN) ww.showInactive(); else ww.show() })
  ww.webContents.setWindowOpenHandler(({ url }) => { const fw = focusedEthic() || parent; if (fw) fw.createTab(url); else shell.openExternal(url); return { action: 'deny' } })
  ww.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('ethic://welcome')) { e.preventDefault(); const fw = [...windows][0]; if (fw) fw.createTab(url); ww.close() } })
  ww.ethicOnClosed = onClosed
  ww.on('close', () => { markFirstRunDone(); const cb = ww.ethicOnClosed; ww.ethicOnClosed = null; if (cb) cb() })
  ww.on('closed', () => { if (welcomeWin === ww) welcomeWin = null })
  ww.loadURL('ethic://welcome/?window=1' + (hash || ''))
  return ww
}


// ---------- утилиты ----------
function toUrl (input) {
  const t = String(input || '').trim()
  if (!t) return NEWTAB
  if (/^(https?|file|ethic|chrome-extension|about|data):/i.test(t)) return t
  if (/^localhost(:\d+)?(\/|$)/i.test(t) || /^\d{1,3}(\.\d{1,3}){3}(:\d+)?(\/|$)/.test(t)) return 'http://' + t
  if (!/\s/.test(t) && /^[^\s/]+\.[a-zа-яё]{2,}(:\d+)?(\/.*)?$/i.test(t)) return 'https://' + t
  return SEARCH + encodeURIComponent(t)
}
const isInternal = (u) => typeof u === 'string' && u.startsWith('ethic://')

let browserSession, messengerSession, extensions, webStore
let privateSeq = 0
let chromeUAInfo = null
const uaHooked = new WeakSet()
// Сайты за защитой Qrator (например foxford.ru) пропускают Chromium только с честным UA «Electron/…»:
// подмена под Google Chrome при движке Electron даёт 403 на /__qrator/validate. Для таких сайтов отдаём честный UA.
const HONEST_DEFAULT = ['foxford.ru', 'foxford.io', 'ngcdn.ru']
const honestHosts = () => [...new Set([...HONEST_DEFAULT, ...(settings().honestHosts || [])])]
function isHonestHost (h) { h = String(h || '').replace(/^www\./, ''); return !!h && honestHosts().some(x => h === x || h.endsWith('.' + x)) }
function learnHonest (h) {
  h = String(h || '').replace(/^www\./, ''); if (!h || isHonestHost(h)) return false
  const s = settings(); s.honestHosts = [...(s.honestHosts || []), h].slice(-200); store.set('settings', s); return true
}
// Заголовки для всех запросов сессии
function applyChromeHeaders (ses) {
  if (!chromeUAInfo || uaHooked.has(ses)) return
  uaHooked.add(ses)
  const { SEC_CH_UA, HONEST_UA } = chromeUAInfo
  ses.setUserAgent(stripUA(ses.getUserAgent()))
  ses.webRequest.onBeforeSendHeaders({ urls: ['https://*/*', 'http://*/*'] }, (d, cb) => {
    const h = d.requestHeaders
    let host = ''; try { host = new URL(d.url).hostname } catch {}
    if (host === 'chromewebstore.google.com' || (host === 'chrome.google.com' && d.url.includes('/webstore'))) {
      // Chrome Web Store: sec-ch-ua как у «Google Chrome», чтобы не было баннера «Switch to Chrome»
      for (const k of Object.keys(h)) if (/^(sec-ch-ua)$/i.test(k)) delete h[k]
      h['sec-ch-ua'] = SEC_CH_UA
      return cb({ requestHeaders: h })
    }
    if (d.url.includes('/__qrator/') && learnHonest(host)) {
      // новый сайт за Qrator: запоминаем и перезагружаем вкладку уже с честным UA
      const wc = d.webContents
      if (wc && !wc.isDestroyed()) setTimeout(() => { try { if (!wc.isDestroyed()) { wc.setUserAgent(HONEST_UA); wc.reload() } } catch {} }, 50)
    }
    let top = ''; try { top = d.webContents && !d.webContents.isDestroyed() ? hostOf(d.webContents.getURL()) : '' } catch {}
    if (isHonestHost(host) || isHonestHost(top)) {
      for (const k of Object.keys(h)) if (/^user-agent$/i.test(k)) delete h[k]
      h['User-Agent'] = HONEST_UA
    }
    cb({ requestHeaders: h })
  })
}
// UA вкладки под сайт: честный для сайтов за Qrator, обычный — для остальных
function tabUA (wc, url) {
  try {
    const want = isHonestHost(hostOf(url)) ? chromeUAInfo && chromeUAInfo.HONEST_UA : stripUA(wc.session.getUserAgent())
    if (want && wc.getUserAgent() !== want) wc.setUserAgent(want)
  } catch {}
}
let pendingUpdate = null
const streamer = () => !!settings().streamer
const windows = new Set()
let closedTabs = []

// ---------- история / закладки / загрузки ----------
function addHistory (url, title) {
  if (!url || isInternal(url) || url.startsWith('about:') || url.startsWith('data:')) return
  const h = store.get('history', [])
  const last = h[h.length - 1]
  const now = Date.now()
  if (last && last.url === url && now - last.time < 60000) { last.title = title || last.title; store.set('history', h); return }
  h.push({ url, title: title || url, time: now })
  if (h.length > 20000) h.splice(0, h.length - 20000)
  store.set('history', h)
}
function updateHistoryTitle (url, title) {
  const h = store.get('history', [])
  for (let i = h.length - 1; i >= Math.max(0, h.length - 20); i--) {
    if (h[i].url === url) { h[i].title = title; store.set('history', h); return }
  }
}
const bookmarks = () => store.get('bookmarks', [])
function setBookmarks (b) { store.set('bookmarks', b); broadcastUI('bookmarks', b); broadcastInternal('bookmarks', b) }

const downloads = new Map()
let dlSeq = 1
function downloadList () {
  const saved = store.get('downloads', [])
  const live = [...downloads.values()].map(d => d.info)
  const ids = new Set(live.map(d => d.id))
  return [...live, ...saved.filter(d => !ids.has(d.id))].sort((a, b) => b.start - a.start)
}
function pushDownloads () {
  const list = downloadList()
  broadcastUI('downloads', list.slice(0, 30))
  broadcastInternal('downloads', list)
}
function uniquePath (dir, name) {
  name = name.replace(/[<>:"/\\|?*]/g, '_') || 'download'
  let p = path.join(dir, name)
  const ext = path.extname(name); const base = path.basename(name, ext)
  for (let i = 1; fs.existsSync(p); i++) p = path.join(dir, `${base} (${i})${ext}`)
  return p
}

// ---------- огнеупорные сайты ----------
const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, '') } catch { return '' } }
const fireproofList = () => settings().fireproof || []
const hostMatch = (a, b) => !!a && !!b && (a === b || a.endsWith('.' + b) || b.endsWith('.' + a))
function isFireproof (url) { const h = hostOf(url); return !!h && fireproofList().some(f => hostMatch(h, f)) }
function setFireproof (url, on) {
  const h = hostOf(url); if (!h) return
  const s = settings(); const list = (s.fireproof || []).filter(f => f !== h)
  if (on) list.push(h)
  s.fireproof = list; store.set('settings', s)
  for (const w of windows) w.pushTabs()
}
function bookmarkTabs (list) {
  const b = bookmarks(); const have = new Set(b.map(x => x.url)); let n = 0
  for (const t of list) {
    const url = t.wc.getURL()
    if (!url || isInternal(url) || have.has(url)) continue
    have.add(url); n++
    b.push({ id: Date.now().toString(36) + n, url, title: t.wc.getTitle() || url, favicon: t.favicon || null, added: Date.now() })
  }
  if (n) setBookmarks(b)
  return n
}

// ---------- окно браузера ----------
const TABSTRIP_H = 40
const TOOLBAR_H = 46
const BOOKMARKS_H = 32
const SIDEBAR_HEAD = 38
const HANDLE_W = 6

let COMPACT_CSS = ''
try { COMPACT_CSS = fs.readFileSync(path.join(ROOT, 'ui', 'messenger-compact.css'), 'utf8') } catch {}

class EthicWindow {
  constructor ({ urls = null, bounds = null, priv = false, pinned = null } = {}) {
    const s = settings()
    this.priv = !!priv
    this.ses = priv ? createPrivateSession() : browserSession
    const b = bounds || s.bounds || { width: 1360, height: 860 }
    this.win = new BrowserWindow({
      ...b, ...HIDDEN_OPTS, minWidth: 640, minHeight: 420,
      show: false, backgroundColor: '#000000', icon: ICON, title: 'Ethic Browser',
      frame: false, titleBarStyle: 'hidden',
      titleBarOverlay: { color: '#000000', symbolColor: '#f5f5f7', height: TABSTRIP_H },
      webPreferences: {
        preload: path.join(ROOT, 'ui-preload.js'),
        sandbox: false, contextIsolation: true, nodeIntegration: false, spellcheck: false
      }
    })
    this.id = this.win.id
    this.tabs = []
    this.activeId = null
    this.htmlFullscreen = false
    this.sidebar = null
    this.sidebarOpen = !!(s.sidebarOpen && s.sidebarPinned)
    this.sidebarWidth = s.sidebarWidth
    this.sidebarAnim = this.sidebarOpen ? 1 : 0
    windows.add(this)

    if (!bounds && s.maximized && !HIDDEN) this.win.maximize()
    this.win.once('ready-to-show', () => { if (HIDDEN) { this.win.setPosition(-10000, -10000); this.win.showInactive() } else this.win.show() })
    this.win.loadFile(path.join(ROOT, 'ui', 'index.html'))
    this.win.webContents.on('before-input-event', (e, input) => this.onKey(e, input, null))
    this.win.on('resize', () => this.layout())
    this.win.on('enter-full-screen', () => { this.sendUI('fullscreen', true); this.layout() })
    this.win.on('leave-full-screen', () => { this.sendUI('fullscreen', false); this.htmlFullscreen = false; this.layout() })
    this.win.on('focus', () => { const t = this.active(); if (t) extCall('selectTab', t.wc) })
    this.win.on('close', () => { if (!this.priv) this.saveState() })
    this.win.on('closed', () => {
      windows.delete(this)
      if (this.priv) { this.ses.clearStorageData().catch(() => {}); this.ses.clearCache().catch(() => {}) }
      for (const t of this.tabs) { try { t.wc.close() } catch {} }
      try { this.sidebar && this.sidebar.webContents.close() } catch {}
    })
    this.win.webContents.once('did-finish-load', () => {
      this.sendUI('init', {
        tabs: this.tabState(), bookmarks: bookmarks(), settings: this.uiSettings(),
        downloads: downloadList().slice(0, 30), platform: process.platform, private: this.priv,
        update: pendingUpdate
      })
      this.createSidebar()
      this.ensureOverlay()
      {
        const pins = !this.priv && Array.isArray(pinned) ? pinned.filter(Boolean) : []
        pins.forEach((u) => this.createTab(u, { active: false, pinned: true }))
        const list = urls && urls.length ? urls : (pins.length ? [] : [NEWTAB])
        list.forEach((u, i) => this.createTab(u, { active: i === 0 }))
        if (!list.length || !this.activeId) { const f = this.tabs[0]; if (f) this.selectTab(f.id) }
      }
      this.layout()
    })
  }

  uiSettings () {
    const s = settings()
    return { bookmarksBar: s.bookmarksBar, sidebarOpen: this.sidebarOpen, sidebarPinned: s.sidebarPinned, sidebarWidth: this.sidebarWidth, streamer: !!s.streamer, adblock: s.adblock !== false }
  }

  sendUI (ch, data) { if (!this.win.isDestroyed()) this.win.webContents.send('ui:' + ch, data) }
  active () { return this.tabs.find(t => t.id === this.activeId) }
  tab (id) { return this.tabs.find(t => t.id === id) }

  savePinned (s = settings()) {
    if (this.priv) return
    if (windows.size > 1 && !this.isMain) return
    s.pinnedTabs = this.tabs.filter(t => t.pinned).map(t => t.wc.getURL()).filter(u => u && !u.startsWith('about:'))
  }
  pinTab (id, pin) {
    const i = this.tabs.findIndex(t => t.id === id); if (i < 0) return
    const [t] = this.tabs.splice(i, 1)
    t.pinned = !!pin
    const np = this.tabs.filter(x => x.pinned).length
    this.tabs.splice(np, 0, t)
    this.isMain = true
    if (!this.priv) { const s = settings(); this.savePinned(s); store.set('settings', s) }
    this.pushTabs()
  }
  detachTab (id) {
    const i = this.tabs.findIndex(t => t.id === id); if (i < 0) return null
    const [t] = this.tabs.splice(i, 1)
    for (const f of t.offs || []) f()
    try { this.win.contentView.removeChildView(t.view) } catch {}
    extCall('removeTab', t.wc)
    if (this.tabs.length === 0) { if (windows.size > 1) this.win.close(); else this.createTab(NEWTAB) }
    else if (this.activeId === id) this.selectTab(this.tabs[Math.min(i, this.tabs.length - 1)].id)
    else this.pushTabs()
    return t
  }
  moveToNewWindow (id) {
    const x = this.tab(id); if (!x || this.tabs.length < 2) return
    const url = x.wc.getURL() || NEWTAB
    const r = this.win.getBounds()
    // WebContentsView нельзя «переприсоединить» к другому окну — открываем ту же страницу в новом окне
    const w = new EthicWindow({ bounds: { x: r.x + 40, y: r.y + 40, width: r.width, height: r.height }, priv: this.priv, urls: [url] })
    const had = closedTabs.length
    this.removeTab(id)
    if (closedTabs.length > had) closedTabs.pop()
    return w
  }
  saveState () {

    const s = settings()
    s.maximized = this.win.isMaximized()
    if (!this.win.isMaximized() && !this.win.isFullScreen()) s.bounds = this.win.getBounds()
    if (windows.size <= 1) s.lastSession = this.tabs.filter(t => !t.pinned).map(t => t.wc.getURL()).filter(u => u && !u.startsWith('about:'))
    this.savePinned(s)
    store.set('settings', s)
  }

  topOffset () {
    if (this.htmlFullscreen) return 0
    const s = settings()
    return TABSTRIP_H + TOOLBAR_H + (s.bookmarksBar && !s.streamer ? BOOKMARKS_H : 0)
  }

  layout () {
    if (this.win.isDestroyed()) return
    const [w, h] = this.win.getContentSize()
    const top = this.topOffset()
    const sbw = Math.round((this.sidebarWidth + HANDLE_W) * this.sidebarAnim)
    const showSidebar = !this.htmlFullscreen && this.sidebarAnim > 0
    if (this.sidebar) {
      this.sidebar.setVisible(showSidebar)
      if (showSidebar) {
        this.sidebar.setBounds({ x: sbw - this.sidebarWidth - HANDLE_W, y: top + SIDEBAR_HEAD, width: this.sidebarWidth, height: Math.max(0, h - top - SIDEBAR_HEAD) })
      }
    }
    const left = showSidebar ? sbw : 0
    for (const t of this.tabs) {
      if (t.id === this.activeId) {
        t.view.setVisible(true)
        t.view.setBounds({ x: left, y: top, width: Math.max(0, w - left), height: Math.max(0, h - top) })
      } else t.view.setVisible(false)
    }
    this.sendUI('layout', { top, sidebar: showSidebar ? sbw : 0, sidebarWidth: this.sidebarWidth, open: this.sidebarOpen })
  }

  // ---- вкладки ----
  createTab (url, { active = true, webContents = null, index = null, pinned = false, title = null, favicon = null } = {}) {
    const view = webContents
      ? new WebContentsView({ webContents })
      : new WebContentsView({ webPreferences: { session: this.ses, sandbox: true, contextIsolation: true, nodeIntegration: false } })
    view.setBackgroundColor('#000000')
    const wc = view.webContents
    const tab = { id: wc.id, view, wc, title: title || 'Новая вкладка', favicon, loading: false, blocked: 0, pinned: !!pinned }
    const np = this.tabs.filter(x => x.pinned).length
    if (tab.pinned) { index = np } else if (index == null) index = this.tabs.length
    else index = Math.max(index, np)
    this.tabs.splice(index, 0, tab)
    this.win.contentView.addChildView(view)
    if (this.sidebar) { this.win.contentView.addChildView(this.sidebar) } // сайдбар поверх при анимации
    if (this.ov && this.ov.getVisible && this.ov.getVisible()) this.win.contentView.addChildView(this.ov)
    view.setVisible(false)
    extCall('addTab', wc, this.win)
    this.wireTab(tab)
    if (url) { tabUA(wc, toUrl(url)); wc.loadURL(toUrl(url)).catch(() => {}) }
    if (active || !this.activeId) this.selectTab(tab.id)
    else this.pushTabs()
    return tab
  }

  wireTab (tab) {
    const { wc } = tab
    tab.offs = []
    const on = (ev, fn) => { wc.on(ev, fn); tab.offs.push(() => { try { wc.off(ev, fn) } catch {} }) }
    const upd = () => this.pushTabs()
    on('did-start-navigation', (e, u, inPlace, isMain) => { const url = typeof u === 'string' ? u : e.url; const main = typeof u === 'string' ? isMain : e.isMainFrame; const same = typeof u === 'string' ? inPlace : e.isSameDocument; if (main && !same) tabUA(wc, url) })
    on('did-start-loading', () => { tab.loading = true; upd() })
    on('did-stop-loading', () => { tab.loading = false; upd() })
    on('page-title-updated', (e, title) => { tab.title = title; if (!this.priv) updateHistoryTitle(wc.getURL(), title); upd() })
    on('page-favicon-updated', (e, favs) => { tab.favicon = favs && favs[0]; upd() })
    on('did-navigate', (e, url) => { tab.favicon = isInternal(url) ? null : tab.favicon; if (!this.priv) addHistory(url, wc.getTitle()); upd() })
    on('did-navigate-in-page', (e, url, isMain) => { if (isMain) { if (!this.priv) addHistory(url, wc.getTitle()); upd() } })
    on('did-fail-load', (e, code, desc, url, isMain) => {
      if (!isMain || code === -3) return
      wc.loadURL('ethic://error/?' + new URLSearchParams({ url, code: String(code), desc })).catch(() => {})
    })
    on('audio-state-changed', upd)
    on('enter-html-full-screen', () => { this.htmlFullscreen = true; this.win.setFullScreen(true); this.sendUI('htmlfs', true); this.layout() })
    on('leave-html-full-screen', () => { this.htmlFullscreen = false; this.win.setFullScreen(false); this.sendUI('htmlfs', false); this.layout() })
    on('before-input-event', (e, input) => this.onKey(e, input, tab))
    on('focus', () => { if (this.sidebarOpen && !settings().sidebarPinned) this.toggleSidebar(false) })
    on('found-in-page', (e, r) => this.sendUI('found', { active: r.activeMatchOrdinal, total: r.matches }))
    on('context-menu', (e, params) => this.contextMenu(tab, params))
    on('destroyed', () => this.removeTab(tab.id, true))
    wc.setWindowOpenHandler((d) => {
      if (d.disposition === 'new-window') {
        return { action: 'allow', overrideBrowserWindowOptions: { backgroundColor: '#000000', icon: ICON, autoHideMenuBar: true, webPreferences: { session: this.ses } } }
      }
      if (d.disposition === 'foreground-tab' || d.disposition === 'background-tab') {
        return {
          action: 'allow', outlivesOpener: true,
          createWindow: (opts) => {
            const idx = this.tabs.indexOf(tab) + 1
            const t = this.createTab(null, { active: d.disposition === 'foreground-tab', webContents: opts.webContents, index: idx })
            return t.wc
          }
        }
      }
      return { action: 'allow' }
    })
  }

  tabState () {
    return this.tabs.map(t => {
      const url = t.wc.isDestroyed() ? '' : t.wc.getURL()
      return {
        id: t.id, title: t.title || url, url, favicon: t.favicon, loading: t.loading, blocked: t.blocked, pinned: !!t.pinned, fireproof: isFireproof(url),
        adAllowed: adblock.isAllowedHost((() => { try { return new URL(url).hostname } catch { return '' } })()),
        audible: !t.wc.isDestroyed() && t.wc.isCurrentlyAudible(), muted: !t.wc.isDestroyed() && t.wc.isAudioMuted(),
        canBack: !t.wc.isDestroyed() && t.wc.navigationHistory.canGoBack(),
        canFwd: !t.wc.isDestroyed() && t.wc.navigationHistory.canGoForward(),
        zoom: t.wc.isDestroyed() ? 1 : t.wc.getZoomFactor()
      }
    })
  }
  pushTabs () {
    if (this._pt) return
    this._pt = setImmediate(() => {
      this._pt = null
      this.sendUI('tabs', { tabs: this.tabState(), activeId: this.activeId })
      const t = this.active()
      this.win.setTitle(t && !streamer() ? `${t.title} — Ethic Browser` : (this.priv ? 'Приватное окно — Ethic Browser' : 'Ethic Browser'))
    })
  }

  selectTab (id) {
    const t = this.tab(id)
    if (!t) return
    this.activeId = id
    this.layout()
    extCall('selectTab', t.wc)
    if (!isInternal(t.wc.getURL()) || t.wc.getURL() !== NEWTAB) t.wc.focus()
    this.pushTabs()
  }

  removeTab (id, destroyed = false) {
    const i = this.tabs.findIndex(t => t.id === id)
    if (i < 0) return
    const [t] = this.tabs.splice(i, 1)
    if (!destroyed) {
      const u = t.wc.getURL()
      if (u) { closedTabs.push(u); if (closedTabs.length > 25) closedTabs.shift() }
    }
    try { this.win.contentView.removeChildView(t.view) } catch {}
    if (!destroyed) { try { t.wc.close() } catch {} }
    if (this.tabs.length === 0) {
      if (!this.win.isDestroyed()) { if (windows.size > 1) this.win.close(); else this.createTab(NEWTAB) }
      return
    }
    if (this.activeId === id) this.selectTab(this.tabs[Math.min(i, this.tabs.length - 1)].id)
    else this.pushTabs()
  }

  cycle (d) {
    const i = this.tabs.findIndex(t => t.id === this.activeId)
    const n = this.tabs.length
    if (n) this.selectTab(this.tabs[(i + d + n) % n].id)
  }

  // ---- сайдбар Ethic Messenger ----
  createSidebar () {
    const v = new WebContentsView({ webPreferences: { session: messengerSession, sandbox: true, contextIsolation: true, nodeIntegration: false } })
    v.setBackgroundColor('#000000')
    v.setBorderRadius && v.setBorderRadius(14)
    this.sidebar = v
    this.win.contentView.addChildView(v)
    v.setVisible(false)
    const wc = v.webContents
    wc.loadURL(MESSENGER_URL).catch(() => {})
    wc.setWindowOpenHandler((d) => { this.createTab(d.url); return { action: 'deny' } })
    wc.on('will-navigate', (e, url) => {
      try { if (new URL(url).host !== new URL(MESSENGER_URL).host) { e.preventDefault(); this.createTab(url) } } catch {}
    })
    wc.on('page-title-updated', (e, title) => {
      const m = /\((\d+)\)/.exec(title)
      this.sendUI('messenger-unread', m ? Number(m[1]) : 0)
    })
    wc.on('before-input-event', (e, input) => this.onKey(e, input, null))
    wc.on('did-fail-load', (e, code, desc, url, isMain) => { if (isMain && code !== -3) this.sendUI('messenger-error', desc) })
    wc.on('did-finish-load', () => { this.sendUI('messenger-error', null); muteMessenger(wc, streamer()) })
    wc.on('dom-ready', () => { try { if (COMPACT_CSS) wc.insertCSS(COMPACT_CSS).catch(() => {}) } catch {} })
  }

  toggleSidebar (open) {
    open = open == null ? !this.sidebarOpen : !!open
    this.sidebarOpen = open
    setSetting('sidebarOpen', open)
    this.sendUI('settings', this.uiSettings())
    clearInterval(this._anim)
    const from = this.sidebarAnim; const to = open ? 1 : 0; const t0 = Date.now(); const dur = 170
    this._anim = setInterval(() => {
      const k = Math.min(1, (Date.now() - t0) / dur)
      const e = 1 - Math.pow(1 - k, 3)
      this.sidebarAnim = from + (to - from) * e
      this.layout()
      if (k >= 1) {
        clearInterval(this._anim)
        if (open && this.sidebar) this.sidebar.webContents.focus()
      }
    }, 16)
  }

  startSidebarResize () {
    if (this.overlay) return
    const ov = new WebContentsView({ webPreferences: { sandbox: true } })
    ov.setBackgroundColor('#00000000')
    const [w, h] = this.win.getContentSize()
    ov.setBounds({ x: 0, y: 0, width: w, height: h })
    this.win.contentView.addChildView(ov)
    this.overlay = ov
    ov.webContents.loadURL('data:text/html,' + encodeURIComponent(
      '<html><body style="margin:0;height:100vh;cursor:ew-resize;background:transparent" onmouseup="document.title=\'up\'" onmouseleave="document.title=\'up\'"></body></html>'))
    const stop = () => {
      clearInterval(this._rs)
      if (!this.overlay) return
      try { this.win.contentView.removeChildView(this.overlay); this.overlay.webContents.close() } catch {}
      this.overlay = null
      setSetting('sidebarWidth', this.sidebarWidth)
    }
    ov.webContents.on('page-title-updated', (e, t) => { if (t === 'up') stop() })
    const cb = this.win.getContentBounds()
    this._rs = setInterval(() => {
      const p = screen.getCursorScreenPoint()
      this.sidebarWidth = Math.max(300, Math.min(Math.round(w * 0.6), p.x - cb.x - HANDLE_W / 2))
      this.layout()
    }, 16)
    setTimeout(() => { if (this.overlay) ov.webContents.focus() }, 30)
  }

  // ---- клавиши ----
  onKey (e, input, tab) {
    if (input.type !== 'keyDown') return
    const c = input.control || input.meta; const s = input.shift; const a = input.alt
    const k = input.key.length === 1 ? input.key.toLowerCase() : input.key
    const code = input.code
    let handled = true
    const t = tab || this.active()
    if (c && (code === 'KeyT') && !s) this.createTab(NEWTAB)
    else if (c && code === 'KeyT' && s) { const u = closedTabs.pop(); if (u) this.createTab(u) }
    else if (c && (code === 'KeyW' || k === 'F4')) { if (this.activeId) this.removeTab(this.activeId) }
    else if (c && k === 'Tab') this.cycle(s ? -1 : 1)
    else if (c && (k === 'PageDown')) this.cycle(1)
    else if (c && (k === 'PageUp')) this.cycle(-1)
    else if (c && /^Digit[1-9]$/.test(code)) { const n = Number(code.slice(5)); const tt = n === 9 ? this.tabs[this.tabs.length - 1] : this.tabs[n - 1]; if (tt) this.selectTab(tt.id) }
    else if ((c && code === 'KeyL') || (a && code === 'KeyD') || k === 'F6') { this.win.webContents.focus(); this.sendUI('focus-address') }
    else if ((c && code === 'KeyR') || k === 'F5') { if (t) { if (s || (c && k === 'F5')) t.wc.reloadIgnoringCache(); else t.wc.reload() } }
    else if (a && k === 'ArrowLeft') { if (t && t.wc.navigationHistory.canGoBack()) t.wc.navigationHistory.goBack() }
    else if (a && k === 'ArrowRight') { if (t && t.wc.navigationHistory.canGoForward()) t.wc.navigationHistory.goForward() }
    else if (c && code === 'KeyH') this.createTab('ethic://history/')
    else if (c && code === 'KeyJ') this.createTab('ethic://downloads/')
    else if (c && s && code === 'KeyO') this.createTab('ethic://bookmarks/')
    else if (c && s && code === 'KeyD') this.bookmarkAllDialog()
    else if (c && code === 'KeyD') this.sendUI('toggle-bookmark')
    else if (c && s && code === 'KeyB') { setSetting('bookmarksBar', !settings().bookmarksBar); this.sendUI('settings', this.uiSettings()); this.layout() }
    else if (c && s && code === 'KeyM') this.toggleSidebar()
    else if (c && s && code === 'KeyN') newWindow(null, true)
    else if (c && !s && code === 'KeyN') newWindow()
    else if (c && s && code === 'KeyS') toggleStreamer()
    else if (c && s && code === 'KeyP') this.pip()
    else if (c && !s && code === 'KeyS') { if (t) savePage(this, t.wc) }
    else if (c && code === 'KeyF') { this.win.webContents.focus(); this.sendUI('find') }
    else if (c && (k === '=' || k === '+' || code === 'NumpadAdd')) { if (t) { t.wc.setZoomFactor(Math.min(5, t.wc.getZoomFactor() + 0.1)); this.pushTabs() } }
    else if (c && (k === '-' || code === 'NumpadSubtract')) { if (t) { t.wc.setZoomFactor(Math.max(0.25, t.wc.getZoomFactor() - 0.1)); this.pushTabs() } }
    else if (c && (code === 'Digit0' || code === 'Numpad0')) { if (t) { t.wc.setZoomFactor(1); this.pushTabs() } }
    else if (k === 'F11') this.win.setFullScreen(!this.win.isFullScreen())
    else if (k === 'F12' || (c && s && code === 'KeyI')) { if (t) t.wc.toggleDevTools() }
    else if (c && code === 'KeyU') { if (t) this.createTab('view-source:' + t.wc.getURL()) }
    else if (c && code === 'KeyP') { if (t) t.wc.print() }
    else if (k === 'Escape' && tab == null) handled = false
    else handled = false
    if (handled) e.preventDefault()
  }

  // ---- оверлей: свои меню, диалоги и анимация «огня» поверх страницы ----
  ensureOverlay () {
    if (this.ov) return this.ovReady
    const ov = new WebContentsView({ webPreferences: { preload: path.join(ROOT, 'overlay-preload.js'), sandbox: true, contextIsolation: true } })
    ov.setBackgroundColor('#00000000')
    this.ov = ov
    this.ovWaiters = new Map()
    this.ovSeq = 0
    this.win.contentView.addChildView(ov)
    ov.setVisible(false)
    this.ovReady = ov.webContents.loadFile(path.join(ROOT, 'ui', 'overlay.html')).catch(() => {})
    ov.webContents.on('before-input-event', (e, input) => { if (input.type === 'keyDown' && input.key === 'F12' && process.env.ETHIC_DEBUG) ov.webContents.openDevTools({ mode: 'detach' }) })
    return this.ovReady
  }
  async showOverlay (payload) {
    await this.ensureOverlay()
    if (this.win.isDestroyed()) return null
    // предыдущий открытый оверлей закрываем как «отмена»
    for (const [t, fn] of this.ovWaiters) { this.ovWaiters.delete(t); fn(null) }
    const [w, h] = this.win.getContentSize()
    this.win.contentView.addChildView(this.ov) // наверх
    this.ov.setBounds({ x: 0, y: 0, width: w, height: h })
    this.ov.setVisible(true)
    this.ov.webContents.focus()
    const token = ++this.ovSeq
    return new Promise((resolve) => {
      this.ovWaiters.set(token, (v) => {
        if (this.ovWaiters.size === 0 && this.ov && !this.win.isDestroyed()) { this.ov.setVisible(false); const t = this.active(); if (t && payload.type === 'menu') t.wc.focus() }
        resolve(v)
      })
      this.ov.webContents.send('overlay:show', { ...payload, token })
    })
  }
  overlayResult (token, value) {
    const fn = this.ovWaiters.get(token)
    if (!fn) return
    this.ovWaiters.delete(token)
    fn(value)
  }
  // Меню из шаблона в стиле Electron: { label, icon, accelerator, click, type, checked, enabled, submenu, role }
  async popup (template, { x = 0, y = 0, align = 'left', target = null } = {}) {
    const clicks = new Map(); let seq = 0
    const roleFn = (role) => {
      const wc = target || (this.active() && this.active().wc)
      const m = { undo: 'undo', redo: 'redo', cut: 'cut', copy: 'copy', paste: 'paste', selectAll: 'selectAll', pasteAndMatchStyle: 'pasteAndMatchStyle' }[role]
      return m && wc ? () => wc[m]() : null
    }
    const ser = (items) => {
      const out = []
      for (const it of items) {
        if (!it || it.visible === false) continue
        if (it.type === 'separator') { if (out.length && out[out.length - 1].type !== 'separator') out.push({ type: 'separator' }); continue }
        if (it.type === 'header') { out.push({ type: 'header', label: it.label }); continue }
        const id = ++seq
        const fn = it.click || (it.role ? roleFn(it.role) : null)
        if (fn) clicks.set(id, fn)
        const sub = it.submenu ? ser(Array.isArray(it.submenu) ? it.submenu : (it.submenu.items || [])) : null
        out.push({
          id, label: String(it.label || '').replace(/&(?=\S)/g, ''), icon: it.icon && typeof it.icon === 'string' ? it.icon : undefined,
          iconUrl: it.icon && typeof it.icon === 'object' && it.icon.toDataURL ? it.icon.resize({ width: 16 }).toDataURL() : undefined,
          accel: it.accelerator ? String(it.accelerator).replace('CmdOrCtrl', 'Ctrl') : undefined,
          checked: (it.type === 'checkbox' || it.type === 'radio') ? !!it.checked : undefined,
          enabled: it.enabled !== false, danger: !!it.danger, submenu: sub && sub.length ? sub : undefined
        })
      }
      while (out.length && out[out.length - 1].type === 'separator') out.pop()
      return out
    }
    const items = ser(template)
    if (!items.length) return
    const id = await this.showOverlay({ type: 'menu', items, x, y, align })
    const fn = id != null && clicks.get(id)
    if (fn) { try { fn() } catch (e) { console.error(e) } }
  }
  async saveBookmarkDialog (tab) {
    const url = tab.wc.getURL(); if (!url || isInternal(url)) return
    const r = await this.dialog({ icon: 'star', message: 'Сохранить страницу в закладках', detail: url, input: { type: 'text', placeholder: 'Название', value: tab.wc.getTitle() || url }, buttons: ['Отмена', 'Сохранить'], defaultId: 1, cancelId: 0 })
    if (r.response !== 1) return
    const b = bookmarks().filter(x => x.url !== url)
    b.push({ id: Date.now().toString(36), url, title: (r.value || '').trim() || tab.wc.getTitle() || url, favicon: tab.favicon || null, added: Date.now() })
    setBookmarks(b)
    this.sendUI('settings', this.uiSettings())
  }
  async bookmarkAllDialog () {
    const list = this.tabs.filter(t => { const u = t.wc.getURL(); return u && !isInternal(u) })
    if (!list.length) { await this.dialog({ icon: 'star', message: 'Нет вкладок для сохранения', detail: 'Откройте страницы сайтов — внутренние страницы Ethic в закладки не добавляются.', buttons: ['Понятно'] }); return }
    const r = await this.dialog({ icon: 'folder', message: 'Добавить все вкладки в закладки?', detail: 'Страниц: ' + list.length + '. Уже сохранённые будут пропущены.', buttons: ['Отмена', 'Добавить'], defaultId: 1, cancelId: 0 })
    if (r.response !== 1) return
    bookmarkTabs(list)
  }
  async dialog (opts) {
    const r = await this.showOverlay({ type: 'dialog', ...opts })
    return r || { response: opts.cancelId ?? 0, checkboxChecked: false, value: undefined }
  }
  viewOffset (wc) {
    const t = this.tabs.find(x => x.wc === wc)
    if (t) { const b = t.view.getBounds(); return { x: b.x, y: b.y } }
    if (this.sidebar && this.sidebar.webContents === wc) { const b = this.sidebar.getBounds(); return { x: b.x, y: b.y } }
    return { x: 0, y: 0 }
  }

  // ---- огонь: сжечь вкладки и данные ----
  async fire () {
    if (!this.priv) {
      const r = await this.dialog({ icon: 'fire', message: 'Сжечь вкладки и данные?', detail: 'Закроются все вкладки этого окна, удалятся история, cookies и кеш сайтов. Вы выйдете из аккаунтов на сайтах. Закладки, пароли и расширения останутся.', buttons: ['Отмена', 'Сжечь'], defaultId: 1, cancelId: 0 })
      if (r.response !== 1) return
    }
    await this.showOverlay({ type: 'fire' })
    const old = [...this.tabs]
    this.createTab(NEWTAB)
    for (const t of old) this.removeTab(t.id)
    closedTabs = []
    if (this.priv) {
      await this.ses.clearStorageData().catch(() => {})
      await this.ses.clearCache().catch(() => {})
    } else {
      store.set('history', [])
      await this.ses.clearCache().catch(() => {})
      const keep = fireproofList()
      for (const c of await this.ses.cookies.get({}).catch(() => [])) {
        const d = String(c.domain || '').replace(/^\./, '')
        if (keep.some(f => hostMatch(d, f))) continue
        const u = (c.secure ? 'https://' : 'http://') + d + (c.path || '/')
        await this.ses.cookies.remove(u, c.name).catch(() => {})
      }
      broadcastInternal('history', [])
    }
  }

  // ---- картинка в картинке ----
  async pip () {
    const t = this.active(); if (!t) return
    const code = `(async()=>{try{if(document.pictureInPictureElement){await document.exitPictureInPicture();return 'exit'}
      const v=[...document.querySelectorAll('video')].filter(v=>v.readyState>0&&v.offsetWidth>0).sort((a,b)=>b.offsetWidth*b.offsetHeight-a.offsetWidth*a.offsetHeight)[0];
      if(!v)return 'none'; v.disablePictureInPicture=false; await v.requestPictureInPicture(); return 'ok'}catch(e){return 'err:'+e.message}})()`
    const frames = [t.wc.mainFrame, ...t.wc.mainFrame.framesInSubtree.filter(f => f !== t.wc.mainFrame)]
    let res = 'none'
    for (const f of frames) {
      try { res = await f.executeJavaScript(code, true) } catch { continue }
      if (res === 'ok' || res === 'exit') return res
    }
    this.dialog({ icon: 'pip', message: 'Видео не найдено', detail: res.startsWith('err:') ? 'Сайт не разрешает режим «картинка в картинке».' : 'Запустите видео на странице и нажмите кнопку ещё раз.', buttons: ['Понятно'] })
    return res
  }

  // ---- контекстное меню страницы ----
  contextMenu (tab, p) {
    const wc = tab.wc
    const off = this.viewOffset(wc)
    const items = []
    if (p.linkURL) {
      items.push({ label: 'Открыть в новой вкладке', icon: 'tab', click: () => this.createTab(p.linkURL, { active: false, index: this.tabs.indexOf(tab) + 1 }) })
      items.push({ label: 'Открыть в новом окне', icon: 'window', click: () => newWindow([p.linkURL]) })
      items.push({ label: 'Открыть в приватном окне', icon: 'private', click: () => newWindow([p.linkURL], true) })
      items.push({ label: 'Копировать адрес ссылки', icon: 'link', click: () => clipboard.writeText(p.linkURL) })
      items.push({ type: 'separator' })
    }
    if (p.mediaType === 'image' && p.srcURL) {
      items.push({ label: 'Открыть картинку в новой вкладке', icon: 'image', click: () => this.createTab(p.srcURL, { active: false }) })
      items.push({ label: 'Сохранить картинку', icon: 'save', click: () => wc.downloadURL(p.srcURL) })
      items.push({ label: 'Копировать картинку', icon: 'copy', click: () => wc.copyImageAt(p.x, p.y) })
      items.push({ label: 'Копировать адрес картинки', icon: 'link', click: () => clipboard.writeText(p.srcURL) })
      items.push({ type: 'separator' })
    }
    if (p.mediaType === 'video') {
      items.push({ label: 'Картинка в картинке', icon: 'pip', click: () => this.pip() })
      if (p.srcURL && /^https?:/.test(p.srcURL)) items.push({ label: 'Сохранить видео', icon: 'save', click: () => wc.downloadURL(p.srcURL) })
      items.push({ type: 'separator' })
    }
    if (p.isEditable) {
      if (p.misspelledWord && p.dictionarySuggestions.length) {
        for (const sug of p.dictionarySuggestions.slice(0, 5)) items.push({ label: sug, icon: 'check', click: () => wc.replaceMisspelling(sug) })
        items.push({ type: 'separator' })
      }
      items.push({ label: 'Отменить', icon: 'undo', accelerator: 'Ctrl+Z', enabled: p.editFlags.canUndo, click: () => wc.undo() })
      items.push({ label: 'Повторить', icon: 'redo', accelerator: 'Ctrl+Y', enabled: p.editFlags.canRedo, click: () => wc.redo() })
      items.push({ type: 'separator' })
      items.push({ label: 'Вырезать', icon: 'cut', accelerator: 'Ctrl+X', enabled: p.editFlags.canCut, click: () => wc.cut() })
      items.push({ label: 'Копировать', icon: 'copy', accelerator: 'Ctrl+C', enabled: p.editFlags.canCopy, click: () => wc.copy() })
      items.push({ label: 'Вставить', icon: 'paste', accelerator: 'Ctrl+V', enabled: p.editFlags.canPaste, click: () => wc.paste() })
      items.push({ label: 'Выделить всё', icon: 'select', accelerator: 'Ctrl+A', click: () => wc.selectAll() })
      if (p.formControlType === 'input-password' || /password/i.test(p.inputFieldType || '')) {
        items.push({ type: 'separator' })
        items.push({ label: 'Пароли Ethic', icon: 'key', click: () => this.createTab('ethic://passwords/') })
      }
      items.push({ type: 'separator' })
    } else if (p.selectionText) {
      const sel = p.selectionText.trim()
      items.push({ label: 'Копировать', icon: 'copy', accelerator: 'Ctrl+C', click: () => wc.copy() })
      items.push({ label: `Найти «${sel.length > 24 ? sel.slice(0, 24) + '…' : sel}»`, icon: 'search', click: () => this.createTab(SEARCH + encodeURIComponent(sel), { index: this.tabs.indexOf(tab) + 1 }) })
      items.push({ type: 'separator' })
    }
    if (!p.linkURL && !p.isEditable && !p.selectionText && p.mediaType === 'none') {
      items.push({ label: 'Назад', icon: 'back', accelerator: 'Alt+←', enabled: wc.navigationHistory.canGoBack(), click: () => wc.navigationHistory.goBack() })
      items.push({ label: 'Вперёд', icon: 'forward', accelerator: 'Alt+→', enabled: wc.navigationHistory.canGoForward(), click: () => wc.navigationHistory.goForward() })
      items.push({ label: 'Обновить', icon: 'reload', accelerator: 'Ctrl+R', click: () => wc.reload() })
      items.push({ type: 'separator' })
      items.push({ label: 'Сохранить страницу как…', icon: 'save', accelerator: 'Ctrl+S', click: () => savePage(this, wc) })
      items.push({ label: 'Печать…', icon: 'print', accelerator: 'Ctrl+P', click: () => wc.print() })
      items.push({ label: 'Исходный код страницы', icon: 'code', accelerator: 'Ctrl+U', click: () => this.createTab('view-source:' + wc.getURL()) })
      items.push({ type: 'separator' })
    }
    if (!this.priv) {
      try {
        const ext = extensions.getContextMenuItems(wc, p)
        if (ext && ext.length) {
          items.push({ type: 'header', label: 'Расширения' })
          const conv = (mi) => ({ label: mi.label, icon: mi.icon && mi.icon.toDataURL ? mi.icon : 'puzzle', enabled: mi.enabled, type: mi.type === 'checkbox' || mi.type === 'radio' ? 'checkbox' : undefined, checked: mi.checked, click: mi.click ? () => mi.click(mi, this.win, {}) : undefined, submenu: mi.submenu ? mi.submenu.items.map(conv) : undefined })
          items.push(...ext.map(conv)); items.push({ type: 'separator' })
        }
      } catch {}
    }
    items.push({ label: 'Просмотреть код', icon: 'code', accelerator: 'F12', click: () => wc.inspectElement(p.x, p.y) })
    this.popup(items, { x: p.x + off.x, y: p.y + off.y, target: wc })
  }

  appMenu (x, y) {
    const s = settings()
    const t = this.active()
    const zoom = t ? Math.round(t.wc.getZoomFactor() * 100) : 100
    const tpl = [
      { label: 'Новая вкладка', icon: 'plus', accelerator: 'Ctrl+T', click: () => this.createTab(NEWTAB) },
      { label: 'Новое окно', icon: 'window', accelerator: 'Ctrl+N', click: () => newWindow() },
      { label: 'Приватное окно', icon: 'private', accelerator: 'Ctrl+Shift+N', click: () => newWindow(null, true) },
      { label: 'Открыть закрытую вкладку', icon: 'restore', accelerator: 'Ctrl+Shift+T', enabled: closedTabs.length > 0, click: () => { const u = closedTabs.pop(); if (u) this.createTab(u) } },
      { type: 'separator' },
      { label: 'История', icon: 'history', accelerator: 'Ctrl+H', click: () => this.createTab('ethic://history/') },
      { label: 'Загрузки', icon: 'download', accelerator: 'Ctrl+J', click: () => this.createTab('ethic://downloads/') },
      { label: 'Закладки', icon: 'star', accelerator: 'Ctrl+Shift+O', click: () => this.createTab('ethic://bookmarks/') },
      { label: 'Пароли', icon: 'key', click: () => this.createTab('ethic://passwords/') },
      { label: 'Панель закладок', type: 'checkbox', checked: s.bookmarksBar, accelerator: 'Ctrl+Shift+B', click: () => { setSetting('bookmarksBar', !settings().bookmarksBar); this.sendUI('settings', this.uiSettings()); this.layout() } },
      { type: 'separator' },
      { label: 'Расширения', icon: 'puzzle', click: () => this.createTab('ethic://extensions/') },
      { label: 'Интернет-магазин Chrome', icon: 'store', click: () => this.createTab('https://chromewebstore.google.com/category/extensions?hl=ru') },
      { label: 'Загрузить распакованное…', icon: 'folder', click: () => loadUnpackedDialog(this) },
      { type: 'separator' },
      { label: 'Ethic Messenger', type: 'checkbox', checked: this.sidebarOpen, accelerator: 'Ctrl+Shift+M', click: () => this.toggleSidebar() },
      { label: 'Режим стримера', type: 'checkbox', checked: !!s.streamer, accelerator: 'Ctrl+Shift+S', click: () => toggleStreamer() },
      { label: 'Блокировка рекламы', type: 'checkbox', checked: s.adblock !== false, click: () => toggleAdblock() },
      { label: 'Картинка в картинке', icon: 'pip', accelerator: 'Ctrl+Shift+P', click: () => this.pip() },
      { label: 'Огонь: сжечь вкладки и данные', icon: 'fire', danger: true, click: () => this.fire() },
      { type: 'separator' },
      { label: `Масштаб: ${zoom}%`, icon: 'zoom', submenu: [
        { label: 'Увеличить', icon: 'plus', accelerator: 'Ctrl+=', click: () => { if (t) { t.wc.setZoomFactor(Math.min(5, t.wc.getZoomFactor() + 0.1)); this.pushTabs() } } },
        { label: 'Уменьшить', icon: 'zoom', accelerator: 'Ctrl+-', click: () => { if (t) { t.wc.setZoomFactor(Math.max(0.25, t.wc.getZoomFactor() - 0.1)); this.pushTabs() } } },
        { label: 'Сбросить (100%)', icon: 'restore', accelerator: 'Ctrl+0', click: () => { if (t) { t.wc.setZoomFactor(1); this.pushTabs() } } }
      ] },
      { label: 'Найти на странице…', icon: 'search', accelerator: 'Ctrl+F', click: () => this.sendUI('find') },
      { label: 'Печать…', icon: 'print', accelerator: 'Ctrl+P', click: () => t && t.wc.print() },
      { label: 'Полноэкранный режим', icon: 'fullscreen', accelerator: 'F11', click: () => this.win.setFullScreen(!this.win.isFullScreen()) },
      { type: 'separator' },
      { label: 'Импорт из других браузеров', icon: 'import', click: () => openWelcome('#import') },
      { label: 'Восстанавливать вкладки', type: 'checkbox', checked: s.restoreTabs, click: () => setSetting('restoreTabs', !settings().restoreTabs) },
      { label: 'Очистить историю и кеш…', icon: 'trash', click: () => clearDataDialog(this) },
      { label: 'Инструменты разработчика', icon: 'code', accelerator: 'F12', click: () => t && t.wc.toggleDevTools() },
      ...(pendingUpdate ? [{ type: 'separator' }, { label: `Обновить до ${pendingUpdate.version}`, icon: 'update', click: () => offerUpdate(this, pendingUpdate) }] : []),
      { type: 'separator' },
      { label: 'О браузере', icon: 'info', click: () => this.dialog({ message: `Ethic Browser ${app.getVersion()}`, detail: `Быстрый и удобный.\n\nElectron ${process.versions.electron} · Chromium ${process.versions.chrome}\nПоиск по умолчанию: DuckDuckGo\nОбновления: github.com/${updater.REPO}`, buttons: ['Закрыть'] }) },
      { label: 'Выход', icon: 'exit', click: () => app.quit() }
    ]
    this.popup(tpl, { x, y, align: 'right' })
  }
}

async function savePage (w, wc) {
  const r = await dialog.showSaveDialog(w.win, { defaultPath: path.join(app.getPath('downloads'), (wc.getTitle() || 'page').replace(/[<>:"/\\|?*]/g, '_') + '.html') })
  if (!r.canceled && r.filePath) wc.savePage(r.filePath, 'HTMLComplete').catch(() => {})
}

function newWindow (urls, priv = false) {
  const b = BrowserWindow.getFocusedWindow()
  let bounds = null
  if (b) { const r = b.getBounds(); bounds = { x: r.x + 30, y: r.y + 30, width: r.width, height: r.height } }
  return new EthicWindow({ urls: urls || [NEWTAB], bounds: bounds || { width: 1280, height: 800 }, priv })
}
function createPrivateSession () {
  const ses = session.fromPartition('ethic-private-' + (++privateSeq) + '-' + Date.now()) // без persist: — только в памяти
  setupInternalProtocol(ses)
  applyChromeHeaders(ses)
  setupPermissions(ses, false)
  setupDownloads(ses)
  ses.registerPreloadScript({ id: 'ethic-internal', type: 'frame', filePath: path.join(ROOT, 'internal-preload.js') })
  adblock.attachSession && adblock.attachSession(ses)
  return ses
}
function toggleStreamer (on) {
  const v = on == null ? !settings().streamer : !!on
  setSetting('streamer', v)
  for (const w of windows) {
    w.sendUI('settings', w.uiSettings()); w.layout(); w.pushTabs()
    if (w.sidebar) muteMessenger(w.sidebar.webContents, v)
  }
  broadcastInternal('streamer', v)
}
function muteMessenger (wc, on) {
  wc.executeJavaScript(`(()=>{window.__ethicMute=${on ? 'true' : 'false'};if(window.__ethicPatched)return;window.__ethicPatched=true;const N=window.Notification;if(!N)return;
    const P=function(t,o){if(window.__ethicMute){return {close(){},addEventListener(){},removeEventListener(){}}}return new N(t,o)};
    P.requestPermission=N.requestPermission.bind(N);Object.defineProperty(P,'permission',{get:()=>N.permission});P.prototype=N.prototype;window.Notification=P})()`, false).catch(() => {})
}
function toggleAdblock (on) {
  const v = on == null ? settings().adblock === false : !!on
  setSetting('adblock', v)
  adblock.setEnabled(v)
  for (const w of windows) { w.sendUI('settings', w.uiSettings()); w.pushTabs() }
}
async function offerUpdate (w, u) {
  if (!w) return
  const r = await w.dialog({ icon: 'update', message: `Доступна версия ${u.version}`, detail: `Сейчас у вас ${app.getVersion()}. Обновление скачается и установится само, браузер перезапустится.`, buttons: ['Позже', 'Обновить'], defaultId: 1, cancelId: 0 })
  if (r.response !== 1) return
  for (const x of windows) x.saveState()
  store.flushAll()
  w.sendUI('update-progress', 0)
  try { await updater.installNow(u, (got, total) => w.sendUI('update-progress', got / total)) } catch (e) {
    w.sendUI('update-progress', null)
    w.dialog({ icon: 'update', message: 'Не удалось скачать обновление', detail: String(e.message || e), buttons: ['Закрыть'] })
  }
}
// Диалог в стиле Ethic, если есть окно браузера; иначе — системный
async function ethicDialog (bw, opts) {
  const w = [...windows].find(x => x.win === bw) || focusedEthic()
  if (w) return w.dialog(opts)
  const r = await dialog.showMessageBox(bw || undefined, { title: 'Ethic Browser', message: opts.message, detail: opts.detail, buttons: opts.buttons, defaultId: opts.defaultId, cancelId: opts.cancelId, checkboxLabel: opts.checkbox, checkboxChecked: opts.checkboxChecked })
  return { response: r.response, checkboxChecked: r.checkboxChecked }
}
// Мастер-пароль: создать или ввести. true — хранилище открыто.
let unlocking = null
async function ensureUnlocked (w) {
  if (passwords.isUnlocked()) return true
  if (unlocking) return unlocking
  w = w || focusedEthic()
  if (!w) return false
  unlocking = (async () => {
    if (!passwords.exists()) {
      const r = await w.dialog({ icon: 'key', message: 'Создайте мастер-пароль', detail: 'Им шифруются все сохранённые пароли на этом компьютере. Восстановить его нельзя — запомните.', input: { type: 'password', placeholder: 'Мастер-пароль', confirm: 'Повторите мастер-пароль', minLength: 6 }, buttons: ['Отмена', 'Создать'], defaultId: 1, cancelId: 0 })
      if (r.response !== 1 || !r.value) return false
      passwords.create(r.value)
      return true
    }
    let error = ''
    for (let i = 0; i < 5; i++) {
      const r = await w.dialog({ icon: 'lock', message: 'Пароли Ethic заблокированы', detail: 'Введите мастер-пароль, чтобы открыть сохранённые пароли.', input: { type: 'password', placeholder: 'Мастер-пароль', error }, buttons: ['Отмена', 'Разблокировать'], defaultId: 1, cancelId: 0 })
      if (r.response !== 1) return false
      if (passwords.unlock(r.value || '')) { broadcastInternal('passwords-unlocked', true); return true }
      error = 'Неверный мастер-пароль'
    }
    return false
  })()
  try { return await unlocking } finally { unlocking = null }
}
function focusedEthic () {
  const f = BrowserWindow.getFocusedWindow()
  return [...windows].find(w => w.win === f) || [...windows][0]
}
function windowOfWC (wc) {
  for (const w of windows) {
    if (w.win.webContents === wc) return w
    if (w.tabs.some(t => t.wc === wc)) return w
    if (w.sidebar && w.sidebar.webContents === wc) return w
  }
  return null
}
function broadcastUI (ch, data) { for (const w of windows) w.sendUI(ch, data) }
function broadcastInternal (ch, data) {
  for (const w of windows) for (const t of w.tabs) {
    if (!t.wc.isDestroyed() && isInternal(t.wc.getURL())) t.wc.send('ethic:event', ch, data)
  }
}

// ---------- расширения ----------
const UNPACKED = () => store.get('unpacked', [])
async function loadUnpacked (dir) {
  const ext = await browserSession.extensions.loadExtension(dir, { allowFileAccess: true })
  const list = UNPACKED().filter(p => p !== dir); list.push(dir); store.set('unpacked', list)
  startWorker(ext)
  return ext
}
async function loadUnpackedDialog (w) {
  const win = w && w.win ? w.win : w
  const r = await dialog.showOpenDialog(win, { title: 'Папка распакованного расширения (с manifest.json)', properties: ['openDirectory'] })
  if (r.canceled || !r.filePaths[0]) return null
  try {
    const ext = await loadUnpacked(r.filePaths[0])
    broadcastInternal('extensions', listExtensions())
    return { ok: true, name: ext.name }
  } catch (e) {
    ethicDialog(win, { icon: 'puzzle', message: 'Не удалось загрузить расширение', detail: String(e && e.message || e), buttons: ['Закрыть'] })
    return { ok: false, error: String(e && e.message || e) }
  }
}
function startWorker (ext) {
  const m = ext && ext.manifest
  if (m && m.manifest_version === 3 && m.background && m.background.service_worker) {
    browserSession.serviceWorkers.startWorkerForScope(ext.url).catch(() => {})
  }
}
const EXT_DIR = () => path.join(DATA, 'Extensions')
function listExtensions () {
  const unpacked = new Set(UNPACKED())
  return browserSession.extensions.getAllExtensions().map(e => {
    const m = e.manifest || {}
    const icons = m.icons || (m.action && m.action.default_icon) || {}
    let icon = null
    if (typeof icons === 'string') icon = icons
    else { const sizes = Object.keys(icons).map(Number).sort((a, b) => b - a); if (sizes.length) icon = icons[sizes[0]] }
    const opt = (m.options_ui && m.options_ui.page) || m.options_page || null
    let name = e.name
    if (/^__MSG_/.test(name)) name = localize(e, name)
    let desc = m.description || ''
    if (/^__MSG_/.test(desc)) desc = localize(e, desc)
    return {
      id: e.id, name, version: e.version, description: desc,
      icon: icon ? `chrome-extension://${e.id}/${icon.replace(/^\//, '')}` : null,
      options: opt ? `chrome-extension://${e.id}/${opt.replace(/^\//, '')}` : null,
      source: unpacked.has(e.path) ? 'unpacked' : (e.path.startsWith(EXT_DIR()) ? 'webstore' : 'other'),
      path: e.path, mv: m.manifest_version
    }
  })
}
function localize (e, s) {
  try {
    const key = s.replace(/^__MSG_|__$/g, '')
    for (const loc of ['ru', e.manifest.default_locale || 'en', 'en']) {
      const f = path.join(e.path, '_locales', loc, 'messages.json')
      if (fs.existsSync(f)) {
        const j = JSON.parse(fs.readFileSync(f, 'utf8'))
        const hit = Object.keys(j).find(k => k.toLowerCase() === key.toLowerCase())
        if (hit) return j[hit].message
      }
    }
  } catch {}
  return s
}
async function removeExtension (id) {
  const e = browserSession.extensions.getExtension(id)
  if (!e) return
  const isUnpacked = UNPACKED().includes(e.path)
  if (isUnpacked) {
    browserSession.extensions.removeExtension(id)
    store.set('unpacked', UNPACKED().filter(p => p !== e.path))
  } else {
    await webStore.uninstallExtension(id, { session: browserSession, extensionsPath: EXT_DIR() })
  }
  broadcastInternal('extensions', listExtensions())
}

// ---------- очистка данных ----------
async function clearDataDialog (w) {
  const r = await ethicDialog(w && w.win, {
    icon: 'trash', message: 'Очистка данных', detail: 'История и кеш удаляются сразу. Cookies — по желанию: после этого вы выйдете из аккаунтов на сайтах.',
    buttons: ['Отмена', 'История и кеш', 'Всё, включая cookies'], cancelId: 0, defaultId: 1
  })
  if (r.response === 0) return
  store.set('history', [])
  await browserSession.clearCache()
  if (r.response === 2) await browserSession.clearStorageData({ storages: ['cookies', 'localstorage', 'indexdb', 'websql', 'cachestorage'] })
  broadcastInternal('history', [])
}

// ---------- IPC ----------
function uiWin (e) { const w = windowOfWC(e.sender); if (!w || w.win.webContents !== e.sender) throw new Error('denied'); return w }

ipcMain.handle('ui', async (e, cmd, ...a) => {
  const w = uiWin(e)
  const t = w.active()
  switch (cmd) {
    case 'navigate': { const u = toUrl(a[0]); if (t) { t.wc.loadURL(u).catch(() => {}); t.wc.focus() } else w.createTab(u); return }
    case 'newTab': w.createTab(a[0] || NEWTAB); return
    case 'closeTab': w.removeTab(a[0]); return
    case 'selectTab': w.selectTab(a[0]); return
    case 'moveTab': { const i = w.tabs.findIndex(x => x.id === a[0]); if (i >= 0) { const [x] = w.tabs.splice(i, 1); const np = w.tabs.filter(y => y.pinned).length; const lo = x.pinned ? 0 : np; const hi = x.pinned ? np : w.tabs.length; w.tabs.splice(Math.max(lo, Math.min(a[1], hi)), 0, x); w.pushTabs() } return }
    case 'back': if (t && t.wc.navigationHistory.canGoBack()) t.wc.navigationHistory.goBack(); return
    case 'forward': if (t && t.wc.navigationHistory.canGoForward()) t.wc.navigationHistory.goForward(); return
    case 'reload': if (t) t.wc.reload(); return
    case 'stop': if (t) t.wc.stop(); return
    case 'home': if (t) t.wc.loadURL(NEWTAB); return
    case 'muteTab': { const x = w.tab(a[0]); if (x) { x.wc.setAudioMuted(!x.wc.isAudioMuted()); w.pushTabs() } return }
    case 'tabMenu': {
      const x = w.tab(a[0]); if (!x) return
      const url = x.wc.getURL(); const real = url && !isInternal(url)
      const idx = w.tabs.indexOf(x)
      const muted = x.wc.isAudioMuted()
      w.popup([
        { label: 'Новая вкладка справа', icon: 'plus', click: () => w.createTab(NEWTAB, { index: idx + 1 }) },
        { label: 'Обновить', icon: 'reload', click: () => x.wc.reload() },
        { label: 'Дублировать вкладку', icon: 'copy', click: () => w.createTab(url, { index: idx + 1 }) },
        { label: x.pinned ? 'Открепить вкладку' : 'Закрепить вкладку', icon: 'pin', click: () => w.pinTab(x.id, !x.pinned) },
        { label: muted ? 'Включить звук вкладки' : 'Отключить звук вкладки', icon: muted ? 'audio' : 'mute', click: () => { x.wc.setAudioMuted(!muted); w.pushTabs() } },
        { type: 'separator' },
        { label: 'Сохранить страницу в закладках…', icon: 'star', enabled: !!real, click: () => w.saveBookmarkDialog(x) },
        { label: 'Добавить все вкладки в закладки…', icon: 'folder', accelerator: 'Ctrl+Shift+D', click: () => w.bookmarkAllDialog() },
        { label: 'Огнеупорность', icon: 'fire', type: 'checkbox', checked: isFireproof(url), enabled: !!real && !w.priv, click: () => setFireproof(url, !isFireproof(url)) },
        { type: 'separator' },
        { label: 'Перенести вкладку в новое окно', icon: 'window', enabled: w.tabs.length > 1, click: () => w.moveToNewWindow(x.id) },
        { type: 'separator' },
        { label: 'Закрыть', icon: 'close', accelerator: 'Ctrl+W', click: () => w.removeTab(x.id) },
        { label: 'Закрыть остальные вкладки', icon: 'close', enabled: w.tabs.length > 1, click: () => w.tabs.filter(y => y !== x && !y.pinned).forEach(y => w.removeTab(y.id)) },
        { label: 'Закрыть вкладки справа', icon: 'close', enabled: idx < w.tabs.length - 1, click: () => w.tabs.slice(idx + 1).filter(y => !y.pinned).forEach(y => w.removeTab(y.id)) },
        { type: 'separator' },
        { label: 'Открыть закрытую вкладку', icon: 'restore', accelerator: 'Ctrl+Shift+T', enabled: closedTabs.length > 0, click: () => { const u = closedTabs.pop(); if (u) w.createTab(u) } }
      ], { x: a[1], y: a[2] })
      return
    }
    case 'bookmarkAllTabs': w.bookmarkAllDialog(); return
    case 'appMenu': w.appMenu(a[0], a[1]); return
    case 'toggleSidebar': w.toggleSidebar(a[0]); return
    case 'pinSidebar': setSetting('sidebarPinned', !!a[0]); w.sendUI('settings', w.uiSettings()); return
    case 'sidebarReload': w.sidebar && w.sidebar.webContents.reload(); return
    case 'sidebarHome': w.sidebar && w.sidebar.webContents.loadURL(MESSENGER_URL); return
    case 'sidebarExternal': w.createTab(MESSENGER_URL); return
    case 'sidebarResize': w.startSidebarResize(); return
    case 'history': {
      const q = String(a[0] || '').toLowerCase()
      const h = store.get('history', [])
      return h.slice().reverse().filter(x => x.url.toLowerCase().includes(q) || (x.title || '').toLowerCase().includes(q)).slice(0, 200)
    }
    case 'complete': {
      const q = String(a[0] || '').toLowerCase()
      if (!q || q.length < 1 || streamer() || w.priv) return null
      const strip = (u) => u.replace(/^https?:\/\/(www\.)?/i, '')
      const cand = [...bookmarks().map(b => b.url), ...store.get('history', []).slice(-3000).reverse().map(x => x.url)]
      const counts = new Map()
      for (const u of cand) {
        const s = strip(u)
        if (!s.toLowerCase().startsWith(q)) continue
        const host = s.split('/')[0] + '/'
        const key = host.toLowerCase().startsWith(q) && q.length <= host.length ? host : s
        counts.set(key, (counts.get(key) || 0) + 1)
      }
      let best = null; let bc = 0
      for (const [k, v] of counts) if (v > bc) { best = k; bc = v }
      return best
    }
    case 'toggleBookmark': {
      if (!t) return
      const url = t.wc.getURL(); if (!url || isInternal(url)) return
      let b = bookmarks()
      if (b.some(x => x.url === url)) b = b.filter(x => x.url !== url)
      else b.push({ id: Date.now().toString(36), url, title: t.wc.getTitle() || url, favicon: t.favicon || null, added: Date.now() })
      setBookmarks(b); return b.some(x => x.url === url)
    }
    case 'openBookmark': { const u = a[0]; if (a[1]) w.createTab(u, { active: false }); else if (t) t.wc.loadURL(toUrl(u)).catch(() => {}); return }
    case 'bookmarkMenu': {
      const bm = bookmarks().find(x => x.id === a[0]); if (!bm) return
      w.popup([
        { label: 'Открыть в новой вкладке', icon: 'tab', click: () => w.createTab(bm.url) },
        { label: 'Открыть в новом окне', icon: 'window', click: () => newWindow([bm.url]) },
        { label: 'Открыть в приватном окне', icon: 'private', click: () => newWindow([bm.url], true) },
        { label: 'Копировать адрес', icon: 'link', click: () => clipboard.writeText(bm.url) },
        { type: 'separator' },
        { label: 'Управление закладками', icon: 'star', click: () => w.createTab('ethic://bookmarks/') },
        { label: 'Удалить', icon: 'trash', danger: true, click: () => setBookmarks(bookmarks().filter(x => x.id !== bm.id)) }
      ], { x: a[1], y: a[2] })
      return
    }
    case 'adblockMenu': {
      const t2 = w.active(); let host = ''
      try { host = new URL(t2.wc.getURL()).hostname.replace(/^www\./, '') } catch {}
      const s2 = settings(); const allowed = adblock.isAllowedHost(host)
      w.popup([
        { type: 'header', label: s2.adblock === false ? 'Блокировка выключена' : (t2 && t2.blocked ? `Заблокировано на странице: ${t2.blocked}` : 'Реклама и трекеры блокируются') },
        ...(host ? [{ label: allowed ? `Включить блокировку на ${host}` : `Не блокировать на ${host}`, icon: 'shield', click: () => {
          const list = settings().adblockAllow || []
          setSetting('adblockAllow', allowed ? list.filter(h => h !== host && !host.endsWith('.' + h)) : [...list, host])
          w.pushTabs(); t2.wc.reload()
        } }] : []),
        { label: 'Блокировка рекламы везде', type: 'checkbox', checked: s2.adblock !== false, click: () => { toggleAdblock(); if (t2) t2.wc.reload() } }
      ], { x: a[1], y: a[2] })
      return
    }
    case 'pip': return w.pip()
    case 'fire': return w.fire()
    case 'streamer': toggleStreamer(); return
    case 'privateWindow': newWindow(null, true); return
    case 'installUpdate': if (pendingUpdate) offerUpdate(w, pendingUpdate); return
    case 'find': if (t) { if (a[0]) t.wc.findInPage(a[0], { forward: a[1] !== false, findNext: !!a[2] }); else t.wc.stopFindInPage('clearSelection') } return
    case 'stopFind': if (t) { t.wc.stopFindInPage('keepSelection'); t.wc.focus() } return
    case 'openDownload': { const d = downloadList().find(x => x.id === a[0]); if (d && d.path) shell.openPath(d.path); return }
    case 'showDownload': { const d = downloadList().find(x => x.id === a[0]); if (d && d.path) shell.showItemInFolder(d.path); return }
    case 'downloadsPage': w.createTab('ethic://downloads/'); return
    case 'extensionsPage': w.createTab('ethic://extensions/'); return
    case 'focusPage': if (t) t.wc.focus(); return
    case 'resetZoom': if (t) { t.wc.setZoomFactor(1); w.pushTabs() } return
  }
})

function internalAllowed (e) {
  const u = (e.senderFrame && e.senderFrame.url) || ''
  if (!u.startsWith('ethic://')) throw new Error('denied')
}
ipcMain.handle('internal', async (e, cmd, ...a) => {
  internalAllowed(e)
  const w = windowOfWC(e.sender) || focusedEthic()
  switch (cmd) {
    case 'history': {
      const q = String(a[0] || '').toLowerCase()
      const h = store.get('history', [])
      return h.slice().reverse().filter(x => !q || x.url.toLowerCase().includes(q) || (x.title || '').toLowerCase().includes(q)).slice(0, a[1] || 1000)
    }
    case 'historyRemove': store.set('history', store.get('history', []).filter(x => !(x.url === a[0] && x.time === a[1]))); return
    case 'historyClear': store.set('history', []); return
    case 'topSites': {
      const h = store.get('history', []).slice(-5000)
      const m = new Map()
      for (const x of h) {
        let host; try { const u = new URL(x.url); if (!/^https?:$/.test(u.protocol)) continue; host = u.origin } catch { continue }
        if (/duckduckgo\.com$/.test(new URL(host).hostname)) continue
        const v = m.get(host) || { url: host + '/', title: x.title, n: 0 }
        v.n++; if (x.url === host + '/') v.title = x.title
        m.set(host, v)
      }
      return [...m.values()].sort((p, q) => q.n - p.n).slice(0, 8)
    }
    case 'bookmarks': return bookmarks()
    case 'bookmarkAdd': { const b = bookmarks(); b.push({ id: Date.now().toString(36), url: toUrl(a[0]), title: a[1] || a[0], added: Date.now() }); setBookmarks(b); return }
    case 'bookmarkRemove': setBookmarks(bookmarks().filter(x => x.id !== a[0])); return
    case 'bookmarkUpdate': setBookmarks(bookmarks().map(x => x.id === a[0] ? { ...x, title: a[1], url: toUrl(a[2]) } : x)); return
    case 'bookmarkMove': { const b = bookmarks(); const i = b.findIndex(x => x.id === a[0]); if (i >= 0) { const [x] = b.splice(i, 1); b.splice(Math.max(0, Math.min(a[1], b.length)), 0, x); setBookmarks(b) } return }
    case 'downloads': return downloadList()
    case 'downloadOpen': { const d = downloadList().find(x => x.id === a[0]); if (d && d.path) shell.openPath(d.path); return }
    case 'downloadShow': { const d = downloadList().find(x => x.id === a[0]); if (d && d.path) shell.showItemInFolder(d.path); return }
    case 'downloadCancel': { const d = downloads.get(a[0]); if (d) d.item.cancel(); return }
    case 'downloadPause': { const d = downloads.get(a[0]); if (d) { d.item.isPaused() ? d.item.resume() : d.item.pause() } return }
    case 'downloadsClear': store.set('downloads', []); for (const [id, d] of downloads) if (d.info.state !== 'progressing') downloads.delete(id); pushDownloads(); return
    case 'downloadsFolder': shell.openPath(app.getPath('downloads')); return
    case 'extensions': return listExtensions()
    case 'extensionRemove': await removeExtension(a[0]); return listExtensions()
    case 'extensionLoadUnpacked': return loadUnpackedDialog(w && w.win)
    case 'extensionReload': {
      const ex = browserSession.extensions.getExtension(a[0]); if (!ex) return
      browserSession.extensions.removeExtension(ex.id)
      const n = await browserSession.extensions.loadExtension(ex.path, { allowFileAccess: true }); startWorker(n)
      return listExtensions()
    }
    case 'openUrl': if (w) w.createTab(a[0]); return
    case 'clearData': return clearDataDialog(w)
    case 'context': return { private: !!(w && w.priv), streamer: streamer(), version: app.getVersion(), welcomed: firstRunDone(), welcomeWindow: !!(e.sender && welcomeWin && !welcomeWin.isDestroyed() && e.sender === welcomeWin.webContents) }
    case 'welcomeDone': markFirstRunDone(); return
    case 'welcomeClose': { markFirstRunDone(); const bw = BrowserWindow.fromWebContents(e.sender); if (bw && bw === welcomeWin) bw.close(); return }
    case 'welcomeMin': { const bw = BrowserWindow.fromWebContents(e.sender); if (bw && bw === welcomeWin) bw.minimize(); return }
    case 'setSetting': if (['restoreTabs', 'bookmarksBar', 'adblock', 'streamer'].includes(a[0])) { if (a[0] === 'streamer') toggleStreamer(!!a[1]); else if (a[0] === 'adblock') toggleAdblock(!!a[1]); else { setSetting(a[0], !!a[1]); for (const x of windows) { x.sendUI('settings', x.uiSettings()); x.layout() } } } return
    // ---- импорт ----
    case 'importDetect': return importer.detect().map(b => ({ id: b.id, name: b.name, kind: b.kind, profiles: b.profiles.map(p => ({ dir: p.dir, name: p.name })), supports: b.supports, note: b.note }))
    case 'importRun': {
      const ctx = {
        addBookmarks: (list) => {
          const b = bookmarks(); const have = new Set(b.map(x => x.url)); let n = 0
          for (const x of list) { if (have.has(x.url)) continue; have.add(x.url); b.push({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), url: x.url, title: x.title || x.url, added: Date.now(), imported: true }); n++ }
          setBookmarks(b); return n
        },
        addHistory: (list) => {
          const h = store.get('history', []); const have = new Set(h.map(x => x.url + '|' + x.time)); let n = 0
          for (const x of list) { const k = x.url + '|' + x.time; if (have.has(k)) continue; have.add(k); h.push(x); n++ }
          h.sort((p, q) => p.time - q.time); if (h.length > 20000) h.splice(0, h.length - 20000)
          store.set('history', h); return n
        },
        addPasswords: async (list) => { if (!await ensureUnlocked(w)) return null; return passwords.addMany(list) },
        addCookies: async (list) => {
          let n = 0
          for (let i = 0; i < list.length; i += 200) {
            const chunk = list.slice(i, i + 200)
            const res = await Promise.allSettled(chunk.map(c => {
              const host = c.host.replace(/^\./, '')
              const det = { url: (c.secure ? 'https://' : 'http://') + host + (c.path || '/'), name: c.name, value: c.value, path: c.path || '/', secure: c.secure, httpOnly: c.httpOnly, sameSite: c.sameSite, expirationDate: c.expirationDate }
              if (c.host.startsWith('.')) det.domain = c.host
              if (c.sameSite === 'no_restriction' && !c.secure) det.sameSite = 'lax'
              return browserSession.cookies.set(det)
            }))
            n += res.filter(r => r.status === 'fulfilled').length
          }
          return n
        }
      }
      return importer.run(a[0], ctx)
    }
    case 'importFile': {
      const kind = a[0] // 'bookmarks' | 'passwords'
      const r = await dialog.showOpenDialog(BrowserWindow.fromWebContents(e.sender) || (w && w.win), { title: kind === 'passwords' ? 'Файл паролей CSV' : 'Файл закладок HTML', properties: ['openFile'], filters: kind === 'passwords' ? [{ name: 'CSV', extensions: ['csv'] }] : [{ name: 'HTML', extensions: ['html', 'htm'] }] })
      if (r.canceled || !r.filePaths[0]) return null
      const text = fs.readFileSync(r.filePaths[0], 'utf8')
      if (kind === 'passwords') {
        const list = importer.parseCsv(text)
        if (!list.length) return { error: 'В файле не найдено паролей (нужны столбцы url, username, password)' }
        if (!await ensureUnlocked(w)) return { error: 'Менеджер паролей не разблокирован' }
        return { passwords: passwords.addMany(list.map(x => ({ ...x, source: 'csv' }))), found: list.length }
      }
      const list = importer.parseBookmarksHtml(text)
      const b = bookmarks(); const have = new Set(b.map(x => x.url)); let n = 0
      for (const x of list) { if (have.has(x.url)) continue; have.add(x.url); b.push({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), url: x.url, title: x.title, added: Date.now(), imported: true }); n++ }
      setBookmarks(b)
      return { bookmarks: n, found: list.length }
    }
    // ---- пароли ----
    case 'pwStatus': return { exists: passwords.exists(), unlocked: passwords.isUnlocked(), streamer: streamer() }
    case 'pwUnlock': return ensureUnlocked(w)
    case 'pwLock': passwords.lock(); return true
    case 'pwList': {
      if (!passwords.isUnlocked()) return null
      return passwords.list().map(e => ({ id: e.id, origin: e.origin, username: e.username, source: e.source, updated: e.updated }))
    }
    case 'pwReveal': { if (streamer()) return null; const e2 = passwords.get(a[0]); return e2 ? e2.password : null }
    case 'pwCopy': { const e2 = passwords.get(a[0]); if (e2) { clipboard.writeText(e2.password); setTimeout(() => { if (clipboard.readText() === e2.password) clipboard.clear() }, 30000) } return !!e2 }
    case 'pwRemove': passwords.remove(a[0]); return true
    case 'pwAdd': if (!passwords.isUnlocked()) return false; passwords.add({ origin: toUrl(a[0]), username: a[1], password: a[2], source: 'manual' }); return true
    case 'pwChangeMaster': {
      if (!await ensureUnlocked(w)) return false
      const r = await w.dialog({ icon: 'key', message: 'Новый мастер-пароль', input: { type: 'password', placeholder: 'Новый мастер-пароль', confirm: 'Повторите', minLength: 6 }, buttons: ['Отмена', 'Сменить'], defaultId: 1, cancelId: 0 })
      if (r.response !== 1 || !r.value) return false
      passwords.changeMaster(r.value); return true
    }
    case 'settings': return settings()
    case 'version': return { electron: process.versions.electron, chrome: process.versions.chrome }
  }
})

ipcMain.on('overlay:result', (e, token, value) => {
  for (const w of windows) if (w.ov && w.ov.webContents === e.sender) return w.overlayResult(token, value)
})

// ---------- менеджер паролей: события со страниц ----------
function senderOrigin (e) { try { return new URL(e.senderFrame.url).origin } catch { return '' } }
ipcMain.on('pw:capture', async (e, data) => {
  const origin = senderOrigin(e)
  if (!/^https?:/.test(origin) || !data || !data.password || streamer()) return
  const w = windowOfWC(e.sender)
  if (!w || w.priv) return
  const host = new URL(origin).hostname
  if ((settings().pwNever || []).includes(host)) return
  if (passwords.isUnlocked()) {
    const ex = (passwords.forOrigin(origin) || []).find(x => x.username === (data.username || ''))
    if (ex && ex.password === data.password) return
  }
  const r = await w.dialog({ icon: 'key', message: `Сохранить пароль для ${host}?`, detail: data.username ? `Логин: ${data.username}` : 'Логин не найден — сохранится только пароль.', buttons: ['Никогда для этого сайта', 'Не сейчас', 'Сохранить'], defaultId: 2, cancelId: 1 })
  if (r.response === 0) { setSetting('pwNever', [...(settings().pwNever || []), host]); return }
  if (r.response !== 2) return
  if (!await ensureUnlocked(w)) return
  passwords.add({ origin, username: data.username || '', password: data.password, source: 'saved' })
})
ipcMain.handle('pw:query', (e) => {
  const origin = senderOrigin(e)
  if (!/^https?:/.test(origin) || streamer()) return []
  if (passwords.isUnlocked()) return (passwords.forOrigin(origin) || []).map(x => ({ id: x.id, username: x.username }))
  if (passwords.hasFor(origin)) return [{ id: '__locked__', username: 'Ввести мастер-пароль…' }]
  return []
})
ipcMain.handle('pw:fill', async (e, id) => {
  const origin = senderOrigin(e)
  if (!/^https?:/.test(origin) || streamer()) return null
  const w = windowOfWC(e.sender)
  if (!await ensureUnlocked(w)) return null
  let list = passwords.forOrigin(origin) || []
  if (id !== '__locked__') list = list.filter(x => x.id === id)
  if (!list.length) return null
  let pick = list[0]
  if (list.length > 1 && w) {
    pick = await new Promise((resolve) => {
      const off = w.viewOffset(e.sender)
      w.popup([{ type: 'header', label: 'Выберите аккаунт' }, ...list.map(x => ({ label: x.username || '(без логина)', icon: 'key', click: () => resolve(x) }))], { x: off.x + 80, y: off.y + 80 }).then(() => setTimeout(() => resolve(null), 50))
    })
    if (!pick) return null
  }
  return { username: pick.username, password: pick.password }
})

// ---------- запуск ----------
function stripUA (ua) { return ua.replace(/\s\S*\/\S+/g, (m) => /electron|ethic/i.test(m) ? '' : m) }

function setupInternalProtocol (ses) {
  ses.protocol.handle('ethic', (req) => {
    const u = new URL(req.url)
    let file
    if (u.pathname.startsWith('/assets/')) file = path.join(ROOT, 'assets', path.basename(u.pathname))
    else if (u.pathname === '/' || u.pathname === '') file = path.join(ROOT, 'pages', u.hostname.replace(/[^a-z]/g, '') + '.html')
    else file = path.join(ROOT, 'pages', path.basename(u.pathname))
    if (!fs.existsSync(file)) return new Response('Not found', { status: 404 })
    return net.fetch(pathToFileURL(file).toString())
  })
}

function setupPermissions (ses, autoAllowAll) {
  const ask = new Map()
  ses.setPermissionRequestHandler(async (wc, permission, callback, details) => {
    const always = ['fullscreen', 'clipboard-sanitized-write', 'pointerLock', 'keyboardLock', 'window-management', 'speaker-selection']
    if (always.includes(permission)) return callback(true)
    let origin = ''
    try { origin = new URL(details.requestingUrl || wc.getURL()).origin } catch {}
    if (origin.startsWith('chrome-extension://') || origin.startsWith('ethic://')) return callback(true)
    if (autoAllowAll && permission === 'notifications' && streamer()) return callback(false)
    if (autoAllowAll) return callback(['notifications', 'media', 'clipboard-read', 'display-capture', 'mediaKeySystem', 'openExternal'].includes(permission) || permission === 'unknown')
    const names = { notifications: 'показывать уведомления', media: 'использовать микрофон/камеру', geolocation: 'знать ваше местоположение', 'clipboard-read': 'читать буфер обмена', midi: 'MIDI-устройства', 'display-capture': 'захват экрана', mediaKeySystem: 'защищённое видео (DRM)', openExternal: 'открыть внешнее приложение' }
    if (!names[permission]) return callback(false)
    if (permission === 'mediaKeySystem') return callback(true)
    const s = settings(); const key = origin + '|' + permission
    if (s.permissions && key in s.permissions) return callback(!!s.permissions[key])
    const k = key
    if (ask.has(k)) return ask.get(k).then(callback)
    if (permission === 'notifications' && streamer()) return callback(false)
    const ew = windowOfWC(wc)
    const win = (ew && ew.win) || BrowserWindow.fromWebContents(wc) || undefined
    const p = ethicDialog(win, {
      icon: permission === 'notifications' ? 'chat' : 'shield', message: `${new URL(origin).hostname} хочет ${permission === 'media' ? (details && Array.isArray(details.mediaTypes) && details.mediaTypes.length === 1 && details.mediaTypes[0] === 'audio' ? 'использовать микрофон' : (details && Array.isArray(details.mediaTypes) && details.mediaTypes.length === 1 && details.mediaTypes[0] === 'video' ? 'использовать камеру' : 'использовать микрофон/камеру')) : names[permission]}`,
      buttons: ['Блокировать', 'Разрешить'], defaultId: 1, cancelId: 0, checkbox: 'Запомнить для этого сайта', checkboxChecked: true
    }).then(r => {
      const ok = r.response === 1
      if (r.checkboxChecked) { const s2 = settings(); s2.permissions = { ...(s2.permissions || {}), [k]: ok }; store.set('settings', s2) }
      ask.delete(k)
      return ok
    })
    ask.set(k, p)
    p.then(callback)
  })
  ses.setPermissionCheckHandler((wc, permission, origin) => {
    if (permission === 'notifications' && streamer()) return false
    if (autoAllowAll) return true
    if (permission === 'fullscreen' || permission === 'clipboard-sanitized-write') return true
    if (permission === 'notifications') { const s = settings(); return !!(s.permissions && s.permissions[String(origin) + '|' + permission]) }
    // media / audioCapture и прочее: проверку разрешаем — решение принимает запрос разрешения (ethic-диалог «Разрешить»)
    return true
  })
  // доступ к устройствам (микрофон/камера) — разрешаем; доступ к сайту контролирует обработчик запросов разрешений
  if (typeof ses.setDevicePermissionHandler === 'function') ses.setDevicePermissionHandler(() => true)
}

function setupDownloads (ses) {
  ses.on('will-download', (e, item, wc) => {
    const id = 'd' + Date.now().toString(36) + (dlSeq++)
    const dir = app.getPath('downloads')
    const p = uniquePath(dir, item.getFilename())
    item.setSavePath(p)
    const info = { id, filename: path.basename(p), path: p, url: item.getURL(), total: item.getTotalBytes(), received: 0, state: 'progressing', paused: false, start: Date.now() }
    downloads.set(id, { item, info })
    pushDownloads()
    broadcastUI('download-started', info)
    let last = 0
    item.on('updated', (ev, state) => {
      info.received = item.getReceivedBytes(); info.total = item.getTotalBytes(); info.paused = item.isPaused()
      info.state = state === 'interrupted' ? 'interrupted' : 'progressing'
      const now = Date.now(); if (now - last > 250) { last = now; pushDownloads() }
    })
    item.once('done', (ev, state) => {
      info.state = state; info.received = item.getReceivedBytes(); info.end = Date.now()
      const saved = store.get('downloads', []).filter(x => x.id !== id); saved.unshift({ ...info }); store.set('downloads', saved.slice(0, 500))
      downloads.delete(id)
      pushDownloads()
      if (state === 'completed' && Notification.isSupported() && !streamer()) {
        const n = new Notification({ title: 'Загрузка завершена', body: info.filename, icon: ICON_PNG, silent: true })
        n.on('click', () => shell.showItemInFolder(p)); n.show()
      }
    })
  })
}

function ensureShortcuts () {
  if (process.platform !== 'win32') return
  try {
    const target = process.execPath
    const args = app.isPackaged ? '' : `"${ROOT}"`
    const opts = { target, args, cwd: ROOT, icon: ICON, iconIndex: 0, appUserModelId: APP_ID, description: 'Ethic Browser' }
    const start = path.join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Ethic Browser.lnk')
    if (!fs.existsSync(start)) shell.writeShortcutLink(start, 'create', opts)
    if (process.argv.includes('--install-shortcuts')) {
      shell.writeShortcutLink(path.join(app.getPath('desktop'), 'Ethic Browser.lnk'), fs.existsSync(path.join(app.getPath('desktop'), 'Ethic Browser.lnk')) ? 'replace' : 'create', opts)
      shell.writeShortcutLink(start, 'replace', opts)
    }
  } catch (e) { console.error('shortcuts', e) }
}

function argUrls (argv) {
  return argv.slice(1).filter(a => /^(https?:|file:)/i.test(a) || (/\.(html?|pdf)$/i.test(a) && fs.existsSync(a))).map(a => /^[a-z]+:/i.test(a) && !/^[a-z]:\\/i.test(a) ? a : pathToFileURL(a).toString())
}

// Вызовы electron-chrome-extensions допустимы только для вкладок сессии расширений (не для приватных окон)
function extCall (method, ...args) {
  if (!extensions) return
  const wc = args[0]
  try {
    if (wc && !wc.isDestroyed() && wc.session !== browserSession) return
    return extensions[method](...args)
  } catch (e) { console.error('extensions.' + method, e && e.message) }
}
// Никаких диалогов о сбоях: ошибки пишем в журнал
process.on('uncaughtException', (err) => {
  try { fs.appendFileSync(path.join(app.getPath('userData'), 'crash.log'), new Date().toISOString() + ' uncaughtException ' + (err && err.stack || err) + '\n') } catch {}
})
process.on('unhandledRejection', (err) => {
  try { fs.appendFileSync(path.join(app.getPath('userData'), 'crash.log'), new Date().toISOString() + ' unhandledRejection ' + (err && err.stack || err) + '\n') } catch {}
})

app.on('second-instance', (e, argv) => {
  const w = focusedEthic()
  const urls = argUrls(argv)
  if (w) {
    if (w.win.isMinimized()) w.win.restore()
    if (!HIDDEN) w.win.focus()
    urls.forEach(u => w.createTab(u))
  } else newWindow(urls.length ? urls : null)
})

// ---------- окно-заставка при запуске (как в Ethic Messenger) ----------
let splash = null
function createSplash () {
  splash = new BrowserWindow({
    width: 300, height: 360, frame: false, resizable: false, maximizable: false, fullscreenable: false, center: !HIDDEN,
    backgroundColor: '#000000', title: 'Ethic Browser', icon: ICON, show: false, skipTaskbar: false, ...HIDDEN_OPTS,
    webPreferences: { preload: path.join(ROOT, 'preload-splash.js'), contextIsolation: true, sandbox: true }
  })
  splash.once('ready-to-show', () => splash && (HIDDEN ? splash.showInactive() : splash.show()))
  return splash.loadFile(path.join(ROOT, 'ui', 'splash.html'))
}
function splashStatus (text, sub, progress) {
  if (splash && !splash.isDestroyed()) splash.webContents.send('splash:status', { text, sub, progress })
}
function closeSplash () { if (splash && !splash.isDestroyed()) { const s = splash; splash = null; setTimeout(() => s.destroy(), 250) } }

app.whenReady().then(async () => {
  ensureShortcuts()
  Menu.setApplicationMenu(null)
  const splashStart = Date.now()
  await createSplash()
  if (await updater.updateOnStart(splashStatus)) return
  splashStatus('Запуск…')
  app.userAgentFallback = stripUA(app.userAgentFallback)

  browserSession = session.fromPartition(BROWSE_PARTITION)
  messengerSession = session.fromPartition(MESSENGER_PARTITION)
  for (const s of [browserSession, messengerSession, session.defaultSession]) s.setUserAgent(stripUA(s.getUserAgent()))
  setupInternalProtocol(browserSession)
  setupPermissions(browserSession, false)
  setupPermissions(messengerSession, true)
  setupDownloads(browserSession)
  setupDownloads(messengerSession)
  passwords.init(path.join(DATA, 'passwords.vault.json'))
  adblock.init({
    sessions: [browserSession], cacheDir: DATA,
    getAllowlist: () => settings().adblockAllow || [],
    isEnabled: () => settings().adblock !== false,
    onCount: (wcId, n) => {
      for (const w of windows) { const t = w.tabs.find(x => x.id === wcId); if (t) { t.blocked = n; if (t.id === w.activeId) w.sendUI('adcount', { id: t.id, n }) } }
    }
  }).catch(e => console.error('adblock', e))

  // Для всех сайтов: выглядим как настоящий Google Chrome (UA без «Electron»/«EthicBrowser», клиентские подсказки sec-ch-ua как у Chrome)
  {
    const major = process.versions.chrome.split('.')[0]
    const full = '158.0.0.0'
    const CHROME_UA = `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Safari/537.36`
    const SEC_CH_UA = `"Chromium";v="${major}", "Not.A/Brand";v="24", "Google Chrome";v="${major}"`
    const SEC_CH_UA_FULL = `"Not;A=Brand";v="99.0.0.0", "Google Chrome";v="${full}", "Chromium";v="${full}"`
    const HONEST_UA = `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${process.versions.chrome} Electron/${process.versions.electron} Safari/537.36`
    chromeUAInfo = { major, CHROME_UA, SEC_CH_UA, SEC_CH_UA_FULL, HONEST_UA }
  }
  for (const ses of [browserSession, messengerSession, session.defaultSession]) applyChromeHeaders(ses)
  browserSession.registerPreloadScript({ id: 'ethic-sw', type: 'service-worker', filePath: path.join(ROOT, 'sw-preload.js') })
  if (process.env.ETHIC_AUTOTEST === '1' || process.env.ETHIC_DEBUG) {
    const swlog = (m) => { try { fs.appendFileSync(path.join(DATA, 'sw.log'), new Date().toISOString() + ' ' + m + '\n') } catch {} }
    browserSession.serviceWorkers.on('running-status-changed', ({ versionId, runningStatus }) => {
      swlog('status ' + versionId + ' ' + runningStatus)
      try { const sw = browserSession.serviceWorkers.getWorkerFromVersionID(versionId); if (sw && !sw.__ethicLog) { sw.__ethicLog = 1; sw.ipc.on('ethic:sw-log', (e, msg) => swlog('ipc ' + String(msg).slice(0, 600))) } } catch (e) { swlog('err ' + e.message) }
    })
    browserSession.serviceWorkers.on('console-message', (e, d) => swlog('console ' + JSON.stringify(d).slice(0, 400)))
  }
  ipcMain.on('ethic:sw-log', (e, msg) => { if (process.env.ETHIC_AUTOTEST === '1' || process.env.ETHIC_DEBUG) try { fs.appendFileSync(path.join(DATA, 'sw.log'), new Date().toISOString() + ' ' + String(msg).slice(0, 600) + '\n') } catch {} })
  browserSession.registerPreloadScript({ id: 'ethic-internal', type: 'frame', filePath: path.join(ROOT, 'internal-preload.js') })

  const { ElectronChromeExtensions } = require('electron-chrome-extensions')
  webStore = require('electron-chrome-web-store')

  extensions = new ElectronChromeExtensions({
    session: browserSession,
    createTab: async (details) => {
      const w = (typeof details.windowId === 'number' && [...windows].find(x => x.id === details.windowId)) || focusedEthic() || newWindow([])
      const t = w.createTab(details.url || NEWTAB, { active: details.active !== false })
      return [t.wc, w.win]
    },
    selectTab: (wc, bw) => { const w = [...windows].find(x => x.win === bw); const t = w && w.tabs.find(x => x.wc === wc); if (t) w.selectTab(t.id) },
    removeTab: (wc, bw) => { const w = [...windows].find(x => x.win === bw); const t = w && w.tabs.find(x => x.wc === wc); if (t) w.removeTab(t.id) },
    createWindow: async (details) => {
      const urls = Array.isArray(details.url) ? details.url : (details.url ? [details.url] : [NEWTAB])
      const w = new EthicWindow({ urls, bounds: { width: details.width || 1200, height: details.height || 800, ...(details.left != null ? { x: details.left, y: details.top } : {}) } })
      return w.win
    },
    removeWindow: (bw) => { const w = [...windows].find(x => x.win === bw); if (w) w.win.close() },
    requestPermissions: async (ext, perms) => {
      const r = await ethicDialog(focusedEthic() && focusedEthic().win, { icon: 'puzzle', message: `«${ext.name}» запрашивает дополнительные разрешения`, detail: [...(perms.permissions || []), ...(perms.origins || [])].join('\n'), buttons: ['Запретить', 'Разрешить'], defaultId: 1, cancelId: 0 })
      return r.response === 1
    }
  })
  ElectronChromeExtensions.handleCRXProtocol(session.defaultSession)
  extensions.on('url-overrides-updated', (o) => { /* newtab override намеренно не используем: своя стартовая Ethic */ })

  try {
    await webStore.installChromeWebStore({
      session: browserSession,
      extensionsPath: EXT_DIR(),
      autoUpdate: true,
      async beforeInstall (d) {
        if (process.env.ETHIC_AUTOTEST === '1') return { action: 'allow' }
        let parent = (d.browserWindow && !d.browserWindow.isDestroyed()) ? d.browserWindow : null
        try { const ew = d.frame && windowOfWC(require('electron').webContents.fromFrame(d.frame)); if (ew) parent = ew.win } catch {}
        if (!parent) parent = focusedEthic() && focusedEthic().win
        const perms = [...((d.manifest && d.manifest.permissions) || []), ...((d.manifest && d.manifest.host_permissions) || [])]
        const r = await ethicDialog(parent, {
          iconUrl: d.icon && d.icon.toDataURL ? d.icon.resize({ width: 64 }).toDataURL() : undefined, icon: 'puzzle',
          message: `Установить «${d.localizedName}»?`,
          detail: perms.length ? 'Расширение получит доступ к:\n• ' + perms.slice(0, 12).join('\n• ') + (perms.length > 12 ? '\n…' : '') : 'Расширению не нужны особые разрешения.',
          buttons: ['Отмена', 'Установить расширение'], defaultId: 1, cancelId: 0
        })
        return { action: r.response === 1 ? 'allow' : 'deny' }
      }
    })
    // фикс библиотеки: магазин вызывает getExtensionStatus без manifest → JSON.parse(undefined) падал, кнопка «Установить» была неактивна
    ipcMain.removeHandler('chromeWebstore.getExtensionStatus')
    ipcMain.handle('chromeWebstore.getExtensionStatus', async (e, id, manifestJson) => {
      const origin = (e.senderFrame && e.senderFrame.origin) || ''
      if (!origin.startsWith('https://chromewebstore.google.com')) return
      let manifest = null; try { manifest = manifestJson ? JSON.parse(manifestJson) : null } catch {}
      if (manifest && manifest.manifest_version < 3) return 'deprecated_manifest_version'
      const ses = e.sender.session
      const ext = (ses.extensions || ses).getAllExtensions().find(x => x.id === id)
      if (!ext) return 'installable'
      return ext.manifest && ext.manifest.disabled ? 'disabled' : 'enabled'
    })
  } catch (e) { console.error('webstore', e) }

  for (const dir of UNPACKED()) {
    if (!fs.existsSync(dir)) continue
    try { await browserSession.extensions.loadExtension(dir, { allowFileAccess: true }) } catch (e) { console.error('unpacked', dir, e.message) }
  }
  browserSession.extensions.on('extension-loaded', () => setTimeout(() => broadcastInternal('extensions', listExtensions()), 300))
  browserSession.extensions.on('extension-unloaded', () => setTimeout(() => broadcastInternal('extensions', listExtensions()), 300))
  await Promise.all(browserSession.extensions.getAllExtensions().map(async (ex) => startWorker(ex)))

  const s = settings()
  const urls = argUrls(process.argv)
  const restore = s.restoreTabs && Array.isArray(s.lastSession) && s.lastSession.length ? s.lastSession : null
  let first = urls.length ? [...(restore || []), ...urls] : (restore || [NEWTAB])
  // заставка видна хотя бы мгновение — анимация запуска
  const wait = 900 - (Date.now() - splashStart); if (wait > 0) await new Promise(r => setTimeout(r, wait))
  if (!firstRunDone()) {
    // самый первый запуск: только окно приветствия, браузер откроется после него
    const ww = openWelcome('', () => { if (!windows.size) new EthicWindow({ urls: urls.length ? urls : [NEWTAB], pinned: settings().pinnedTabs }) })
    ww.once('show', closeSplash)
  } else {
    const w = new EthicWindow({ urls: first, pinned: s.pinnedTabs })
    w.win.once('show', closeSplash)
  }
  setTimeout(closeSplash, 8000)
  updater.watch((u) => {
    pendingUpdate = u
    broadcastUI('update', u)
    const fw = focusedEthic(); if (fw) offerUpdate(fw, u)
  })
})

app.on('web-contents-created', (e, wc) => {
  // любое окно/вкладка/всплывающее окно сайтов за Qrator получает тот же UA, что и основная страница
  if (wc.getType() === 'window' || wc.getType() === 'webview') {
    wc.on('did-start-navigation', (ev, u, inPlace, isMain) => {
      const url = typeof u === 'string' ? u : ev.url; const main = typeof u === 'string' ? isMain : ev.isMainFrame; const same = typeof u === 'string' ? inPlace : ev.isSameDocument
      if (main && !same && /^https?:/.test(url) && chromeUAInfo) tabUA(wc, url)
    })
  }
  // всплывающие окна расширений и прочие — тоже без белого фона и с поиском по ссылкам
  if (wc.getType() === 'window') {
    wc.on('before-input-event', (ev, input) => {
      if (input.type === 'keyDown' && input.key === 'F12') wc.toggleDevTools()
    })
  }
})

app.on('window-all-closed', () => { store.flushAll(); app.quit() })
app.on('before-quit', () => { for (const w of windows) w.saveState(); store.flushAll() })