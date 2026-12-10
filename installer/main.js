'use strict'
// Установщик Ethic Browser: своё окно в стиле Ethic, распаковка браузера в %LOCALAPPDATA%\Programs\Ethic Browser,
// ярлыки, запись в «Приложения и возможности». Тихий режим /S (+ --force-run) — для автообновления из браузера.
const { app, BrowserWindow, ipcMain, shell } = require('electron')
const path = require('path')
const fs = require('fs')
const os = require('os')
const { spawn, execFileSync } = require('child_process')

const APP_NAME = 'Ethic Browser'
const EXE = 'Ethic Browser.exe'
const AUMID = 'com.teamethic.browser'
const UNINSTALL_KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\EthicBrowser'
const argv = process.argv.slice(1).map(a => a.toLowerCase())
const SILENT = argv.includes('/s') || argv.includes('--silent')
const FORCE_RUN = argv.includes('--force-run')
const HIDDEN = process.env.ETHIC_HIDDEN === '1'
const INSTALL_DIR = process.env.ETHIC_INSTALL_DIR || path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'Programs', APP_NAME)
const NO_SYSTEM = process.env.ETHIC_INSTALL_TEST === '1' // тест: без ярлыков и реестра
const PAYLOAD = app.isPackaged ? path.join(process.resourcesPath, 'payload.zip') : path.join(__dirname, 'payload', 'payload.zip')
const META = (() => { try { return JSON.parse(fs.readFileSync(PAYLOAD.replace(/\.zip$/, '.json'), 'utf8')) } catch { return { version: '1.0.0', entries: 0, size: 0 } } })()
const TAR = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe')

