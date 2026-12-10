'use strict'
// Импорт данных из других браузеров: закладки, история, пароли, cookies. Всё остаётся на этом компьютере.
const fs = require('fs')
const os = require('os')
const path = require('path')
const crypto = require('crypto')
const { execFile } = require('child_process')

const L = process.env.LOCALAPPDATA || ''
const R = process.env.APPDATA || ''

let SQL = null
async function sql () {
  if (SQL) return SQL
  const init = require('sql.js')
  const dir = path.dirname(require.resolve('sql.js'))
  SQL = await init({ locateFile: (f) => path.join(dir, f) })
  return SQL
}
function copyTemp (file) {
  const tmp = path.join(os.tmpdir(), 'ethic-import-' + crypto.randomBytes(5).toString('hex'))
  fs.copyFileSync(file, tmp)
  for (const ext of ['-wal', '-journal']) { if (fs.existsSync(file + ext)) { try { fs.copyFileSync(file + ext, tmp + ext) } catch {} } }
  return tmp
}
async function openDb (file) {
  const S = await sql()
  const tmp = copyTemp(file)
  try { return new S.Database(fs.readFileSync(tmp)) } finally { for (const e of ['', '-wal', '-journal']) { try { fs.unlinkSync(tmp + e) } catch {} } }
}
function rows (db, q) {
  const out = []
  const st = db.prepare(q)
  while (st.step()) out.push(st.getAsObject())
  st.free()
  return out
}
const isBusy = (e) => e && /EBUSY|EPERM|resource busy|locked/i.test(String(e.code || e.message))

// ---------- поиск браузеров ----------
const CHROMIUM = [
  { id: 'chrome', name: 'Google Chrome', dir: path.join(L, 'Google', 'Chrome', 'User Data') },
  { id: 'edge', name: 'Microsoft Edge', dir: path.join(L, 'Microsoft', 'Edge', 'User Data') },
  { id: 'yandex', name: 'Яндекс Браузер', dir: path.join(L, 'Yandex', 'YandexBrowser', 'User Data') },
  { id: 'opera', name: 'Opera', dir: path.join(R, 'Opera Software', 'Opera Stable') },
  { id: 'operagx', name: 'Opera GX', dir: path.join(R, 'Opera Software', 'Opera GX Stable') },
  { id: 'brave', name: 'Brave', dir: path.join(L, 'BraveSoftware', 'Brave-Browser', 'User Data') },
  { id: 'vivaldi', name: 'Vivaldi', dir: path.join(L, 'Vivaldi', 'User Data') }
]
function ddgDir () {
  try {
    const p = path.join(L, 'Packages')
    const d = fs.readdirSync(p).find(n => /DuckDuckGo/i.test(n))
    if (d) return path.join(p, d, 'LocalState', 'DDGWebView')
  } catch {}
  return null
}
function chromiumProfiles (dir) {
  const out = []
  if (!fs.existsSync(dir)) return out
  let names = {}
  try { names = JSON.parse(fs.readFileSync(path.join(dir, 'Local State'), 'utf8')).profile.info_cache || {} } catch {}
  const has = (p) => ['Bookmarks', 'History', 'Login Data'].some(f => fs.existsSync(path.join(p, f)))
  if (has(dir)) out.push({ dir, name: 'Основной профиль' })
  for (const n of fs.readdirSync(dir)) {
    if (!/^(Default|Profile \d+)$/.test(n)) continue
    const p = path.join(dir, n)
    if (has(p)) out.push({ dir: p, name: (names[n] && names[n].name) || (n === 'Default' ? 'Основной профиль' : n) })
  }
  return out
}
function firefoxProfiles () {
  const base = path.join(R, 'Mozilla', 'Firefox', 'Profiles')
  if (!fs.existsSync(base)) return []
  return fs.readdirSync(base).map(n => path.join(base, n)).filter(p => fs.existsSync(path.join(p, 'places.sqlite')))
    .map(p => ({ dir: p, name: path.basename(p).replace(/^[^.]+\./, ''), size: fs.statSync(path.join(p, 'places.sqlite')).size }))
    .sort((a, b) => b.size - a.size)
}

