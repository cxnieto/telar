import type { Step } from '../../shared/types'
import { api, message, on } from './api'
import { docs, editors, isUntitled, open, saveAll } from './docs'
import { langOf, runSteps } from './langs'
import { monaco } from './monaco'
import { base, createStore, dirname, get, norm, set, t, toast } from './store'
import { runInTerm, waitExit } from './terms'

type Json = any
export interface Variable { name: string; value: string; type?: string; ref: number; children?: Variable[] }
export interface Breakpoint { line: number; condition?: string }
export const dbg = createStore({
  state: 'idle' as 'idle' | 'starting' | 'running' | 'stopped', breakpoints: {} as Record<string, Breakpoint[]>, thread: 0, reason: '',
  frames: [] as { id: number; name: string; path: string; line: number }[], frame: 0, scopes: [] as { name: string; vars: Variable[] }[], output: [] as { kind: string; text: string }[], watches: [] as { expr: string; value: string }[]
})

const family = (path: string) => { const l = langOf(path); return l === 'c' ? 'cpp' : l }

class Session {
  private seq = 0
  private wait = new Map<number, { res: (b: Json) => void; rej: (e: Error) => void }>()
  private offs: (() => void)[]
  readonly id = `dap:${Date.now()}`
  over = false
  lang = ''
  gdb = false
  constructor(readonly launch: Json) {
    this.offs = [
      on('rpc', d => { if (d.id === this.id) this.receive(JSON.parse(d.msg)) }),
      on('rpcExit', d => { if (d.id === this.id) this.end() }),
      on('rpcLog', d => { if (d.id === this.id) log('stderr', d.text) })
    ]
  }
  async start([cmd, ...args]: Step, cwd: string) {
    await api.rpcStart(this.id, { cmd, args, cwd, framing: 'header' })
    await this.request('initialize', { clientID: 'telar', adapterID: 'telar', linesStartAt1: true, columnsStartAt1: true, pathFormat: 'path', supportsRunInTerminalRequest: true, supportsVariableType: true })
    if (!this.gdb) this.run()
  }
  private run() {
    void this.request('launch', this.launch).catch(e => { if (!this.over) { log('stderr', e.message + '\n'); toast(e.message, 'error'); this.stop() } })
  }
  request(command: string, args: Json = {}): Promise<Json> {
    const seq = ++this.seq
    void api.rpcSend(this.id, JSON.stringify({ seq, type: 'request', command, arguments: args }))
    return new Promise((res, rej) => this.wait.set(seq, { res, rej }))
  }
  private receive(m: Json) {
    if (m.type === 'response') {
      const w = this.wait.get(m.request_seq)
      this.wait.delete(m.request_seq)
      m.success ? w?.res(m.body ?? {}) : w?.rej(new Error(m.body?.error?.format ?? m.message ?? 'Debugger error'))
    } else if (m.type === 'request') {
      if (m.command === 'runInTerminal') {
        runInTerm(t('Depuración', 'Debug'), [m.arguments.args], m.arguments.cwd)
        void api.rpcSend(this.id, JSON.stringify({ seq: ++this.seq, type: 'response', request_seq: m.seq, success: true, command: m.command, body: {} }))
      } else void api.rpcSend(this.id, JSON.stringify({ seq: ++this.seq, type: 'response', request_seq: m.seq, success: false, command: m.command, message: 'unsupported' }))
    } else void this.event(m.event, m.body ?? {})
  }
  private async event(name: string, b: Json) {
    if (name === 'initialized') {
      for (const [path, list] of Object.entries(dbg.get().breakpoints)) if (list.length && family(path) === this.lang) await this.setBreakpoints(path).catch(() => null)
      await this.request('setExceptionBreakpoints', { filters: this.launch.type === 'python' ? ['uncaught'] : [] }).catch(() => null)
      // gdb 14 and 15 start the program on launch instead of waiting for configurationDone, so breakpoints must go first.
      if (this.gdb) this.run()
      await this.request('configurationDone').catch(() => null)
      if (dbg.get().state === 'starting') dbg.set({ state: 'running' })
    } else if (name === 'stopped') {
      dbg.set({ state: 'stopped', thread: b.threadId ?? dbg.get().thread, reason: b.text || b.description || b.reason })
      const r = await this.request('stackTrace', { threadId: dbg.get().thread, startFrame: 0, levels: 40 }).catch(() => ({ stackFrames: [] }))
      const frames = r.stackFrames.map((f: Json) => ({ id: f.id, name: f.name, path: f.source?.path ? norm(f.source.path) : '', line: f.line }))
      dbg.set({ frames })
      const first = frames.find((f: Json) => f.path && f.path.startsWith(get().root || dirname(f.path))) ?? frames[0]
      if (first) await selectFrame(first.id)
    } else if (name === 'continued') { dbg.set({ state: 'running', frames: [], scopes: [] }); paintLine() }
    else if (name === 'output' && b.category !== 'telemetry') log(b.category ?? 'console', b.output)
    else if (name === 'terminated' || name === 'exited') {
      if (name === 'exited') log('console', t(`El programa terminó con código ${b.exitCode}\n`, `The program exited with code ${b.exitCode}\n`))
      else this.stop()
    }
  }
  setBreakpoints(path: string) {
    const list = dbg.get().breakpoints[path] ?? []
    return this.request('setBreakpoints', { source: { path, name: base(path) }, breakpoints: list.map(b => ({ line: b.line, ...(b.condition ? { condition: b.condition } : {}) })) })
  }
  stop() {
    if (this.over) return
    void this.request('disconnect', { terminateDebuggee: true }).catch(() => null)
    setTimeout(() => void api.rpcStop(this.id), 700)
    this.end()
  }
  private end() {
    if (this.over) return
    this.over = true
    setTimeout(() => this.offs.forEach(f => f()), 1000)
    this.wait.forEach(w => w.rej(new Error('closed')))
    if (session === this) { session = null; dbg.set({ state: 'idle', frames: [], scopes: [], reason: '' }); paintLine() }
  }
}
let session: Session | null = null
const log = (kind: string, text: string) => dbg.set(s => ({ output: [...s.output.slice(-800), { kind, text }] }))

