const PORT = Number(process.env.CDP_PORT || 9334)
const sleep = ms => new Promise(r => setTimeout(r, ms))
async function main () {
  const b = await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json()
  const ws = new WebSocket(b.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r)
  let id = 0; const pend = {}; const evs = []
  ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pend[d.id]) { pend[d.id](d); delete pend[d.id] } else if (d.method) evs.push(d) }
  const send = (method, params = {}, sessionId) => new Promise(r => { const i = ++id; pend[i] = r; ws.send(JSON.stringify({ id: i, method, params, sessionId })) })
  const targetId = (await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()).find(x => /ethic:\/\/newtab|about:blank/.test(x.url)).id
  const { result: { sessionId } } = await send('Target.attachToTarget', { targetId, flatten: true })
  await send('Network.enable', {}, sessionId)
  await send('Page.navigate', { url: process.argv[3] || 'https://foxford.ru/' }, sessionId); await sleep(4000); await send('Runtime.evaluate', { expression: process.argv[2] || '1', awaitPromise: true }, sessionId)
  await sleep(15000)
  for (const e of evs) {
    if (e.method === 'Network.requestWillBeSent' && /foxford/.test(e.params.request.url)) console.log('REQ', e.params.request.url.slice(0,60), JSON.stringify(e.params.request.headers))
    if (e.method === 'Network.responseReceived' && /foxford/.test(e.params.response.url)) console.log('RESP', e.params.response.url.slice(0,60), e.params.response.status, e.params.response.protocol, Object.keys(e.params.response.headers).filter(k=>/set-cookie/i.test(k)).map(k=>e.params.response.headers[k].replace(/=[^;\\n]{6,}/g,'=…')).join(' | '))
    if (e.method === 'Network.requestWillBeSentExtraInfo' && e.params.associatedCookies) console.log('COOKIES-SENT', e.params.associatedCookies.map(c=>c.cookie.name+':'+c.blockedReasons.join(',')).join(' '))
  }
  const r = await send('Runtime.evaluate', { expression: 'JSON.stringify(await Promise.resolve(eval(process.argv[2])))', returnByValue: true, awaitPromise: true }, sessionId)
  console.log("R", JSON.stringify(r.result))
  ws.close()
}
main().catch(e => console.error(e))









