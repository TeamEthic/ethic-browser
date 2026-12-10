const PORT = Number(process.env.CDP_PORT || 9334)
;(async () => {
  const t = (await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()).find(x => x.type === 'page' && x.url.includes('/ui/index.html'))
  const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r)
  ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: `ethic.invoke('navigate','https://foxford.ru/').then(()=>'ok')`, awaitPromise: true, returnByValue: true } }))
  await new Promise(r => ws.onmessage = r); ws.close()
  await new Promise(r => setTimeout(r, 15000))
  const ts = (await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()).filter(x => x.type === 'page' && /foxford/.test(x.url))
  for (const p of ts) {
    const w = new WebSocket(p.webSocketDebuggerUrl); await new Promise(r => w.onopen = r)
    w.send(JSON.stringify({ id: 2, method: 'Runtime.evaluate', params: { expression: `JSON.stringify({url:location.href,title:document.title,body:document.body.innerText.slice(0,200),ua:navigator.userAgent,brands:navigator.userAgentData&&navigator.userAgentData.brands})`, returnByValue: true } }))
    await new Promise(r => w.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id === 2) { console.log(d.result.result.value); r() } }); w.close()
  }
})()
