import { api, message, on } from './api'
import { startMcp } from './ai'
import { dbg } from './dap'
import { activeDoc, adopt, closeWhere, docs, editors, externalChange, hooks, isDirty, isUntitled, open, openDiff, save, saveAll, showTab, views } from './docs'
import { reveal } from './fx'
import { runSteps, templates, type Target } from './langs'
import { attachAll, stopAll } from './lsp'
import { applyTheme } from './monaco'
import { activeTab, base, confirm, dirname, get, join, norm, prompt, set, settings, t, toast, type Settings } from './store'
import { refreshTerms, runInTerm, setTermTheme, waitExit } from './terms'
import { loadTheme, paletteOf } from './themes'

let saveTimer = 0
export const change = (p: Partial<Settings>) => {
  set(s => ({ settings: { ...s.settings, ...p } }))
  clearTimeout(saveTimer)
  saveTimer = window.setTimeout(() => void api.saveSettings(settings()), 300)
  if ('theme' in p || 'accent' in p || 'customThemes' in p) void paint()
  if ('font' in p || 'fontSize' in p) { document.documentElement.style.setProperty('--code', `"${settings().font}"`); refreshTerms() }
  if ('uiFont' in p) document.documentElement.style.setProperty('--ui', `"${settings().uiFont}"`)
  if ('motion' in p) document.documentElement.dataset.motion = settings().motion
  if ('zoom' in p) void api.zoom(settings().zoom)
  if ('lang' in p) document.documentElement.lang = settings().lang
  if ('tabSize' in p) for (const d of docs.values()) d.model.updateOptions({ tabSize: settings().tabSize })
}
let painting = 0
export async function paint(preview?: string, at?: { x: number; y: number }) {
  const n = ++painting
  const id = preview ?? settings().theme
  const theme = await loadTheme(id, settings().customThemes)
  if (n !== painting) return
  const p = paletteOf(theme, preview ? '' : settings().accent)
  await applyTheme(id, theme, {
    'editorWidget.background': p.deep, 'editorWidget.border': p.line, 'editorSuggestWidget.background': p.deep, 'editorSuggestWidget.border': p.line, 'editorSuggestWidget.selectedBackground': p.accent + '33', 'editorSuggestWidget.highlightForeground': p.accent, 'editorHoverWidget.background': p.deep, 'editorHoverWidget.border': p.line,
    'input.background': p.bg, 'input.foreground': p.fg, 'input.border': p.line, 'inputOption.activeBorder': p.accent, 'focusBorder': p.accent, 'list.hoverBackground': p.accent + '1f', 'editorGutter.background': p.bg, 'minimap.background': p.bg, 'scrollbarSlider.background': p.fg + '1c', 'scrollbarSlider.hoverBackground': p.fg + '30', 'scrollbarSlider.activeBackground': p.accent + '66',
    'editorCursor.foreground': p.accent, 'scrollbar.shadow': '#00000000', 'widget.shadow': '#00000055', 'diffEditor.border': p.line, 'diffEditor.insertedTextBackground': p.ok + '2b', 'diffEditor.removedTextBackground': p.err + '2b', 'diffEditor.insertedLineBackground': p.ok + '16', 'diffEditor.removedLineBackground': p.err + '16', 'editorStickyScroll.background': p.bg, 'editorStickyScrollHover.background': p.panel, 'peekViewEditor.background': p.panel, 'peekViewResult.background': p.deep, 'peekView.border': p.accent, 'peekViewTitle.background': p.deep, 'editorGhostText.foreground': p.dim, 'editorError.foreground': p.err, 'editorWarning.foreground': p.warn, 'editorInfo.foreground': p.info
  })
  const run = () => {
    const r = document.documentElement
    for (const [k, v] of Object.entries(p)) if (typeof v === 'string') r.style.setProperty(`--${k === 'onAccent' ? 'on-accent' : k}`, v)
    r.style.colorScheme = p.light ? 'light' : 'dark'
    setTermTheme(p, (theme.colors ?? {}) as Record<string, string>)
  }
  at ? reveal(at.x, at.y, run) : run()
  if (!preview) void api.titleBar(p.deep, p.fg, !p.light)
}
export const setTheme = (id: string, at?: { x: number; y: number }) => { set(s => ({ settings: { ...s.settings, theme: id, accent: '' } })); void api.saveSettings(settings()); void paint(undefined, at) }