app.setAppUserModelId('com.teamethic.browser.setup')
if (HIDDEN) { app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion'); app.commandLine.appendSwitch('disable-renderer-backgrounding') }

function sleep (ms) { return new Promise(r => setTimeout(r, ms)) }
function running () {
  try {
    const out = execFileSync('powershell.exe', ['-NoProfile', '-Command', `Get-Process | ? { $_.Path -like '${INSTALL_DIR.replace(/'/g, "''")}\\*' } | % Id`], { encoding: 'utf8', windowsHide: true })
    return out.split(/\s+/).filter(Boolean).map(Number)
  } catch { return [] }
}
async function closeRunning () {
  for (let i = 0; i < 20; i++) { if (!running().length) return; await sleep(500) } // обновление: браузер закрывается сам
  for (const id of running()) { try { process.kill(id) } catch {} }
  await sleep(800)
}
function extract (onProgress) {
  return new Promise((resolve, reject) => {
    fs.mkdirSync(INSTALL_DIR, { recursive: true })
    const p = spawn(TAR, ['-xvf', PAYLOAD, '-C', INSTALL_DIR], { windowsHide: true })
    // прогресс — по объёму уже распакованных файлов
    const du = (d) => { let t = 0; try { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const f = path.join(d, e.name); t += e.isDirectory() ? du(f) : (fs.statSync(f).size || 0) } } catch {} return t }
    const iv = setInterval(() => { if (META.size) onProgress(Math.max(0.02, Math.min(0.97, du(INSTALL_DIR) / META.size))) }, 300)
    p.stdout.on('data', () => {}); p.stderr.on('data', () => {})
    p.on('error', (e) => { clearInterval(iv); reject(e) })
    p.on('close', (code) => { clearInterval(iv); code === 0 ? resolve() : reject(new Error('tar exit ' + code)) })
  })
}
function reg (args) { try { execFileSync('reg.exe', args, { windowsHide: true }) } catch (e) { console.error('reg', e.message) } }
function writeSystem () {
  if (NO_SYSTEM) return
  const exe = path.join(INSTALL_DIR, EXE)
  const opts = { target: exe, cwd: INSTALL_DIR, icon: exe, iconIndex: 0, appUserModelId: AUMID, description: 'Ethic Browser — быстрый и удобный' }
  const startDir = path.join(process.env.APPDATA, 'Microsoft', 'Windows', 'Start Menu', 'Programs')
  try { shell.writeShortcutLink(path.join(startDir, APP_NAME + '.lnk'), opts) } catch {}
  try { shell.writeShortcutLink(path.join(app.getPath('desktop'), APP_NAME + '.lnk'), opts) } catch {}
  // деинсталлятор: маленький скрипт PowerShell
  const un = path.join(INSTALL_DIR, 'uninstall.ps1')
  fs.writeFileSync(un, [
    '$ErrorActionPreference = "SilentlyContinue"',
    `$dir = '${INSTALL_DIR.replace(/'/g, "''")}'`,
    'Add-Type -AssemblyName PresentationFramework',
    "if ([System.Windows.MessageBox]::Show('Удалить Ethic Browser? Ваши закладки и данные профиля останутся.', 'Ethic Browser', 'YesNo', 'Question') -ne 'Yes') { exit }",
    'Get-Process | ? { $_.Path -like "$dir\\*" } | Stop-Process -Force',
    'Start-Sleep 1',
    `Remove-Item "$env:APPDATA\\Microsoft\\Windows\\Start Menu\\Programs\\${APP_NAME}.lnk" -Force`,
    `Remove-Item ([Environment]::GetFolderPath('Desktop') + '\\${APP_NAME}.lnk') -Force`,
    `Remove-Item 'Registry::${UNINSTALL_KEY.replace('HKCU', 'HKEY_CURRENT_USER')}' -Recurse -Force`,
    'Start-Process cmd.exe -ArgumentList "/c timeout /t 2 /nobreak >nul & rmdir /s /q `"$dir`"" -WindowStyle Hidden',
    "[System.Windows.MessageBox]::Show('Ethic Browser удалён.', 'Ethic Browser') | Out-Null"
  ].join('\r\n'), { encoding: 'utf8' })
  // BOM, чтобы PowerShell 5 корректно прочитал кириллицу
  fs.writeFileSync(un, '\ufeff' + fs.readFileSync(un, 'utf8'), 'utf8')
  const K = UNINSTALL_KEY
  reg(['add', K, '/v', 'DisplayName', '/d', APP_NAME, '/f'])
  reg(['add', K, '/v', 'DisplayVersion', '/d', META.version, '/f'])
  reg(['add', K, '/v', 'Publisher', '/d', 'Team Ethic', '/f'])
  reg(['add', K, '/v', 'DisplayIcon', '/d', exe, '/f'])
  reg(['add', K, '/v', 'InstallLocation', '/d', INSTALL_DIR, '/f'])
  reg(['add', K, '/v', 'UninstallString', '/d', `powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "${un}"`, '/f'])
  reg(['add', K, '/v', 'URLInfoAbout', '/d', 'https://github.com/TeamEthic/ethic-browser', '/f'])
  reg(['add', K, '/v', 'NoModify', '/t', 'REG_DWORD', '/d', '1', '/f'])
  reg(['add', K, '/v', 'NoRepair', '/t', 'REG_DWORD', '/d', '1', '/f'])
  reg(['add', K, '/v', 'EstimatedSize', '/t', 'REG_DWORD', '/d', String(Math.round((META.size || 0) / 1024)), '/f'])
}
async function install (onProgress) {
  onProgress(0.01)
  await closeRunning()
  // старые файлы убираем, чтобы не оставалось лишнего от прошлой версии (профиль хранится отдельно, в %APPDATA%)
  try { for (const f of fs.readdirSync(INSTALL_DIR)) fs.rmSync(path.join(INSTALL_DIR, f), { recursive: true, force: true }) } catch {}
  await extract(onProgress)
  writeSystem()
  onProgress(1)
}
function launch () {
  if (process.env.ETHIC_INSTALL_TEST === '1') return
  spawn(path.join(INSTALL_DIR, EXE), [], { detached: true, stdio: 'ignore', cwd: INSTALL_DIR }).unref()
}

if (!app.requestSingleInstanceLock()) app.quit()

app.whenReady().then(async () => {
  if (SILENT) {
    try { await install(() => {}); if (FORCE_RUN) launch() } catch (e) { console.error(e) }
    return app.quit()
  }
  const win = new BrowserWindow({
    width: 780, height: 520, resizable: false, maximizable: false, fullscreenable: false, frame: false,
    backgroundColor: '#000000', title: 'Установка Ethic Browser', icon: path.join(__dirname, 'ui', 'icon.ico'), show: false,
    ...(HIDDEN ? { x: -10000, y: -10000, skipTaskbar: true, focusable: false } : { center: true }),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true }
  })
  win.removeMenu()
  win.once('ready-to-show', () => HIDDEN ? win.showInactive() : win.show())
  win.loadFile(path.join(__dirname, 'ui', 'index.html'))
  ipcMain.handle('info', () => ({ dir: INSTALL_DIR, version: META.version, size: META.size, update: fs.existsSync(path.join(INSTALL_DIR, EXE)) }))
  ipcMain.handle('install', async () => {
    try { await install((p) => { if (!win.isDestroyed()) win.webContents.send('progress', p) }); return { ok: true } } catch (e) { return { ok: false, error: e.message } }
  })
  ipcMain.handle('launch', () => { launch(); setTimeout(() => app.quit(), 300) })
  ipcMain.handle('close', () => app.quit())
  ipcMain.handle('minimize', () => win.minimize())
})
app.on('window-all-closed', () => app.quit())
