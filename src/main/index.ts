import { app, BrowserWindow, ipcMain, Menu, nativeTheme, net, protocol, session, shell } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { aiApi } from './ai'
import { ctx, dataDir, readJson, send, writeAtomic } from './ctx'
import { filesApi } from './files'
import { gitApi } from './git'
import { netApi } from './net'
import { killAll, procApi } from './proc'

if (process.env.TELAR_DATA) app.setPath('userData', process.env.TELAR_DATA)
protocol.registerSchemesAsPrivileged([{ scheme: 'telar', privileges: { standard: true, secure: true, supportFetchAPI: true, codeCache: true } }])

app.commandLine.appendSwitch('disable-component-update')
let closing = false
const target = (argv: string[]) => argv.slice(app.isPackaged ? 1 : 2).find(a => !a.startsWith('-') && path.isAbsolute(a) && fs.existsSync(a)) ?? null

const appApi = {
  boot: () => ({ settings: readJson(dataDir('settings.json'), {}), session: readJson(dataDir('session.json'), null), target: target(process.argv), platform: process.platform, sep: path.sep, version: app.getVersion() }),
  saveSettings: (s: unknown) => writeAtomic(dataDir('settings.json'), JSON.stringify(s, null, 2)),
  saveSession: (s: unknown) => writeAtomic(dataDir('session.json'), JSON.stringify(s)),
  openExternal: (url: string) => { if (/^https?:\/\//i.test(url)) return shell.openExternal(url) },
  titleBar: (color: string, symbol: string, dark: boolean) => {
    nativeTheme.themeSource = dark ? 'dark' : 'light'
    if (process.platform === 'win32') ctx.win?.setTitleBarOverlay({ color, symbolColor: symbol, height: 43 })
    ctx.win?.setBackgroundColor(color)
  },
  zoom: (z: number) => ctx.win?.webContents.setZoomLevel(z),
  fullscreen: () => ctx.win?.setFullScreen(!ctx.win.isFullScreen()),
  windowAction: (a: 'min' | 'max' | 'close') => {
    if (a === 'min') ctx.win?.minimize()
    else if (a === 'close') ctx.win?.close()
    else if (ctx.win?.isMaximized()) ctx.win.unmaximize()
    else ctx.win?.maximize()
  },
  devtools: () => ctx.win?.webContents.toggleDevTools(),
  quitReady: () => { closing = true; ctx.win?.close() }
}

const api: Record<string, (...a: any[]) => unknown> = { ...appApi, ...filesApi, ...gitApi, ...procApi, ...netApi, ...aiApi }

function createWindow() {
  const settings = readJson<{ bounds?: Electron.Rectangle; max?: boolean }>(dataDir('window.json'), {})
  const win = new BrowserWindow({
    width: 1440, height: 900, ...settings.bounds, minWidth: 760, minHeight: 480, show: false, backgroundColor: '#1c2038',
    titleBarStyle: 'hidden', titleBarOverlay: process.platform === 'win32' ? { color: '#1c2038', symbolColor: '#dfe3f5', height: 43 } : false,
    icon: process.platform === 'linux' ? path.join(app.getAppPath(), 'resources', 'icon.png') : undefined,
    webPreferences: { preload: path.join(import.meta.dirname, '../preload/index.cjs'), sandbox: true, contextIsolation: true, spellcheck: false }
  })
  ctx.win = win
  if (settings.max) win.maximize()
  win.once('ready-to-show', () => win.show())
  win.on('close', e => {
    fs.writeFileSync(dataDir('window.json'), JSON.stringify({ bounds: win.getNormalBounds(), max: win.isMaximized() }))
    if (closing || win.webContents.isCrashed()) return
    e.preventDefault()
    send('closing', null)
    setTimeout(() => { closing = true; if (!win.isDestroyed()) win.close() }, 4000)
  })
  win.webContents.setWindowOpenHandler(({ url }) => { void appApi.openExternal(url); return { action: 'deny' } })
  win.webContents.on('will-navigate', (e, url) => { if (url !== win.webContents.getURL()) { e.preventDefault(); void appApi.openExternal(url) } })
  win.webContents.on('render-process-gone', (_e, d) => { if (d.reason !== 'clean-exit') win.reload() })
  void win.loadURL(process.env.ELECTRON_RENDERER_URL ?? 'telar://app/index.html')
}

if (!process.env.TELAR_DATA && !app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', (_e, argv) => {
    ctx.win?.show()
    ctx.win?.focus()
    const t = target(argv)
    if (t) send('open', t)
  })
  ipcMain.handle('call', async (e, name: string, args: unknown[]) => {
    if (e.senderFrame !== ctx.win?.webContents.mainFrame || !Object.hasOwn(api, name)) return ['Not allowed']
    try { return [null, await api[name](...args)] } catch (err) { return [err instanceof Error ? err.message : String(err)] }
  })
  void app.whenReady().then(() => {
    session.defaultSession.setSpellCheckerLanguages([])
    session.defaultSession.setSpellCheckerEnabled(false)
    const dir = path.join(import.meta.dirname, '../renderer')
    protocol.handle('telar', req => {
      const file = path.normalize(path.join(dir, decodeURIComponent(new URL(req.url).pathname)))
      return file.startsWith(dir + path.sep) ? net.fetch(pathToFileURL(file).href) : new Response('', { status: 404 })
    })
    Menu.setApplicationMenu(null)
    session.defaultSession.setPermissionRequestHandler((w, p, done) => done(w === ctx.win?.webContents && ['clipboard-read', 'clipboard-sanitized-write', 'fullscreen'].includes(p)))
    createWindow()
  })
  app.on('window-all-closed', () => app.quit())
  app.on('will-quit', killAll)
}
