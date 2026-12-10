'use strict'
const $ = (s) => document.querySelector(s)
const api = window.ethic
const state = { tabs: [], activeId: null, bookmarks: [], settings: {}, layout: { top: 118, sidebar: 0 }, downloads: [], editing: false }
const NEWTAB = 'ethic://newtab/'

const ICON_AUDIO = '<svg viewBox="0 0 24 24"><path d="M4 9v6h4l5 4V5L8 9zM16.5 8.5a5 5 0 0 1 0 7"/></svg>'
const ICON_MUTED = '<svg viewBox="0 0 24 24"><path d="M4 9v6h4l5 4V5L8 9zM17 9l5 5M22 9l-5 5"/></svg>'
const ICON_X = '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>'
const ICON_LOCK = '<svg viewBox="0 0 24 24"><rect x="5" y="11" width="14" height="9" rx="2.5"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>'
const ICON_SEARCH = '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.2-4.2"/></svg>'
const ICON_WARN = '<svg viewBox="0 0 24 24"><path d="M12 4l9 16H3zM12 10v4M12 17v.5"/></svg>'
const ICON_ETHIC = '<img src="mark.png" style="width:16px;height:16px;border-radius:4px">'

const active = () => state.tabs.find(t => t.id === state.activeId)
const displayUrl = (u) => (!u || u === NEWTAB || u.startsWith('ethic://newtab')) ? '' : u
function hostOf (u) { try { return new URL(u).host } catch { return '' } }

// ---------- вкладки ----------
const tabEls = new Map()
function renderTabs () {
  const box = $('#tabs')
  const ids = new Set(state.tabs.map(t => t.id))
  for (const [id, el] of tabEls) {
    if (!ids.has(id)) {
      tabEls.delete(id)
      el.classList.add('closing')
      setTimeout(() => el.remove(), 280)
    }
  }
  let prev = null
  for (const t of state.tabs) {
    let el = tabEls.get(t.id)
    if (!el) {
      el = document.createElement('div')
      el.className = 'tab'
      el.draggable = true
      el.innerHTML = '<span class="ic"></span><span class="title"></span><button class="audio hidden"></button><button class="x" title="Закрыть вкладку (Ctrl+W)">' + ICON_X + '</button>'
      const id = t.id
      el.addEventListener('mousedown', (e) => { if (e.button === 0 && !e.target.closest('button')) api.invoke('selectTab', id) })
      el.addEventListener('auxclick', (e) => { if (e.button === 1 && !el.classList.contains('pinned')) { e.preventDefault(); api.invoke('closeTab', id) } })
      el.addEventListener('contextmenu', (e) => { e.preventDefault(); api.invoke('tabMenu', id, e.clientX, e.clientY) })
      el.querySelector('.x').addEventListener('click', (e) => { e.stopPropagation(); api.invoke('closeTab', id) })
      el.querySelector('.audio').addEventListener('click', (e) => { e.stopPropagation(); api.invoke('muteTab', id) })
      el.addEventListener('dragstart', (e) => { e.dataTransfer.setData('text/ethic-tab', String(id)); e.dataTransfer.effectAllowed = 'move' })
      el.addEventListener('dragover', (e) => { if (e.dataTransfer.types.includes('text/ethic-tab')) { e.preventDefault(); el.classList.add('dragover') } })
      el.addEventListener('dragleave', () => el.classList.remove('dragover'))
      el.addEventListener('drop', (e) => {
        el.classList.remove('dragover')
        const from = Number(e.dataTransfer.getData('text/ethic-tab'))
        if (!from || from === id) return
        e.preventDefault()
        api.invoke('moveTab', from, state.tabs.findIndex(x => x.id === id))
      })
      tabEls.set(t.id, el)
    }
    // позиция
    const want = prev ? prev.nextSibling : box.firstChild
    if (el !== want) box.insertBefore(el, want)
    prev = el
    el.classList.toggle('active', t.id === state.activeId)
    el.classList.toggle('pinned', !!t.pinned)
    el.classList.toggle('muted', !!t.muted)
    el.classList.toggle('audible', !!t.audible && !t.muted)
    const title = t.url && t.url.startsWith('ethic://newtab') ? 'Новая вкладка' : (t.title || t.url || 'Новая вкладка')
    el.title = (t.pinned ? '📌 ' : '') + title + (t.url && !t.url.startsWith('ethic://') ? '\n' + t.url : '')
    el.querySelector('.title').textContent = title
    const ic = el.querySelector('.ic')
    const key = t.loading ? 'L' : (t.url && t.url.startsWith('ethic://') ? 'E' : (t.favicon || ''))
    if (ic.dataset.k !== key) {
      ic.dataset.k = key
      if (t.loading) ic.innerHTML = '<div class="spin"></div>'
      else if (key === 'E') ic.innerHTML = '<img class="fav" src="mark.png">'
      else if (t.favicon) { ic.innerHTML = ''; const img = document.createElement('img'); img.className = 'fav'; img.src = t.favicon; img.onerror = () => { ic.innerHTML = '<div class="fav ph"></div>' }; ic.appendChild(img) }
      else ic.innerHTML = '<div class="fav ph"></div>'
    }
    const au = el.querySelector('.audio')
    au.classList.toggle('hidden', !(t.audible || t.muted))
    au.innerHTML = t.muted ? ICON_MUTED : ICON_AUDIO
    au.title = t.muted ? 'Включить звук' : 'Выключить звук'
  }
  requestAnimationFrame(() => { for (const el of tabEls.values()) el.classList.toggle('narrow', !el.classList.contains('pinned') && el.getBoundingClientRect().width < 70) })
}

