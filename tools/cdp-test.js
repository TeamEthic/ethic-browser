// Тест через CDP: node tools/cdp-test.js <step>
const PORT = Number(process.env.CDP_PORT || 9333)
const sleep = (ms) => new Promise(r => setTimeout(r, ms))
async function targets () { return (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json() }
async function evalIn (t, expr) {
  const ws = new WebSocket(t.webSocketDebuggerUrl)
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j })
  const res = await new Promise((resolve) => {
    ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id === 1) resolve(d) }
    ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: expr, awaitPromise: true, returnByValue: true } }))
  })
  ws.close()
  return res.result && res.result.result ? res.result.result.value : res
}
const ui = async () => (await targets()).find(t => t.url.includes('/ui/index.html'))
const page = async (re) => (await targets()).find(t => (t.type === 'page' || t.type === 'service_worker') && re.test(t.url))
;(async () => {
  const step = process.argv[2]
  if (step === 'list') { for (const t of await targets()) console.log(t.type, t.url.slice(0, 110)); return }
  if (step === 'nav') { console.log(await evalIn(await ui(), `ethic.invoke('navigate', ${JSON.stringify(process.argv[3])}).then(()=>'ok')`)); return }
  if (step === 'eval') { const t = await page(new RegExp(process.argv[3])); console.log(t ? JSON.stringify(await evalIn(t, process.argv[4])) : 'no target'); return }
  if (step === 'install') {
    const t = await page(/chromewebstore\.google\.com\/detail/)
    if (!t) return console.log('no store page')
    console.log(await evalIn(t, `(async()=>{for(let i=0;i<30;i++){const b=[...document.querySelectorAll('button')].find(b=>/^\s*(Add to |Установить|Добавить в )/i.test(b.textContent)&&!b.disabled);if(b){b.click();return 'clicked: '+b.textContent.trim()}await new Promise(r=>setTimeout(r,500))}return 'no button; buttons='+[...document.querySelectorAll('button')].map(b=>b.textContent.trim()).filter(Boolean).slice(0,15).join(' | ')})()`))
    return
  }
  if (step === 'actions') { console.log(await evalIn(await ui(), `(()=>{const l=document.querySelector('#actions');const a=[...(l.shadowRoot?l.shadowRoot.querySelectorAll('.action'):[])];return a.length+' actions: '+a.map(x=>x.id+':'+x.title).join(', ')})()`)); return }
  if (step === 'clickaction') { console.log(await evalIn(await ui(), `(()=>{const l=document.querySelector('#actions');const a=[...l.shadowRoot.querySelectorAll('.action')];const b=a.find(x=>(x.title||'').match(new RegExp(${JSON.stringify(process.argv[3] || '.')},'i')))||a[0];if(!b)return 'none';b.click();return 'clicked '+b.title})()`)); return }
  if (step === 'adtest') {
    const t = await page(new RegExp(process.argv[3] || '.'))
    console.log(await evalIn(t, `fetch('https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js',{mode:'no-cors'}).then(()=>'AD REQUEST ALLOWED').catch(e=>'AD REQUEST BLOCKED: '+e.message)`))
  }
})().catch(e => { console.error('ERR', e.message); process.exit(1) })
