(async () => {
  const t = (await (await fetch('http://127.0.0.1:9335/json/list')).json()).find(x => x.type === 'page')
  const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r)
  ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: "JSON.stringify({brands:navigator.userAgentData.brands,wd:navigator.webdriver,pdf:navigator.pdfViewerEnabled,plugins:[...navigator.plugins].map(p=>p.name),mimes:navigator.mimeTypes.length})", returnByValue: true } }))
  ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id === 1) { console.log(d.result.result.value); process.exit(0) } }
})()
