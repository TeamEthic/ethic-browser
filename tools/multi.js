const PORT = Number(process.env.CDP_PORT || 9334)
;(async () => {
  const ts = (await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()).filter(t => t.type === 'page' && t.url.includes('/ui/index.html'))
  for (const [n, t] of ts.entries()) {
    const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r)
    let id = 0; const pend = {}
    ws.onmessage = (m) => { const d = JSON.parse(m.data); if (pend[d.id]) { pend[d.id](d); delete pend[d.id] } }
    const ev = (e) => new Promise(r => { const i = ++id; pend[i] = r; ws.send(JSON.stringify({ id: i, method: 'Runtime.evaluate', params: { expression: e, awaitPromise: true, returnByValue: true } })) }).then(d => JSON.stringify(d.result && d.result.result ? d.result.result.value : d.result))
    const out = { n, body: await ev('document.body.className') }
    for (const c of ['toggleSidebar', 'pip', 'streamer']) out[c] = await ev(`Promise.race([ethic.invoke('${c}').then(()=>'ok',e=>'err '+e.message), new Promise(r=>setTimeout(()=>r('pending'),3000))])`)
    console.log(JSON.stringify(out)); ws.close()
  }
})()
