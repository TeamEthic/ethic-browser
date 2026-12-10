const PORT = 9334
;(async () => {
  const t = (await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()).find(x => x.type === 'page' && x.url.includes('/ui/index.html'))
  const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r)
  ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: `ethic.invoke('privateWindow').then(()=>'priv ok')`, awaitPromise: true, returnByValue: true } }))
  await new Promise(r => ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id === 1) { console.log(d.result.result.value); r() } }); ws.close()
})()
