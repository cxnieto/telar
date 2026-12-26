import { change, compareSaved, openFolder, openHome, openSettings, preview, runFile } from './actions'
import { chat, clearChat, quick } from './ai'
import { api } from './api'
import { control, dbg, debugStart, toggleBreakpoint } from './dap'
import { activeDoc, close, closeWhere, cycle, editor, format, newFile, open, reopen, save, saveAll, saveAs, split } from './docs'
import { restartServers } from './lsp'
import { activeTab, get, set, settings, t, type Side } from './store'
import { closeTerm, newTerm } from './terms'

export interface Command { id: string; es: string; en: string; key?: string; run: () => unknown; when?: () => boolean; hidden?: boolean }
const act = (id: string) => () => { const e = editor(); e?.focus(); return e?.getAction(id)?.run() ?? e?.trigger('telar', id, null) }
const side = (s: Side) => () => set(x => ({ side: s, sideOpen: !(x.sideOpen && x.side === s), zen: false }))
const file = () => activeTab()?.kind === 'file'
const palette = (mode: 'all' | 'files' | 'commands' | 'symbols' | 'line' | 'themes', query = '') => () => set({ palette: { mode, query } })
export const inline = { start: () => undefined as void }

export const commands: Command[] = [
  { id: 'palette.all', es: 'Buscar en todo', en: 'Search everywhere', key: 'Shift Shift', run: palette('all') },
  { id: 'palette.files', es: 'Ir a un archivo', en: 'Go to file', key: 'Ctrl+P', run: palette('files') },
  { id: 'palette.commands', es: 'Todos los comandos', en: 'All commands', key: 'Ctrl+Shift+P', run: palette('commands') },
  { id: 'palette.symbols', es: 'Ir a un símbolo', en: 'Go to symbol', key: 'Ctrl+Shift+O', run: palette('symbols') },
  { id: 'palette.line', es: 'Ir a una línea', en: 'Go to line', key: 'Ctrl+G', run: palette('line'), when: file },
  { id: 'theme.pick', es: 'Cambiar tema', en: 'Change theme', key: 'Ctrl+K T', run: palette('themes') },
  { id: 'file.new', es: 'Archivo nuevo', en: 'New file', key: 'Ctrl+N', run: () => newFile() },
  { id: 'file.open', es: 'Abrir archivo', en: 'Open file', key: 'Ctrl+O', run: async () => { const p = await api.pickFile(); if (p) void open(p) } },
  { id: 'folder.open', es: 'Abrir carpeta', en: 'Open folder', key: 'Ctrl+K O', run: () => openFolder() },
  { id: 'file.save', es: 'Guardar', en: 'Save', key: 'Ctrl+S', run: () => save(), when: file },
  { id: 'file.saveAs', es: 'Guardar como', en: 'Save as', key: 'Ctrl+Shift+S', run: () => saveAs(), when: file },
  { id: 'file.saveAll', es: 'Guardar todo', en: 'Save all', key: 'Ctrl+K S', run: () => saveAll() },
  { id: 'file.compare', es: 'Comparar con lo guardado', en: 'Compare with saved', run: compareSaved, when: file },
  { id: 'file.reveal', es: 'Mostrar en el explorador de Windows', en: 'Show in file manager', run: () => activeDoc() && api.reveal(activeDoc()!.path), when: file },
  { id: 'tab.close', es: 'Cerrar pestaña', en: 'Close tab', key: 'Ctrl+W', run: () => { const x = activeTab(); if (x) return close(x.id) } },
  { id: 'tab.closeAll', es: 'Cerrar todas las pestañas', en: 'Close all tabs', key: 'Ctrl+K W', run: () => closeWhere(x => !x.pinned) },
  { id: 'tab.reopen', es: 'Reabrir la última pestaña cerrada', en: 'Reopen last closed tab', key: 'Ctrl+Shift+T', run: reopen },
  { id: 'tab.next', es: 'Pestaña siguiente', en: 'Next tab', key: 'Ctrl+Tab', run: () => cycle(1) },
  { id: 'tab.prev', es: 'Pestaña anterior', en: 'Previous tab', key: 'Ctrl+Shift+Tab', run: () => cycle(-1) },
  { id: 'editor.split', es: 'Dividir el editor', en: 'Split editor', key: 'Ctrl+\\', run: split },
  { id: 'run.file', es: 'Ejecutar', en: 'Run', key: 'F5', run: () => (dbg.get().state === 'stopped' ? control('continue') : runFile()) },
  { id: 'debug.start', es: 'Depurar', en: 'Debug', key: 'F6', run: () => { const p = activeTab()?.path; if (p) return debugStart(p) }, when: file },
  { id: 'debug.stop', es: 'Detener depuración', en: 'Stop debugging', key: 'Shift+F5', run: () => control('stop'), when: () => dbg.get().state !== 'idle' },
  { id: 'debug.next', es: 'Siguiente línea', en: 'Step over', key: 'F10', run: () => control('next'), when: () => dbg.get().state === 'stopped' },
  { id: 'debug.in', es: 'Entrar en la función', en: 'Step into', key: 'F11', run: () => control('stepIn'), when: () => dbg.get().state === 'stopped' },
  { id: 'debug.out', es: 'Salir de la función', en: 'Step out', key: 'Shift+F11', run: () => control('stepOut'), when: () => dbg.get().state === 'stopped' },
  { id: 'debug.breakpoint', es: 'Poner o quitar punto de pausa', en: 'Toggle breakpoint', key: 'F9', run: () => { const d = activeDoc(); const l = editor()?.getPosition()?.lineNumber; if (d && l) void toggleBreakpoint(d.path, l) }, when: file },
  { id: 'preview', es: 'Vista previa', en: 'Preview', key: 'Ctrl+Shift+V', run: () => preview(), when: () => /\.(html?|md|markdown|svg)$/i.test(activeTab()?.path ?? '') },
  { id: 'view.files', es: 'Archivos', en: 'Files', key: 'Ctrl+Shift+E', run: side('files') },
  { id: 'view.search', es: 'Buscar en los archivos', en: 'Search in files', key: 'Ctrl+Shift+F', run: () => { set({ side: 'search', sideOpen: true, zen: false }); setTimeout(() => document.querySelector<HTMLInputElement>('.search-input')?.select(), 50) } },
  { id: 'view.git', es: 'Git', en: 'Git', key: 'Ctrl+Shift+G', run: side('git') },
  { id: 'view.debug', es: 'Panel de depuración', en: 'Debug panel', key: 'Ctrl+Shift+D', run: side('debug') },
  { id: 'view.outline', es: 'Estructura del archivo', en: 'File outline', run: side('outline') },
  { id: 'view.tools', es: 'Herramientas instaladas', en: 'Installed tools', run: side('tools') },
  { id: 'view.side', es: 'Mostrar u ocultar el panel lateral', en: 'Toggle side panel', key: 'Ctrl+B', run: () => set(s => ({ sideOpen: !s.sideOpen })) },
  { id: 'view.terminal', es: 'Mostrar u ocultar la terminal', en: 'Toggle terminal', key: 'Ctrl+`', run: () => { const s = get(); if (s.bottomOpen && s.bottom === 'terminal') { set({ bottomOpen: false }); editor()?.focus() } else if (s.terms.length) set({ bottomOpen: true, bottom: 'terminal' }); else void newTerm() } },
  { id: 'terminal.new', es: 'Terminal nueva', en: 'New terminal', key: 'Ctrl+Shift+`', run: () => newTerm() },
  { id: 'terminal.close', es: 'Cerrar la terminal activa', en: 'Close active terminal', run: () => get().term && closeTerm(get().term) },
  { id: 'view.problems', es: 'Problemas', en: 'Problems', key: 'Ctrl+Shift+M', run: () => set(s => ({ bottom: 'problems', bottomOpen: !(s.bottomOpen && s.bottom === 'problems') })) },
  { id: 'view.zen', es: 'Modo concentración', en: 'Focus mode', key: 'Ctrl+K Z', run: () => set(s => ({ zen: !s.zen })) },
  { id: 'view.fullscreen', es: 'Pantalla completa', en: 'Full screen', key: 'Alt+Enter', run: () => api.fullscreen() },
  { id: 'view.home', es: 'Inicio', en: 'Home', run: openHome },
  { id: 'zoom.in', es: 'Acercar', en: 'Zoom in', key: 'Ctrl+=', run: () => change({ zoom: Math.min(settings().zoom + 0.5, 4) }) },
  { id: 'zoom.out', es: 'Alejar', en: 'Zoom out', key: 'Ctrl+-', run: () => change({ zoom: Math.max(settings().zoom - 0.5, -3) }) },
  { id: 'zoom.reset', es: 'Tamaño normal', en: 'Reset zoom', key: 'Ctrl+0', run: () => change({ zoom: 0 }) },
  { id: 'ai.toggle', es: 'Abrir o cerrar la IA', en: 'Toggle AI', key: 'Ctrl+L', run: () => { set(s => ({ ai: !s.ai })); setTimeout(() => document.querySelector<HTMLTextAreaElement>('.ai-input')?.focus(), 60) } },
  { id: 'ai.inline', es: 'Pedir un cambio a la IA aquí', en: 'Ask the AI for a change here', key: 'Ctrl+I', run: () => inline.start(), when: file },
  { id: 'ai.explain', es: 'IA: explicar el código', en: 'AI: explain code', run: quick.explain, when: file },
  { id: 'ai.fix', es: 'IA: corregir errores', en: 'AI: fix bugs', run: quick.fix, when: file },
  { id: 'ai.tests', es: 'IA: escribir pruebas', en: 'AI: write tests', run: quick.tests, when: file },
  { id: 'ai.review', es: 'IA: revisar el código', en: 'AI: review code', run: quick.review, when: file },
  { id: 'ai.new', es: 'IA: conversación nueva', en: 'AI: new conversation', run: () => { clearChat(); set({ ai: true }) } },
  { id: 'ai.agent', es: 'IA: cambiar entre preguntar y agente', en: 'AI: switch between ask and agent', run: () => { chat.set(s => ({ mode: s.mode === 'ask' ? 'agent' : 'ask' })); set({ ai: true }) } },
  { id: 'code.format', es: 'Dar formato al archivo', en: 'Format file', key: 'Shift+Alt+F', run: format, when: file },
  { id: 'code.definition', es: 'Ir a la definición', en: 'Go to definition', key: 'F12', run: act('editor.action.revealDefinition'), when: file },
  { id: 'code.peek', es: 'Ver la definición aquí mismo', en: 'Peek definition', key: 'Alt+F12', run: act('editor.action.peekDefinition'), when: file },
  { id: 'code.references', es: 'Buscar usos', en: 'Find references', key: 'Shift+F12', run: act('editor.action.goToReferences'), when: file },
  { id: 'code.rename', es: 'Cambiar nombre del símbolo', en: 'Rename symbol', key: 'F2', run: act('editor.action.rename'), when: () => file() && !!document.activeElement?.closest('.monaco-editor') },
  { id: 'code.fix', es: 'Arreglos rápidos', en: 'Quick fixes', key: 'Ctrl+.', run: act('editor.action.quickFix'), when: file },
  { id: 'code.comment', es: 'Comentar o descomentar', en: 'Toggle comment', key: 'Ctrl+/', run: act('editor.action.commentLine'), when: file },
  { id: 'code.next', es: 'Problema siguiente', en: 'Next problem', key: 'F8', run: act('editor.action.marker.nextInFiles'), when: file },
  { id: 'code.fold', es: 'Plegar todo', en: 'Fold all', run: act('editor.foldAll'), when: file },
  { id: 'code.unfold', es: 'Desplegar todo', en: 'Unfold all', run: act('editor.unfoldAll'), when: file },
  { id: 'code.sort', es: 'Ordenar líneas', en: 'Sort lines', run: act('editor.action.sortLinesAscending'), when: file },
  { id: 'code.upper', es: 'Pasar a mayúsculas', en: 'Transform to uppercase', run: act('editor.action.transformToUppercase'), when: file },
  { id: 'code.lower', es: 'Pasar a minúsculas', en: 'Transform to lowercase', run: act('editor.action.transformToLowercase'), when: file },
  { id: 'code.wrap', es: 'Ajustar líneas largas', en: 'Toggle word wrap', key: 'Alt+Z', run: () => change({ wrap: !settings().wrap }) },
  { id: 'code.servers', es: 'Reiniciar la ayuda de código', en: 'Restart code intelligence', run: restartServers },
  { id: 'settings', es: 'Ajustes', en: 'Settings', key: 'Ctrl+,', run: () => openSettings() },
  { id: 'settings.keys', es: 'Atajos de teclado', en: 'Keyboard shortcuts', key: 'Ctrl+K Ctrl+S', run: () => openSettings('keys') },
  { id: 'settings.vim', es: 'Activar o desactivar Vim', en: 'Toggle Vim', run: () => change({ vim: !settings().vim }) },
  { id: 'settings.mode', es: 'Cambiar entre modo simple y completo', en: 'Switch between simple and full mode', run: () => change({ mode: settings().mode === 'simple' ? 'full' : 'simple' }) },
  { id: 'settings.lang', es: 'Change language to English', en: 'Cambiar idioma a español', run: () => change({ lang: settings().lang === 'es' ? 'en' : 'es' }) },
  { id: 'tour', es: 'Ver el recorrido', en: 'Take the tour', run: () => set({ tour: 0 }) },
  { id: 'devtools', es: 'Herramientas de desarrollo de Telar', en: 'Telar developer tools', run: () => api.devtools() }
]

