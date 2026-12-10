const L=require('./cdp-lib');(async()=>{const [ui]=await L.uis();const c=await L.conn(ui)
await c.ev("ethic.invoke('newTab','https://chromewebstore.google.com/detail/ublock-origin-lite/ddkjiahejlhfcafbddmgiahcphecmpfh?hl=ru')"); await L.sleep(9000)
const t=(await L.targets()).find(x=>x.url.includes('chromewebstore'));const s=await L.conn(t);console.log(await s.ev(`document.title+' | '+[...document.querySelectorAll('button')].map(b=>b.textContent.trim()).filter(x=>/Chrome|Ethic|Установить|Add|Добавить/i.test(x)).join(' / ')`));s.close();c.close()})()
