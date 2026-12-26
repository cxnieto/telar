import '@xterm/xterm/css/xterm.css'
import { FitAddon } from '@xterm/addon-fit'
import { SearchAddon } from '@xterm/addon-search'
import { WebLinksAddon } from '@xterm/addon-web-links'
import { Terminal } from '@xterm/xterm'
import type { Step } from '../../shared/types'
import { api, message, on } from './api'
import { burst } from './fx'
import { get, set, settings, t, toast, type Term } from './store'
import type { Palette } from './themes'

export interface Live { xterm: Terminal; fit: FitAddon; find: SearchAddon; host: HTMLDivElement; text: string }
export const live = new Map<string, Live>()
const exits = new Map<string, ((code: number) => void)[]>()
let theme: Record<string, string> = {}
let n = 0

export const setTermTheme = (p: Palette, c: Record<string, string>) => {
  const k = (name: string, f: string) => c[`terminal.ansi${name}`] ?? f
  theme = {
    background: p.panel, foreground: p.fg, cursor: p.accent, cursorAccent: p.panel, selectionBackground: p.accent + '44',
    black: k('Black', p.line), red: p.err, green: p.ok, yellow: p.warn, blue: p.info, magenta: k('Magenta', p.accent), cyan: k('Cyan', p.info), white: k('White', p.fg), brightBlack: p.dim, brightRed: p.err, brightGreen: p.ok, brightYellow: p.warn, brightBlue: p.info, brightMagenta: k('BrightMagenta', p.accent), brightCyan: k('BrightCyan', p.info), brightWhite: p.fg
  }
  refreshTerms()
}
export const refreshTerms = () => {
  const s = settings()
  for (const l of live.values()) { l.xterm.options = { theme, fontFamily: `"${s.font}", monospace`, fontSize: s.fontSize - 1 }; safeFit(l) }
}
const safeFit = (l: Live) => { if (l.host.offsetWidth > 40 && l.host.offsetHeight > 20) l.fit.fit() }

function make(id: string): Live {
  const s = settings()
  const xterm = new Terminal({ theme, fontFamily: `"${s.font}", monospace`, fontSize: s.fontSize - 1, lineHeight: 1.25, cursorBlink: true, scrollback: 10000, allowProposedApi: true, minimumContrastRatio: 4.5, cursorStyle: 'bar' })
  const l: Live = { xterm, fit: new FitAddon(), find: new SearchAddon(), host: document.createElement('div'), text: '' }
  l.host.className = 'term-host'
  xterm.loadAddon(l.fit)
  xterm.loadAddon(l.find)
  xterm.loadAddon(new WebLinksAddon((_e, url) => void api.openExternal(url)))
  xterm.onData(d => void api.termWrite(id, d))
  xterm.onResize(z => void api.termResize(id, z.cols, z.rows))
  xterm.attachCustomKeyEventHandler(e => {
    if (e.type !== 'keydown' || !e.ctrlKey) return true
    if (e.key.toLowerCase() === 'c' && (e.shiftKey || xterm.hasSelection())) { void navigator.clipboard.writeText(xterm.getSelection()); xterm.clearSelection(); return false }
    if (e.key.toLowerCase() === 'v') { e.preventDefault(); void navigator.clipboard.readText().then(x => xterm.paste(x)); return false }
    return true
  })
  live.set(id, l)
  return l
}
export function mount(id: string, el: HTMLElement) {
  const l = live.get(id)
  if (!l) return () => undefined
  el.append(l.host)
  if (!l.xterm.element) l.xterm.open(l.host)
  const fit = () => safeFit(l)
  requestAnimationFrame(() => { fit(); l.xterm.focus() })
  const o = new ResizeObserver(fit)
  o.observe(el)
  return () => { o.disconnect(); l.host.remove() }
}
const patch = (id: string, p: Partial<Term>) => set(s => ({ terms: s.terms.map(x => (x.id === id ? { ...x, ...p } : x)) }))

export async function newTerm(cwd = '') {
  const id = `t${++n}-${Date.now()}`
  make(id)
  set(s => ({ terms: [...s.terms, { id, name: '…', kind: 'shell', state: 'live' }], term: id, bottom: 'terminal', bottomOpen: true }))
  try { patch(id, { name: await api.termOpen(id, { shell: settings().shell, cwd, cols: 100, rows: 24 }) }) } catch (e) { toast(message(e), 'error'); closeTerm(id) }
  return id
}
export function runInTerm(name: string, steps: Step[], cwd: string) {
  const old = get().terms.find(x => x.kind === 'run' && x.name === name)
  if (old) closeTerm(old.id)
  const id = `r${++n}-${Date.now()}`
  make(id)
  set(s => ({ terms: [...s.terms, { id, name, kind: 'run', state: 'live', steps, cwd }], term: id, bottom: 'terminal', bottomOpen: true }))
  api.runSteps(id, { steps, cwd, cols: 100, rows: 24 }).catch(e => { toast(message(e), 'error'); closeTerm(id); exits.get(id)?.forEach(f => f(1)) })
  return id
}
export async function typeInShell(command: string) {
  const shell = get().terms.find(x => x.kind === 'shell' && x.state === 'live')
  const id = shell?.id ?? (await newTerm())
  set({ term: id, bottom: 'terminal', bottomOpen: true })
  setTimeout(() => void api.termWrite(id, command), shell ? 50 : 900)
}
export const waitExit = (id: string) => new Promise<number>(r => exits.set(id, [...(exits.get(id) ?? []), r]))
export function closeTerm(id: string) {
  void api.termKill(id)
  live.get(id)?.xterm.dispose()
  live.delete(id)
  set(s => { const terms = s.terms.filter(x => x.id !== id); return { terms, term: s.term === id ? terms.at(-1)?.id ?? '' : s.term, bottomOpen: terms.length || s.bottom !== 'terminal' ? s.bottomOpen : false } })
}
export const outputOf = (id: string) => (live.get(id)?.text ?? '').replace(/\x1b\[[0-9;?]*[A-Za-z]|\x1b\][^\x07]*\x07/g, '').slice(-6000)

on('term', d => { const l = live.get(d.id); if (l) { l.xterm.write(d.data); l.text = (l.text + d.data).slice(-20000) } })
on('termExit', d => {
  const term = get().terms.find(x => x.id === d.id)
  exits.get(d.id)?.forEach(f => f(d.code))
  exits.delete(d.id)
  if (!term) return
  if (term.kind === 'shell') { closeTerm(d.id); return }
  const ok = d.code === 0
  patch(d.id, { state: ok ? 'ok' : 'fail' })
  if (!d.missing) live.get(d.id)?.xterm.write(`\r\n\x1b[${ok ? 32 : 31}m${ok ? t('Terminó bien', 'Finished') : d.code === 130 ? t('Detenido', 'Stopped') : t(`Terminó con error (código ${d.code})`, `Failed (code ${d.code})`)}\x1b[0m\x1b[2m, ${(d.ms / 1000).toFixed(2)} s\x1b[0m\r\n`)
  burst(ok ? 'ok' : 'fail')
})