function detect () {
  const list = []
  const ddg = ddgDir()
  if (ddg && fs.existsSync(path.join(ddg, 'Default', 'History'))) {
    list.push({ id: 'ddg', name: 'DuckDuckGo', kind: 'chromium', userData: ddg, profiles: [{ dir: path.join(ddg, 'Default'), name: 'Основной профиль' }],
      supports: { bookmarks: false, history: true, passwords: false, cookies: true },
      note: 'Закладки и пароли DuckDuckGo хранит в зашифрованной базе. Экспортируйте их в DuckDuckGo (Настройки → Пароли / Закладки → Экспорт) и загрузите файлы ниже.' })
  }
  for (const b of CHROMIUM) {
    const profiles = chromiumProfiles(b.dir)
    if (!profiles.length) continue
    list.push({ id: b.id, name: b.name, kind: 'chromium', userData: b.dir, profiles,
      supports: { bookmarks: true, history: true, passwords: b.id !== 'yandex', cookies: true },
      note: b.id === 'yandex' ? 'Пароли Яндекс Браузера защищены дополнительным ключом — их можно перенести через экспорт в CSV.' : '' })
  }
  const ff = firefoxProfiles()
  if (ff.length) list.push({ id: 'firefox', name: 'Mozilla Firefox', kind: 'firefox', profiles: ff, supports: { bookmarks: true, history: true, passwords: false, cookies: true }, note: 'Пароли Firefox зашифрованы NSS — экспортируйте их в CSV (about:logins → ⋯ → Экспорт) и загрузите файл ниже.' })
  return list
}

// ---------- расшифровка Chromium ----------
function dpapi (b64list) {
  return new Promise((resolve) => {
    const ps = 'Add-Type -AssemblyName System.Security; $o=@(); foreach($l in [Console]::In.ReadToEnd().Split("`n")){ $l=$l.Trim(); if(!$l){continue}; try{ $o+=[Convert]::ToBase64String([Security.Cryptography.ProtectedData]::Unprotect([Convert]::FromBase64String($l),$null,"CurrentUser")) }catch{ $o+="" } }; $o -join "`n"'
    const child = execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { windowsHide: true, maxBuffer: 64 * 1024 * 1024 }, (err, stdout) => {
      if (err) return resolve(b64list.map(() => null))
      const out = String(stdout).split(/\r?\n/).map(s => s.trim())
      resolve(b64list.map((_, i) => out[i] ? Buffer.from(out[i], 'base64') : null))
    })
    child.stdin.end(b64list.join('\n'))
  })
}
async function masterKey (userData) {
  try {
    const ls = JSON.parse(fs.readFileSync(path.join(userData, 'Local State'), 'utf8'))
    const k = Buffer.from(ls.os_crypt.encrypted_key, 'base64')
    if (k.slice(0, 5).toString() !== 'DPAPI') return null
    const [key] = await dpapi([k.slice(5).toString('base64')])
    return key
  } catch { return null }
}
function aesgcm (key, blob) {
  const iv = blob.slice(3, 15); const tag = blob.slice(blob.length - 16); const data = blob.slice(15, blob.length - 16)
  const d = crypto.createDecipheriv('aes-256-gcm', key, iv); d.setAuthTag(tag)
  return Buffer.concat([d.update(data), d.final()])
}
// Возвращает Buffer или null; kind: 'ok' | 'appbound' | 'fail'
async function decryptMany (key, blobs) {
  const res = new Array(blobs.length).fill(null); const kinds = new Array(blobs.length).fill('fail')
  const legacy = []
  blobs.forEach((b, i) => {
    if (!b || !b.length) { kinds[i] = 'empty'; return }
    const p = b.slice(0, 3).toString()
    if (p === 'v20') { kinds[i] = 'appbound'; return }
    if ((p === 'v10' || p === 'v11') && key) { try { res[i] = aesgcm(key, b); kinds[i] = 'ok' } catch {} return }
    if (p !== 'v10' && p !== 'v11') legacy.push(i)
  })
  if (legacy.length) {
    const out = await dpapi(legacy.map(i => blobs[i].toString('base64')))
    legacy.forEach((i, j) => { if (out[j]) { res[i] = out[j]; kinds[i] = 'ok' } })
  }
  return { res, kinds }
}

// ---------- импорт ----------
const webkitToMs = (t) => t ? Math.round(Number(t) / 1000 - 11644473600000) : Date.now()

