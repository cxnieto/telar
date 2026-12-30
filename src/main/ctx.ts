import { app, safeStorage, type BrowserWindow } from 'electron'
import { execFile } from 'node:child_process'
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'

export const isWin = process.platform === 'win32'
export const ctx: { win: BrowserWindow | null; root: string; env: NodeJS.ProcessEnv } = { win: null, root: '', env: { ...process.env } }

export const send = (ch: string, data: unknown) => {
  if (ctx.win && !ctx.win.isDestroyed()) ctx.win.webContents.send('ev', ch, data)
}

export const dataDir = (...p: string[]) => path.join(app.getPath('userData'), ...p)

export async function writeAtomic(file: string, data: string | Buffer) {
  await fsp.mkdir(path.dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`
  await fsp.writeFile(tmp, data)
  await fsp.rename(tmp, file)
}

export const readJson = <T>(file: string, fallback: T): T => {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')) } catch { return fallback }
}

const trustFile = () => dataDir('trusted.json')
export const isTrusted = (dir = ctx.root) => {
  const list = readJson<string[]>(trustFile(), [])
  const norm = (p: string) => (isWin ? path.resolve(p).toLowerCase() : path.resolve(p))
  return !!dir && list.some(t => norm(dir) === norm(t) || norm(dir).startsWith(norm(t) + path.sep))
}
export const trust = async (dir: string) => {
  const list = readJson<string[]>(trustFile(), [])
  if (!list.includes(dir)) await writeAtomic(trustFile(), JSON.stringify([...list, dir]))
}
export const needTrust = () => {
  if (ctx.root && !isTrusted()) throw new Error('UNTRUSTED')
}

const secretFile = () => dataDir('secrets.json')
const memorySecrets: Record<string, string> = {}
export const setSecret = async (name: string, value: string) => {
  if (!safeStorage.isEncryptionAvailable()) { memorySecrets[name] = value; return }
  const all = readJson<Record<string, string>>(secretFile(), {})
  if (value) all[name] = safeStorage.encryptString(value).toString('base64')
  else delete all[name]
  await writeAtomic(secretFile(), JSON.stringify(all))
}
export const getSecret = (name: string) => {
  if (memorySecrets[name]) return memorySecrets[name]
  const v = readJson<Record<string, string>>(secretFile(), {})[name]
  try { return v ? safeStorage.decryptString(Buffer.from(v, 'base64')) : '' } catch { return '' }
}

const run = (cmd: string, args: string[]) =>
  new Promise<string>(res => execFile(cmd, args, { windowsHide: true, timeout: 5000 }, (_e, out) => res(String(out || ''))))

// winget changes PATH in the registry, not in this process: re-reading it avoids asking for a restart after installing a tool.
export async function refreshPath() {
  if (!isWin) return
  const read = async (key: string) => {
    const out = await run(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'reg.exe'), ['query', key, '/v', 'Path'])
    return out.match(/REG_(?:EXPAND_)?SZ\s+(.+)/)?.[1]?.trim() ?? ''
  }
  const raw = [await read('HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment'), await read('HKCU\\Environment')].join(';')
  const fresh = raw.replace(/%([^%]+)%/g, (m, n) => process.env[n] ?? m).split(';')
  const key = Object.keys(ctx.env).find(k => k.toLowerCase() === 'path') ?? 'Path'
  ctx.env[key] = [...new Set([...(process.env[key] ?? '').split(';'), ...fresh].filter(Boolean))].join(';')
}

// Tools are resolved to an absolute path from PATH only: Windows would otherwise look first in the opened folder.
export function which(cmd: string): string | null {
  if (path.isAbsolute(cmd)) return fs.existsSync(cmd) ? cmd : null
  const key = Object.keys(ctx.env).find(k => k.toLowerCase() === 'path') ?? 'PATH'
  const exts = isWin ? (path.extname(cmd) ? [''] : ['.exe', '.cmd', '.bat', '.com']) : ['']
  const dirs = (ctx.env[key] ?? '').split(path.delimiter).filter(d => path.isAbsolute(d))
  if (isWin) dirs.push('C:\\msys64\\ucrt64\\bin', 'C:\\msys64\\mingw64\\bin', 'C:\\Program Files\\Git\\cmd')
  for (const d of dirs) for (const e of exts) {
    const f = path.join(d, cmd + e)
    try {
      if (fs.lstatSync(f).isDirectory()) continue
      if (!isWin) fs.accessSync(f, fs.constants.X_OK)
      return f
    } catch { continue }
  }
  return null
}

const quoteCmd = (a: string) => `"${a.replace(/"/g, '""').replace(/%/g, '"^%"')}"`
export function resolveCommand(cmd: string, args: string[]): { file: string; args: string[]; verbatim: boolean } | null {
  const file = which(cmd)
  if (!file) return null
  if (isWin && /\.(cmd|bat)$/i.test(file)) {
    const shell = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'cmd.exe')
    return { file: shell, args: ['/d', '/s', '/c', `"${[file, ...args].map(quoteCmd).join(' ')}"`], verbatim: true }
  }
  return { file, args, verbatim: false }
}

export const SECRET_FILE = /(^|[\\/])(\.env(\..+)?|\.npmrc|\.netrc|\.pypirc|id_(rsa|ed25519|ecdsa|dsa)|credentials(\.json)?|secrets?\.(json|ya?ml|toml)|.+\.(pem|key|pfx|p12|keystore|jks))$/i
export const isSecretFile = (p: string) => {
  // Windows opens the same file with dots, spaces or a stream name at the end.
  const name = p.replace(/(?:::\$data|[ .]+)+$/i, '')
  return SECRET_FILE.test(name) && !/\.(example|sample|template)$/i.test(name)
}
