const L=require('./cdp-lib')
;(async()=>{
  const [ui]=await L.uis(); const c=await L.conn(ui)
  await c.ev("ethic.invoke('newTab','https://www.w3.org/WAI/ER/tests/xhtml/testfiles/resources/pdf/dummy.pdf')"); await L.sleep(9000)
  const ts=await L.targets(); console.log(ts.filter(t=>t.type!=='service_worker').map(t=>t.type+' '+t.url.slice(0,90)).join('\n'))
  console.log(await c.ev('JSON.stringify(state.tabs.map(t=>[t.url.slice(0,50),t.title]))'))
  c.close()
})()
