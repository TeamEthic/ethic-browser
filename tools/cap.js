const PORT = Number(process.env.CDP_PORT || 9444); const MATCH = process.env.TGT || 'about:blank'
const sleep = ms => new Promise(r => setTimeout(r, ms))
;(async () => {
  const b = await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json()
  const ws = new WebSocket(b.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r)
  let id = 0; const pend = {}; const evs = []
  ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pend[d.id]) { pend[d.id](d); delete pend[d.id] } else if (d.method) evs.push(d) }
  const send = (method, params = {}, sessionId) => new Promise(r => { const i = ++id; pend[i] = r; ws.send(JSON.stringify({ id: i, method, params, sessionId })) })
  const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()
  const tg = list.find(x => x.type === 'page' && x.url.includes(MATCH))
  const { result: { sessionId } } = await send('Target.attachToTarget', { targetId: tg.id, flatten: true })
  await send('Network.enable', {}, sessionId); if (process.env.FOCUS) await send('Emulation.setFocusEmulationEnabled', { enabled: true }, sessionId)
  await send('Page.navigate', { url: 'https://foxford.ru/' }, sessionId); await sleep(12000)
  const o = []
  const extra = {}
  for (const e of evs) if (e.method === 'Network.requestWillBeSentExtraInfo') extra[e.params.requestId] = e.params.headers
  for (const e of evs) {
    if (e.method === 'Network.requestWillBeSent') { const h = extra[e.params.requestId] || e.params.request.headers; o.push('REQ ' + e.params.request.method + ' ' + e.params.request.url.slice(0, 90) + '\n   ' + Object.entries(h).map(([k, v]) => k + ': ' + String(v).slice(0, 70)).join('\n   ')) }
    if (e.method === 'Network.responseReceived') o.push('RESP ' + e.params.response.status + ' ' + e.params.response.protocol + ' ' + e.params.response.url.slice(0, 90) + ' ' + (e.params.response.remoteIPAddress || ''))
  }
  require('fs').writeFileSync(process.env.OUT || 'cap.txt', o.join('\n'))
  const r = await send('Runtime.evaluate', { expression: 'location.href+" :: "+document.title+" :: "+document.body.innerText.slice(0,80)', returnByValue: true }, sessionId)
  console.log(r.result.result.value)
  ws.close()
})()