// ---------- панель ----------
function renderToolbar () {
  const t = active()
  $('#back').disabled = !t || !t.canBack
  $('#forward').disabled = !t || !t.canFwd
  $('#reload').classList.toggle('loading', !!(t && t.loading))
  $('#reload').title = t && t.loading ? 'Остановить' : 'Обновить (Ctrl+R)'
  if (!state.editing) $('#address').value = t ? displayUrl(t.url) : ''
  const u = t ? t.url : ''
  const sec = $('#secure')
  if (u.startsWith('https://')) { sec.innerHTML = ICON_LOCK; sec.title = 'Защищённое соединение' }
  else if (u.startsWith('http://')) { sec.innerHTML = ICON_WARN; sec.title = 'Незащищённое соединение' }
  else if (u.startsWith('ethic://') && !u.startsWith('ethic://newtab')) { sec.innerHTML = ICON_ETHIC; sec.title = 'Страница Ethic Browser' }
  else { sec.innerHTML = ICON_SEARCH; sec.title = '' }
  const bm = state.bookmarks.some(b => b.url === u)
  $('#star').classList.toggle('on', bm)
  $('#star').title = bm ? 'Удалить из закладок (Ctrl+D)' : 'Добавить в закладки (Ctrl+D)'
  $('#star').style.visibility = u && !u.startsWith('ethic://') ? 'visible' : 'hidden'
  const z = t ? Math.round((t.zoom || 1) * 100) : 100
  $('#zoom').classList.toggle('hidden', z === 100)
  $('#zoom').textContent = z + '%'
  const p = $('#progress')
  if (t && t.loading) { if (!p.classList.contains('on')) { p.className = ''; void p.offsetWidth; p.className = 'on' } }
  else if (p.classList.contains('on')) { p.className = 'done' }
  if (t) $('#actions').setAttribute('tab', String(t.id))
  const sh = $('#shield')
  const adOn = state.settings.adblock !== false && !(t && t.adAllowed)
  sh.classList.toggle('on', adOn); sh.classList.toggle('off', !adOn)
  sh.style.display = u && /^https?:/.test(u) ? '' : 'none'
  $('#adcount').textContent = adOn && t && t.blocked ? String(t.blocked > 999 ? '999+' : t.blocked) : ''
  sh.title = !adOn ? 'Блокировка рекламы выключена для этого сайта' : (t && t.blocked ? `Заблокировано рекламы и трекеров: ${t.blocked}` : 'Блокировка рекламы и трекеров включена')
  $('#streamer-mask').classList.toggle('hidden', !(state.settings.streamer && !state.editing && u && !u.startsWith('ethic://newtab')))
}

