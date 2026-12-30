import { dialog, shell } from 'electron'
import { spawn } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import { rgPath } from '@vscode/ripgrep'
import { ctx, dataDir, isSecretFile, isTrusted, isWin, needTrust, readJson, send, trust, which, writeAtomic } from './ctx'
import type { FileData, HistoryItem, SearchOptions, SearchResult } from '../shared/types'

const rg = () => rgPath.replace('app.asar' + path.sep, 'app.asar.unpacked' + path.sep)
const isUnity = () => fs.existsSync(path.join(ctx.root, 'ProjectSettings', 'ProjectVersion.txt'))
const ignore = () => ['!.git', '!node_modules', '!__pycache__', '!.venv', ...(isUnity() ? ['!/Library', '!/Temp', '!*.meta'] : [])].flatMap(g => ['-g', g])
const MAX_TEXT = 25 * 1024 * 1024

let watcher: fs.FSWatcher | null = null
let pending = new Set<string>()
let timer: NodeJS.Timeout | null = null
const watch = (root: string) => {
  watcher?.close()
  watcher = null
  try {
    watcher = fs.watch(root, { recursive: true }, (_e, name) => {
      if (!name || /(^|[\\/])(node_modules|Library|Temp|__pycache__|\.venv)([\\/]|$)/.test(name)) return
      if (/^\.git[\\/]/.test(name) && !/^\.git[\\/](HEAD|index|refs)/.test(name)) return
      pending.add(path.join(root, name))
      timer ??= setTimeout(() => { send('fs', [...pending]); pending = new Set(); timer = null }, 250)
    })
    watcher.on('error', () => { watcher?.close(); watcher = null })
  } catch { watcher = null }
}

const cp1252 = new TextDecoder('windows-1252')
const cp1252Map = new Map(Array.from({ length: 256 }, (_, i) => [cp1252.decode(new Uint8Array([i])), i]))

export function decode(buf: Buffer): { text: string; encoding: string } | null {
  if (buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) return { text: buf.subarray(3).toString('utf8'), encoding: 'utf8bom' }
  if (buf[0] === 0xff && buf[1] === 0xfe) return { text: buf.subarray(2).toString('utf16le'), encoding: 'utf16le' }
  if (buf.subarray(0, 8000).includes(0)) return null
  try { return { text: new TextDecoder('utf-8', { fatal: true }).decode(buf), encoding: 'utf8' } } catch { return { text: cp1252.decode(buf), encoding: 'windows1252' } }
}
export function encode(text: string, encoding = 'utf8'): Buffer {
  if (encoding === 'utf8bom') return Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(text)])
  if (encoding === 'utf16le') return Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text, 'utf16le')])
  if (encoding === 'windows1252') {
    const out = [...text].map(c => cp1252Map.get(c))
    if (out.includes(undefined)) throw new Error('ENCODING')
    return Buffer.from(out as number[])
  }
  return Buffer.from(text)
}

const histDir = (file: string) => dataDir('history', crypto.createHash('sha1').update(isWin ? file.toLowerCase() : file).digest('hex'))
export async function record(file: string, text: string, kind: HistoryItem['kind'], note = '') {
  if (isSecretFile(file) || text.length > 1_000_000) return
  const dir = histDir(file)
  const index = readJson<HistoryItem[]>(path.join(dir, 'index.json'), [])
  const hash = crypto.createHash('sha1').update(text).digest('hex')
  const last = index.at(-1)
  if (last?.hash === hash && kind === 'save') return
  const item: HistoryItem = { id: `${Date.now()}`, time: Date.now(), kind, note, hash, size: text.length }
  await writeAtomic(path.join(dir, hash), text)
  const next = [...index, item].slice(-80)
  await writeAtomic(path.join(dir, 'index.json'), JSON.stringify(next))
  const keep = new Set(next.map(i => i.hash))
  for (const old of index) if (!keep.has(old.hash)) await fsp.rm(path.join(dir, old.hash), { force: true })
}

const inside = (root: string, p: string) => {
  const r = path.relative(root, p)
  return r === '' || (!r.startsWith('..') && !path.isAbsolute(r))
}
export async function guard(rel: string): Promise<string> {
  if (!ctx.root) throw new Error('No folder is open')
  needTrust()
  const full = path.resolve(ctx.root, rel)
  if (!inside(ctx.root, full)) throw new Error('Path is outside the open folder')
  let probe = full
  while (!fs.existsSync(probe) && probe !== path.dirname(probe)) probe = path.dirname(probe)
  const real = await fsp.realpath(probe)
  if (!inside(await fsp.realpath(ctx.root), real)) throw new Error('Path is outside the open folder')
  if (isSecretFile(full) || isSecretFile(real)) throw new Error('This file may contain secrets, so it is not available to the AI')
  return full
}

