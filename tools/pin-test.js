const L = require('./cdp-lib'); const fs = require('fs')
;(async () => {
  const out = {}
  const [ui] = await L.uis(); const c = await L.conn(ui)
  await L.sleep(1500)
  const st = () => c.ev('JSON.stringify(state.tabs.map(t=>({id:t.id,u:t.url.slice(0,30),p:t.pinned,f:t.fireproof})))')
  await c.ev("ethic.invoke('newTab','https://example.com/')"); await c.ev("ethic.invoke('newTab','https://example.org/')"); await L.sleep(2500)
  out.tabs0 = await st()
  const ids = JSON.parse(await st()).map(t => t.id)
  // меню вкладки 2 (example.com)
  c.ev(`ethic.invoke('tabMenu', ${ids[1]}, 200, 60)`); await L.sleep(900)
  const o = await L.overlay(); const oc = await L.conn(o)
  await L.shot(oc, 'shots/pin-menu.png'); out.menuText = await oc.ev('document.body.innerText'); oc.close()
  out.click1 = await L.clickMenu('Закрепить вкладку'); await L.sleep(800)
  out.tabs1 = await st()
  // закрепим и третью (example.org)
  c.ev(`ethic.invoke('tabMenu', ${ids[2]}, 260, 60)`); await L.sleep(700)
  out.click2 = await L.clickMenu('Закрепить вкладку'); await L.sleep(800)
  out.tabs2 = await st()
  await L.shot(c, 'shots/pin-strip.png')
  // огнеупорность на example.com
  c.ev(`ethic.invoke('tabMenu', ${ids[1]}, 200, 60)`); await L.sleep(700)
  out.click3 = await L.clickMenu('Огнеупорность'); await L.sleep(600)
  out.tabs3 = await st()
  // сохранить страницу в закладках
  c.ev(`ethic.invoke('tabMenu', ${ids[1]}, 200, 60)`); await L.sleep(700)
  out.click4 = await L.clickMenu('Сохранить страницу'); await L.sleep(900)
  const o2 = await L.overlay(); if (o2) { const d = await L.conn(o2); await L.shot(d, 'shots/bm-dialog.png'); out.dlg = await d.ev('document.body.innerText'); await d.ev("document.querySelector('.btn.primary').click()"); d.close() }
  await L.sleep(800)
  out.bm = await c.ev('JSON.stringify(state.bookmarks.map(b=>b.url))')
  // добавить все вкладки
  c.ev(`ethic.invoke('tabMenu', ${ids[0]}, 100, 60)`); await L.sleep(700)
  out.click5 = await L.clickMenu('Добавить все вкладки'); await L.sleep(900)
  const o3 = await L.overlay(); if (o3) { const d = await L.conn(o3); out.dlg2 = await d.ev('document.body.innerText'); await d.ev("document.querySelector('.btn.primary').click()"); d.close() }
  await L.sleep(800)
  out.bm2 = await c.ev('JSON.stringify(state.bookmarks.map(b=>b.url))')
  console.log(JSON.stringify(out, null, 1)); c.close()
})()