const PRESETS: Record<string, Record<string, string>> = {
  vscode: {},
  jetbrains: { 'palette.files': 'Ctrl+Shift+N', 'file.new': 'Ctrl+N', 'palette.commands': 'Ctrl+Shift+A', 'palette.symbols': 'Ctrl+F12', 'run.file': 'Shift+F10', 'debug.start': 'Shift+F9', 'debug.breakpoint': 'Ctrl+F8', 'debug.next': 'F8', 'debug.in': 'F7', 'debug.out': 'Shift+F8', 'debug.stop': 'Ctrl+F2', 'code.format': 'Ctrl+Alt+L', 'code.definition': 'Ctrl+B', 'code.references': 'Alt+F7', 'code.rename': 'Shift+F6', 'code.fix': 'Alt+Enter', 'view.fullscreen': 'F11', 'code.next': 'F2', 'view.terminal': 'Alt+F12', 'code.peek': '', 'view.side': 'Alt+1', 'tab.close': 'Ctrl+F4', 'preview': '' },
  sublime: { 'palette.symbols': 'Ctrl+R', 'run.file': 'Ctrl+B', 'view.side': 'Ctrl+K Ctrl+B', 'view.fullscreen': 'F11', 'debug.in': 'F7', 'ai.toggle': 'Ctrl+Shift+L' }
}
export const keyOf = (id: string) => settings().keys[id] ?? PRESETS[settings().keymap]?.[id] ?? commands.find(c => c.id === id)?.key ?? ''
export const title = (c: Command) => t(c.es, c.en)
export const run = (id: string) => { const c = commands.find(x => x.id === id); if (c && (!c.when || c.when())) return c.run() }