function renderBookmarks () {
  const bar = $('#bookmarks')
  bar.classList.toggle('off', !state.settings.bookmarksBar || !!state.settings.streamer)
  document.body.classList.toggle('streamer', !!state.settings.streamer)
  $('#streamerbtn').classList.toggle('on', !!state.settings.streamer)
  $('#streamerbtn').title = state.settings.streamer ? 'Режим стримера включён — нажмите, чтобы выключить' : 'Режим стримера: скрыть адреса, уведомления и личные данные (Ctrl+Shift+S)'
  bar.innerHTML = ''
  if (!state.bookmarks.length) {
    bar.innerHTML = '<span class="bm-empty">Здесь будут закладки — нажмите ☆ в адресной строке или Ctrl+D</span>'
    return
  }
  for (const b of state.bookmarks) {
    const el = document.createElement('button')
    el.className = 'bm'
    el.title = b.title + '\n' + b.url
    let fav = b.favicon
    if (!fav) { try { fav = new URL(b.url).origin + '/favicon.ico' } catch {} }
    el.innerHTML = '<img alt=""><span></span>'
    const img = el.querySelector('img'); img.src = fav || ''; img.onerror = () => img.replaceWith(Object.assign(document.createElement('i'), { className: 'ph' }))
    el.querySelector('span').textContent = b.title || hostOf(b.url)
    el.addEventListener('click', (e) => api.invoke('openBookmark', b.url, e.ctrlKey))
    el.addEventListener('auxclick', (e) => { if (e.button === 1) api.invoke('openBookmark', b.url, true) })
    el.addEventListener('contextmenu', (e) => { e.preventDefault(); api.invoke('bookmarkMenu', b.id, e.clientX, e.clientY) })
    bar.appendChild(el)
  }
}

function renderSidebar () {
  const L = state.layout
  const open = L.sidebar > 0
  const head = $('#sidebar-head'); const handle = $('#sidebar-handle')
  head.classList.toggle('hidden', !open)
  handle.classList.toggle('hidden', !open)
  $('#messenger').classList.toggle('on', !!state.settings.sidebarOpen)
  $('#sb-pin').classList.toggle('on', !!state.settings.sidebarPinned)
  $('#sb-pin').title = state.settings.sidebarPinned ? 'Открепить панель' : 'Закрепить панель (не скрывать при клике по странице)'
  if (!open) return
  const left = L.sidebar - L.sidebarWidth - 6
  head.style.top = L.top + 'px'
  head.style.left = left + 'px'
  head.style.width = L.sidebarWidth + 'px'
  handle.style.top = L.top + 'px'
  handle.style.left = (L.sidebar - 6) + 'px'
  const err = $('#sidebar-error')
  err.style.top = (L.top + 50) + 'px'
}

function renderDownloads () {
  const btn = $('#dlbtn')
  const list = state.downloads
  btn.classList.toggle('hidden', !list.length)
  const live = list.filter(d => d.state === 'progressing')
  btn.classList.toggle('active', live.length > 0)
  if (live.length) {
    const tot = live.reduce((s, d) => s + (d.total || 0), 0)
    const rec = live.reduce((s, d) => s + (d.received || 0), 0)
    const k = tot ? rec / tot : 0.15
    btn.querySelector('.ring circle').style.strokeDashoffset = String(100.5 * (1 - k))
    btn.title = `Загружается: ${live.length}`
  } else btn.title = 'Загрузки (Ctrl+J)'
}

function renderAll () { renderTabs(); renderToolbar(); renderBookmarks(); renderSidebar(); renderDownloads() }

