import { useEffect, useReducer, useRef, useState } from 'react'
import { guardTrust } from './actions'
import { api, message, on } from './api'
import { docs, replaceText } from './docs'
import { burst } from './fx'
import { clean, Markdown } from './md'
import { ensureLang, monaco } from './monaco'
import { dirname, get, settings, t, toast, use } from './store'
import { Btn, Icon } from './ui'

interface Output { output_type: string; name?: string; text?: string | string[]; data?: Record<string, string | string[]>; ename?: string; evalue?: string; traceback?: string[]; metadata?: object; execution_count?: number | null }
interface Cell { cell_type: 'code' | 'markdown' | 'raw'; source: string | string[]; outputs?: Output[]; execution_count?: number | null; metadata: object; id?: string; _k?: number }
interface Var { name: string; type: string; size: string; value: string }
const str = (s?: string | string[]) => (Array.isArray(s) ? s.join('') : s ?? '')
const lines = (s: string) => s.split(/(?<=\n)/)
let keys = 0

class Kernel {
  id = ''
  state: 'off' | 'starting' | 'idle' | 'busy' = 'off'
  version = ''
  vars: Var[] = []
  count = 0
  queue: { cell: Cell; code: string; done: () => void }[] = []
  offs: (() => void)[] = []
  constructor(readonly path: string, readonly changed: () => void) {}
  async start() {
    if (this.state !== 'off') return true
    if (!(await guardTrust())) return false
    const dir = dirname(this.path)
    const py = await api.python(get().root || dir)
    if (!py) { toast(t('Python no está instalado. Instálalo desde Herramientas.', 'Python is not installed. Install it from Tools.'), 'error'); return false }
    this.id = `kernel:${Date.now()}`
    this.state = 'starting'
    this.changed()
    const id = this.id
    this.offs = [on('rpc', d => { if (d.id === id) this.receive(JSON.parse(d.msg)) }), on('rpcExit', d => { if (d.id === id) this.reset() })]
    try { await api.rpcStart(id, { cmd: py[0], args: ['-u', '@resources/kernel.py'], cwd: dir, framing: 'line', env: { PYTHONUTF8: '1' } }) } catch (e) { toast(message(e), 'error'); this.reset(); return false }
    return true
  }
  reset() { this.offs.forEach(f => f()); this.queue.forEach(q => q.done()); this.queue = []; this.state = 'off'; this.vars = []; this.changed() }
  stop() { if (this.id) void api.rpcStop(this.id) }
  receive(m: any) {
    const cell = this.queue[0]?.cell
    if (m.type === 'ready') { this.version = m.version; this.state = 'idle'; this.next() }
    else if (m.type === 'done') { this.vars = m.vars; this.state = 'idle'; const q = this.queue.shift(); if (!m.ok) { this.queue.forEach(x => x.done()); this.queue = [] } q?.done(); this.next() }
    else if (cell) {
      cell.outputs ??= []
      const last = cell.outputs.at(-1)
      if (m.type === 'stream') { if (last?.output_type === 'stream' && last.name === m.name) last.text = str(last.text) + m.text; else cell.outputs.push({ output_type: 'stream', name: m.name, text: m.text }) }
      if (m.type === 'result') cell.outputs.push({ output_type: 'execute_result', data: m.data, metadata: {}, execution_count: cell.execution_count })
      if (m.type === 'display') cell.outputs.push({ output_type: 'display_data', data: m.data, metadata: {} })
      if (m.type === 'error') cell.outputs.push({ output_type: 'error', ename: m.ename, evalue: m.evalue, traceback: m.traceback })
    }
    this.changed()
  }
  next() {
    if (this.state !== 'idle' || !this.queue.length) return
    this.state = 'busy'
    this.queue[0].cell.outputs = []
    this.queue[0].cell.execution_count = ++this.count
    void api.rpcSend(this.id, JSON.stringify({ code: this.queue[0].code }))
    this.changed()
  }
  async run(cell: Cell) {
    if (!(await this.start())) return
    return new Promise<void>(done => { this.queue.push({ cell, code: str(cell.source), done }); this.next(); this.changed() })
  }
}

