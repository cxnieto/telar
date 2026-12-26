import type { FileData } from '../../shared/types'
import { api, message } from './api'
import { langOf } from './langs'
import { ensureLang, monaco } from './monaco'
import { activeTab, ask, base, confirm, get, norm, rel, set, settings, t, toast, type Tab, type Group } from './store'

export interface Doc { path: string; model: monaco.editor.ITextModel; encoding: string; mtime: number; saved: number; untitled: boolean }
export const docs = new Map<string, Doc>()
export const views = new Map<string, monaco.editor.ICodeEditorViewState | null>()
export const editors = new Map<number, monaco.editor.IStandaloneCodeEditor>()
export const editor = () => editors.get(get().focus)
export const activeDoc = () => { const x = activeTab(); return x?.kind === 'file' ? docs.get(x.path) : undefined }

export const isUntitled = (p: string) => p.startsWith('untitled:')
export const uriOf = (p: string) => (isUntitled(p) ? monaco.Uri.parse(p) : monaco.Uri.file(p))
export const pathOf = (u: monaco.Uri) => (u.scheme === 'untitled' ? u.toString() : norm(u.fsPath))

type Hook = (d: Doc) => void
export const hooks = { open: new Set<Hook>(), change: new Set<(d: Doc, e: monaco.editor.IModelContentChangedEvent) => void>(), save: new Set<Hook>(), close: new Set<Hook>() }

const timers = new Map<string, number>()
export function adopt(path: string, text: string, encoding = 'utf8', mtime = 0, dirty = false): Doc {
  const old = docs.get(path)
  if (old) return old
  const lang = langOf(path)
  const uri = uriOf(path)
  const model = monaco.editor.getModel(uri) ?? monaco.editor.createModel(text, lang, uri)
  model.updateOptions({ tabSize: settings().tabSize, insertSpaces: !['go', 'make'].includes(lang) })
  model.detectIndentation(!['go', 'make'].includes(lang), settings().tabSize)
  const d: Doc = { path, model, encoding, mtime, saved: dirty ? -1 : model.getAlternativeVersionId(), untitled: isUntitled(path) }
  docs.set(path, d)
  model.onDidChangeContent(e => {
    mark(d)
    hooks.change.forEach(f => f(d, e))
    clearTimeout(timers.get(path))
    if (settings().autoSave === 'delay' && !d.untitled) timers.set(path, window.setTimeout(() => { if (isDirty(d)) void save(d, true) }, 1000))
  })
  ensureLang(lang)
  queueMicrotask(() => hooks.open.forEach(f => f(d)))
  return d
}
export const isDirty = (d: Doc) => d.saved !== d.model.getAlternativeVersionId()
export const mark = (d: Doc) => {
  const dirty = isDirty(d)
  for (const x of Object.values(get().tabs)) if (x.path === d.path && x.kind === 'file' && !!x.dirty !== dirty) patchTab(x.id, { dirty })
}
export const patchTab = (id: string, p: Partial<Tab>) => set(s => (s.tabs[id] ? { tabs: { ...s.tabs, [id]: { ...s.tabs[id], ...p } } } : {}))
const patchGroup = (i: number, f: (g: Group) => Group) => set(s => ({ groups: s.groups.map((g, j) => (j === i ? f(g) : g)) }))

export async function ensureDoc(path: string): Promise<Doc | null> {
  if (docs.has(path)) return docs.get(path)!
  const r: FileData = await api.readFile(path)
  return r.kind === 'text' ? adopt(path, r.text, r.encoding, r.mtime) : null
}

