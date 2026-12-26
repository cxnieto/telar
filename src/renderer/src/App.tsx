import { memo, useEffect, useRef, useState } from 'react'
import { change, openFolder, runFile, runTarget, trustFolder } from './actions'
import { AiPanel } from './aipanel'
import { api } from './api'
import { keyOf, run } from './commands'
import { dbg } from './dap'
import { activeDoc, closeWhere, open } from './docs'
import { Group, languageMenu, Thread } from './editor'
import { Loom } from './home'
import { langName, projectTargets, serverLabel } from './langs'
import { Palette } from './palette'
import { BottomPanel, Debug, Files, Git, Outline, Search, Tools } from './panels'
import { activeTab, dismiss, get, set, t, use, type MenuItem, type Side } from './store'
import { Btn, Icon, menu, Overlay, Resizer } from './ui'

function Menu() {
  const m = use(s => s.menu)!
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState({ left: m.x, top: m.y })
  useEffect(() => {
    const r = ref.current!.getBoundingClientRect()
    setPos({ left: Math.max(6, Math.min(m.x, innerWidth - r.width - 8)), top: Math.max(6, Math.min(m.y, innerHeight - r.height - 8)) })
    const old = document.activeElement as HTMLElement | null
    ref.current!.querySelector<HTMLElement>('button:not(:disabled)')?.focus()
    const off = (e: Event) => { if (!ref.current?.contains(e.target as Node)) set({ menu: null }) }
    addEventListener('pointerdown', off, true)
    addEventListener('blur', off)
    return () => { removeEventListener('pointerdown', off, true); removeEventListener('blur', off); if (document.activeElement === document.body) old?.focus?.() }
  }, [m])
  return <div className="menu" role="menu" ref={ref} style={pos} onKeyDown={e => {
    e.stopPropagation()
    if (e.key === 'Escape') set({ menu: null })
    const d = { ArrowDown: 1, ArrowUp: -1 }[e.key]
    if (!d) return
    e.preventDefault()
    const b = [...ref.current!.querySelectorAll<HTMLElement>('button:not(:disabled)')]
    b[(b.indexOf(document.activeElement as HTMLElement) + d + b.length) % b.length]?.focus()
  }}>{m.items.map((i, n) => i.label ? <button key={n} role="menuitem" disabled={i.disabled} className={i.danger ? 'danger' : ''} onClick={() => { set({ menu: null }); i.run?.() }}><span>{i.label}</span>{i.key && <kbd>{i.key}</kbd>}</button> : <hr key={n} />)}</div>
}
function DialogBox() {
  const d = use(s => s.dialog)!
  const [v, setV] = useState(d.input ?? '')
  const ok = d.buttons.at(-1)!
  return <Overlay onClose={() => d.resolve({ value: '', input: '' })}><form className="dialog" role="alertdialog" aria-labelledby="dlg" onSubmit={e => { e.preventDefault(); d.resolve({ value: ok.value, input: v }) }}><h2 id="dlg">{d.title}</h2>{d.text && <p>{d.text}</p>}{d.input !== undefined && <input autoFocus aria-label={d.title} value={v} onFocus={e => e.target.select()} onChange={e => setV(e.target.value)} />}<div className="dlg-foot">{d.buttons.map(b => <button key={b.label} type={b === ok ? 'submit' : 'button'} autoFocus={b === ok && d.input === undefined} className={b.danger ? 'danger' : b === ok ? 'primary' : ''} onClick={b === ok ? undefined : () => d.resolve({ value: b.value, input: v })}>{b.label}</button>)}</div></form></Overlay>
}

