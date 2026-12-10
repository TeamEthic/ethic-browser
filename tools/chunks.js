const L=require('./cdp-lib')
;(async()=>{
  const t=(await L.targets()).find(x=>x.type==='page'&&x.url.includes('foxford.ru'))
  const c=await L.conn(t)
  console.log(await c.ev(`(async()=>{
    const js=[...new Set(performance.getEntriesByType('resource').map(e=>e.name).filter(n=>/\\.js(\\?|$)/.test(n)))]
    const out={names:[],bases:[...new Set(js.map(u=>u.replace(/[^/]*$/,'')))]}
    for(const u of js){ try{ const tx=await (await fetch(u)).text(); const m=tx.match(/\\.\\/([\\w-]+)\\.[\\w-]{8}\\.chunk\\.js/g); if(m) out.names.push(...m) }catch(e){} }
    out.names=[...new Set(out.names)]; out.n=out.names.length; out.names=out.names.filter(x=>/web|room|lesson|presen|slide|board|material|player|group/i.test(x))
    return JSON.stringify(out)})()`)); c.close()
})()
