import { app } from 'electron'
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import * as pty from 'node-pty'
import { ctx, isWin, needTrust, refreshPath, resolveCommand, send, which } from './ctx'
import type { Step, Tool } from '../shared/types'

const locate = createRequire(import.meta.url)
const unpacked = (p: string) => p.replace('app.asar' + path.sep, 'app.asar.unpacked' + path.sep)
const resourceDir = () => (app.isPackaged ? process.resourcesPath : path.join(app.getAppPath(), 'resources'))

const terms = new Map<string, { p: pty.IPty; stop: boolean }>()
const ptyEnv = (extra: Record<string, string> = {}) => ({ ...ctx.env, ...extra, TERM: 'xterm-256color', COLORTERM: 'truecolor' }) as Record<string, string>

export function shells() {
  const list = isWin
    ? [['PowerShell 7', 'pwsh', ['-NoLogo']], ['Windows PowerShell', 'powershell', ['-NoLogo']], ['Símbolo del sistema', 'cmd', []], ['WSL', 'wsl', []], ['Git Bash', 'C:\\Program Files\\Git\\bin\\bash.exe', ['-i', '-l']]]
    : [['zsh', 'zsh', ['-i']], ['bash', 'bash', ['-i']], ['fish', 'fish', []], ['PowerShell', 'pwsh', ['-NoLogo']]]
  return (list as [string, string, string[]][]).map(([name, cmd, args]) => ({ name, file: which(cmd), args })).filter(s => s.file) as { name: string; file: string; args: string[] }[]
}

function openPty(id: string, file: string, args: string[] | string, cwd: string, cols: number, rows: number, env = {}) {
  const p = pty.spawn(file, args, { name: 'xterm-256color', cwd, cols, rows, env: ptyEnv(env) })
  terms.set(id, { p, stop: false })
  p.onData(d => send('term', { id, data: d }))
  return p
}

type Framing = 'header' | 'line'
const procs = new Map<string, { p: ChildProcessWithoutNullStreams; framing: Framing }>()

export class Frames {
  private buf: Buffer = Buffer.alloc(0)
  constructor(private framing: Framing) {}
  push(chunk: Buffer): string[] {
    this.buf = this.buf.length ? Buffer.concat([this.buf, chunk]) : chunk
    const out: string[] = []
    for (;;) {
      if (this.framing === 'line') {
        const i = this.buf.indexOf(10)
        if (i < 0) return out
        const l = this.buf.subarray(0, i).toString().trim()
        this.buf = this.buf.subarray(i + 1)
        if (l) out.push(l)
        continue
      }
      const h = this.buf.indexOf('\r\n\r\n')
      if (h < 0) return out
      const len = +(this.buf.subarray(0, h).toString().match(/Content-Length: *(\d+)/i)?.[1] ?? 0)
      if (this.buf.length < h + 4 + len) return out
      out.push(this.buf.subarray(h + 4, h + 4 + len).toString())
      this.buf = this.buf.subarray(h + 4 + len)
    }
  }
}

const BUNDLED: Record<string, () => { file: string; args: string[]; env?: Record<string, string> }> = {
  '@pyright': () => ({ file: process.execPath, args: [unpacked(path.join(path.dirname(locate.resolve('pyright/package.json')), 'langserver.index.js'))], env: { ELECTRON_RUN_AS_NODE: '1' } }),
  '@typescript': () => {
    const name = `typescript-${process.platform}-${process.arch}`
    const dir = app.isPackaged ? path.join(process.resourcesPath, 'typescript', name) : path.dirname(locate.resolve(`@typescript/${name}/package.json`))
    return { file: path.join(dir, 'lib', isWin ? 'tsc.exe' : 'tsc'), args: [] }
  }
}

export const pythonFor = (dir: string): Step | null => {
  for (const v of ['.venv', 'venv', 'env']) {
    const f = path.join(dir, v, isWin ? 'Scripts\\python.exe' : 'bin/python')
    if (fs.existsSync(f)) return [f]
  }
  for (const c of isWin ? ['py', 'python', 'python3'] : ['python3', 'python']) if (which(c)) return [which(c)!]
  return null
}