function TitleBar() {
  const name = use(s => s.name)
  const ai = use(s => s.ai)
  const win = use(s => s.platform === 'win32')
  const mac = use(s => s.platform === 'darwin')
  const live = use(s => s.terms.find(x => x.kind === 'run' && x.state === 'live')?.id ?? '')
  const tab = use(activeTab)
  const c = (id: string, label: string): MenuItem => ({ label, key: keyOf(id), run: () => void run(id) })
  const menus: [string, () => MenuItem[]][] = [
    [t('Archivo', 'File'), () => [c('file.new', t('Archivo nuevo', 'New file')), c('file.open', t('Abrir archivo', 'Open file')), c('folder.open', t('Abrir carpeta', 'Open folder')), { label: t('Cerrar carpeta', 'Close folder'), disabled: !get().root, run: async () => { closeWhere(x => !x.path.startsWith('untitled:')); await api.closeFolder(); set({ root: '', name: '', trusted: false, git: { repo: false, branch: '', ahead: 0, behind: 0, upstream: '', files: [] } }); void run('view.home') } }, {}, c('file.save', t('Guardar', 'Save')), c('file.saveAs', t('Guardar como', 'Save as')), c('file.saveAll', t('Guardar todo', 'Save all')), {}, c('settings', t('Ajustes', 'Settings')), { label: t('Salir', 'Quit'), run: () => void api.windowAction('close') }]],
    [t('Editar', 'Edit'), () => [{ label: t('Deshacer', 'Undo'), key: 'Ctrl+Z', run: () => edit('undo') }, { label: t('Rehacer', 'Redo'), key: 'Ctrl+Y', run: () => edit('redo') }, {}, { label: t('Buscar en el archivo', 'Find in file'), key: 'Ctrl+F', run: () => edit('actions.find') }, { label: t('Reemplazar en el archivo', 'Replace in file'), key: 'Ctrl+H', run: () => edit('editor.action.startFindReplaceAction') }, c('view.search', t('Buscar en los archivos', 'Search in files')), {}, c('code.comment', t('Comentar', 'Toggle comment')), c('code.format', t('Dar formato', 'Format')), { label: t('Seleccionar la siguiente igual', 'Select next match'), key: 'Ctrl+D', run: () => edit('editor.action.addSelectionToNextFindMatch') }]],
    [t('Ir', 'Go'), () => [c('palette.all', t('Buscar en todo', 'Search everywhere')), c('palette.files', t('Archivo', 'File')), c('palette.symbols', t('Símbolo', 'Symbol')), c('palette.line', t('Línea', 'Line')), {}, c('code.definition', t('Definición', 'Definition')), c('code.references', t('Usos', 'References')), c('code.next', t('Problema siguiente', 'Next problem'))]],
    [t('Ver', 'View'), () => [c('palette.commands', t('Todos los comandos', 'All commands')), {}, c('view.side', t('Panel lateral', 'Side panel')), c('view.terminal', t('Terminal', 'Terminal')), c('view.problems', t('Problemas', 'Problems')), c('ai.toggle', t('IA', 'AI')), {}, c('editor.split', t('Dividir editor', 'Split editor')), c('view.zen', t('Modo concentración', 'Focus mode')), c('view.fullscreen', t('Pantalla completa', 'Full screen')), {}, c('theme.pick', t('Cambiar tema', 'Change theme')), c('zoom.in', t('Acercar', 'Zoom in')), c('zoom.out', t('Alejar', 'Zoom out'))]]
  ]
  const targets = async (e: React.MouseEvent) => { const r = e.currentTarget.getBoundingClientRect(); const l = await projectTargets().catch(() => []); menu({ clientX: r.right - 230, clientY: r.bottom + 5 }, [c('run.file', t('Ejecutar este archivo', 'Run this file')), c('debug.start', t('Depurar este archivo', 'Debug this file')), ...(l.length ? [{}, ...l.map(x => ({ label: x.label, run: () => void runTarget(x) }))] : [])]) }
  return (
    <header className={`title ${win ? 'win' : ''} ${mac ? 'mac' : ''}`}>
      <button className="mark" aria-label={t('Inicio', 'Home')} title={t('Inicio', 'Home')} onClick={() => void run('view.home')}><svg viewBox="0 0 24 24" width="19" height="19" aria-hidden="true"><path d="M5 3v18M10 3v18M15 3v18M20 3v18" stroke="currentColor" strokeWidth="1.5" opacity=".5" /><path d="M2 8h5c2 0 1 0 3 0M12 8h6M2 16h11M17 16h5M7 12h6M17 12h5" stroke="var(--accent)" strokeWidth="2.6" strokeLinecap="round" /></svg></button>
      <nav aria-label={t('Menú', 'Menu')}>{menus.map(([n, items]) => <button key={n} aria-haspopup="menu" onClick={e => { const r = e.currentTarget.getBoundingClientRect(); menu({ clientX: r.left, clientY: r.bottom + 3 }, items()) }}>{n}</button>)}</nav>
      <button className="search-pill" onClick={() => void run('palette.all')}><Icon n="search" s={14} /><span>{name ? t(`Buscar en ${name}`, `Search ${name}`) : t('Buscar', 'Search')}</span><kbd>{keyOf('palette.all')}</kbd></button>
      <div className="title-end">
        <div className="run-split">{live ? <button className="stop" onClick={() => void api.termKill(live)}><Icon n="stop" s={12} />{t('Detener', 'Stop')}</button> : <button onClick={() => void runFile()} disabled={tab?.kind !== 'file' && tab?.kind !== 'preview'} title={`${t('Ejecutar', 'Run')} (${keyOf('run.file')})`}><Icon n="play" s={12} />{t('Ejecutar', 'Run')}</button>}<button aria-label={t('Más formas de ejecutar', 'More ways to run')} onClick={e => void targets(e)}><Icon n="down" s={13} /></button></div>
        <Btn icon="ai" label={`${t('IA', 'AI')} (${keyOf('ai.toggle')})`} on={ai} onClick={() => void run('ai.toggle')} />
        {!win && !mac && <><Btn icon="minus" label={t('Minimizar', 'Minimize')} onClick={() => void api.windowAction('min')} /><Btn icon="zen" label={t('Maximizar', 'Maximize')} onClick={() => void api.windowAction('max')} /><Btn icon="close" label={t('Cerrar', 'Close')} onClick={() => void api.windowAction('close')} /></>}
      </div>
    </header>
  )
}
const edit = (id: string) => { void import('./docs').then(d => { const e = d.editor(); e?.focus(); e?.trigger('menu', id, null) }) }

