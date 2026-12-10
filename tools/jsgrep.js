const L=require('./cdp-lib')
;(async()=>{
  const t=(await L.targets()).find(x=>x.type==='page'&&x.url.includes('foxford.ru'))
  const c=await L.conn(t)
  const r=await c.ev(`(async()=>{
    const js=[...new Set(performance.getEntriesByType('resource').map(e=>e.name).filter(n=>/\\.js(\\?|$)/.test(n)))]
    const out={files:js.length,hits:[],chunks:[]}
    for(const u of js){ try{ const tx=await (await fetch(u)).text();
      for(const re of [/загрузке презентации/,/presentation/i]) { const m=re.exec(tx); if(m){ out.hits.push(u.split('/').pop()+' :: '+re+' :: '+tx.slice(Math.max(0,m.index-200),m.index+250).replace(/\\s+/g,' ')); break } }
      const ch=tx.match(/["'][\\w./-]*(?:webinar|lesson|room|material)[\\w./-]*\\.js["']/gi); if(ch) out.chunks.push(...ch.slice(0,5))
    }catch(e){} }
    out.chunks=[...new Set(out.chunks)].slice(0,30); out.hits=out.hits.slice(0,8)
    return JSON.stringify(out)})()`)
  console.log(r); c.close()
})()
