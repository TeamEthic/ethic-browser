const L = require('./cdp-lib')
;(async () => {
  const out = {}
  const [ui] = await L.uis(); const c = await L.conn(ui)
  await L.sleep(2500)
  const st = () => c.ev('JSON.stringify(state.tabs.map(t=>({id:t.id,u:t.url.slice(0,30),p:t.pinned})))')
  out.restored = await st()
  if (process.argv[2] === 'move') {
    const ids = JSON.parse(await st()).map(t => t.id)
    const mv = ids[ids.length - 1]
    c.ev(`ethic.invoke('tabMenu', ${mv}, 300, 60)`); await L.sleep(700)
    out.mv = await L.clickMenu('Перенести вкладку'); await L.sleep(3000)
    const w = await L.uis(); out.windows = w.length
    out.left = await st()
    for (const t of w) { const cc = await L.conn(t); out['w' + t.id.slice(0,4)] = await cc.ev('JSON.stringify(state.tabs.map(t=>({u:t.url.slice(0,30),title:t.title,p:t.pinned})))'); cc.close() }
    out.targets = (await L.targets()).filter(t => /example/.test(t.url)).map(t => t.url)
    await L.shot(c, 'shots/after-move.png')
  }
  await L.shot(c, 'shots/restored-strip.png')
  console.log(JSON.stringify(out, null, 1)); c.close()
})()