const RAIL: [Side, string, string, string, boolean][] = [['files', 'files', 'Archivos', 'Files', true], ['search', 'search', 'Buscar', 'Search', true], ['git', 'git', 'Git', 'Git', false], ['debug', 'debug', 'Ejecutar', 'Run', false], ['outline', 'outline', 'Estructura', 'Outline', false], ['tools', 'tools', 'Instalado', 'Installed', true]]
function Rail() {
  const side = use(s => s.side)
  const isOpen = use(s => s.sideOpen)
  const simple = use(s => s.settings.mode === 'simple')
  const n = use(s => s.git.files.length)
  return <nav className="rail" aria-label={t('Paneles', 'Panels')}>{RAIL.filter(r => !simple || r[4]).map(([id, icon, es, en]) => <button key={id} aria-pressed={isOpen && side === id} className={isOpen && side === id ? 'on' : ''} title={keyOf(`view.${id}`)} onClick={() => set({ side: id, sideOpen: !(isOpen && side === id) })}><Icon n={icon} s={20} /><span>{t(es, en)}</span>{id === 'git' && n > 0 && <b>{n > 99 ? '99+' : n}</b>}</button>)}<span className="grow" /><button onClick={() => void run('settings')} title={keyOf('settings')}><Icon n="settings" s={20} /><span>{t('Ajustes', 'Settings')}</span></button></nav>
}

function StatusBar() {
  const s = use(x => x.cursor)
  const g = use(x => x.git)
  const lang = use(x => x.langId)
  const problems = use(x => x.problems)
  const srv = use(x => x.servers)
  const set0 = use(x => x.settings)
  const tab = use(activeTab)
  const d = tab?.kind === 'file' ? activeDoc() : undefined
  const e = problems.filter(p => p.severity === 'error').length
  const w = problems.length - e
  const state = dbg.use(x => x.state)
  const sv = lang && srv[serverLabel(lang)]
  const enc: Record<string, string> = { utf8: 'UTF-8', utf8bom: 'UTF-8 BOM', utf16le: 'UTF-16', windows1252: 'Windows-1252' }
  return (
    <footer className={`status ${state !== 'idle' ? 'debugging' : ''}`}>
      {g.repo && <button onClick={() => set({ side: 'git', sideOpen: true })}><Icon n="branch" s={13} />{g.branch}{g.ahead > 0 && ` ↑${g.ahead}`}{g.behind > 0 && ` ↓${g.behind}`}</button>}
      <button onClick={() => void run('view.problems')} aria-label={t(`${e} errores, ${w} avisos`, `${e} errors, ${w} warnings`)}><i className={`error ${e ? '' : 'zero'}`} />{e}<i className={`warning ${w ? '' : 'zero'}`} />{w}</button>
      <span className="grow" />
      {d && <>
        <button onClick={() => void run('palette.line')}>{t('Lín', 'Ln')} {s.line}, {t('col', 'col')} {s.col}{s.sel > 0 && ` (${s.sel})`}</button>
        {set0.mode === 'full' && <><button onClick={x => menu(x, [2, 4, 8].map(n => ({ label: t(`${n} espacios`, `${n} spaces`), run: () => { d.model.updateOptions({ tabSize: n, insertSpaces: true }); change({ tabSize: n }) } })))}>{d.model.getOptions().insertSpaces ? t('Espacios', 'Spaces') : t('Tabs', 'Tabs')}: {d.model.getOptions().tabSize}</button>
          <button onClick={x => menu(x, Object.entries(enc).map(([id, n]) => ({ label: t(`Guardar en ${n}`, `Save as ${n}`), run: async () => { d.encoding = id; const { save } = await import('./docs'); await save(d); set({}) } })))}>{enc[d.encoding]}</button>
          <button onClick={() => { d.model.pushEOL(d.model.getEOL() === '\n' ? 1 : 0); set({}) }}>{d.model.getEOL() === '\n' ? 'LF' : 'CRLF'}</button></>}
        <button onClick={languageMenu}>{langName(lang)}{sv && <i className={`srv ${sv}`} title={{ ready: t('Ayuda de código lista', 'Code intelligence ready'), starting: t('Iniciando ayuda de código', 'Starting code intelligence'), missing: t('Falta el servidor de este lenguaje', 'The server for this language is missing'), failed: t('La ayuda de código falló', 'Code intelligence failed') }[sv]} />}</button>
      </>}
      <button onClick={() => void run('theme.pick')} aria-label={t('Cambiar tema', 'Change theme')} title={t('Cambiar tema', 'Change theme')}><Icon n="palette" s={13} /></button>
    </footer>
  )
}