function Out({ o }: { o: Output }) {
  if (o.output_type === 'stream') return <pre className={o.name === 'stderr' ? 'bad' : ''}>{str(o.text)}</pre>
  if (o.output_type === 'error') return <pre className="bad">{(o.traceback ?? []).join('').replace(/\x1b\[[0-9;]*m/g, '') || `${o.ename}: ${o.evalue}`}</pre>
  const d = o.data ?? {}
  if (d['image/png']) return <img alt={t('Gráfico', 'Chart')} src={`data:image/png;base64,${str(d['image/png']).replace(/\s/g, '')}`} />
  if (d['image/svg+xml']) return <img alt={t('Gráfico', 'Chart')} src={`data:image/svg+xml,${encodeURIComponent(str(d['image/svg+xml']))}`} />
  if (d['text/html']) return <div className="html-out" dangerouslySetInnerHTML={{ __html: clean(str(d['text/html'])) }} />
  if (d['text/markdown']) return <Markdown text={str(d['text/markdown'])} />
  return <pre>{str(d['text/plain'])}</pre>
}

function CellEditor({ cell, lang, onChange, onRun, onFocus, focus }: { cell: Cell; lang: string; onChange: () => void; onRun: (move: boolean) => void; onFocus: () => void; focus: boolean }) {
  const host = useRef<HTMLDivElement>(null)
  const ed = useRef<monaco.editor.IStandaloneCodeEditor>(null)
  const cb = useRef({ onChange, onRun, onFocus })
  cb.current = { onChange, onRun, onFocus }
  const s = use(x => x.settings)
  useEffect(() => {
    ensureLang(lang)
    const e = monaco.editor.create(host.current!, { value: str(cell.source), language: lang, theme: 'telar', minimap: { enabled: false }, lineNumbers: 'off', glyphMargin: false, folding: false, scrollBeyondLastLine: false, automaticLayout: true, overviewRulerLanes: 0, hideCursorInOverviewRuler: true, renderLineHighlight: 'none', padding: { top: 9, bottom: 9 }, fixedOverflowWidgets: true, scrollbar: { vertical: 'hidden', alwaysConsumeMouseWheel: false }, wordWrap: 'on', fontFamily: `"${settings().font}"`, fontSize: settings().fontSize, lineHeight: settings().lineHeight, fontLigatures: settings().ligatures, lineDecorationsWidth: 8 })
    ed.current = e
    const fit = () => { host.current!.style.height = `${e.getContentHeight()}px`; e.layout() }
    e.onDidContentSizeChange(fit)
    fit()
    e.onDidChangeModelContent(() => { cell.source = e.getValue(); cb.current.onChange() })
    e.onDidFocusEditorText(() => cb.current.onFocus())
    e.addCommand(monaco.KeyMod.Shift | monaco.KeyCode.Enter, () => cb.current.onRun(true), 'editorTextFocus')
    e.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter, () => cb.current.onRun(false), 'editorTextFocus')
    return () => { e.getModel()?.dispose(); e.dispose() }
  }, [cell, lang])
  useEffect(() => { if (focus) ed.current?.focus() }, [focus])
  useEffect(() => { ed.current?.updateOptions({ fontFamily: `"${s.font}"`, fontSize: s.fontSize, lineHeight: s.lineHeight }) }, [s])
  return <div ref={host} className="cell-code" />
}

