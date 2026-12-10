const L = require('./cdp-lib'); process.env.CDP_PORT = process.env.CDP_PORT || '9335'
;(async () => {
  const t = (await L.targets()).find(x => x.type === 'page' && x.url.includes('foxford'))
  const c = await L.conn(t)
  const login = await c.ev(`(()=>{const a=[...document.querySelectorAll('a')].find(a=>/войти/i.test(a.textContent));return a?a.href:''})()`)
  console.log('login link', login, 'ua', await c.ev('navigator.userAgent'))
  for (const u of [login || 'https://foxford.ru/user/login', 'https://foxford.ru/courses', 'https://foxford.ru/catalog/courses']) {
    await c.send('Page.navigate', { url: u }); await L.sleep(8000)
    console.log(u, '=>', await c.ev(`location.href+' :: '+document.title+' :: '+document.body.innerText.replace(/\\s+/g,' ').slice(0,90)`))
  }
  c.close()
})()