export function showTab(tab: Tab, group = get().focus) {
  set(s => ({ tabs: { ...s.tabs, [tab.id]: { ...s.tabs[tab.id], ...tab } }, focus: group }))
  patchGroup(group, g => {
    const at = g.tabs.indexOf(g.active)
    return { tabs: g.tabs.includes(tab.id) ? g.tabs : [...g.tabs.slice(0, at + 1), tab.id, ...g.tabs.slice(at + 1)], active: tab.id }
  })
}
const RICH = /\.(ipynb|csv|tsv|http|rest)$/i
export async function open(path: string, at?: { line: number; col?: number; endCol?: number }, group = get().focus) {
  path = isUntitled(path) ? path : norm(path)
  try {
    if (!docs.has(path)) {
      const r = await api.readFile(path)
      if (r.kind === 'text') adopt(path, r.text, r.encoding, r.mtime)
      else viewers.set(path, r)
    }
  } catch (e) { toast(message(e), 'error'); return }
  const old = Object.values(get().tabs).find(x => x.kind === 'file' && x.path === path)
  showTab({ id: old?.id ?? `f:${path}`, kind: 'file', title: base(path), path, dirty: docs.has(path) && isDirty(docs.get(path)!), mode: old?.mode ?? (RICH.test(path) && !at ? 'rich' : 'text') }, group)
  if (at) {
    patchTab(`f:${path}`, { mode: 'text' })
    setTimeout(() => {
      const e = editors.get(group)
      if (!e || e.getModel() !== docs.get(path)?.model) return
      const col = at.col ?? 1
      e.setSelection({ startLineNumber: at.line, startColumn: col, endLineNumber: at.line, endColumn: at.endCol ?? col })
      e.revealLineInCenterIfOutsideViewport(at.line, 0)
      e.focus()
    }, 60)
  }
}
export const viewers = new Map<string, FileData>()

let untitled = 0
export const newFile = (text = '', name = '') => {
  while (docs.has(`untitled:${name || t('sin-titulo', 'untitled')}-${++untitled}`)) continue
  const path = `untitled:${name || t('sin-titulo', 'untitled')}-${untitled}`
  adopt(path, text, 'utf8', 0, !!text)
  showTab({ id: `f:${path}`, kind: 'file', title: path.slice(9), path, dirty: !!text, mode: 'text' })
  setTimeout(() => editor()?.focus(), 60)
}

export async function formatText(d: Doc): Promise<string | null> {
  const lang = d.model.getLanguageId()
  if (/^(javascript|typescript|jsx|tsx|css|scss|less|html|vue|json|jsonc|markdown|mdx|yaml|graphql)$/.test(lang)) return api.format(d.untitled ? `x.${lang === 'typescript' ? 'ts' : lang === 'javascript' ? 'js' : lang === 'markdown' ? 'md' : lang}` : d.path, d.model.getValue(), d.model.getOptions().tabSize)
  if (lang === 'python') for (const [c, a] of [['ruff', ['format', '-']], ['black', ['-q', '-']]] as const) if (await api.hasTool(c)) { const r = await api.exec(c, [...a], d.model.getValue()); if (r.code === 0) return r.out }
  return null
}
export async function format() {
  const d = activeDoc()
  const e = editor()
  if (!d || !e) return
  try {
    const text = await formatText(d)
    if (text === null) { await e.getAction('editor.action.formatDocument')?.run(); return }
    replaceText(d, text)
  } catch (x) { toast(t('No se pudo dar formato: ', 'Could not format: ') + message(x).split('\n')[0], 'error') }
}
export const replaceText = (d: Doc, text: string) => {
  if (text === d.model.getValue()) return
  d.model.pushStackElement()
  d.model.pushEditOperations([], [{ range: d.model.getFullModelRange(), text }], () => null)
  d.model.pushStackElement()
}

