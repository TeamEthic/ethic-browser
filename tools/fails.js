const L=require('./cdp-lib')
;(async()=>{
  const b = await (await fetch(`http://127.0.0.1:${process.env.CDP_PORT}/json/version`)).json()
  const ws = new WebSocket(b.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r)
  let id=0; const pend={}; const evs=[]
  ws.onmessage=(m)=>{const d=JSON.parse(m.data); if(d.id&&pend[d.id]){pend[d.id](d);delete pend[d.id]} else if(d.method) evs.push(d)}
  const send=(method,params={},sessionId)=>new Promise(r=>{const i=++id;pend[i]=r;ws.send(JSON.stringify({id:i,method,params,sessionId}))})
  const tg=(await L.targets()).find(x=>x.type==='page'&&x.url.startsWith('ethic://newtab'))
  const {result:{sessionId}}=await send('Target.attachToTarget',{targetId:tg.id,flatten:true})
  await send('Network.enable',{},sessionId); await send('Target.setAutoAttach',{autoAttach:true,waitForDebuggerOnStart:false,flatten:true},sessionId)
  const urls=(process.env.URLS||'https://foxford.ru/').split(',')
  for(const u of urls){ await send('Page.navigate',{url:u},sessionId); await L.sleep(9000) }
  const reqs={}; for(const e of evs){ if(e.method==='Network.requestWillBeSent') reqs[e.params.requestId]=e.params.request.url }
  const fails={}
  for(const e of evs){ if(e.method==='Network.loadingFailed'){ const u=reqs[e.params.requestId]||'?'; let h='?'; try{h=new URL(u).host}catch{}; const k=h+' '+e.params.errorText+(e.params.blockedReason?' '+e.params.blockedReason:''); fails[k]=(fails[k]||0)+1 } }
  console.log(JSON.stringify(fails,null,1))
  const hosts={}; for(const u of Object.values(reqs)){ try{const h=new URL(u).host; hosts[h]=(hosts[h]||0)+1}catch{} }
  console.log('HOSTS', JSON.stringify(hosts))
  ws.close()
})()
