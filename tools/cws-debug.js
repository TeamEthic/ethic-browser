const PORT = 9334
;(async () => {
  const t = (await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()).find(x => /chromewebstore/.test(x.url))
  const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r)
  let id = 0; const pend = {}
  ws.onmessage = (m) => { const d = JSON.parse(m.data); if (pend[d.id]) { pend[d.id](d); delete pend[d.id] } }
  const send = (method, params = {}) => new Promise(r => { const i = ++id; pend[i] = r; ws.send(JSON.stringify({ id: i, method, params })) })
  await send('Page.enable')
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `window.__cws=[];const wrap=()=>{const c=window.chrome;if(!c||!c.webstorePrivate||c.__w){return setTimeout(wrap,1)};c.__w=1;for(const ns of ['webstorePrivate','management','runtime']){const o=c[ns];if(!o)continue;for(const k of Object.keys(o)){const f=o[k];if(typeof f!=='function')continue;try{o[k]=function(...a){const r=f.apply(this,a);window.__cws.push(ns+'.'+k+'('+JSON.stringify(a.filter(x=>typeof x!=='function')).slice(0,120)+')');if(r&&r.then)r.then(v=>window.__cws.push(' => '+k+': '+JSON.stringify(v).slice(0,100)),e=>window.__cws.push(' !! '+k+': '+e));return r}}catch(e){window.__cws.push('cannot wrap '+ns+'.'+k)}}}};wrap()` })
  await send('Page.reload')
  await new Promise(r => setTimeout(r, 12000))
  const r = await send('Runtime.evaluate', { expression: `JSON.stringify(window.__cws)+' btnDisabled='+[...document.querySelectorAll('button')].find(b=>/Add to Chrome/.test(b.textContent))?.disabled`, returnByValue: true })
  console.log(r.result.result.value); ws.close()
})()