export async function importTheme() {
  const file = await api.pickFile('VS Code theme', ['json', 'jsonc'])
  if (!file) return
  const r = await api.readFile(file)
  if (r.kind !== 'text') return
  try {
    const { parse } = await import('./jsonc')
    const x = parse(r.text)
    const tokenColors = x.tokenColors ?? x.settings
    if (!x.colors || !Array.isArray(tokenColors)) throw new Error(t('No parece un tema de VS Code: faltan "colors" o "tokenColors".', 'This does not look like a VS Code theme: "colors" or "tokenColors" are missing.'))
    const id = `custom-${(x.name ?? base(file)).toLowerCase().replace(/[^a-z0-9]+/g, '-')}`
    change({ customThemes: { ...settings().customThemes, [id]: { name: id, displayName: x.name ?? base(file), type: x.type === 'light' ? 'light' : 'dark', colors: x.colors, tokenColors } }, theme: id, accent: '' })
    toast(t('Tema importado', 'Theme imported'), 'ok')
  } catch (e) { toast(message(e), 'error') }
}

export const refreshGit = async () => set({ git: get().trusted ? await api.gitStatus() : { repo: false, branch: '', ahead: 0, behind: 0, upstream: '', files: [] } })
const sessionOf = () => {
  const s = get()
  editors.forEach(e => { const m = e.getModel(); const d = [...docs.values()].find(x => x.model === m); if (d) views.set(d.path, e.saveViewState()) })
  const tabs = Object.values(s.tabs).filter(x => x.kind === 'file')
  const ids = new Set(tabs.map(x => x.id))
  return {
    root: s.root, groups: s.groups.map(g => ({ tabs: g.tabs.filter(i => ids.has(i)), active: ids.has(g.active) ? g.active : '' })), focus: s.focus,
    tabs: tabs.map(x => { const d = docs.get(x.path); const dirty = d && isDirty(d); return { id: x.id, path: x.path, title: x.title, mode: x.mode, pinned: x.pinned, view: views.get(x.path) ?? null, ...(dirty ? { text: d.model.getValue(), encoding: d.encoding, mtime: d.mtime } : {}) } }),
    ui: { side: s.side, sideOpen: s.sideOpen, sideWidth: s.sideWidth, bottomHeight: s.bottomHeight, aiWidth: s.aiWidth, ai: s.ai, expanded: s.expanded }, breakpoints: dbg.get().breakpoints
  }
}
let sessionTimer = 0
export const saveSession = () => { clearTimeout(sessionTimer); sessionTimer = window.setTimeout(() => void api.saveSession(sessionOf()), 700) }

export async function openFolder(dir?: string | null, keepTabs = false) {
  dir ??= await api.pickFolder()
  if (!dir) return false
  try {
    await saveAll()
    const r = await api.openFolder(dir)
    stopAll()
    if (!keepTabs) closeWhere(x => !isUntitled(x.path), true)
    set({ ...r, expanded: [], side: 'files', sideOpen: true })
    set(s => ({ treeRev: s.treeRev + 1 }))
    change({ recents: [r.root, ...settings().recents.filter(x => x !== r.root)].slice(0, 12) })
    if (r.trusted) { void refreshGit(); void startMcp() } else set({ git: { repo: false, branch: '', ahead: 0, behind: 0, upstream: '', files: [] } })
    if (!keepTabs) { showTab({ id: 'welcome', kind: 'welcome', title: t('Inicio', 'Home'), path: '' }); saveSession() }
    return true
  } catch (e) { toast(message(e), 'error'); change({ recents: settings().recents.filter(x => x !== dir) }); return false }
}
export async function trustFolder() { await api.trustFolder(); set({ trusted: true }); attachAll(); void refreshGit(); void startMcp() }
const ensureTrust = async () => {
  if (!get().root || get().trusted) return true
  const ok = await confirm(t(`¿Confías en ${get().name}?`, `Do you trust ${get().name}?`), t('Ejecutar código, Git, los servidores de lenguaje y el agente de IA pueden correr programas de esta carpeta. Confía solo si sabes de dónde salió.', 'Running code, Git, language servers and the AI agent can run programs from this folder. Trust it only if you know where it came from.'), t('Confiar en la carpeta', 'Trust the folder'), false)
  if (ok) await trustFolder()
  return ok
}