// ---------- адресная строка ----------
const addr = $('#address')
let lastTyped = ''
addr.addEventListener('focus', () => { state.editing = true; $('#omni').classList.add('focus'); setTimeout(() => addr.select(), 0) })
addr.addEventListener('blur', () => { state.editing = false; $('#omni').classList.remove('focus'); renderToolbar() })
addr.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { state.editing = false; renderToolbar(); api.invoke('focusPage') }
  if (e.key === 'Enter' && e.altKey) { e.preventDefault(); api.invoke('newTab', addr.value); addr.blur() }
})
addr.addEventListener('input', async (e) => {
  const typed = addr.value
  lastTyped = typed
  if (e.inputType !== 'insertText' || !typed || /\s/.test(typed)) return
  const hit = await api.invoke('complete', typed)
  if (!hit || addr.value !== typed || lastTyped !== typed) return
  if (hit.toLowerCase().startsWith(typed.toLowerCase()) && hit.length > typed.length) {
    addr.value = typed + hit.slice(typed.length)
    addr.setSelectionRange(typed.length, addr.value.length)
  }
})
$('#omni').addEventListener('submit', (e) => {
  e.preventDefault()
  const v = addr.value.trim()
  if (!v) return
  api.invoke('navigate', v)
  state.editing = false
  addr.blur()
})

// ---------- кнопки ----------
$('#newtab').addEventListener('click', () => api.invoke('newTab'))
$('#titlebar .drag-fill').addEventListener('dblclick', () => {})
$('#back').addEventListener('click', () => api.invoke('back'))
$('#forward').addEventListener('click', () => api.invoke('forward'))
$('#reload').addEventListener('click', () => { const t = active(); api.invoke(t && t.loading ? 'stop' : 'reload') })
$('#home').addEventListener('click', () => api.invoke('home'))
$('#star').addEventListener('click', () => api.invoke('toggleBookmark'))
$('#zoom').addEventListener('click', () => api.invoke('resetZoom'))
$('#shield').addEventListener('click', () => { const r = $('#shield').getBoundingClientRect(); api.invoke('adblockMenu', r.left - 200, r.bottom + 6) })
$('#pipbtn').addEventListener('click', () => api.invoke('pip'))
$('#streamerbtn').addEventListener('click', () => api.invoke('streamer'))
$('#firebtn').addEventListener('click', () => api.invoke('fire'))
$('#updatebtn').addEventListener('click', () => api.invoke('installUpdate'))
$('#messenger').addEventListener('click', () => api.invoke('toggleSidebar'))
$('#extbtn').addEventListener('click', () => api.invoke('extensionsPage'))
$('#dlbtn').addEventListener('click', () => api.invoke('downloadsPage'))
$('#menu').addEventListener('click', () => { const r = $('#menu').getBoundingClientRect(); api.invoke('appMenu', r.right, r.bottom + 6) })
$('#sb-close').addEventListener('click', () => api.invoke('toggleSidebar', false))
$('#sb-pin').addEventListener('click', () => api.invoke('pinSidebar', !state.settings.sidebarPinned))
$('#sb-reload').addEventListener('click', () => api.invoke('sidebarReload'))
$('#sb-home').addEventListener('click', () => api.invoke('sidebarHome'))
$('#sb-tab').addEventListener('click', () => api.invoke('sidebarExternal'))
$('#sidebar-handle').addEventListener('mousedown', (e) => { e.preventDefault(); api.invoke('sidebarResize') })
$('#tabs').addEventListener('dblclick', (e) => { if (e.target.id === 'tabs') api.invoke('newTab') })

