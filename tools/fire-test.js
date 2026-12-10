const L=require('./cdp-lib')
;(async()=>{
 const ts=await L.targets(); const com=ts.find(t=>t.url.startsWith('https://example.com')), org=ts.find(t=>t.url.startsWith('https://example.org'))
 for (const [t,d] of [[com,'example.com'],[org,'example.org']]) { const c=await L.conn(t); await c.send('Network.enable'); const r=await c.send('Network.setCookie',{name:'k',value:'v',url:'https://'+d+'/',expires:Math.floor(Date.now()/1000)+86400}); console.log(d,'set',JSON.stringify(r.result)); c.close() }
 const [ui]=await L.uis(); const u=await L.conn(ui)
 u.ev("ethic.invoke('fire')"); await L.sleep(800)
 console.log(await L.clickMenu('Сжечь')); await L.sleep(4000)
 const o=(await L.targets()).find(t=>t.url.includes('ethicmessenger')); 
 const c2=await L.conn(o); const r=await c2.send('Network.getAllCookies'); console.log('cookies after (messenger sess excluded?)', JSON.stringify((r.result.cookies||[]).map(c=>c.domain)))
 const nt=(await L.targets()).find(t=>t.url.startsWith('ethic://newtab')); const c3=await L.conn(nt); const r3=await c3.send('Network.getAllCookies'); console.log('browser session cookies', JSON.stringify((r3.result.cookies||[]).map(c=>c.domain+':'+c.name)))
 u.close()
})()