function flattenChromiumBookmarks (node, out, folder) {
  if (!node) return
  if (node.type === 'url' && /^https?:|^ftp:/.test(node.url)) out.push({ url: node.url, title: node.name || node.url, folder })
  for (const c of node.children || []) flattenChromiumBookmarks(c, out, node.type === 'folder' ? node.name : folder)
}
function parseBookmarksHtml (html) {
  const out = []
  const re = /<A\s[^>]*HREF="([^"]+)"[^>]*>([\s\S]*?)<\/A>/gi
  let m
  const unesc = (s) => s.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").trim()
  while ((m = re.exec(html))) { if (/^https?:/i.test(m[1])) out.push({ url: unesc(m[1]), title: unesc(m[2]) || m[1] }) }
  return out
}
function parseCsv (text) {
  const rowsOut = []; let row = []; let cur = ''; let q = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++ } else q = false } else cur += c }
    else if (c === '"') q = true
    else if (c === ',') { row.push(cur); cur = '' }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cur); rowsOut.push(row); row = []; cur = '' }
    else cur += c
  }
  if (cur || row.length) { row.push(cur); rowsOut.push(row) }
  if (!rowsOut.length) return []
  const head = rowsOut[0].map(h => h.trim().toLowerCase().replace(/^\ufeff/, ''))
  const col = (...names) => head.findIndex(h => names.includes(h))
  const iu = col('url', 'origin', 'login_uri', 'website', 'site'); const iun = col('username', 'login', 'login_username', 'user', 'email'); const ip = col('password', 'login_password')
  if (iu < 0 || ip < 0) return []
  return rowsOut.slice(1).filter(r => r.length > ip && r[ip]).map(r => ({ origin: r[iu], username: iun >= 0 ? r[iun] : '', password: r[ip] }))
}

async function importChromium (b, profileDir, items, ctx, report) {
  if (items.bookmarks && b.supports.bookmarks) {
    try {
      const j = JSON.parse(fs.readFileSync(path.join(profileDir, 'Bookmarks'), 'utf8'))
      const out = []
      for (const r of Object.values(j.roots || {})) if (r && typeof r === 'object') flattenChromiumBookmarks(r, out, null)
      report.bookmarks = ctx.addBookmarks(out)
    } catch (e) { report.errors.push('Закладки: ' + (e.code === 'ENOENT' ? 'не найдены' : e.message)) }
  }
  if (items.history) {
    try {
      const db = await openDb(path.join(profileDir, 'History'))
      const r = rows(db, "SELECT url, title, last_visit_time FROM urls WHERE url LIKE 'http%' AND hidden = 0 ORDER BY last_visit_time DESC LIMIT 8000")
      db.close()
      report.history = ctx.addHistory(r.map(x => ({ url: x.url, title: x.title || x.url, time: webkitToMs(x.last_visit_time) })))
    } catch (e) { report.errors.push('История: ' + (isBusy(e) ? `закройте ${b.name} и повторите` : e.message)) }
  }
  let key = null
  if ((items.passwords && b.supports.passwords) || items.cookies) key = await masterKey(b.userData)
  if (items.passwords && b.supports.passwords) {
    try {
      const out = []; let appbound = 0; let failed = 0
      for (const f of ['Login Data', 'Login Data For Account']) {
        const p = path.join(profileDir, f); if (!fs.existsSync(p)) continue
        const db = await openDb(p)
        const r = rows(db, 'SELECT origin_url, username_value, password_value FROM logins WHERE blacklisted_by_user = 0')
        db.close()
        const { res, kinds } = await decryptMany(key, r.map(x => x.password_value ? Buffer.from(x.password_value) : null))
        r.forEach((x, i) => {
          if (kinds[i] === 'ok' && res[i] && res[i].length) out.push({ origin: x.origin_url, username: x.username_value, password: res[i].toString('utf8'), source: b.id })
          else if (kinds[i] === 'appbound') appbound++
          else if (kinds[i] !== 'empty') failed++
        })
      }
      const n = out.length ? await ctx.addPasswords(out) : 0
      report.passwords = { imported: n, found: out.length, appbound, failed }
      if (out.length && n === null) report.errors.push('Пароли: менеджер паролей не разблокирован — импорт паролей отменён')
    } catch (e) { report.errors.push('Пароли: ' + (isBusy(e) ? `закройте ${b.name} и повторите` : e.message)) }
  }
  if (items.cookies) {
    try {
      let p = path.join(profileDir, 'Network', 'Cookies'); if (!fs.existsSync(p)) p = path.join(profileDir, 'Cookies')
      const db = await openDb(p)
      let ver = 0
      try { ver = Number(rows(db, "SELECT value FROM meta WHERE key='version'")[0].value) } catch {}
      const r = rows(db, 'SELECT host_key, name, encrypted_value, value, path, expires_utc, is_secure, is_httponly, samesite, has_expires FROM cookies')
      db.close()
      const nowS = Date.now() / 1000
      const { res, kinds } = await decryptMany(key, r.map(x => x.encrypted_value && x.encrypted_value.length ? Buffer.from(x.encrypted_value) : null))
      const cookies = []; let appbound = 0; let failed = 0
      r.forEach((x, i) => {
        let val
        if (x.value) val = x.value
        else if (kinds[i] === 'ok' && res[i]) { let buf = res[i]; if (ver >= 24 && buf.length >= 32) buf = buf.slice(32); val = buf.toString('utf8') }
        else if (kinds[i] === 'appbound') { appbound++; return } else if (kinds[i] === 'empty') val = ''
        else { failed++; return }
        const exp = x.has_expires && x.expires_utc ? Number(x.expires_utc) / 1e6 - 11644473600 : null
        if (exp && exp < nowS) return
        cookies.push({ host: x.host_key, name: x.name, value: val, path: x.path || '/', secure: !!x.is_secure, httpOnly: !!x.is_httponly, sameSite: ({ 0: 'no_restriction', 1: 'lax', 2: 'strict' })[x.samesite] || 'unspecified', expirationDate: exp || undefined })
      })
      const n = await ctx.addCookies(cookies)
      report.cookies = { imported: n, appbound, failed }
    } catch (e) { report.errors.push('Cookies: ' + (isBusy(e) ? `закройте ${b.name} и повторите (база cookies занята, пока браузер открыт)` : e.message)) }
  }
}

