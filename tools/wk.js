const L=require('./cdp-lib')
;(async()=>{
  const t=(await L.targets()).find(x=>x.type==='page'&&x.url.includes('foxford.ru'))
  const c=await L.conn(t)
  console.log(await c.ev(`(async()=>{
    const o={ua:navigator.userAgent}
    o.sw=(await navigator.serviceWorker.getRegistrations()).map(r=>r.scope)
    o.worker=await new Promise(res=>{try{const w=new Worker(URL.createObjectURL(new Blob(['postMessage(navigator.userAgent); fetch("/api/grades").then(r=>postMessage("fetch "+r.status))'])));const out=[];w.onmessage=e=>{out.push(e.data);if(out.length==2)res(out)};setTimeout(()=>res(out),6000)}catch(e){res('ERR '+e.message)}})
    o.iframeUA=await new Promise(res=>{const f=document.createElement('iframe');f.src='about:blank';document.body.appendChild(f);res(f.contentWindow.navigator.userAgent)})
    return JSON.stringify(o)})()`)); c.close()
})()