const TOOLS: [string, string, string[], string[], string][] = [
  ['git', 'Git', ['git'], ['--version'], 'Git.Git'],
  ['python', 'Python', isWin ? ['py', 'python'] : ['python3'], ['--version'], 'Python.Python.3.13'],
  ['node', 'Node.js', ['node'], ['--version'], 'OpenJS.NodeJS.LTS'],
  ['cpp', 'C / C++ (g++)', ['g++', 'clang++'], ['--version'], 'MSYS2.MSYS2'],
  ['clangd', 'clangd (ayuda para C/C++)', ['clangd'], ['--version'], 'LLVM.LLVM'],
  ['dotnet', 'C# (.NET)', ['dotnet'], ['--version'], 'Microsoft.DotNet.SDK.10'],
  ['java', 'Java', ['java'], ['-version'], 'EclipseAdoptium.Temurin.21.JDK'],
  ['go', 'Go', ['go'], ['version'], 'GoLang.Go'],
  ['rust', 'Rust', ['cargo'], ['--version'], 'Rustlang.Rustup'],
  ['php', 'PHP', ['php'], ['--version'], 'PHP.PHP.8.4'],
  ['ruby', 'Ruby', ['ruby'], ['--version'], 'RubyInstallerTeam.Ruby.3.4'],
  ['lua', 'Lua', ['lua', 'lua54'], ['-v'], 'DEVCOM.Lua'],
  ['zig', 'Zig', ['zig'], ['version'], 'zig.zig'],
  ['r', 'R', ['Rscript'], ['--version'], 'RProject.R'],
  ['perl', 'Perl', ['perl'], ['-e', 'print $^V'], 'StrawberryPerl.StrawberryPerl'],
  ['pwsh', 'PowerShell 7', ['pwsh'], ['--version'], 'Microsoft.PowerShell'],
  ['docker', 'Docker', ['docker'], ['--version'], 'Docker.DockerDesktop'],
  ['ollama', 'Ollama (IA local)', ['ollama'], ['--version'], 'Ollama.Ollama']
]

export const execTool = (cmd: string, args: string[], o: { cwd?: string; timeout?: number; input?: string } = {}) =>
  new Promise<{ code: number; out: string }>(res => {
    const r = resolveCommand(cmd, args)
    if (!r) return res({ code: 127, out: `${cmd}: not found` })
    const p = spawn(r.file, r.args, { cwd: o.cwd ?? (ctx.root || os.homedir()), env: ctx.env, windowsHide: true, windowsVerbatimArguments: r.verbatim })
    let out = ''
    const add = (d: Buffer) => { if (out.length < 200_000) out += d }
    p.stdout.on('data', add)
    p.stderr.on('data', add)
    const t = setTimeout(() => { out += '\n[timeout]'; killTree(p.pid) }, o.timeout ?? 60_000)
    p.on('error', e => { clearTimeout(t); res({ code: 1, out: e.message }) })
    p.on('close', code => { clearTimeout(t); res({ code: code ?? 1, out }) })
    p.stdin.on('error', () => undefined)
    p.stdin.end(o.input ?? '')
  })

function killTree(pid?: number) {
  if (!pid) return
  if (isWin) spawn(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'taskkill.exe'), ['/pid', String(pid), '/t', '/f'], { windowsHide: true })
  else try { process.kill(pid, 'SIGTERM') } catch { return }
}

