'use strict'
// Менеджер паролей: локальное хранилище, зашифрованное мастер-паролем (scrypt + AES-256-GCM)
const fs = require('fs')
const crypto = require('crypto')

let file = null
let key = null
let entries = null
let meta = null

const SCRYPT = { N: 1 << 15, r: 8, p: 1, maxmem: 128 * 1024 * 1024 }
function enc (k, obj) {
  const iv = crypto.randomBytes(12)
  const c = crypto.createCipheriv('aes-256-gcm', k, iv)
  const data = Buffer.concat([c.update(Buffer.from(JSON.stringify(obj), 'utf8')), c.final()])
  return { iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), data: data.toString('base64') }
}
function dec (k, box) {
  const d = crypto.createDecipheriv('aes-256-gcm', k, Buffer.from(box.iv, 'base64'))
  d.setAuthTag(Buffer.from(box.tag, 'base64'))
  return JSON.parse(Buffer.concat([d.update(Buffer.from(box.data, 'base64')), d.final()]).toString('utf8'))
}
const normOrigin = (o) => { try { return new URL(o).origin } catch { return String(o || '') } }
const hostKey = (o) => { try { return new URL(o).hostname.replace(/^www\./, '') } catch { return String(o || '') } }
function idx (host) { return crypto.createHash('sha256').update(meta.salt + '|' + host).digest('base64').slice(0, 22) }

function load () {
  if (meta) return meta
  try { meta = JSON.parse(fs.readFileSync(file, 'utf8')) } catch { meta = null }
  return meta
}
function persist () {
  meta.vault = enc(key, entries)
  meta.index = [...new Set(entries.map(e => idx(hostKey(e.origin))))]
  const tmp = file + '.tmp'
  fs.writeFileSync(tmp, JSON.stringify(meta))
  fs.renameSync(tmp, file)
}

module.exports = {
  init (f) { file = f; load() },
  exists () { return !!load() },
  isUnlocked () { return !!key },
  create (master) {
    const salt = crypto.randomBytes(16).toString('base64')
    meta = { v: 1, salt, index: [] }
    key = crypto.scryptSync(master, salt, 32, SCRYPT)
    meta.check = enc(key, 'ethic-ok')
    entries = []
    persist()
  },
  unlock (master) {
    if (!load()) return false
    try {
      const k = crypto.scryptSync(master, meta.salt, 32, SCRYPT)
      if (dec(k, meta.check) !== 'ethic-ok') return false
      key = k; entries = meta.vault ? dec(k, meta.vault) : []
      return true
    } catch { return false }
  },
  lock () { key = null; entries = null },
  hasFor (origin) { return !!load() && (meta.index || []).includes(idx(hostKey(origin))) },
  list () { return key ? entries.map(e => ({ ...e })) : null },
  forOrigin (origin) {
    if (!key) return null
    const h = hostKey(origin)
    return entries.filter(e => hostKey(e.origin) === h)
  },
  get (id) { return key ? entries.find(e => e.id === id) : null },
  add ({ origin, username, password, source }) {
    if (!key) throw new Error('locked')
    origin = normOrigin(origin)
    const ex = entries.find(e => hostKey(e.origin) === hostKey(origin) && e.username === username)
    if (ex) { if (ex.password === password) return 'same'; ex.password = password; ex.updated = Date.now(); persist(); return 'updated' }
    entries.push({ id: crypto.randomBytes(8).toString('hex'), origin, username: username || '', password, source: source || 'manual', created: Date.now(), updated: Date.now() })
    persist()
    return 'added'
  },
  addMany (list) {
    if (!key) throw new Error('locked')
    let n = 0
    for (const x of list) {
      if (!x.password || !x.origin) continue
      const origin = normOrigin(x.origin)
      const ex = entries.find(e => hostKey(e.origin) === hostKey(origin) && e.username === (x.username || ''))
      if (ex) { if (ex.password !== x.password) { ex.password = x.password; ex.updated = Date.now(); n++ } continue }
      entries.push({ id: crypto.randomBytes(8).toString('hex'), origin, username: x.username || '', password: x.password, source: x.source || 'import', created: Date.now(), updated: Date.now() })
      n++
    }
    persist()
    return n
  },
  remove (id) { if (!key) return; entries = entries.filter(e => e.id !== id); persist() },
  update (id, patch) { if (!key) return; const e = entries.find(x => x.id === id); if (!e) return; Object.assign(e, patch, { updated: Date.now() }); persist() },
  changeMaster (master) {
    if (!key) throw new Error('locked')
    meta.salt = crypto.randomBytes(16).toString('base64')
    key = crypto.scryptSync(master, meta.salt, 32, SCRYPT)
    meta.check = enc(key, 'ethic-ok')
    persist()
  }
}