export async function debugStart(path: string) {
  if (session) { void control('continue'); return }
  if (isUntitled(path)) { toast(t('Guarda el archivo para depurarlo.', 'Save the file to debug it.')); return }
  const lang = langOf(path)
  const cwd = get().root || dirname(path)
  await saveAll()
  dbg.set({ state: 'starting', output: [], reason: '' })
  set({ side: 'debug', sideOpen: true, bottom: 'debug', bottomOpen: true })
  const fail = (text: string) => { dbg.set({ state: 'idle' }); toast(text, 'error') }
  try {
    if (lang === 'python') {
      const py = await api.python(cwd)
      if (!py) return fail(t('Python no está instalado.', 'Python is not installed.'))
      const check = await api.exec(py[0], ['-c', 'import debugpy'])
      if (check.code !== 0) {
        dbg.set({ state: 'idle' })
        toast(t('Falta debugpy, el depurador de Python.', 'debugpy, the Python debugger, is missing.'), 'error', { label: t('Instalar', 'Install'), run: () => runInTerm('pip', [[...py, '-m', 'pip', 'install', 'debugpy']], cwd) })
        return
      }
      session = new Session({ type: 'python', request: 'launch', program: path, cwd, console: 'integratedTerminal', justMyCode: true, python: py })
      session.lang = family(path)
      await session.start([...py, '-m', 'debugpy.adapter'], cwd)
    } else if (['cpp', 'c', 'rust'].includes(lang)) {
      const steps = await runSteps(path, lang)
      const id = runInTerm(t('Compilar', 'Build'), [steps![0]], cwd)
      if ((await waitExit(id)) !== 0) { set({ bottom: 'terminal' }); return fail(t('No compiló. Revisa el error en la terminal.', 'It did not compile. Check the error in the terminal.')) }
      set({ bottom: 'debug' })
      const gdb = await api.hasTool('gdb')
      if (!gdb && !(await api.hasTool('lldb-dap'))) return fail(t('Falta gdb 14 o lldb-dap para depurar.', 'gdb 14 or lldb-dap is needed to debug.'))
      session = new Session({ program: steps![1][0], cwd, args: [] })
      session.lang = family(path)
      session.gdb = !!gdb
      await session.start(gdb ? ['gdb', '-q', '-i', 'dap'] : ['lldb-dap'], cwd)
    } else if (lang === 'csharp') {
      if (!(await api.hasTool('netcoredbg'))) return fail(t('Falta netcoredbg para depurar C#.', 'netcoredbg is needed to debug C#.'))
      const id = runInTerm('dotnet build', [['dotnet', 'build', '-o', `${await api.tempDir()}/cs`]], cwd)
      if ((await waitExit(id)) !== 0) return fail(t('No compiló.', 'It did not compile.'))
      const project = (await api.readDir(cwd)).find(e => e.name.endsWith('.csproj'))
      if (!project) return fail(t('Abre la carpeta que tiene el .csproj.', 'Open the folder that holds the .csproj.'))
      session = new Session({ program: 'dotnet', args: [`${await api.tempDir()}/cs/${project.name.replace('.csproj', '.dll')}`], cwd })
      session.lang = family(path)
      await session.start(['netcoredbg', '--interpreter=vscode'], cwd)
    } else fail(t('Todavía no hay depurador para este lenguaje. Puedes ejecutarlo con F5.', 'There is no debugger for this language yet. You can run it with F5.'))
  } catch (e) { session?.stop(); session = null; fail(message(e)) }
}
export async function control(c: 'continue' | 'next' | 'stepIn' | 'stepOut' | 'pause' | 'stop') {
  if (!session) return
  if (c === 'stop') return session.stop()
  const threadId = dbg.get().thread || (await session.request('threads').catch(() => ({ threads: [] }))).threads[0]?.id
  await session.request(c, { threadId }).catch(e => log('stderr', e.message + '\n'))
  if (c !== 'pause') { dbg.set(s => (s.state === 'stopped' ? { state: 'running' } : {})); paintLine() }
}
export const children = async (ref: number): Promise<Variable[]> => (session ? (await session.request('variables', { variablesReference: ref }).catch(() => ({ variables: [] }))).variables.map((v: Json) => ({ name: v.name, value: v.value, type: v.type, ref: v.variablesReference })) : [])
export async function selectFrame(id: number) {
  const f = dbg.get().frames.find(x => x.id === id)
  if (!session || !f) return
  dbg.set({ frame: id })
  if (f.path) await open(f.path, { line: f.line })
  setTimeout(paintLine, 80)
  const s = await session.request('scopes', { frameId: id }).catch(() => ({ scopes: [] }))
  const scopes = []
  for (const x of s.scopes.filter((y: Json) => !y.expensive).slice(0, 3)) scopes.push({ name: x.name, vars: await children(x.variablesReference) })
  dbg.set({ scopes })
  void refreshWatches()
}
export const evaluate = async (expression: string, context = 'repl') => {
  if (!session) return ''
  try { return (await session.request('evaluate', { expression, context, frameId: dbg.get().frame || undefined })).result as string } catch (e) { return message(e) }
}
export const repl = async (expr: string) => { log('input', `> ${expr}\n`); const r = await evaluate(expr); if (r) log('console', r + '\n') }
export const refreshWatches = async () => { const w = dbg.get().watches; if (w.length) dbg.set({ watches: await Promise.all(w.map(async x => ({ ...x, value: await evaluate(x.expr, 'watch') }))) }) }

export async function toggleBreakpoint(path: string, line: number, condition?: string) {
  const list = dbg.get().breakpoints[path] ?? []
  const has = list.some(b => b.line === line)
  const next = has && condition === undefined ? list.filter(b => b.line !== line) : [...list.filter(b => b.line !== line), { line, condition }].sort((a, b) => a.line - b.line)
  dbg.set(s => ({ breakpoints: { ...s.breakpoints, [path]: next } }))
  if (session && family(path) === session.lang) await session.setBreakpoints(path).catch(() => null)
}
const lineMarks = new Map<number, monaco.editor.IEditorDecorationsCollection>()
export function paintLine() {
  const s = dbg.get()
  const f = s.state === 'stopped' ? s.frames.find(x => x.id === s.frame) : undefined
  for (const [g, e] of editors) {
    lineMarks.get(g)?.clear()
    if (f && e.getModel() === docs.get(f.path)?.model) lineMarks.set(g, e.createDecorationsCollection([{ range: new monaco.Range(f.line, 1, f.line, 1), options: { isWholeLine: true, className: 'dbg-line', glyphMarginClassName: 'dbg-arrow' } }]))
  }
}