const saving = new Map<string, Promise<unknown>>()
export async function save(d = activeDoc(), quiet = false): Promise<boolean> {
  if (!d) return false
  await saving.get(d.path)
  if (d.untitled) return quiet ? false : saveAs(d)
  if (!quiet) {
    if (settings().formatOnSave) try { const x = await formatText(d); if (x !== null) replaceText(d, x) } catch { /* syntax errors must not block saving */ }
    if (settings().trimOnSave && d.model.getLanguageId() !== 'markdown') {
      const edits = d.model.getLinesContent().flatMap((l, i) => (/[ \t]+$/.test(l) ? [{ range: new monaco.Range(i + 1, l.trimEnd().length + 1, i + 1, l.length + 1), text: '' }] : []))
      if (edits.length) d.model.pushEditOperations([], edits, () => null)
    }
  }
  const version = d.model.getAlternativeVersionId()
  const job = api.writeFile(d.path, d.model.getValue(), { encoding: d.encoding, mtime: d.mtime })
  saving.set(d.path, job.catch(() => undefined))
  try {
    d.mtime = await job
    d.saved = version
    mark(d)
    hooks.save.forEach(f => f(d))
    return true
  } catch (e) {
    if (message(e).includes('CONFLICT')) return conflict(d)
    toast(message(e), 'error')
    return false
  } finally { saving.delete(d.path) }
}
const conflicts = new Set<string>()
async function conflict(d: Doc): Promise<boolean> {
  if (conflicts.has(d.path)) return false
  conflicts.add(d.path)
  const r = await ask({
    title: t(`${base(d.path)} cambió fuera de Telar`, `${base(d.path)} changed outside Telar`), text: t('Otro programa guardó este archivo mientras lo editabas. ¿Qué versión se queda?', 'Another program saved this file while you were editing. Which version stays?'),
    buttons: [{ label: t('Comparar', 'Compare'), value: 'diff' }, { label: t('Usar la del disco', 'Use the one on disk'), value: 'disk', danger: true }, { label: t('Guardar la mía', 'Save mine'), value: 'mine' }]
  })
  conflicts.delete(d.path)
  const disk = await api.readFile(d.path)
  if (disk.kind !== 'text') return false
  if (r.value === 'mine') { d.mtime = disk.mtime; return save(d, true) }
  if (r.value === 'disk') { reload(d, disk.text, disk.mtime); return true }
  if (r.value === 'diff') openDiff(t(`${base(d.path)} (disco y tu versión)`, `${base(d.path)} (disk and yours)`), disk.text, d.path)
  return false
}
export const reload = (d: Doc, text: string, mtime: number) => { replaceText(d, text); d.mtime = mtime; d.saved = d.model.getAlternativeVersionId(); mark(d) }
export async function saveAs(d = activeDoc()): Promise<boolean> {
  if (!d) return false
  const to = await api.pickSave(d.untitled ? (get().root ? `${get().root}${get().platform === 'win32' ? '\\' : '/'}` : '') + base(d.path.replace('untitled:', '')) + '.txt' : d.path)
  if (!to) return false
  try {
    await api.writeFile(to, d.model.getValue(), { encoding: d.encoding })
    const old = d.path
    if (d.untitled) closeWhere(x => x.path === old, true)
    if (docs.has(norm(to))) { const o = docs.get(norm(to))!; const r = await api.readFile(to); if (r.kind === 'text') reload(o, r.text, r.mtime) }
    await open(to)
    return true
  } catch (e) { toast(message(e), 'error'); return false }
}
export const saveAll = async () => { for (const d of docs.values()) if (isDirty(d) && !d.untitled) await save(d, true) }