export async function boot() {
  const b = await api.boot()
  const saved = b.settings as Partial<Settings>
  const merged = { ...get().settings, ...saved, providers: saved.providers?.length ? saved.providers : get().settings.providers }
  set({ platform: b.platform, version: b.version, settings: merged })
  change({ font: merged.font, uiFont: merged.uiFont, motion: merged.motion, zoom: merged.zoom, lang: merged.lang })
  await paint()
  const s = b.session
  if (s?.ui) set({ sideWidth: s.ui.sideWidth, bottomHeight: s.ui.bottomHeight, aiWidth: s.ui.aiWidth, ai: s.ui.ai })
  if (s?.breakpoints) dbg.set({ breakpoints: s.breakpoints })
  let root = s?.root as string
  let file = ''
  if (b.target) { const isDir = await api.readDir(b.target).then(() => true, () => false); if (isDir) root = b.target; else file = b.target }
  if (root && (await api.exists(root))) await openFolder(root, true)
  if (s?.ui && s.root === root) set({ side: s.ui.side, sideOpen: s.ui.sideOpen, expanded: s.ui.expanded ?? [] })
  if (s?.tabs && (!b.target || file)) {
    const ok = new Set<string>()
    for (const x of s.tabs) {
      try {
        if (x.text !== undefined) adopt(x.path, x.text, x.encoding, x.mtime, true)
        else if (isUntitled(x.path)) continue
        await open(x.path)
        set(q => ({ tabs: { ...q.tabs, [x.id]: { ...q.tabs[x.id], id: x.id, kind: 'file', path: x.path, title: x.title, mode: x.mode, pinned: x.pinned, dirty: x.text !== undefined } } }))
        if (docs.has(x.path)) views.set(x.path, x.view)
        if (docs.has(x.path) || !isUntitled(x.path)) ok.add(x.id)
      } catch { continue }
    }
    const exists = (id: string) => ok.has(id) && !!get().tabs[id]
    const groups = s.groups.map((g: any) => ({ tabs: g.tabs.filter(exists), active: exists(g.active) ? g.active : g.tabs.find(exists) ?? '' })).filter((g: any, i: number) => i === 0 || g.tabs.length)
    if (ok.size) set({ groups, focus: Math.min(s.focus, groups.length - 1) })
  }
  if (file) await open(file)
  if (!activeTab()) showTab({ id: 'welcome', kind: 'welcome', title: t('Inicio', 'Home'), path: '' })
  set({ ready: true, tour: get().settings.tourDone ? -1 : 0 })
  let sig = ''
  let git = 0
  on('fs', (paths: string[]) => { void externalChange(paths); set(q => ({ treeRev: q.treeRev + 1 })); clearTimeout(git); git = window.setTimeout(() => void refreshGit(), 400) })
  on('open', async (p: string) => { (await api.readDir(p).then(() => true, () => false)) ? void openFolder(p) : void open(p) })
  on('closing', async () => { clearTimeout(sessionTimer); await saveAll(); await api.saveSession(sessionOf()); await api.saveSettings(settings()); await api.quitReady() })
  hooks.change.add(saveSession)
  const watch = () => { const q = get(); const n = JSON.stringify([q.groups, q.focus, q.sideOpen, q.side, q.sideWidth, q.bottomHeight, q.ai, q.aiWidth, q.expanded, q.root]); if (n !== sig) { sig = n; saveSession() } }
  const { store } = await import('./store')
  store.subscribe(watch)
}

