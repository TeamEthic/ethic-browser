'use strict'
// 1) Внутренние страницы ethic:// получают API браузера.
// 2) На обычных сайтах — менеджер паролей: предложение сохранить и автозаполнение.
const { contextBridge, ipcRenderer, webFrame } = require('electron')

// Chrome Web Store: бренды как у Google Chrome и скрытие баннера «Switch to Chrome»
if (location.hostname === 'chromewebstore.google.com') {
  const major = (navigator.userAgent.match(/Chrome\/(\d+)/) || [])[1] || '140'
  webFrame.executeJavaScript(`(() => {
    const brands = [{ brand: 'Chromium', version: '${major}' }, { brand: 'Google Chrome', version: '${major}' }, { brand: 'Not_A Brand', version: '99' }]
    const uad = navigator.userAgentData
    if (uad) {
      const proto = Object.getPrototypeOf(uad)
      Object.defineProperty(proto, 'brands', { get: () => brands, configurable: true })
      const orig = proto.getHighEntropyValues
      proto.getHighEntropyValues = function (h) { return orig.call(this, h).then(v => Object.assign(v, { brands, fullVersionList: brands.map(b => ({ brand: b.brand, version: b.version + '.0.0.0' })) })) }
    }
    const RX = /Switch to Chrome|Перейдите на Chrome|Переключитесь на Chrome/i
    const hide = () => {
      const all = document.body ? document.body.getElementsByTagName('*') : []
      for (const el of all) {
        if (el.dataset.ethicHidden || (el.textContent || '').length > 110 || !RX.test(el.textContent || '')) continue
        // el — самый маленький узел с текстом баннера; поднимаемся, пока родитель содержит только баннер и кнопку
        let box = el
        while (box.parentElement && box.parentElement !== document.body && (box.parentElement.textContent || '').length <= 110) box = box.parentElement
        box.style.setProperty('display', 'none', 'important'); box.dataset.ethicHidden = '1'
      }
      for (const b of document.querySelectorAll('a,button')) if (/^\\s*(Install|Установить) (Chrome|Ethic Browser)\\s*$/i.test(b.textContent || '')) b.style.setProperty('display', 'none', 'important')
    }
    new MutationObserver(hide).observe(document, { childList: true, subtree: true })
    document.addEventListener('DOMContentLoaded', hide)
  })()`).catch(() => {})
}

