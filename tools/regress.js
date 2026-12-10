const L = require('./cdp-lib')
;(async () => {
  const out = {}
  await L.sleep(1500)
  const ts = await L.targets()
  out.extSW = ts.filter(t => t.type === 'service_worker').map(t => t.url.slice(0, 60))
  out.messenger = ts.filter(t => t.url.includes('ethicmessenger')).length
  const [ui] = await L.uis(); const c = await L.conn(ui)
  out.pinned = await c.ev('JSON.stringify(state.tabs.map(t=>[t.url.slice(0,25),t.pinned]))')
  await c.ev("ethic.invoke('newTab','https://www.speedtest.net/')"); await L.sleep(9000)
  out.blocked = await c.ev('JSON.stringify(state.tabs.map(t=>[t.url.slice(0,28),t.blocked]))')
  out.extList = await c.ev("ethic.invoke('extensions').then(x=>JSON.stringify(x).slice(0,200)).catch(e=>'n/a '+e.message)")
  await c.ev("ethic.invoke('newTab','https://foxford.ru/')"); await L.sleep(9000)
  out.foxNormal = (await L.targets()).filter(t => t.url.includes('foxford')).map(t => t.title)
  // приватное окно
  await c.ev("ethic.invoke('privateWindow')"); await L.sleep(4000)
  const uis = await L.uis(); out.windows = uis.length
  const pw = uis.find(u => u.id !== ui.id); const p = await L.conn(pw)
  out.privBody = await p.ev('document.body.className')
  await p.ev("ethic.invoke('navigate','https://foxford.ru/catalog/courses')"); await L.sleep(10000)
  out.privTabs = await p.ev('JSON.stringify(state.tabs.map(t=>[t.url.slice(0,40),t.title.slice(0,40)]))')
  await p.ev("ethic.invoke('newTab','https://example.com/')"); await L.sleep(3000)
  out.privTabs2 = await p.ev('JSON.stringify(state.tabs.map(t=>[t.url.slice(0,40),t.title.slice(0,30)]))')
  p.close(); c.close()
  console.log(JSON.stringify(out, null, 1))
})()