const TOUR: [string, string, string, string, string][] = [
  ['.rail', 'Todo empieza aquí', 'Archivos, búsqueda, Git y lo que tienes instalado. Cada icono abre su panel y otro clic lo cierra.', 'It all starts here', 'Files, search, Git and what you have installed. Each icon opens its panel and another click closes it.'],
  ['.search-pill', 'Busca lo que sea', 'Pulsa Shift dos veces y escribe: archivos, funciones o cualquier comando. Si no sabes dónde está algo, búscalo aquí.', 'Search for anything', 'Press Shift twice and type: files, functions or any command. If you do not know where something is, look here.'],
  ['.run-split', 'Un botón ejecuta todo', 'Telar reconoce el lenguaje, compila si hace falta y abre la terminal. En HTML y Markdown abre la vista previa.', 'One button runs everything', 'Telar recognizes the language, compiles if needed and opens the terminal. For HTML and Markdown it opens the preview.'],
  ['.title-end > .btn', 'La IA, si la quieres', 'Pregunta por tu código o activa el agente. Funciona gratis con Ollama en tu PC, y siempre pide permiso antes de cambiar algo.', 'AI, if you want it', 'Ask about your code or turn on the agent. It works for free with Ollama on your PC, and always asks before changing anything.'],
  ['.status', 'El hilo guarda tu camino', 'Al abrir un archivo verás su hilo aquí encima: un nudo por cada guardado, ejecución o commit. Haz clic en uno para volver a ese momento.', 'The thread keeps your path', 'When you open a file you will see its thread above this bar: a knot for each save, run or commit. Click one to go back to that moment.']
]
function Tour() {
  const n = use(s => s.tour)
  const [r, setR] = useState<DOMRect | null>(null)
  const step = TOUR[n]
  useEffect(() => { const f = () => setR(document.querySelector(step[0])?.getBoundingClientRect() ?? null); f(); addEventListener('resize', f); return () => removeEventListener('resize', f) }, [n])
  const end = () => { set({ tour: -1 }); change({ tourDone: true }) }
  if (!r) return null
  const below = r.top < innerHeight / 2
  const tall = r.height > innerHeight / 2
  const left = tall ? r.right + 18 : Math.max(16, Math.min(r.left + r.width / 2 - 170, innerWidth - 356))
  return <div className="tour" onKeyDown={e => { if (e.key === 'Escape') end() }}><div className="tour-hole" style={{ left: r.left - 5, top: r.top - 5, width: r.width + 10, height: r.height + 10 }} /><div className="tour-card" role="dialog" aria-labelledby="tour-t" style={{ left, ...(tall ? { top: innerHeight * 0.28 } : below ? { top: r.bottom + 18 } : { bottom: innerHeight - r.top + 18 }) }}><h2 id="tour-t">{t(step[1], step[3])}</h2><p>{t(step[2], step[4])}</p><div><span>{TOUR.map((_, i) => <i key={i} className={i <= n ? 'on' : ''} />)}</span><button onClick={end}>{t('Saltar', 'Skip')}</button><button className="primary" autoFocus key={n} onClick={() => (n + 1 < TOUR.length ? set({ tour: n + 1 }) : end())}>{n + 1 < TOUR.length ? t('Siguiente', 'Next') : t('Empezar', 'Start')}</button></div></div></div>
}