export async function close(id: string, group = get().focus) {
  const s = get()
  const tab = s.tabs[id]
  if (!tab) return
  const elsewhere = s.groups.some((g, i) => i !== group && g.tabs.includes(id))
  const d = docs.get(tab.path)
  if (!elsewhere && tab.kind === 'file' && d && isDirty(d)) {
    if (!d.untitled && settings().autoSave !== 'off') { if (!(await save(d, true))) return }
    else if (d.model.getValueLength()) {
      const r = await ask({ title: t(`¿Guardar ${tab.title}?`, `Save ${tab.title}?`), text: t('Tiene cambios que se perderán si no guardas.', 'It has changes that will be lost if you do not save.'), buttons: [{ label: t('Cancelar', 'Cancel'), value: '' }, { label: t('No guardar', "Don't save"), value: 'no', danger: true }, { label: t('Guardar', 'Save'), value: 'yes' }] })
      if (!r.value) return
      if (r.value === 'yes') { await save(d); return }
    }
  }
  drop(id, group)
}
const closed: string[] = []
function drop(id: string, group: number) {
  const tab = get().tabs[id]
  patchGroup(group, g => {
    const i = g.tabs.indexOf(id)
    const tabs = g.tabs.filter(x => x !== id)
    return { tabs, active: g.active === id ? tabs[Math.min(i, tabs.length - 1)] ?? '' : g.active }
  })
  if (tab?.kind === 'file' && !isUntitled(tab.path)) closed.push(tab.path)
  if (!get().groups.some(g => g.tabs.includes(id))) {
    set(s => { const tabs = { ...s.tabs }; delete tabs[id]; return { tabs } })
    const d = tab && docs.get(tab.path)
    if (d && tab.kind === 'file') { hooks.close.forEach(f => f(d)); docs.delete(tab.path); views.delete(tab.path); clearTimeout(timers.get(tab.path)); d.model.dispose() }
    viewers.delete(tab?.path ?? '')
  }
  set(s => {
    if (s.groups.length < 2 || s.groups[group].tabs.length) return {}
    return { groups: s.groups.filter((_, i) => i !== group), focus: Math.max(0, Math.min(s.focus, s.groups.length - 2)) }
  })
}
export const closeWhere = (f: (x: Tab) => boolean, force = false) => {
  for (let i = get().groups.length - 1; i >= 0; i--) for (const id of [...(get().groups[i]?.tabs ?? [])]) if (get().tabs[id] && f(get().tabs[id])) force ? drop(id, i) : void close(id, i)
}
export const reopen = () => { const p = closed.pop(); if (p) void open(p) }
export const split = () => {
  const s = get()
  if (s.groups.length > 2) return
  const id = s.groups[s.focus].active
  set({ groups: [...s.groups.slice(0, s.focus + 1), { tabs: id ? [id] : [], active: id }, ...s.groups.slice(s.focus + 1)], focus: s.focus + 1 })
}
export const cycle = (n: number) => { const g = get().groups[get().focus]; if (g.tabs.length) patchGroup(get().focus, () => ({ ...g, active: g.tabs[(g.tabs.indexOf(g.active) + n + g.tabs.length) % g.tabs.length] })) }
export const activate = (id: string, group: number) => { set({ focus: group }); patchGroup(group, g => ({ ...g, active: id })) }
export const moveTab = (id: string, from: number, to: number, before?: string) => {
  if (from === to) patchGroup(to, g => { const x = g.tabs.filter(i => i !== id); const at = before ? x.indexOf(before) : x.length; return { tabs: [...x.slice(0, at), id, ...x.slice(at)], active: id } })
  else { showTab(get().tabs[id], to); drop(id, from) }
}

export function openDiff(title: string, left: string, right: string, o: { live?: boolean; lang?: string } = {}) {
  const live = o.live ?? docs.has(right)
  showTab({ id: `d:${title}`, kind: 'diff', title, path: live ? right : '', diff: { left, right, live, lang: o.lang ?? langOf(live ? right : title.split(' ')[0]) } })
}
export async function renamed(from: string, to: string) {
  for (const x of Object.values(get().tabs)) {
    if (x.kind !== 'file' || !(x.path === from || x.path.startsWith(from + (get().platform === 'win32' ? '\\' : '/')))) continue
    const next = norm(to + x.path.slice(from.length))
    const d = docs.get(x.path)
    const text = d?.model.getValue()
    const dirty = d && isDirty(d)
    closeWhere(y => y.id === x.id, true)
    await open(next)
    if (d && dirty && text !== undefined) replaceText(docs.get(next)!, text)
  }
}
export async function externalChange(paths: string[]) {
  for (const raw of paths) {
    const d = docs.get(norm(raw))
    if (!d || saving.has(d.path)) continue
    try {
      const r = await api.readFile(d.path)
      if (docs.get(d.path) !== d || r.kind !== 'text' || Math.abs(r.mtime - d.mtime) < 2) continue
      if (!isDirty(d)) reload(d, r.text, r.mtime)
    } catch { if (docs.get(d.path) === d && !isDirty(d)) { d.saved = -1; mark(d) } }
  }
}
export async function remove(paths: string[]) {
  const name = paths.length === 1 ? base(paths[0]) : t(`${paths.length} elementos`, `${paths.length} items`)
  if (!(await confirm(t(`¿Mover ${name} a la papelera?`, `Move ${name} to the trash?`), t('Lo puedes recuperar desde la papelera del sistema.', 'You can recover it from the system trash.'), t('Mover a la papelera', 'Move to trash')))) return
  for (const p of paths) try { await api.trash(p); closeWhere(x => x.path === p || x.path.startsWith(p + (get().platform === 'win32' ? '\\' : '/')), true) } catch (e) { toast(message(e), 'error') }
}
export const label = (p: string) => (isUntitled(p) ? p.slice(9) : rel(p))
