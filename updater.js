'use strict'
// Обновления через GitHub Releases — как в Ethic Messenger для Windows:
// при запуске окно-заставка проверяет релиз и ставит обновление само, а пока браузер открыт — раз в 6 часов предлагает «Обновить».
const fs = require('fs')
const os = require('os')
const path = require('path')
const { spawn } = require('child_process')
const { app, net } = require('electron')

const REPO = 'TeamEthic/ethic-browser'
const LATEST = `https://api.github.com/repos/${REPO}/releases/latest`

const newer = (a, b) => {
  const x = String(a).replace(/^v/, '').split('.').map(Number); const y = String(b).split('.').map(Number)
  for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d > 0 }
  return false
}
async function latest (timeout = 8000) {
  const r = await (await net.fetch(LATEST, { headers: { Accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(timeout) })).json()
  const exe = (r.assets || []).find((a) => /setup.*\.exe$/i.test(a.name)) || (r.assets || []).find((a) => a.name.endsWith('.exe'))
  if (!exe || !r.tag_name || !newer(r.tag_name, app.getVersion())) return null
  return { version: r.tag_name.replace(/^v/, ''), url: exe.browser_download_url, size: exe.size, notes: r.body || '' }
}
async function download (u, onProgress) {
  const res = await net.fetch(u.url)
  if (!res.ok) throw new Error('HTTP ' + res.status)
  const total = Number(res.headers.get('content-length')) || u.size || 0
  const chunks = []; let got = 0
  const reader = res.body.getReader()
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    chunks.push(Buffer.from(value)); got += value.length
    if (total && onProgress) onProgress(got, total)
  }
  const file = path.join(os.tmpdir(), 'Ethic-Browser-Setup.exe')
  fs.writeFileSync(file, Buffer.concat(chunks))
  return file
}
function runInstaller (file) {
  // Тихая установка поверх; --force-run запускает новую версию после установки.
  spawn(file, ['/S', '--force-run'], { detached: true, stdio: 'ignore' }).unref()
}

// Возвращает true, если обновление устанавливается (браузер закроется сам).
async function updateOnStart (status) {
  if (!app.isPackaged || process.env.ETHIC_NO_UPDATE) return false
  try {
    status('Проверка обновлений…')
    const u = await latest(6000)
    if (!u) return false
    status('Скачивание обновления…', `Версия ${u.version}`, 0)
    const file = await download(u, (got, total) => status('Скачивание обновления…', `${Math.round(got / 1048576)} из ${Math.round(total / 1048576)} МБ`, got / total))
    status('Установка обновления…', `Версия ${u.version}`)
    runInstaller(file)
    setTimeout(() => app.exit(0), 800)
    return true
  } catch (e) { console.warn('startup update failed', e.message); return false }
}

let offered = null
function watch (onAvailable) {
  if (!app.isPackaged || process.env.ETHIC_NO_UPDATE) return
  const check = async () => {
    try { const u = await latest(); if (u && offered !== u.version) { offered = u.version; onAvailable(u) } } catch (e) { console.warn('update check failed', e.message) }
  }
  setTimeout(check, 30 * 60_000)
  setInterval(check, 6 * 3600_000)
}
async function installNow (u, onProgress) {
  const file = await download(u, onProgress)
  runInstaller(file)
  setTimeout(() => app.exit(0), 500)
}
module.exports = { updateOnStart, watch, installNow, latest, REPO }