const Parts = { TitleBar: memo(TitleBar), Rail: memo(Rail), StatusBar: memo(StatusBar), Group: memo(Group), Thread: memo(Thread), Bottom: memo(BottomPanel), Ai: memo(AiPanel) }
const PANELS = { files: memo(Files), search: memo(Search), git: memo(Git), debug: memo(Debug), outline: memo(Outline), tools: memo(Tools) }

export function App() {
  const s = use(x => x)
  const [drop, setDrop] = useState(false)
  if (!s.ready) return <div className="boot"><span className="weaving" /></div>
  const Panel = PANELS[s.side]
  return (
    <div
      className={`app ${s.zen ? 'zen' : ''}`} key={s.settings.lang}
      onDragOver={e => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setDrop(true) } }} onDragLeave={e => { if (!e.relatedTarget) setDrop(false) }}
      onDrop={async e => { setDrop(false); if (!e.dataTransfer.files.length) return; e.preventDefault(); for (const f of e.dataTransfer.files) { const p = window.bridge.pathOf(f); if (await api.readDir(p).then(() => true, () => false)) await openFolder(p); else await open(p) } }}
    >
      <Parts.TitleBar />
      {s.root && !s.trusted && <div className="trust" role="status"><Icon n="lock" s={15} /><span>{t('Modo restringido: puedes leer y editar, pero no ejecutar nada de esta carpeta.', 'Restricted mode: you can read and edit, but not run anything from this folder.')}</span><button className="primary" onClick={() => void trustFolder()}>{t('Confiar en la carpeta', 'Trust the folder')}</button></div>}
      <div className="body">
        {!s.zen && <Parts.Rail />}
        {s.sideOpen && !s.zen && <><aside className="side" style={{ width: s.sideWidth }} aria-label={t('Panel lateral', 'Side panel')}><Panel key={s.side} /></aside><Resizer axis="x" value={s.sideWidth} min={180} max={620} apply={sideWidth => set({ sideWidth })} /></>}
        <main>
          <div className="groups">{s.groups.map((_, i) => <Parts.Group key={i} index={i} />)}{s.settings.ambientEditor && s.settings.ambient !== 'off' && <Loom quiet />}</div>
          {!s.zen && s.settings.mode === 'full' && <Parts.Thread />}
          {s.bottomOpen && !s.zen && <><Resizer axis="y" value={s.bottomHeight} min={110} max={Math.max(200, innerHeight - 260)} invert apply={bottomHeight => set({ bottomHeight })} /><div className="bottom-wrap" style={{ height: s.bottomHeight }}><Parts.Bottom /></div></>}
        </main>
        {s.ai && !s.zen && <><Resizer axis="x" value={s.aiWidth} min={290} max={760} invert apply={aiWidth => set({ aiWidth })} /><div className="ai-wrap" style={{ width: s.aiWidth }}><Parts.Ai /></div></>}
      </div>
      {!s.zen && <Parts.StatusBar />}
      {s.zen && <button className="zen-exit" onClick={() => set({ zen: false })}>{t('Salir del modo concentración', 'Leave focus mode')}</button>}
      {s.combo > 4 && <output className="combo" key={s.combo}>{s.combo}</output>}
      {drop && <div className="dropzone">{t('Suelta para abrir', 'Drop to open')}</div>}
      <div className="toasts" aria-live="polite">{s.toasts.map(x => <div key={x.id} className={`toast ${x.kind}`}><span>{x.text}</span>{x.action && <button onClick={() => { x.action!.run(); dismiss(x.id) }}>{x.action.label}</button>}<Btn icon="close" s={13} label={t('Cerrar aviso', 'Dismiss')} onClick={() => dismiss(x.id)} /></div>)}</div>
      {s.palette && <Palette key={s.palette.mode + s.palette.query} />}
      {s.menu && <Menu key={`${s.menu.x},${s.menu.y}`} />}
      {s.dialog && <DialogBox key={s.dialog.title} />}
      {s.tour >= 0 && <Tour />}
    </div>
  )
}
