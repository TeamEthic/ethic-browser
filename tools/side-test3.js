const L=require('./cdp-lib');(async()=>{
const [ui]=await L.uis(); const u=await L.conn(ui); await u.ev("ethic.invoke('toggleSidebar', true)"); await L.sleep(1500)
const sb=(await L.targets()).find(t=>t.url.includes('ethicmessenger'));const c=await L.conn(sb)
console.log(await c.ev(`(()=>{document.getElementById('app').classList.remove('hidden'); const r=document.querySelector('.rail'); const cs=getComputedStyle(r); return JSON.stringify({w:innerWidth,pos:cs.position,h:cs.height,order:cs.order})})()`))
await L.shot(c,'shots/side-compact.png'); await L.shot(u,'shots/side-ui.png')
await u.ev("ethic.invoke('toggleSidebar', false)"); c.close(); u.close()})()
