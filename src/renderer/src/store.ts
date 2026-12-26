import { useSyncExternalStore } from 'react'
import type { AiProvider, GitStatus, HistoryItem, Step } from '../../shared/types'

export type Listener = () => void
export function createStore<T extends object>(initial: T) {
  let state = initial
  const subs = new Set<Listener>()
  const get = () => state
  const set = (patch: Partial<T> | ((s: T) => Partial<T>)) => {
    state = { ...state, ...(typeof patch === 'function' ? patch(state) : patch) }
    subs.forEach(f => f())
  }
  const subscribe = (f: Listener) => { subs.add(f); return () => { subs.delete(f) } }
  const use = <R>(sel: (s: T) => R) => useSyncExternalStore(subscribe, () => sel(state))
  return { get, set, use, subscribe }
}

export type Side = 'files' | 'search' | 'git' | 'debug' | 'outline' | 'tools'
export type Bottom = 'terminal' | 'problems' | 'debug'
export type TabKind = 'file' | 'diff' | 'settings' | 'welcome' | 'preview'
export interface Tab { id: string; kind: TabKind; title: string; path: string; dirty?: boolean; pinned?: boolean; mode?: 'text' | 'rich'; diff?: { left: string; right: string; live?: boolean; lang: string }; url?: string }
export interface Group { tabs: string[]; active: string }
export interface Term { id: string; name: string; kind: 'shell' | 'run'; state: 'live' | 'ok' | 'fail'; steps?: Step[]; cwd?: string }
export interface Problem { path: string; line: number; col: number; endLine: number; endCol: number; severity: 'error' | 'warning' | 'info'; message: string; source: string }
export interface Toast { id: number; text: string; kind: 'info' | 'ok' | 'error'; action?: { label: string; run: () => void } }
export interface Dialog { title: string; text?: string; input?: string; placeholder?: string; buttons: { label: string; value: string; danger?: boolean }[]; resolve: (r: { value: string; input: string }) => void }
export interface MenuItem { label?: string; key?: string; run?: () => void; danger?: boolean; disabled?: boolean }

export interface Settings {
  lang: 'es' | 'en'
  mode: 'simple' | 'full'
  theme: string
  customThemes: Record<string, any>
  accent: string
  font: string
  uiFont: string
  fontSize: number
  lineHeight: number
  ligatures: boolean
  zoom: number
  tabSize: number
  wrap: boolean
  minimap: boolean
  sticky: boolean
  whitespace: boolean
  lineNumbers: 'on' | 'relative' | 'off'
  cursor: 'line' | 'block' | 'underline'
  smoothCursor: boolean
  autoSave: 'delay' | 'focus' | 'off'
  formatOnSave: boolean
  trimOnSave: boolean
  blame: boolean
  vim: boolean
  keymap: 'vscode' | 'jetbrains' | 'sublime'
  keys: Record<string, string>
  motion: 'full' | 'calm' | 'off'
  particles: 'off' | 'soft' | 'strong'
  ambient: 'auto' | 'off' | 'threads' | 'embers' | 'rain' | 'fireflies' | 'snow' | 'stars'
  ambientEditor: boolean
  sounds: boolean
  shell: string
  run: Record<string, string>
  snippets: Record<string, { prefix: string; body: string; description?: string }[]>
  providers: AiProvider[]
  provider: string
  autocomplete: boolean
  aiInstructions: string
  mcp: Record<string, { command: string; args?: string[]; env?: Record<string, string> }>
  recents: string[]
  tourDone: boolean
}

export const defaults: Settings = {
  lang: navigator.language.startsWith('es') ? 'es' : 'en', mode: 'full', theme: 'anil', customThemes: {}, accent: '', font: 'JetBrains Mono Variable', uiFont: 'Onest Variable',
  fontSize: 14, lineHeight: 1.6, ligatures: true, zoom: 0, tabSize: 4, wrap: false, minimap: true, sticky: true, whitespace: false, lineNumbers: 'on', cursor: 'line', smoothCursor: true,
  autoSave: 'delay', formatOnSave: false, trimOnSave: true, blame: true, vim: false, keymap: 'vscode', keys: {},
  motion: 'full', particles: 'soft', ambient: 'auto', ambientEditor: false, sounds: false, shell: '', run: {}, snippets: {},
  providers: [
    { id: 'ollama', name: 'Ollama', kind: 'ollama', url: 'http://127.0.0.1:11434', model: 'qwen2.5-coder:7b', fim: 'qwen2.5-coder:1.5b-base' },
    { id: 'compatible', name: 'LM Studio / llama.cpp', kind: 'openai', url: 'http://127.0.0.1:1234', model: '' },
    { id: 'anthropic', name: 'Claude (Anthropic)', kind: 'anthropic', url: 'https://api.anthropic.com', model: 'claude-sonnet-5-6' }
  ],
  provider: 'ollama', autocomplete: false, aiInstructions: '', mcp: {}, recents: [], tourDone: false
}

