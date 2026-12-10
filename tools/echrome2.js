const PORT = 9335
const sleep = ms => new Promise(r => setTimeout(r, ms))
async function main () {
  const b = await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json()
  const ws = new WebSocket(b.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r)
  let id = 0; const pend = {}; const evs = []
  ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pend[d.id]) { pend[d.id](d); delete pend[d.id] } else if (d.method) evs.push(d) }
  const send = (method, params = {}, sessionId) => new Promise(r => { const i = ++id; pend[i] = r; ws.send(JSON.stringify({ id: i, method, params, sessionId })) })
  const { result: { targetId } } = await send('Target.createTarget', { url: 'about:blank' })
  const { result: { sessionId } } = await send('Target.attachToTarget', { targetId, flatten: true })
  await send('Network.enable', {}, sessionId)
  await send('Page.navigate', { url: 'https://foxford.ru/' }, sessionId)
  await sleep(15000)
  for (const e of evs) {
    if (e.method === 'Network.requestWillBeSent' && /foxford/.test(e.params.request.url) && e.params.type === 'Document') console.log('REQ', e.params.request.url, JSON.stringify(e.params.request.headers))
    if (e.method === 'Network.requestWillBeSentExtraInfo') console.log('EXTRA', e.params.headers[':path'].slice(0,40), JSON.stringify(Object.fromEntries(Object.entries(e.params.headers).filter(([k])=>/user-agent|sec-ch|accept|cookie/i.test(k)).map(([k,v])=>[k,k==='cookie'?v.slice(0,30):v]))))
    if (e.method === 'Network.responseReceived') console.log('RESP', e.params.response.url.slice(0,60), e.params.response.status)
  }
  const r = await send('Runtime.evaluate', { expression: 'location.href+" :: "+document.title', returnByValue: true }, sessionId)
  console.log(r.result.result.value)
  await send('Target.closeTarget', { targetId })
  ws.close()
}
main().catch(e => console.error(e))

