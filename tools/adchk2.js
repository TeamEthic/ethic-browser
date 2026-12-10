const L=require('./cdp-lib');(async()=>{const [ui]=await L.uis();const c=await L.conn(ui)
await c.ev("ethic.invoke('newTab','https://www.speedtest.net/')"); await L.sleep(10000)
console.log(await c.ev('JSON.stringify(state.tabs.map(t=>[t.url.slice(0,28),t.blocked]))'), await c.ev('JSON.stringify(state.settings)'))
const t=(await L.targets()).find(x=>x.url.includes('speedtest'));const s=await L.conn(t);console.log('ads loaded:',await s.ev(`performance.getEntriesByType('resource').filter(e=>/doubleclick|googlesyndication|amazon-adsystem/.test(e.name)).length`));s.close();c.close()})()