export interface State {
  ready: boolean
  platform: string
  version: string
  root: string
  name: string
  trusted: boolean
  settings: Settings
  tabs: Record<string, Tab>
  groups: Group[]
  focus: number
  side: Side
  sideOpen: boolean
  sideWidth: number
  bottom: Bottom
  bottomOpen: boolean
  bottomHeight: number
  ai: boolean
  aiWidth: number
  zen: boolean
  terms: Term[]
  term: string
  git: GitStatus
  problems: Problem[]
  cursor: { line: number; col: number; sel: number }
  langId: string
  history: { path: string; items: HistoryItem[] }
  palette: null | { mode: 'all' | 'files' | 'commands' | 'symbols' | 'line' | 'themes'; query: string }
  menu: null | { x: number; y: number; items: MenuItem[] }
  dialog: Dialog | null
  toasts: Toast[]
  servers: Record<string, 'starting' | 'ready' | 'missing' | 'failed'>
  expanded: string[]
  treeRev: number
  tour: number
  combo: number
}

export const store = createStore<State>({
  ready: false, platform: 'win32', version: '', root: '', name: '', trusted: false, settings: defaults, tabs: {}, groups: [{ tabs: [], active: '' }], focus: 0,
  side: 'files', sideOpen: true, sideWidth: 270, bottom: 'terminal', bottomOpen: false, bottomHeight: 260, ai: false, aiWidth: 380, zen: false,
  terms: [], term: '', git: { repo: false, branch: '', ahead: 0, behind: 0, upstream: '', files: [] }, problems: [], cursor: { line: 1, col: 1, sel: 0 }, langId: '', history: { path: '', items: [] },
  palette: null, menu: null, dialog: null, toasts: [], servers: {}, expanded: [], treeRev: 0, tour: -1, combo: 0
})
export const { get, set, use } = store
export const settings = () => get().settings
export const t = (es: string, en: string) => (get().settings.lang === 'es' ? es : en)

export const activeTab = (s: State = get()): Tab | undefined => s.tabs[s.groups[s.focus]?.active]
export const isMac = navigator.platform.startsWith('Mac')
export const sep = () => (get().platform === 'win32' ? '\\' : '/')
export const base = (p: string) => p.split(/[\\/]/).pop() ?? p
export const dirname = (p: string) => p.replace(/[\\/][^\\/]*$/, '') || p
export const join = (...p: string[]) => p.join(sep())
export const norm = (p: string) => (get().platform === 'win32' ? p.replaceAll('/', '\\').replace(/^[a-z]:/, c => c.toUpperCase()) : p)
export const rel = (p: string) => { const r = get().root; return r && p.startsWith(r + sep()) ? p.slice(r.length + 1) : p }
export const ago = (time: number) => {
  const s = (time - Date.now()) / 1000
  const f = new Intl.RelativeTimeFormat(settings().lang, { numeric: 'auto', style: 'short' })
  for (const [u, n] of [['year', 31536000], ['month', 2592000], ['day', 86400], ['hour', 3600], ['minute', 60]] as const) if (-s >= n) return f.format(Math.round(s / n), u)
  return t('ahora', 'now')
}

let toastId = 0
export const toast = (text: string, kind: Toast['kind'] = 'info', action?: Toast['action']) => {
  const id = ++toastId
  set(s => ({ toasts: [...s.toasts.slice(-3), { id, text, kind, action }] }))
  setTimeout(() => dismiss(id), action || kind === 'error' ? 9000 : 3500)
}
export const dismiss = (id: number) => set(s => ({ toasts: s.toasts.filter(x => x.id !== id) }))
export const ask = (d: Omit<Dialog, 'resolve'>) => new Promise<{ value: string; input: string }>(resolve => set({ dialog: { ...d, resolve: r => { set({ dialog: null }); resolve(r) } } }))
export const confirm = async (title: string, text: string, label: string, danger = true) => (await ask({ title, text, buttons: [{ label: t('Cancelar', 'Cancel'), value: '' }, { label, value: 'ok', danger }] })).value === 'ok'
export const prompt = async (title: string, input = '', label = t('Aceptar', 'OK'), text?: string) => { const r = await ask({ title, text, input, buttons: [{ label: t('Cancelar', 'Cancel'), value: '' }, { label, value: 'ok' }] }); return r.value ? r.input.trim() : '' }