const rgLines = (args: string[], cwd: string, onLine: (l: string) => boolean | void) =>
  new Promise<void>((res, rej) => {
    const p = spawn(rg(), args, { cwd, windowsHide: true })
    let buf = ''
    p.stdout.setEncoding('utf8').on('data', d => {
      buf += d
      const lines = buf.split('\n')
      buf = lines.pop()!
      for (const l of lines) if (onLine(l) === false) { p.kill(); return }
    })
    let err = ''
    p.stderr.on('data', d => { err += d })
    p.on('error', rej)
    p.on('close', c => (c === 2 && err ? rej(new Error(err.split('\n')[0])) : res()))
  })

export async function listFiles(limit = 60000): Promise<string[]> {
  const out: string[] = []
  if (!ctx.root) return out
  await rgLines(['--files', '--hidden', ...ignore()], ctx.root, l => { out.push(l.trimEnd()); return out.length < limit })
  return out.map(f => f.replaceAll('\\', '/'))
}

export async function search(o: SearchOptions): Promise<SearchResult[]> {
  if (!ctx.root || !o.query) return []
  const args = ['--json', '--hidden', '--max-columns', '400', ...ignore()]
  if (!o.caseSensitive) args.push('-i')
  if (o.word) args.push('-w')
  if (!o.regex) args.push('-F')
  for (const g of (o.include ?? '').split(',').map(s => s.trim()).filter(Boolean)) args.push('-g', g)
  for (const g of (o.exclude ?? '').split(',').map(s => s.trim()).filter(Boolean)) args.push('-g', '!' + g)
  args.push('--', o.query, '.')
  const map = new Map<string, SearchResult>()
  let n = 0
  await rgLines(args, ctx.root, l => {
    const m = JSON.parse(l)
    if (m.type !== 'match' || !m.data.path.text) return
    const file = m.data.path.text.replace(/^\.[\\/]/, '').replaceAll('\\', '/')
    const text: string = (m.data.lines.text ?? '').trimEnd()
    const bytes = Buffer.from(text)
    const r: SearchResult = map.get(file) ?? { file, matches: [] }
    map.set(file, r)
    for (const s of m.data.submatches) {
      const start = bytes.subarray(0, s.start).toString().length
      r.matches.push({ line: m.data.line_number, col: start + 1, end: start + 1 + bytes.subarray(s.start, s.end).toString().length, text: text.slice(0, 400) })
      n++
    }
    return n < 5000
  })
  return [...map.values()].sort((a, b) => a.file.localeCompare(b.file))
}

export function toRegExp(o: SearchOptions) {
  const src = o.regex ? o.query : o.query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(o.word ? `\\b(?:${src})\\b` : src, 'g' + (o.caseSensitive ? '' : 'i') + 'mu')
}

export async function writeText(file: string, text: string, o: { encoding?: string; mtime?: number; kind?: HistoryItem['kind']; note?: string } = {}) {
  if (o.mtime) {
    const st = await fsp.stat(file).catch(() => null)
    if (st && Math.abs(st.mtimeMs - o.mtime) > 2) throw new Error('CONFLICT')
  }
  const previous = fs.existsSync(file) ? decode(await fsp.readFile(file)) : null
  if (previous && !fs.existsSync(path.join(histDir(file), 'index.json'))) await record(file, previous.text, 'save', 'original')
  await fsp.mkdir(path.dirname(file), { recursive: true })
  await fsp.writeFile(file, encode(text, o.encoding ?? previous?.encoding))
  await record(file, text, o.kind ?? 'save', o.note)
  return (await fsp.stat(file)).mtimeMs
}

const freeName = async (dir: string, name: string) => {
  const ext = path.extname(name)
  const base = path.basename(name, ext)
  let out = path.join(dir, name)
  for (let i = 2; fs.existsSync(out); i++) out = path.join(dir, `${base} ${i}${ext}`)
  return out
}

