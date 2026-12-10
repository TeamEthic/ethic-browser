const PORT = Number(process.env.CDP_PORT); const MATCH = process.env.TGT
;(async () => {
  const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()
  const tg = list.find(x => x.type === 'page' && x.url.startsWith(MATCH))
  const ws = new WebSocket(tg.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r)
  const expr = `(async()=>{const o={};
  o.win=Object.getOwnPropertyNames(window).sort();
  const nk=[];for(const k in navigator)nk.push(k);o.nav=nk.sort();
  o.navProto=Object.getOwnPropertyNames(Navigator.prototype).sort();
  o.doc=Object.getOwnPropertyNames(Document.prototype).sort();
  o.css=Object.keys(document.documentElement.style).length;
  o.ctors=Object.getOwnPropertyNames(window).filter(k=>/^[A-Z]/.test(k)).sort();
  o.errStack=(()=>{try{null.x}catch(e){return e.stack.split('\\n').slice(0,3).join('|')}})();
  o.voices=speechSynthesis.getVoices().length;
  o.fonts=[...document.fonts].length;
  o.audio=(()=>{try{const c=new (window.AudioContext||webkitAudioContext)();return c.sampleRate+'|'+c.baseLatency+'|'+c.destination.maxChannelCount}catch(e){return 'ERR'}})();
  o.perfMem=performance.memory?[performance.memory.jsHeapSizeLimit,performance.memory.totalJSHeapSize>0].join():'none';
  o.mq=['(prefers-color-scheme: dark)','(hover: hover)','(pointer: fine)','(color-gamut: p3)','(prefers-reduced-motion: reduce)'].map(q=>matchMedia(q).matches).join();
  o.canvas=(()=>{const c=document.createElement('canvas');c.width=200;c.height=50;const x=c.getContext('2d');x.font='14px Arial';x.fillText('Ethic probe 😀',2,20);return c.toDataURL().length+':'+c.toDataURL().slice(-40)})();
  o.glx=(()=>{const g=document.createElement('canvas').getContext('webgl');return [g.getParameter(g.VERSION),g.getParameter(g.SHADING_LANGUAGE_VERSION),g.getParameter(g.MAX_TEXTURE_SIZE),g.getSupportedExtensions().sort().join()].join('|')})();
  o.gl2=!!document.createElement('canvas').getContext('webgl2');
  o.storageQ=await navigator.storage.estimate().then(e=>e.quota).catch(()=>'err');
  o.bat=await navigator.getBattery().then(b=>[b.charging,b.level].join()).catch(()=>'err');
  o.timeres=(()=>{const a=[];let p=performance.now();for(let i=0;i<5;i++){let n=performance.now();while(n===p)n=performance.now();a.push(n-p);p=n}return a.map(x=>x.toFixed(4)).join()})();
  return JSON.stringify(o)})()`
  ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: expr, awaitPromise: true, returnByValue: true } }))
  ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id === 1) { require('fs').writeFileSync(process.env.OUT, JSON.stringify(JSON.parse(d.result.result.value), null, 1)); ws.close() } }
})()