const kernels = new Map<string, { kernel: Kernel; nb: any }>()
export function Notebook({ path }: { path: string }) {
  const [, render] = useReducer((n: number) => n + 1, 0)
  const [active, setActive] = useState(0)
  const [editing, setEditing] = useState(-1)
  const [vars, setVars] = useState(true)
  const [error, setError] = useState('')
  const timer = useRef(0)
  const box = useRef<{ kernel: Kernel; nb: any }>(null)
  const renderRef = useRef(render)
  renderRef.current = render
  const write = () => {
    clearTimeout(timer.current)
    timer.current = window.setTimeout(() => {
      const d = docs.get(path)
      if (!d || !box.current) return
      const nb = { ...box.current.nb, cells: box.current.nb.cells.map(({ _k, ...c }: Cell) => ({ ...c, source: lines(str(c.source)), ...(c.outputs ? { outputs: c.outputs.map(o => ({ ...o, ...(o.text !== undefined ? { text: lines(str(o.text)) } : {}) })) } : {}) })) }
      replaceText(d, JSON.stringify(nb, null, 1) + '\n')
    }, 500)
  }
  if (!box.current && !error) {
    const old = kernels.get(path)
    if (old) box.current = old
    else try {
      const nb = JSON.parse(docs.get(path)?.model.getValue() || '{"cells":[],"metadata":{},"nbformat":4,"nbformat_minor":5}')
      if (!Array.isArray(nb.cells)) throw new Error('cells')
      nb.cells.forEach((c: Cell) => { c._k = ++keys })
      if (!nb.cells.length) nb.cells.push({ cell_type: 'code', source: '', outputs: [], execution_count: null, metadata: {}, _k: ++keys })
      const kernel = new Kernel(path, () => { renderRef.current(); if (kernel.state === 'idle') box.current && write() })
      box.current = { kernel, nb }
      kernels.set(path, box.current)
    } catch { setError(t('El archivo no es un cuaderno válido.', 'The file is not a valid notebook.')) }
  }
  useEffect(() => () => { if (![...Object.values(get().tabs)].some(x => x.path === path)) { kernels.get(path)?.kernel.stop(); kernels.delete(path) } }, [path])
  if (!box.current) return <div className="empty"><strong>{error}</strong></div>
  const { kernel, nb } = box.current
  const cells: Cell[] = nb.cells
  const add = (i: number, type: 'code' | 'markdown') => { cells.splice(i, 0, type === 'code' ? { cell_type: 'code', source: '', outputs: [], execution_count: null, metadata: {}, _k: ++keys } : { cell_type: 'markdown', source: '', metadata: {}, _k: ++keys }); setActive(i); setEditing(i); write(); render() }
  const runCell = async (i: number, move: boolean) => {
    if (move) { if (i === cells.length - 1) add(i + 1, 'code'); else { setActive(i + 1); setEditing(i + 1) } }
    if (cells[i].cell_type === 'code') await kernel.run(cells[i])
    else { setEditing(e => (e === i ? -1 : e)); render() }
    write()
  }
  const runAll = async () => { for (const c of cells) if (c.cell_type === 'code' && str(c.source).trim()) { await kernel.run(c); if (c.outputs?.some(o => o.output_type === 'error')) return burst('fail') } write(); burst('ok') }
  return (
    <div className="notebook">
      <div className="bar">
        <button className="primary" onClick={() => void runAll()}><Icon n="play" s={13} /> {t('Ejecutar todo', 'Run all')}</button>
        <button onClick={() => add(active + 1, 'code')}>{t('Celda de código', 'Code cell')}</button><button onClick={() => add(active + 1, 'markdown')}>{t('Celda de texto', 'Text cell')}</button>
        <button onClick={() => { kernel.stop(); kernel.count = 0; cells.forEach(c => { if (c.outputs) { c.outputs = []; c.execution_count = null } }); write(); render() }}>{t('Reiniciar', 'Restart')}</button>
        {kernel.state === 'busy' && <Btn icon="stop" label={t('Detener', 'Stop')} onClick={() => kernel.stop()} />}
        <span className="grow" /><span className={`dot ${kernel.state}`} />{{ off: t('Python sin iniciar', 'Python not started'), starting: t('Iniciando', 'Starting'), idle: `Python ${kernel.version}`, busy: t('Ejecutando', 'Running') }[kernel.state]}
        <button aria-pressed={vars} className={vars ? 'on' : ''} onClick={() => setVars(!vars)}>{t('Variables', 'Variables')}</button>
      </div>
      <div className="nb-body">
        <div className="cells">
          {cells.map((c, i) => (
            <article key={c._k} className={`cell c-${c.cell_type} ${active === i ? 'active' : ''}`} onClick={() => setActive(i)}>
              <div className="cell-side">{c.cell_type === 'code' && <><Btn icon={kernel.queue.some(q => q.cell === c) ? 'more' : 'play'} s={14} label={t('Ejecutar celda (Ctrl+Enter)', 'Run cell (Ctrl+Enter)')} onClick={() => void runCell(i, false)} /><small>{kernel.queue.some(q => q.cell === c) ? '…' : c.execution_count ?? ''}</small></>}</div>
              <div className="cell-main">
                {c.cell_type === 'code' || editing === i ? <CellEditor cell={c} lang={c.cell_type === 'code' ? 'python' : 'markdown'} focus={editing === i} onChange={write} onRun={m => void runCell(i, m)} onFocus={() => { setActive(i); if (editing !== i) setEditing(i) }} />
                  : <div className="md-cell" tabIndex={0} onDoubleClick={() => setEditing(i)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); setEditing(i) } }}><Markdown text={str(c.source) || t('*Doble clic para escribir*', '*Double click to write*')} /></div>}
                {c.outputs?.length ? <div className="outputs">{c.outputs.map((o, j) => <Out key={j} o={o} />)}</div> : null}
              </div>
              <div className="cell-actions">
                <Btn icon="push" s={14} label={t('Subir', 'Move up')} disabled={!i} onClick={() => { cells.splice(i - 1, 0, ...cells.splice(i, 1)); setActive(i - 1); write(); render() }} />
                <Btn icon="pull" s={14} label={t('Bajar', 'Move down')} disabled={i === cells.length - 1} onClick={() => { cells.splice(i + 1, 0, ...cells.splice(i, 1)); setActive(i + 1); write(); render() }} />
                <Btn icon="trash" s={14} label={t('Borrar celda', 'Delete cell')} onClick={() => { const [gone] = cells.splice(i, 1); if (!cells.length) add(0, 'code'); write(); render(); toast(t('Celda borrada', 'Cell deleted'), 'info', { label: t('Deshacer', 'Undo'), run: () => { cells.splice(i, 0, gone); write(); renderRef.current() } }) }} />
              </div>
            </article>
          ))}
        </div>
        {vars && <aside className="vars"><h3>{t('Variables', 'Variables')}</h3>{kernel.vars.length ? <table><tbody>{kernel.vars.map(v => <tr key={v.name} title={v.value}><th>{v.name}</th><td>{v.type}{v.size && ` ${v.size}`}</td><td className="mono">{v.value}</td></tr>)}</tbody></table> : <p>{t('Ejecuta una celda y aquí verás cada variable con su tipo y valor.', 'Run a cell and each variable shows up here with its type and value.')}</p>}</aside>}
      </div>
    </div>
  )
}