export const filesApi = {
  pickFolder: async () => (await dialog.showOpenDialog(ctx.win!, { properties: ['openDirectory', 'createDirectory'] })).filePaths[0] ?? null,
  pickFile: async (name?: string, extensions?: string[]) =>
    (await dialog.showOpenDialog(ctx.win!, { properties: ['openFile'], filters: name ? [{ name, extensions: extensions! }] : [] })).filePaths[0] ?? null,
  pickSave: async (defaultPath: string) => (await dialog.showSaveDialog(ctx.win!, { defaultPath })).filePath || null,
  openFolder: async (dir: string) => {
    if (!(await fsp.stat(dir)).isDirectory()) throw new Error('Not a folder')
    ctx.root = path.resolve(dir).replace(/^[a-z]:/, c => c.toUpperCase())
    watch(ctx.root)
    return { root: ctx.root, name: path.basename(ctx.root) || ctx.root, trusted: isTrusted() }
  },
  closeFolder: () => { watcher?.close(); watcher = null; ctx.root = '' },
  trustFolder: () => trust(ctx.root),
  readDir: async (dir: string) => {
    const unity = isUnity()
    const list = await fsp.readdir(dir, { withFileTypes: true })
    return list
      .filter(e => e.name !== '.git' && !(unity && e.name.endsWith('.meta')))
      .map(e => {
        const full = path.join(dir, e.name)
        let isDir = e.isDirectory()
        if (e.isSymbolicLink()) try { isDir = fs.statSync(full).isDirectory() } catch { isDir = false }
        return { name: e.name, path: full, dir: isDir }
      })
      .sort((a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name, undefined, { numeric: true }))
  },
  readFile: async (file: string): Promise<FileData> => {
    const st = await fsp.stat(file)
    if (st.isDirectory()) throw new Error('Is a folder')
    if (/\.(png|jpe?g|gif|webp|bmp|ico|avif)$/i.test(file)) {
      const type = path.extname(file).slice(1).toLowerCase().replace('jpg', 'jpeg').replace('ico', 'x-icon')
      return { kind: 'image', url: `data:image/${type};base64,${(await fsp.readFile(file)).toString('base64')}`, size: st.size, mtime: st.mtimeMs }
    }
    if (st.size > MAX_TEXT) return { kind: 'large', size: st.size, mtime: st.mtimeMs }
    const buf = await fsp.readFile(file)
    if (buf.subarray(0, 15).toString() === 'SQLite format 3') return { kind: 'sqlite', size: st.size, mtime: st.mtimeMs }
    const d = decode(buf)
    return d ? { kind: 'text', ...d, size: st.size, mtime: st.mtimeMs } : { kind: 'binary', size: st.size, mtime: st.mtimeMs }
  },
  writeFile: writeText,
  exists: (p: string) => fs.existsSync(p),
  createFile: async (p: string) => { await fsp.mkdir(path.dirname(p), { recursive: true }); await fsp.writeFile(p, '', { flag: 'wx' }) },
  createDir: (p: string) => fsp.mkdir(p, { recursive: true }).then(() => undefined),
  rename: async (from: string, to: string) => {
    if (fs.existsSync(to) && from.toLowerCase() !== to.toLowerCase()) throw new Error('EXISTS')
    await fsp.rename(from, to)
  },
  copyInto: async (src: string, dir: string) => {
    const to = await freeName(dir, path.basename(src))
    await fsp.cp(src, to, { recursive: true, errorOnExist: true, force: false })
    return to
  },
  trash: (p: string) => shell.trashItem(p),
  reveal: (p: string) => shell.showItemInFolder(p),
  listFiles,
  search,
  replaceAll: async (o: SearchOptions, replacement: string, files: string[]) => {
    const re = toRegExp(o)
    let count = 0
    for (const f of files) {
      const full = path.join(ctx.root, f)
      const d = decode(await fsp.readFile(full))
      if (!d) continue
      const text = d.text.replace(re, (...a) => {
        count++
        if (!o.regex) return replacement
        return replacement.replace(/\$(\d|&)/g, (_m, g) => (g === '&' ? a[0] : typeof a[+g] === 'string' ? a[+g] : ''))
      })
      if (text !== d.text) await writeText(full, text, { encoding: d.encoding, note: 'replace' })
    }
    return count
  },
  history: (file: string) => readJson<HistoryItem[]>(path.join(histDir(file), 'index.json'), []),
  historyText: async (file: string, hash: string) => {
    if (!/^[0-9a-f]{40}$/.test(hash)) throw new Error('Bad hash')
    return fsp.readFile(path.join(histDir(file), hash), 'utf8')
  },
  historyMark: record,
  hasTool: (c: string) => !!which(c)
}
