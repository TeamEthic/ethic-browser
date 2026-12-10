const PORT = Number(process.env.CDP_PORT); const MATCH = process.env.TGT
;(async () => {
  const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()
  const tg = list.find(x => x.type === 'page' && x.url.startsWith(MATCH))
  const ws = new WebSocket(tg.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r)
  const expr = `(async()=>{const o={};
  const v=document.createElement('video');const a=document.createElement('audio');
  o.codecs=['video/mp4; codecs="avc1.42E01E"','video/mp4; codecs="hev1.1.6.L93.B0"','video/webm; codecs="vp9"','video/webm; codecs="av01.0.05M.08"','audio/mp4; codecs="mp4a.40.2"','audio/mpeg','audio/ogg; codecs="opus"','audio/x-m4a','video/ogg; codecs="theora"'].map(c=>v.canPlayType(c)||'-').join(',');
  o.mse=['video/mp4; codecs="avc1.42E01E"','audio/mp4; codecs="mp4a.40.2"','video/webm; codecs="vp9"'].map(c=>MediaSource.isTypeSupported(c)).join(',');
  try{await navigator.requestMediaKeySystemAccess('com.widevine.alpha',[{initDataTypes:['cenc'],videoCapabilities:[{contentType:'video/mp4; codecs="avc1.42E01E"'}]}]);o.widevine='yes'}catch(e){o.widevine='no:'+e.message.slice(0,40)}
  try{const ad=await navigator.gpu.requestAdapter();o.gpu=ad?JSON.stringify(ad.info||{}).slice(0,150):'null'}catch(e){o.gpu='ERR'}
  o.rtc=typeof RTCPeerConnection+'|'+typeof RTCRtpSender.getCapabilities+'|'+(RTCRtpSender.getCapabilities('video').codecs.length);
  o.pdf=navigator.pdfViewerEnabled+'|'+navigator.plugins.length;
  o.pick=typeof showOpenFilePicker+'|'+typeof showDirectoryPicker+'|'+typeof EyeDropper+'|'+typeof ContactsManager+'|'+typeof FileSystemHandle+'|'+typeof PaymentRequest+'|'+typeof PublicKeyCredential+'|'+typeof MIDIAccess+'|'+typeof Serial+'|'+typeof USB;
  o.gamepad=navigator.getGamepads().length;
  o.perfNav=JSON.stringify((performance.getEntriesByType('navigation')[0]||{}).nextHopProtocol);
  try{o.uaParse=await navigator.userAgentData.getHighEntropyValues(['formFactors'])}catch(e){o.uaParse='ERR'}
  o.touch=('ontouchstart' in window)+'|'+navigator.maxTouchPoints;
  o.dpi=devicePixelRatio+'|'+matchMedia('(resolution: 1dppx)').matches;
  o.keyboard=typeof navigator.keyboard.getLayoutMap;
  try{const m=await navigator.keyboard.getLayoutMap();o.layout=m.size}catch(e){o.layout='ERR'}
  o.cookiesEnabled=navigator.cookieEnabled; o.dnt=navigator.doNotTrack;
  o.speech=typeof SpeechRecognition+'|'+typeof webkitSpeechRecognition;
  o.clip=typeof ClipboardItem;
  return JSON.stringify(o)})()`
  ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: expr, awaitPromise: true, returnByValue: true } }))
  ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id === 1) { require('fs').writeFileSync(process.env.OUT, JSON.stringify(JSON.parse(d.result.result.value), null, 1)); ws.close() } }
})()