export const procApi = {
  shells,
  termOpen: (id: string, o: { shell?: string; cwd?: string; cols: number; rows: number }) => {
    const all = shells()
    const s = all.find(x => x.name === o.shell) ?? all[0]
    if (!s) throw new Error('No shell found')
    const p = openPty(id, s.file, s.args, o.cwd || ctx.root || os.homedir(), o.cols, o.rows)
    p.onExit(e => { terms.delete(id); send('termExit', { id, code: e.exitCode }) })
    return s.name
  },
  runSteps: (id: string, o: { steps: Step[]; cwd: string; cols: number; rows: number }) => {
    needTrust()
    const started = Date.now()
    const pathKey = Object.keys(ctx.env).find(k => k.toLowerCase() === 'path') ?? 'PATH'
    const first = which(o.steps[0][0])
    const PATH = [first && path.dirname(first), ctx.env[pathKey]].filter(Boolean).join(path.delimiter)
    const next = (i: number) => {
      const [cmd, ...args] = o.steps[i]
      const say = (t: string) => send('term', { id, data: t })
      const r = resolveCommand(cmd, args)
      if (!r) {
        say(`\x1b[31m${cmd}: no está instalado o no está en el PATH\x1b[0m\r\n`)
        send('termExit', { id, code: 127, ms: 0, missing: cmd })
        return
      }
      say(`\x1b[2m> ${[path.basename(cmd), ...args].join(' ')}\x1b[0m\r\n`)
      const p = openPty(id, r.file, r.verbatim ? r.args.join(' ') : r.args, o.cwd, o.cols, o.rows, { [pathKey]: PATH, PYTHONUNBUFFERED: '1', PYTHONUTF8: '1' })
      p.onExit(e => {
        const stopped = terms.get(id)?.stop
        terms.delete(id)
        if (e.exitCode === 0 && !stopped && i + 1 < o.steps.length) return next(i + 1)
        send('termExit', { id, code: stopped ? 130 : e.exitCode, ms: Date.now() - started })
      })
    }
    next(0)
  },
  termWrite: (id: string, data: string) => { terms.get(id)?.p.write(data) },
  termResize: (id: string, cols: number, rows: number) => { if (cols > 1 && rows > 1) terms.get(id)?.p.resize(cols, rows) },
  termKill: (id: string) => {
    const t = terms.get(id)
    if (t) { t.stop = true; t.p.kill() }
  },
  rpcStart: (id: string, o: { cmd: string; args: string[]; cwd?: string; framing: Framing; env?: Record<string, string> }) => {
    needTrust()
    const b = BUNDLED[o.cmd]?.()
    const args = [...(b?.args ?? []), ...o.args].map(a => a.replace('@resources', resourceDir()))
    const r = b ? { file: b.file, args, verbatim: false } : resolveCommand(o.cmd, args)
    if (!r) throw new Error(`NOT_FOUND ${o.cmd}`)
    const p = spawn(r.file, r.args, { cwd: o.cwd || ctx.root || os.homedir(), env: { ...ctx.env, ...b?.env, ...o.env }, windowsHide: true, windowsVerbatimArguments: r.verbatim })
    const frames = new Frames(o.framing)
    procs.set(id, { p, framing: o.framing })
    p.stdout.on('data', d => { for (const m of frames.push(d)) send('rpc', { id, msg: m }) })
    p.stderr.on('data', d => send('rpcLog', { id, text: String(d) }))
    p.stdin.on('error', () => undefined)
    p.on('error', e => send('rpcLog', { id, text: e.message }))
    p.on('close', code => { procs.delete(id); send('rpcExit', { id, code }) })
    return p.pid
  },
  rpcSend: (id: string, msg: string) => {
    const x = procs.get(id)
    if (x?.p.stdin.writable) x.p.stdin.write(x.framing === 'header' ? `Content-Length: ${Buffer.byteLength(msg)}\r\n\r\n${msg}` : msg + '\n')
  },
  rpcStop: (id: string) => killTree(procs.get(id)?.p.pid),
  tools: async (): Promise<Tool[]> => {
    await refreshPath()
    return Promise.all(TOOLS.map(async ([id, name, cmds, args, winget]) => {
      for (const c of cmds) {
        if (!which(c)) continue
        const r = await execTool(c, args, { timeout: 6000 })
        if (r.code === 0) return { id, name, found: which(c), version: r.out.replace(/^Picked up.*$/gm, '').match(/v?\d+(\.\d+)+/)?.[0] ?? '', winget }
      }
      return { id, name, found: null, version: '', winget }
    }))
  },
  python: (dir: string) => pythonFor(dir),
  exec: async (cmd: string, args: string[], input?: string) => { needTrust(); return execTool(cmd, args, { input }) },
  tempDir: () => { const d = path.join(os.tmpdir(), 'telar'); fs.mkdirSync(d, { recursive: true }); return d }
}

export const killAll = () => {
  for (const t of terms.values()) try { t.p.kill() } catch { continue }
  for (const x of procs.values()) x.p.kill()
}