// ---------- поиск на странице ----------
const fi = $('#findinput')
function openFind () { $('#findbar').classList.remove('hidden'); fi.focus(); fi.select(); if (fi.value) api.invoke('find', fi.value, true, false) }
function closeFind () { $('#findbar').classList.add('hidden'); $('#findcount').textContent = ''; api.invoke('stopFind') }
fi.addEventListener('input', () => { if (fi.value) api.invoke('find', fi.value, true, false); else { $('#findcount').textContent = ''; api.invoke('find', '') } })
fi.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') api.invoke('find', fi.value, !e.shiftKey, true)
  if (e.key === 'Escape') closeFind()
})
$('#findnext').addEventListener('click', () => fi.value && api.invoke('find', fi.value, true, true))
$('#findprev').addEventListener('click', () => fi.value && api.invoke('find', fi.value, false, true))
$('#findclose').addEventListener('click', closeFind)

// ---------- события из главного процесса ----------
function showUpdate (u) { const b = $('#updatebtn'); b.classList.toggle('hidden', !u); if (u) b.title = 'Доступна версия ' + u.version }
api.on('update', showUpdate)
api.on('update-progress', (k) => {
  const b = $('#updatebtn'); let f = b.querySelector('.fillbar')
  if (k == null) { if (f) f.remove(); b.querySelector('span').textContent = 'Обновить'; return }
  if (!f) { f = document.createElement('i'); f.className = 'fillbar'; b.appendChild(f) }
  f.style.width = Math.round(k * 100) + '%'; b.querySelector('span').textContent = 'Скачивание… ' + Math.round(k * 100) + '%'
})
api.on('adcount', ({ id, n }) => { const t = state.tabs.find(x => x.id === id); if (t) { t.blocked = n; if (id === state.activeId) renderToolbar() } })
api.on('init', (d) => {
  document.body.classList.toggle('private', !!d.private)
  $('#private-badge').classList.toggle('hidden', !d.private)
  showUpdate(d.update)
  state.tabs = d.tabs; state.bookmarks = d.bookmarks; state.settings = d.settings; state.downloads = d.downloads
  renderAll()
})
api.on('tabs', (d) => {
  const changed = d.activeId !== state.activeId
  state.tabs = d.tabs; state.activeId = d.activeId
  if (changed) { state.editing = false; if (document.activeElement === addr) addr.blur(); if (!$('#findbar').classList.contains('hidden')) closeFind() }
  renderTabs(); renderToolbar()
  const t = active()
  if (changed && t && t.url && t.url.startsWith('ethic://newtab')) { /* фокус остаётся на странице поиска */ }
})
api.on('bookmarks', (b) => { state.bookmarks = b; renderBookmarks(); renderToolbar() })
api.on('settings', (s) => { state.settings = s; renderBookmarks(); renderSidebar(); renderToolbar() })
api.on('layout', (l) => { state.layout = l; renderSidebar() })
api.on('downloads', (l) => { const before = state.downloads.filter(d => d.state === 'progressing').length; state.downloads = l; renderDownloads(); if (before && !l.some(d => d.state === 'progressing')) { const b = $('#dlbtn'); b.classList.remove('done'); void b.offsetWidth; b.classList.add('done') } })
api.on('download-started', () => { const b = $('#dlbtn'); b.classList.remove('hidden', 'done'); void b.offsetWidth; b.classList.add('done') })
api.on('focus-address', () => { addr.focus(); addr.select() })
api.on('toggle-bookmark', () => api.invoke('toggleBookmark'))
api.on('find', openFind)
api.on('found', (r) => { $('#findcount').textContent = r.total ? `${r.active}/${r.total}` : (fi.value ? '0/0' : '') })
api.on('messenger-unread', (n) => { const u = $('#unread'); u.classList.toggle('hidden', !n); u.textContent = n > 99 ? '99+' : String(n) })
api.on('messenger-error', (msg) => { const el = $('#sidebar-error'); el.classList.toggle('hidden', !msg); el.textContent = msg ? 'Не удалось загрузить Ethic Messenger: ' + msg : '' })
api.on('fullscreen', (on) => document.body.classList.toggle('fullscreen', on))
api.on('htmlfs', () => {})
window.addEventListener('resize', () => renderTabs())