export const chordOf = (e: KeyboardEvent) => {
  if (['Control', 'Shift', 'Alt', 'Meta', 'AltGraph'].includes(e.key)) return ''
  const codes: Record<string, string> = { Backquote: '`', Equal: '=', Minus: '-', Backslash: '\\', Comma: ',', Period: '.', Slash: '/', NumpadAdd: '=', NumpadSubtract: '-' }
  const k = codes[e.code] ?? (/^Key[A-Z]$/.test(e.code) ? e.code[3] : /^Digit\d$/.test(e.code) ? e.code[5] : e.key.length === 1 ? e.key.toUpperCase() : e.key)
  return [e.ctrlKey || e.metaKey ? 'Ctrl' : '', e.altKey ? 'Alt' : '', e.shiftKey ? 'Shift' : '', k].filter(Boolean).join('+')
}
const canon = (k: string) => k.split(' ').map(c => { const p = c.split('+'); const last = p.pop() || '+'; return [...['Ctrl', 'Alt', 'Shift'].filter(m => p.includes(m)), last].join('+') }).join(' ')
let prefix = ''
let prefixTimer = 0
let shiftAt = 0
let onlyShift = false
export const capturing = { on: false }
export function installKeys() {
  addEventListener('keydown', e => {
    if (capturing.on) return
    onlyShift = e.key === 'Shift' && !e.ctrlKey && !e.altKey && !e.repeat
    const chord = chordOf(e)
    if (!chord || e.isComposing) return
    if (get().dialog || (get().palette && !prefix && !chord.startsWith('Ctrl'))) return
    const full = prefix ? `${prefix} ${chord}` : chord
    const all = commands.map(c => ({ c, k: canon(keyOf(c.id)) })).filter(x => x.k)
    const loose = prefix && chord.startsWith('Ctrl+') ? `${prefix} ${chord.slice(5)}` : ''
    const hit = all.find(x => (x.k === full || x.k === loose) && (!x.c.when || x.c.when()))
    const inTerm = (document.activeElement as HTMLElement | null)?.closest('.term-host')
    if (inTerm && !/^(Ctrl\+(`|Tab|Shift|P$|,|=|-|0)|F\d|Shift\+F|Alt\+)/.test(full)) return
    if (hit) { e.preventDefault(); e.stopPropagation(); prefix = ''; void hit.c.run(); return }
    if (prefix) { prefix = ''; e.preventDefault(); e.stopPropagation(); return }
    if (all.some(x => x.k.startsWith(full + ' '))) { prefix = full; clearTimeout(prefixTimer); prefixTimer = window.setTimeout(() => { prefix = '' }, 1800); e.preventDefault(); e.stopPropagation() }
  }, true)
  addEventListener('keyup', e => {
    if (e.key !== 'Shift' || !onlyShift || capturing.on) { if (e.key !== 'Shift') shiftAt = 0; return }
    if (keyOf('palette.all') === 'Shift Shift' && Date.now() - shiftAt < 320) { shiftAt = 0; void run('palette.all') } else shiftAt = Date.now()
  }, true)
}