async function importFirefox (profileDir, items, ctx, report) {
  if (items.bookmarks || items.history) {
    try {
      const db = await openDb(path.join(profileDir, 'places.sqlite'))
      if (items.bookmarks) {
        const r = rows(db, "SELECT b.title AS title, p.url AS url FROM moz_bookmarks b JOIN moz_places p ON b.fk = p.id WHERE b.type = 1 AND p.url LIKE 'http%'")
        report.bookmarks = ctx.addBookmarks(r.map(x => ({ url: x.url, title: x.title || x.url })))
      }
      if (items.history) {
        const r = rows(db, "SELECT url, title, last_visit_date FROM moz_places WHERE last_visit_date IS NOT NULL AND url LIKE 'http%' AND hidden = 0 ORDER BY last_visit_date DESC LIMIT 8000")
        report.history = ctx.addHistory(r.map(x => ({ url: x.url, title: x.title || x.url, time: Math.round(Number(x.last_visit_date) / 1000) })))
      }
      db.close()
    } catch (e) { report.errors.push('Закладки/история: ' + (isBusy(e) ? 'закройте Firefox и повторите' : e.message)) }
  }
  if (items.cookies) {
    try {
      const db = await openDb(path.join(profileDir, 'cookies.sqlite'))
      const r = rows(db, 'SELECT host, name, value, path, expiry, isSecure, isHttpOnly, sameSite FROM moz_cookies')
      db.close()
      const nowS = Date.now() / 1000
      let exp = (x) => { const e = Number(x.expiry); return e > 1e11 ? e / 1000 : e }
      const cookies = r.filter(x => exp(x) > nowS).map(x => ({ host: x.host, name: x.name, value: x.value, path: x.path || '/', secure: !!x.isSecure, httpOnly: !!x.isHttpOnly, sameSite: ({ 0: 'no_restriction', 1: 'lax', 2: 'strict' })[x.sameSite] || 'unspecified', expirationDate: exp(x) }))
      report.cookies = { imported: await ctx.addCookies(cookies), appbound: 0, failed: 0 }
    } catch (e) { report.errors.push('Cookies: ' + (isBusy(e) ? 'закройте Firefox и повторите' : e.message)) }
  }
}

async function run ({ browserId, profileDir, items }, ctx) {
  const b = detect().find(x => x.id === browserId)
  if (!b) throw new Error('Браузер не найден')
  const prof = b.profiles.find(p => p.dir === profileDir) || b.profiles[0]
  const report = { browser: b.name, bookmarks: null, history: null, passwords: null, cookies: null, errors: [], notes: b.note ? [b.note] : [] }
  if (b.kind === 'firefox') await importFirefox(prof.dir, items, ctx, report)
  else await importChromium(b, prof.dir, items, ctx, report)
  if (items.passwords && !b.supports.passwords) report.passwords = { unsupported: true }
  return report
}

module.exports = { detect, run, parseCsv, parseBookmarksHtml }