if (location.protocol === 'ethic:') {
  const listeners = {}
  ipcRenderer.on('ethic:event', (e, ch, data) => { (listeners[ch] || []).forEach(cb => { try { cb(data) } catch {} }) })
  contextBridge.exposeInMainWorld('ethic', {
    invoke: (cmd, ...args) => ipcRenderer.invoke('internal', cmd, ...args),
    on: (ch, cb) => { (listeners[ch] = listeners[ch] || []).push(cb) }
  })
} else if (location.protocol === 'https:' || location.protocol === 'http:') {
  let lastSent = ''
  const visible = (el) => el && el.offsetParent !== null && !el.disabled && el.type !== 'hidden'
  const isUser = (el) => el && el.tagName === 'INPUT' && /^(text|email|tel|)$/i.test(el.type) && visible(el)
  function findPair (root) {
    const scope = root && root.querySelectorAll ? root : document
    const pw = [...scope.querySelectorAll('input[type=password]')].find(p => visible(p) && p.value)
    if (!pw) return null
    const inputs = [...(pw.form || document).querySelectorAll('input')]
    const i = inputs.indexOf(pw)
    let user = null
    for (let j = i - 1; j >= 0; j--) if (isUser(inputs[j]) && inputs[j].value) { user = inputs[j]; break }
    if (!user) user = inputs.find(x => isUser(x) && x.value && /user|login|mail|phone|name/i.test(x.name + x.id + x.autocomplete)) || null
    return { username: user ? user.value : '', password: pw.value }
  }
  function capture (root) {
    const p = findPair(root)
    if (!p || !p.password) return
    const sig = p.username + '\u0000' + p.password
    if (sig === lastSent) return
    lastSent = sig
    ipcRenderer.send('pw:capture', p)
  }
  document.addEventListener('submit', (e) => capture(e.target), true)
  document.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target && e.target.tagName === 'INPUT') capture(e.target.form || document) }, true)
  document.addEventListener('click', (e) => {
    const b = e.target && e.target.closest && e.target.closest('button,input[type=submit],[role=button],a')
    if (b) capture(b.form || b.closest('form') || document)
  }, true)
  window.addEventListener('pagehide', () => capture(document), true)

  // ---- автозаполнение ----
  let box = null; let host = null; let queried = null
  function closeBox () { if (host) { host.remove(); host = null; box = null } }
  function setVal (el, v) {
    const proto = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')
    el.focus(); proto.set.call(el, v)
    el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true }))
  }
  async function fill (id, field) {
    closeBox()
    const c = await ipcRenderer.invoke('pw:fill', id)
    if (!c) return
    const form = field.form || document
    const pw = [...form.querySelectorAll('input[type=password]')].find(visible)
    const inputs = [...form.querySelectorAll('input')]
    let user = null
    if (pw) { const i = inputs.indexOf(pw); for (let j = i - 1; j >= 0; j--) if (isUser(inputs[j])) { user = inputs[j]; break } }
    if (!user && isUser(field)) user = field
    if (user && c.username) setVal(user, c.username)
    if (pw) setVal(pw, c.password)
  }
  function show (field, list) {
    closeBox()
    host = document.createElement('ethic-autofill')
    const sr = host.attachShadow({ mode: 'closed' })
    const r = field.getBoundingClientRect()
    sr.innerHTML = `<style>
      .b{position:fixed;z-index:2147483647;min-width:240px;max-width:360px;padding:6px;border-radius:14px;background:linear-gradient(180deg,#1b1b1f,#0d0d10);border:1px solid #ffffff29;box-shadow:0 18px 40px #000c;font:13px "Segoe UI",sans-serif;color:#f5f5f7;animation:i .18s cubic-bezier(.22,1,.36,1)}
      @keyframes i{from{opacity:0;transform:translateY(-4px)}to{opacity:1;transform:none}}
      .h{padding:6px 10px 4px;color:#86868b;font-size:11px;font-weight:700;letter-spacing:.6px;text-transform:uppercase;display:flex;gap:6px;align-items:center}
      .i{display:flex;align-items:center;gap:10px;padding:8px 10px;border-radius:9px;cursor:pointer}.i:hover{background:#ffffff14}
      .a{width:24px;height:24px;border-radius:50%;background:#f5f5f7;color:#000;display:grid;place-items:center;font-weight:800;font-size:12px}
      .s{color:#86868b;font-size:11px}</style><div class="b"><div class="h">Ethic · сохранённые пароли</div></div>`
    const b = sr.querySelector('.b')
    b.style.left = Math.max(4, r.left) + 'px'; b.style.top = (r.bottom + 4) + 'px'
    for (const it of list) {
      const el = document.createElement('div'); el.className = 'i'
      el.innerHTML = '<div class="a"></div><div><div class="u"></div><div class="s">••••••••</div></div>'
      el.querySelector('.a').textContent = (it.username || '?')[0].toUpperCase()
      el.querySelector('.u').textContent = it.username || '(без логина)'
      el.addEventListener('mousedown', (e) => { e.preventDefault(); fill(it.id, field) })
      b.appendChild(el)
    }
    document.documentElement.appendChild(host); box = b
  }
  document.addEventListener('focusin', async (e) => {
    const f = e.target
    if (!f || f.tagName !== 'INPUT') return
    if (f.type !== 'password' && !(isUser(f) && (f.form && f.form.querySelector('input[type=password]')))) return
    if (queried === null) queried = await ipcRenderer.invoke('pw:query')
    if (queried && queried.length && document.activeElement === f) show(f, queried)
  }, true)
  document.addEventListener('focusout', () => setTimeout(closeBox, 150), true)
  window.addEventListener('scroll', closeBox, true)
}