export async function track(path = activeDoc()?.path ?? '') {
  if (!path || isUntitled(path)) { set({ history: { path: '', items: [] } }); return }
  const items = await api.history(path)
  if (activeDoc()?.path === path) set({ history: { path, items } })
}
hooks.save.add(d => { if (d === activeDoc()) void track(d.path); void refreshGit() })

export async function runFile(path = activeTab()?.path ?? '') {
  if (!path || activeTab()?.kind === 'welcome') { set({ palette: { mode: 'commands', query: t('Ejecutar', 'Run') } }); return }
  const d = docs.get(path)
  if (d?.untitled && !(await save(d))) return
  path = d?.untitled ? activeDoc()!.path : path
  if (/\.(html?|md|markdown|svg)$/i.test(path)) { await preview(path); return }
  if (!(await ensureTrust())) return
  if (d && isDirty(d)) await save(d, true)
  await saveAll()
  const steps = await runSteps(path)
  if (!steps) { toast(t('No sé cómo ejecutar este tipo de archivo. Puedes definirlo en Ajustes, Ejecutar.', 'I do not know how to run this file type. You can define it in Settings, Run.')); return }
  const id = runInTerm(base(path), steps, dirname(path))
  const code = await waitExit(id)
  if (code !== 130 && docs.has(path)) { await api.historyMark(path, docs.get(path)!.model.getValue(), code === 0 ? 'ok' : 'fail'); void track(path) }
}
export async function runTarget(x: Target) { if (!(await ensureTrust())) return; await saveAll(); return waitExit(runInTerm(x.label, x.steps, x.cwd ?? get().root)) }
export const guardTrust = ensureTrust

export async function preview(path = activeTab()?.path ?? '') {
  if (!path || isUntitled(path)) return
  const d = docs.get(path)
  if (d && isDirty(d)) await save(d, true)
  const url = /\.(md|markdown)$/i.test(path) ? '' : await api.preview(path)
  const s = get()
  const id = `p:${path}`
  const to = s.groups.findIndex(g => g.tabs.includes(id))
  if (to >= 0) { showTab({ ...s.tabs[id], url }, to); return }
  if (s.groups.length === 1) set({ groups: [...s.groups, { tabs: [], active: '' }] })
  const from = s.focus
  showTab({ id, kind: 'preview', title: t(`Vista de ${base(path)}`, `${base(path)} preview`), path, url }, from + 1)
  set({ focus: from })
}
export const openSettings = (section = '') => { showTab({ id: 'settings', kind: 'settings', title: t('Ajustes', 'Settings'), path: section }) }
export const openHome = () => showTab({ id: 'welcome', kind: 'welcome', title: t('Inicio', 'Home'), path: '' })

export async function createFrom(id: string) {
  const x = templates.find(q => q.id === id)!
  const name = await prompt(t(`Proyecto nuevo de ${x.name}`, `New ${x.name} project`), t('mi-proyecto', 'my-project'), t('Elegir dónde guardarlo', 'Choose where to save it'))
  if (!name) return
  if (/[<>:"/\\|?*]/.test(name)) { toast(t('Ese nombre tiene caracteres que Windows no permite.', 'That name has characters that Windows does not allow.'), 'error'); return }
  const parent = await api.pickFolder()
  if (!parent) return
  const root = join(parent, name)
  if (await api.exists(root)) { toast(t('Ya existe una carpeta con ese nombre ahí.', 'A folder with that name already exists there.'), 'error'); return }
  try {
    for (const [f, text] of Object.entries(x.files)) await api.writeFile(join(root, ...f.split('/')), text)
    if (!(await openFolder(root))) return
    await trustFolder()
    await open(norm(join(root, ...x.open.split('/'))))
  } catch (e) { toast(message(e), 'error') }
}
export async function compareSaved() { const d = activeDoc(); if (!d || d.untitled) return; const r = await api.readFile(d.path); if (r.kind === 'text') openDiff(t(`${base(d.path)} (guardado y actual)`, `${base(d.path)} (saved and current)`), r.text, d.path) }
