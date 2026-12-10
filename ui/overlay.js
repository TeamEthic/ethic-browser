'use strict'
const svg = window.svgIcon
const scrim = document.getElementById('scrim')
let token = null; let done = true
function clear () { document.querySelectorAll('.menu,.dlg,#fire').forEach(e => e.remove()); scrim.className = '' }
function finish (v) { if (done) return; done = true; const t = token; clear(); overlay.result(t, v) }
scrim.addEventListener('mousedown', () => { if (!document.querySelector('.dlg')) finish(null) })
window.addEventListener('blur', () => { if (document.querySelector('.menu')) finish(null) })
document.addEventListener('contextmenu', e => { e.preventDefault(); if (document.querySelector('.menu')) finish(null) })

function buildItems (box, items) {
  for (const it of items) {
    if (it.type === 'separator') { box.insertAdjacentHTML('beforeend', '<div class="sep"></div>'); continue }
    if (it.type === 'header') { const h = document.createElement('div'); h.className = 'hd'; h.textContent = it.label; box.appendChild(h); continue }
    const el = document.createElement('div')
    el.className = 'mi' + (it.enabled === false ? ' dis' : '') + (it.danger ? ' danger' : '')
    const lead = it.checked !== undefined
      ? '<span class="ck' + (it.checked ? ' on' : '') + '">' + (it.checked ? svg('check') : '') + '</span>'
      : '<span class="ic">' + (it.iconUrl ? '<img style="width:16px;height:16px;border-radius:4px">' : svg(it.icon || '')) + '</span>'
    el.innerHTML = lead + '<span class="lb"></span>' + (it.accel ? '<span class="ac"></span>' : '') + (it.submenu ? '<span class="arrow">' + svg('arrow') + '</span>' : '')
    if (it.iconUrl) el.querySelector('img').src = it.iconUrl
    el.querySelector('.lb').textContent = it.label
    if (it.accel) el.querySelector('.ac').textContent = it.accel
    box.appendChild(el)
    if (it.submenu) {
      const sub = document.createElement('div'); sub.className = 'sub'; buildItems(sub, it.submenu); box.appendChild(sub)
      el.addEventListener('click', () => { sub.classList.toggle('open'); el.classList.toggle('open') })
    } else el.addEventListener('click', () => finish(it.id))
  }
}
function showMenu (d) {
  const m = document.createElement('div'); m.className = 'menu'; m.tabIndex = -1
  buildItems(m, d.items); document.body.appendChild(m)
  const W = innerWidth; const H = innerHeight; const pad = 8
  m.style.maxHeight = (H - pad * 2) + 'px'
  const r = m.getBoundingClientRect()
  let x = d.align === 'right' ? d.x - r.width : d.x; let y = d.y
  x = Math.max(pad, Math.min(x, W - r.width - pad))
  y = Math.max(pad, Math.min(y, H - Math.min(r.height, H - pad * 2) - pad))
  m.style.left = x + 'px'; m.style.top = y + 'px'
  m.style.transformOrigin = d.align === 'right' ? 'top right' : 'top left'
  m.focus()
}
function showDialog (d) {
  scrim.className = 'dim'
  const b = document.createElement('div'); b.className = 'dlg'
  b.innerHTML = '<div class="top"><div class="badge">' + (d.icon ? svg(d.icon) : '<img src="mark.png">') + '</div><div style="flex:1;min-width:0"><h2></h2><div class="detail"></div></div></div>'
  if (d.iconUrl) { b.querySelector('.badge').innerHTML = '<img>'; b.querySelector('.badge img').src = d.iconUrl }
  b.querySelector('h2').textContent = d.message || d.title || ''
  b.querySelector('.detail').textContent = d.detail || ''
  let inp = null; let inp2 = null; let chk = null; let err = null
  if (d.input) {
    inp = document.createElement('input'); inp.className = 'field'; inp.type = d.input.type || 'text'; inp.placeholder = d.input.placeholder || ''; inp.value = d.input.value || ''; b.appendChild(inp)
    if (d.input.confirm) { inp2 = document.createElement('input'); inp2.className = 'field'; inp2.type = 'password'; inp2.placeholder = d.input.confirm; b.appendChild(inp2) }
    err = document.createElement('div'); err.className = 'err'; err.textContent = d.input.error || ''; b.appendChild(err)
  }
  if (d.checkbox) {
    const l = document.createElement('label'); l.className = 'chk'; l.innerHTML = '<input type="checkbox"><span></span>'
    l.querySelector('span').textContent = d.checkbox; chk = l.querySelector('input'); chk.checked = !!d.checkboxChecked; b.appendChild(l)
  }
  const bs = document.createElement('div'); bs.className = 'btns'
  const cancelId = d.cancelId ?? 0; const defaultId = d.defaultId ?? 0
  const send = (i) => {
    if (inp && i !== cancelId) {
      if (d.input.minLength && inp.value.length < d.input.minLength) { err.textContent = 'Минимум ' + d.input.minLength + ' символов'; return }
      if (inp2 && inp.value !== inp2.value) { err.textContent = 'Пароли не совпадают'; return }
    }
    finish({ response: i, checkboxChecked: chk ? chk.checked : false, value: inp ? inp.value : undefined })
  }
  ;(d.buttons || ['OK']).forEach((t, i) => { const x = document.createElement('button'); x.className = 'btn' + (i === defaultId ? ' primary' : ''); x.textContent = t; x.onclick = () => send(i); bs.appendChild(x) })
  b.appendChild(bs); document.body.appendChild(b)
  setTimeout(() => (inp || bs.querySelector('.primary') || bs.lastChild).focus(), 40)
  b.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); send(defaultId) } if (e.key === 'Escape') send(cancelId) })
}
function showFire () { const f = document.createElement('div'); f.id = 'fire'; f.innerHTML = svg('fire'); document.body.appendChild(f); setTimeout(() => finish(true), 1100) }
document.addEventListener('keydown', e => {
  const m = document.querySelector('.menu'); if (!m) return
  const items = [...m.querySelectorAll('.mi:not(.dis)')].filter(x => x.getBoundingClientRect().height > 0 && x.closest('.sub:not(.open)') === null)
  let i = items.findIndex(x => x.classList.contains('kb'))
  if (e.key === 'Escape') finish(null)
  else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault(); items.forEach(x => x.classList.remove('kb'))
    i = (i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length
    items[i].classList.add('kb'); items[i].scrollIntoView({ block: 'nearest' })
  } else if (e.key === 'Enter' && i >= 0) items[i].click()
})
overlay.onShow((d) => {
  clear(); token = d.token; done = false
  if (d.type === 'menu') showMenu(d)
  else if (d.type === 'dialog') showDialog(d)
  else if (d.type === 'fire') showFire()
})
