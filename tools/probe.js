const PORT = Number(process.env.CDP_PORT); const MATCH = process.env.TGT
;(async () => {
  const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()
  const tg = list.find(x => x.type === 'page' && x.url.startsWith(MATCH))
  const ws = new WebSocket(tg.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r)
  const expr = `(async()=>{const o={};const t=(k,f)=>{try{o[k]=f()}catch(e){o[k]='ERR '+e.message}};
  t('ua',()=>navigator.userAgent);t('platform',()=>navigator.platform);t('lang',()=>navigator.language+'|'+navigator.languages.join(','));
  t('webdriver',()=>navigator.webdriver);t('plugins',()=>[...navigator.plugins].map(p=>p.name).join(','));t('mimes',()=>navigator.mimeTypes.length);
  t('hw',()=>navigator.hardwareConcurrency+'|'+navigator.deviceMemory+'|'+navigator.maxTouchPoints);t('vendor',()=>navigator.vendor+'|'+navigator.productSub+'|'+navigator.appVersion);
  t('chrome',()=>typeof window.chrome+'|'+(window.chrome?Object.keys(window.chrome).join(','):''));
  t('chromeApp',()=>window.chrome&&window.chrome.app?Object.keys(window.chrome.app).join(','):'none');
  t('csi',()=>typeof (window.chrome&&window.chrome.csi));t('loadTimes',()=>typeof (window.chrome&&window.chrome.loadTimes));
  t('process',()=>typeof window.process+'|'+typeof window.require+'|'+typeof window.module+'|'+typeof window.Buffer+'|'+typeof window.global);
  t('screen',()=>[screen.width,screen.height,screen.availWidth,screen.availHeight,screen.colorDepth,screen.pixelDepth,devicePixelRatio,outerWidth,outerHeight,innerWidth,innerHeight,screenX,screenY].join(','));
  t('tz',()=>Intl.DateTimeFormat().resolvedOptions().timeZone+'|'+new Date().getTimezoneOffset());
  t('perm',()=>Notification.permission);t('conn',()=>navigator.connection&&[navigator.connection.effectiveType,navigator.connection.rtt].join(','));
  t('windowKeys',()=>Object.getOwnPropertyNames(window).filter(k=>!/^(on|webkit)/.test(k)).length);
  t('winExtra',()=>Object.getOwnPropertyNames(window).filter(k=>/electron|ipc|require|process|nw|cdc_|__|Buffer|global|chrome|fetchLater|webview|clientInformation|launchQueue|documentPictureInPicture/i.test(k)).join(','));
  t('navKeys',()=>{const s=[];for(const k in navigator)s.push(k);return s.length+':'+s.sort().join(',')});
  t('speech',()=>typeof speechSynthesis+'|'+(speechSynthesis.getVoices().length));
  t('gl',()=>{const c=document.createElement('canvas');const g=c.getContext('webgl');const e=g.getExtension('WEBGL_debug_renderer_info');return g.getParameter(e.UNMASKED_VENDOR_WEBGL)+'|'+g.getParameter(e.UNMASKED_RENDERER_WEBGL)+'|'+g.getSupportedExtensions().length});
  t('fonts',()=>document.fonts.size);t('doc',()=>document.hasFocus()+'|'+document.visibilityState+'|'+document.hidden);
  t('storage',()=>typeof navigator.storage+'|'+typeof indexedDB+'|'+typeof caches);
  t('media',()=>typeof navigator.mediaDevices+'|'+typeof navigator.getBattery+'|'+typeof navigator.bluetooth+'|'+typeof navigator.usb+'|'+typeof navigator.serial+'|'+typeof navigator.hid+'|'+typeof navigator.share+'|'+typeof navigator.credentials+'|'+typeof navigator.wakeLock+'|'+typeof navigator.userActivation+'|'+typeof navigator.gpu);
  try{const h=await navigator.userAgentData.getHighEntropyValues(['architecture','bitness','model','platformVersion','uaFullVersion','fullVersionList','wow64']);o.uad=JSON.stringify({b:navigator.userAgentData.brands,m:navigator.userAgentData.mobile,p:navigator.userAgentData.platform,h})}catch(e){o.uad='ERR '+e.message}
  try{const d=await navigator.mediaDevices.enumerateDevices();o.devices=d.map(x=>x.kind).join(',')}catch(e){o.devices='ERR'}
  try{const p=await navigator.permissions.query({name:'notifications'});o.permq=p.state}catch(e){o.permq='ERR'}
  t('fnToString',()=>Function.prototype.toString.call(navigator.permissions.query).slice(0,40));
  t('err',()=>{try{null.x}catch(e){return e.message}});
  return JSON.stringify(o)})()`
  ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: expr, awaitPromise: true, returnByValue: true } }))
  ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id === 1) { require('fs').writeFileSync(process.env.OUT, JSON.stringify(JSON.parse(d.result.result.value), null, 1)); ws.close() } }
})()
