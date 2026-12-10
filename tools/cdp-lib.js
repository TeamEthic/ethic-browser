const PORT = Number(process.env.CDP_PORT || 9334)
const sleep = (ms) => new Promise(r => setTimeout(r, ms))
async function targets () { return await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json() }
async function conn (t) {
  const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r)
  let id = 0; const pend = {}
  ws.onmessage = (m) => { const d = JSON.parse(m.data); if (pend[d.id]) { pend[d.id](d); delete pend[d.id] } }
  const send = (method, params = {}) => new Promise(r => { const i = ++id; pend[i] = r; ws.send(JSON.stringify({ id: i, method, params })) })
  const ev = (e) => send('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true }).then(d => d.result && d.result.result ? d.result.result.value : JSON.stringify(d))
  return { ws, send, ev, close: () => ws.close() }
}
const uis = async () => (await targets()).filter(t => t.type === 'page' && t.url.includes('/ui/index.html'))
const overlay = async () => (await targets()).find(t => t.type === 'page' && t.url.includes('/ui/overlay.html'))
async function shot (c, file) { const r = await c.send('Page.captureScreenshot', { format: 'png' }); require('fs').writeFileSync(file, Buffer.from(r.result.data, 'base64')) }
async function clickMenu (text) {
  for (let i = 0; i < 20; i++) {
    const o = await overlay(); if (o) {
      const c = await conn(o)
      const r = await c.ev(`(()=>{const el=[...document.querySelectorAll('.item, .it, [role=menuitem], button, div')].filter(e=>e.children.length<4&&(e.textContent||'').trim().startsWith(${JSON.stringify(text)})).pop(); if(!el) return 'nf:'+document.body.innerText.slice(0,300); el.click(); return 'ok'})()`)
      c.close(); if (r === 'ok') return r; if (i > 15) return r
    }
    await sleep(200)
  }
  return 'no overlay'
}
module.exports = { sleep, targets, conn, uis, overlay, shot, clickMenu }
