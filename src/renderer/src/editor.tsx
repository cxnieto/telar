import { useEffect, useMemo, useRef, useState } from 'react'
import { preview, runFile, track } from './actions'
import { inlineEdit } from './ai'
import { api, message } from './api'
import { commands, inline, keyOf, run } from './commands'
import { dbg, debugStart, paintLine, toggleBreakpoint } from './dap'
import { activate, close, closeWhere, cycle, docs, editor, editors, isUntitled, moveTab, open, openDiff, patchTab, reload, save, split, views } from './docs'
import { typed } from './fx'
import { debuggable, langName } from './langs'
import { ensureLang, monaco } from './monaco'
import { ago, base, confirm, dirname, get, join, rel, set, settings, t, toast, use, type Tab } from './store'
import { Badge, Btn, Icon, menu } from './ui'
import { Csv, HttpView, Preview, Unsupported } from './viewers'
import { Notebook } from './notebook'
import { Home } from './home'
import { SettingsView } from './settings'
import type { GitCommit } from '../../shared/types'

const options = (): monaco.editor.IEditorOptions & monaco.editor.IGlobalEditorOptions => {
  const s = settings()
  const simple = s.mode === 'simple'
  return {
    fontFamily: `"${s.font}", Consolas, monospace`, fontSize: s.fontSize, lineHeight: s.lineHeight, fontLigatures: s.ligatures, wordWrap: s.wrap ? 'on' : 'off', minimap: { enabled: s.minimap && !simple, renderCharacters: false, maxColumn: 90 }, stickyScroll: { enabled: s.sticky && !simple },
    renderWhitespace: s.whitespace ? 'all' : 'selection', lineNumbers: s.lineNumbers, cursorStyle: s.cursor, cursorSmoothCaretAnimation: s.smoothCursor && s.motion === 'full' ? 'on' : 'off', cursorBlinking: s.motion === 'full' ? 'smooth' : 'solid', smoothScrolling: s.motion === 'full'
  }
}
const base0: monaco.editor.IStandaloneEditorConstructionOptions = {
  theme: 'telar', automaticLayout: true, glyphMargin: true, padding: { top: 12, bottom: 80 }, bracketPairColorization: { enabled: true }, guides: { bracketPairs: 'active', indentation: true }, scrollBeyondLastLine: true, linkedEditing: true, fixedOverflowWidgets: true, inlineSuggest: { enabled: true }, suggest: { preview: true, showStatusBar: true }, quickSuggestions: { other: true, strings: false, comments: false }, mouseWheelZoom: true, multiCursorModifier: 'alt', occurrencesHighlight: 'singleFile', renderLineHighlight: 'all', overviewRulerBorder: false, scrollbar: { verticalScrollbarSize: 11, horizontalScrollbarSize: 11, useShadows: false }, unicodeHighlight: { ambiguousCharacters: false }, accessibilitySupport: 'auto', stickyTabStops: true, dropIntoEditor: { enabled: false }, contextmenu: false
}

function InlineAi({ at, onClose }: { at: { top: number; left: number; range: monaco.Range }; onClose: () => void }) {
  const [state, setState] = useState<'ask' | 'busy' | 'review'>('ask')
  const [error, setError] = useState('')
  const result = useRef<{ accept: () => void; reject: () => void } | null>(null)
  const go = async (text: string) => {
    setState('busy')
    setError('')
    try { result.current = await inlineEdit(text, at.range); if (result.current) setState('review'); else onClose() } catch (e) { const m = message(e); if (m.includes('ABORTED')) onClose(); else { setError(m); setState('ask') } }
  }
  const end = (ok: boolean) => { ok ? result.current?.accept() : result.current?.reject(); onClose(); editor()?.focus() }
  return (
    <div className="inline-ai" style={{ top: at.top, left: at.left }} onKeyDown={e => { if (e.key === 'Escape') { state === 'review' ? end(false) : state === 'busy' ? void api.aiStop('inline') : (onClose(), editor()?.focus()) } if (state === 'review' && e.key === 'Enter') { e.preventDefault(); end(true) } }}>
      <Icon n="ai" />
      {state === 'review' ? <>
        <span>{t('Revisa el cambio', 'Review the change')}</span>
        <button autoFocus className="primary" onClick={() => end(true)}>{t('Aceptar', 'Accept')} <kbd>Enter</kbd></button>
        <button onClick={() => end(false)}>{t('Descartar', 'Discard')} <kbd>Esc</kbd></button>
      </> : <>
        <input autoFocus disabled={state === 'busy'} aria-label={t('Qué cambio quieres', 'What change do you want')} placeholder={t('Qué quieres cambiar aquí', 'What do you want to change here')} onKeyDown={e => { if (e.key === 'Enter' && e.currentTarget.value.trim()) { e.stopPropagation(); void go(e.currentTarget.value) } }} />
        {state === 'busy' && <span className="weaving" />}
      </>}
      {error && <em>{error}</em>}
    </div>
  )
}

function CodeEditor({ group, tab }: { group: number; tab: Tab }) {
  const host = useRef<HTMLDivElement>(null)
  const ed = useRef<monaco.editor.IStandaloneCodeEditor>(null)
  const status = useRef<HTMLDivElement>(null)
  const [ask, setAsk] = useState<{ top: number; left: number; range: monaco.Range } | null>(null)
  const s = use(x => x.settings)
  const path = tab.path
  const points = dbg.use(x => x.breakpoints[path])
  const git = use(x => x.git)

  useEffect(() => {
    const e = monaco.editor.create(host.current!, { ...base0, ...options(), model: null })
    ed.current = e
    editors.set(group, e)
    const glyph = e.createDecorationsCollection()
    const position = (p: monaco.IPosition) => { const v = e.getScrolledVisiblePosition(p); const r = host.current!.getBoundingClientRect(); return v && { x: r.left + v.left, y: r.top + v.top, top: v.top + v.height, left: v.left } }
    let blame = 0
    const blameMark = e.createDecorationsCollection()
    e.onDidFocusEditorText(() => { if (get().focus !== group) set({ focus: group }) })
    e.onDidBlurEditorText(() => { const d = [...docs.values()].find(x => x.model === e.getModel()); if (d && settings().autoSave === 'focus' && !d.untitled) void save(d, true) })
    e.onDidChangeCursorSelection(c => {
      const m = e.getModel()
      if (!m) return
      set({ cursor: { line: c.selection.positionLineNumber, col: c.selection.positionColumn, sel: m.getValueInRange(c.selection).length } })
      blameMark.clear()
      clearTimeout(blame)
      const d = [...docs.values()].find(x => x.model === m)
      if (!settings().blame || settings().mode === 'simple' || !d || d.untitled || !get().git.repo || tab.dirty) return
      const line = c.selection.positionLineNumber
      blame = window.setTimeout(async () => {
        const b = await api.gitBlame(d.path, line).catch(() => null)
        if (b && e.getModel() === m && e.getPosition()?.lineNumber === line && line <= m.getLineCount()) blameMark.set([{ range: new monaco.Range(line, m.getLineMaxColumn(line), line, m.getLineMaxColumn(line)), options: { after: { content: `    ${b.author}, ${ago(b.time)}: ${b.subject}`.slice(0, 110), inlineClassName: 'blame' }, showIfCollapsed: true } }])
      }, 600)
    })
    ;(e as unknown as { onDidType(f: (text: string) => void): void }).onDidType(text => {
      const p = e.getPosition()
      const at = p && position(p)
      if (!at || text === '\n') return
      const spans = document.elementFromPoint(at.x - 3, at.y + 6)
      typed(at.x, at.y, spans && spans.closest('.view-line') ? getComputedStyle(spans).color : getComputedStyle(document.documentElement).getPropertyValue('--accent'))
    })
    e.onMouseMove(m => { const on = m.target.type === monaco.editor.MouseTargetType.GUTTER_GLYPH_MARGIN && m.target.position; glyph.set(on ? [{ range: new monaco.Range(on.lineNumber, 1, on.lineNumber, 1), options: { glyphMarginClassName: 'bp ghost' } }] : []) })
    e.onMouseLeave(() => glyph.clear())
    e.onMouseDown(async m => {
      if (m.target.type !== monaco.editor.MouseTargetType.GUTTER_GLYPH_MARGIN || !m.target.position) return
      const d = [...docs.values()].find(x => x.model === e.getModel())
      const line = m.target.position.lineNumber
      if (!d) return
      if (!m.event.rightButton) { void toggleBreakpoint(d.path, line); return }
      const { prompt } = await import('./store')
      const c = await prompt(t(`Condición para pausar en la línea ${line}`, `Condition to pause at line ${line}`), dbg.get().breakpoints[d.path]?.find(b => b.line === line)?.condition ?? '', t('Guardar', 'Save'), t('Ejemplo: i == 10', 'Example: i == 10'))
      if (c) void toggleBreakpoint(d.path, line, c)
    })
    e.onContextMenu(m => {
      if (m.target.type === monaco.editor.MouseTargetType.GUTTER_GLYPH_MARGIN) return
      const item = (id: string, disabled = false) => { const c = commands.find(x => x.id === id)!; return { label: t(c.es, c.en), key: keyOf(id), run: () => void run(id), disabled } }
      const clip = (kind: 'cut' | 'copy' | 'paste') => async () => {
        e.focus()
        if (kind === 'paste') { const x = await navigator.clipboard.readText(); e.trigger('menu', 'type', { text: x }); return }
        const sel = e.getSelection()!
        await navigator.clipboard.writeText(e.getModel()!.getValueInRange(sel))
        if (kind === 'cut') e.executeEdits('menu', [{ range: sel, text: '' }])
      }
      const empty = e.getSelection()?.isEmpty() ?? true
      menu({ clientX: m.event.posx, clientY: m.event.posy, preventDefault: () => m.event.preventDefault() }, [
        { label: t('Cortar', 'Cut'), key: 'Ctrl+X', run: clip('cut'), disabled: empty }, { label: t('Copiar', 'Copy'), key: 'Ctrl+C', run: clip('copy'), disabled: empty }, { label: t('Pegar', 'Paste'), key: 'Ctrl+V', run: clip('paste') }, {},
        item('code.definition'), item('code.references'), { ...item('code.rename'), run: () => { e.focus(); void e.getAction('editor.action.rename')?.run() } }, item('code.fix'), item('code.format'), {}, item('ai.inline'), item('ai.explain'), item('ai.tests'), {}, item('run.file'), item('debug.start')
      ])
    })
    const openInline = () => {
      const sel = e.getSelection()
      const m = e.getModel()
      if (!sel || !m) return
      const range = sel.isEmpty() ? new monaco.Range(sel.startLineNumber, 1, sel.startLineNumber, m.getLineMaxColumn(sel.startLineNumber)) : new monaco.Range(sel.startLineNumber, 1, sel.endLineNumber, m.getLineMaxColumn(sel.endLineNumber))
      e.revealLineInCenterIfOutsideViewport(range.startLineNumber)
      const at = position({ lineNumber: range.startLineNumber, column: 1 })
      setAsk({ top: Math.max(6, (at?.top ?? 60) - 66), left: at?.left ?? 60, range })
    }
    ;(e as any).openInline = openInline
    inline.start = () => (editor() as any)?.openInline?.()
    return () => { views.set((e as any).path, e.saveViewState()); e.dispose(); if (editors.get(group) === e) editors.delete(group) }
  }, [group])

  useEffect(() => {
    const e = ed.current!
    const d = docs.get(path)
    if (!d) return
    const prev = (e as any).path
    if (prev && prev !== path && docs.has(prev)) views.set(prev, e.saveViewState())
    ;(e as any).path = path
    if (e.getModel() !== d.model) { e.setModel(d.model); const v = views.get(path); if (v) e.restoreViewState(v) }
    setAsk(null)
    paintLine()
    if (get().focus === group) { set({ langId: d.model.getLanguageId() }); if (!get().palette && !document.activeElement?.matches('input,textarea')) e.focus() }
  }, [path, group])
  useEffect(() => { ed.current?.updateOptions(options()) }, [s])
  useEffect(() => {
    if (!s.vim) return
    let vim: { dispose(): void } | null = null
    let dead = false
    void import('monaco-vim').then(m => { if (!dead) vim = (m as any).initVimMode(ed.current!, status.current!) })
    return () => { dead = true; vim?.dispose(); if (status.current) status.current.textContent = '' }
  }, [s.vim, group])
  useEffect(() => {
    const c = ed.current!.createDecorationsCollection((points ?? []).map(b => ({ range: new monaco.Range(b.line, 1, b.line, 1), options: { glyphMarginClassName: b.condition ? 'bp cond' : 'bp', glyphMarginHoverMessage: { value: b.condition ? t(`Pausa si ${b.condition}`, `Pauses if ${b.condition}`) : t('Punto de pausa', 'Breakpoint') }, stickiness: 1 } })))
    return () => c.clear()
  }, [points, path])
  useEffect(() => {
    if (!git.repo || isUntitled(path)) return
    let c: monaco.editor.IEditorDecorationsCollection | null = null
    let dead = false
    void api.gitHunks(path).then(hunks => {
      if (dead || !ed.current?.getModel()) return
      c = ed.current.createDecorationsCollection(hunks.map((h: { oldCount: number; start: number; count: number }) => ({ range: new monaco.Range(Math.max(1, h.start), 1, Math.max(1, h.count ? h.start + h.count - 1 : h.start), 1), options: { linesDecorationsClassName: h.count === 0 ? 'git-del' : h.oldCount === 0 ? 'git-add' : 'git-mod', overviewRuler: { color: h.count === 0 ? '#e0607080' : h.oldCount === 0 ? '#70c07080' : '#70a0e080', position: 1 } } })))
    }).catch(() => undefined)
    return () => { dead = true; c?.clear() }
  }, [git, path])
  return <div className="code-wrap"><div className="code" ref={host} />{ask && <InlineAi at={ask} onClose={() => setAsk(null)} />}<div className="vim-status" ref={status} hidden={!s.vim} /></div>
}

function DiffView({ tab }: { tab: Tab }) {
  const host = useRef<HTMLDivElement>(null)
  const s = use(x => x.settings)
  const [side, setSide] = useState(true)
  const ed = useRef<monaco.editor.IStandaloneDiffEditor>(null)
  const d = tab.diff!
  const nav = (n: 'next' | 'previous') => ed.current?.goToDiff(n)
  useEffect(() => {
    const e = monaco.editor.createDiffEditor(host.current!, { ...base0, ...options(), glyphMargin: false, readOnly: !d.live, originalEditable: false, renderSideBySide: side, hideUnchangedRegions: { enabled: true }, useInlineViewWhenSpaceIsLimited: true } as any)
    ed.current = e
    ensureLang(d.lang)
    const a = monaco.editor.createModel(d.left, d.lang)
    const live = d.live ? docs.get(d.right)?.model : undefined
    const b = live ?? monaco.editor.createModel(d.live ? '' : d.right, d.lang)
    e.setModel({ original: a, modified: b })
    return () => { e.setModel(null); e.dispose(); a.dispose(); if (!live) b.dispose() }
  }, [d, side])
  useEffect(() => { ed.current?.updateOptions(options() as any) }, [s])
  return (
    <div className="diff">
      <div className="bar">
        <span className="grow">{d.live ? t('Izquierda: versión anterior. Derecha: la actual, se puede editar.', 'Left: earlier version. Right: current one, editable.') : t('Izquierda: antes. Derecha: después.', 'Left: before. Right: after.')}</span>
        <Btn icon="push" label={t('Cambio anterior', 'Previous change')} onClick={() => nav('previous')} /><Btn icon="pull" label={t('Cambio siguiente', 'Next change')} onClick={() => nav('next')} />
        <Btn icon="split" label={t('Lado a lado', 'Side by side')} on={side} onClick={() => setSide(!side)} />
        {d.live && docs.has(d.right) && <button onClick={async () => { const x = docs.get(d.right)!; if (await confirm(t('¿Volver a esta versión?', 'Go back to this version?'), t('El contenido actual queda guardado en el hilo, así que también lo puedes recuperar.', 'The current content stays in the thread, so you can recover it too.'), t('Volver a esta versión', 'Go back to this version'), false)) { await save(x, true); reload(x, d.left, x.mtime); x.saved = -1; await save(x, true); toast(t('Versión recuperada', 'Version restored'), 'ok') } }}>{t('Volver a esta versión', 'Go back to this version')}</button>}
      </div>
      <div className="code" ref={host} />
    </div>
  )
}

export function Thread() {
  const h = use(x => x.history)
  const git = use(x => x.git)
  const path = use(x => { const a = x.tabs[x.groups[x.focus]?.active]; return a?.kind === 'file' ? a.path : '' })
  const [log, setLog] = useState<GitCommit[]>([])
  useEffect(() => { void track(path) }, [path])
  useEffect(() => { let on = true; setLog([]); if (path && git.repo && !isUntitled(path)) void api.gitLog(path, 25).then(r => on && setLog(r)).catch(() => undefined); return () => { on = false } }, [path, git])
  const knots = useMemo(() => [
    ...(h.path === path ? h.items : []).map(i => ({ time: i.time, kind: i.kind as string, text: { save: i.note === 'original' ? t('Como estaba al abrirlo', 'As it was when opened') : t('Guardado', 'Saved'), ai: t('Cambio de la IA', 'AI change'), ok: t('Se ejecutó bien', 'Ran fine'), fail: t('Falló al ejecutar', 'Run failed') }[i.kind] + (i.note && i.note !== 'original' ? `: ${i.note}` : ''), open: () => api.historyText(path, i.hash) })),
    ...log.map(c => ({ time: c.time, kind: 'commit', text: `${c.subject} (${c.author})`, open: () => api.gitShow(c.hash, rel(path).replaceAll('\\', '/')) }))
  ].sort((a, b) => a.time - b.time).slice(-48), [h, log, path])
  if (!path || isUntitled(path)) return null
  return (
    <div className="thread" aria-label={t('Hilo del archivo', 'File thread')}>
      <span className="thread-name">{t('Hilo', 'Thread')}</span>
      <div className="strand">
        {knots.map((k, i) => <button key={`${k.time}${i}`} className={`knot k-${k.kind}`} data-tip={`${k.text}\n${new Date(k.time).toLocaleString(settings().lang)}`} aria-label={`${k.text}, ${ago(k.time)}`} onClick={async () => { try { openDiff(`${base(path)} (${ago(k.time)})`, await k.open(), path) } catch (e) { toast(message(e), 'error') } }} />)}
        <span className="needle" />
      </div>
      {!knots.length && <span className="thread-hint">{t('Cada guardado, ejecución y cambio de la IA dejará un nudo aquí', 'Every save, run and AI change will leave a knot here')}</span>}
    </div>
  )
}

function Crumbs({ tab }: { tab: Tab }) {
  const p = rel(tab.path).split(/[\\/]/)
  const root = get().root
  const inside = rel(tab.path) !== tab.path
  return (
    <nav className="crumbs" aria-label={t('Ruta', 'Path')}>
      {p.map((x, i) => <button key={i} onClick={async e => {
        const r = e.currentTarget.getBoundingClientRect()
        const dir = i === p.length - 1 ? dirname(tab.path) : inside ? join(root, ...p.slice(0, i + 1)) : p.slice(0, i + 1).join(get().platform === 'win32' ? '\\' : '/') || '/'
        const list = await api.readDir(dir)
        menu({ clientX: r.left, clientY: r.bottom + 4 }, list.filter(f => !f.dir).slice(0, 40).map(f => ({ label: f.name, run: () => void open(f.path) })))
      }}>{x}</button>)}
    </nav>
  )
}

export function Group({ index }: { index: number }) {
  const g = use(s => s.groups[index])
  const tabs = use(s => s.tabs)
  const focus = use(s => s.focus)
  const busy = use(s => s.terms.some(x => x.kind === 'run' && x.state === 'live'))
  const [over, setOver] = useState('')
  const strip = useRef<HTMLDivElement>(null)
  useEffect(() => { strip.current?.querySelector('.tab.active')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }) }, [g?.active])
  if (!g) return null
  const tab = tabs[g.active]
  const rich = tab?.kind === 'file' && /\.(ipynb|csv|tsv|http|rest)$/i.test(tab.path)
  const drop = (e: React.DragEvent, before?: string) => {
    setOver('')
    const raw = e.dataTransfer.getData('telar/tab')
    if (raw) { e.preventDefault(); e.stopPropagation(); const [id, from] = JSON.parse(raw); if (id !== before) moveTab(id, from, index, before) }
  }
  return (
    <section className={`group ${focus === index ? 'focused' : ''}`} onPointerDownCapture={() => { if (get().focus !== index) set({ focus: index }) }}>
      <div className="tabs" ref={strip} role="tablist" onWheel={e => { strip.current!.scrollLeft += e.deltaY }} onDragOver={e => e.preventDefault()} onDrop={e => drop(e)}>
        {g.tabs.map(id => tabs[id] && (
          <div
            key={id} role="tab" tabIndex={g.active === id ? 0 : -1} aria-selected={g.active === id} draggable title={isUntitled(tabs[id].path) ? '' : tabs[id].path}
            className={`tab ${g.active === id ? 'active' : ''} ${tabs[id].dirty ? 'dirty' : ''} ${over === id ? 'over' : ''} ${tabs[id].pinned ? 'pinned' : ''}`}
            onDragStart={e => e.dataTransfer.setData('telar/tab', JSON.stringify([id, index]))} onDragOver={e => { e.preventDefault(); setOver(id) }} onDragLeave={() => setOver('')} onDrop={e => drop(e, id)}
            onClick={() => activate(id, index)} onAuxClick={e => { if (e.button === 1) void close(id, index) }}
            onKeyDown={e => { if (e.key === 'ArrowRight') cycle(1); if (e.key === 'ArrowLeft') cycle(-1); if (e.key === 'Delete') void close(id, index) }}
            onContextMenu={e => menu(e, [
              { label: t('Cerrar', 'Close'), run: () => void close(id, index) }, { label: t('Cerrar las otras', 'Close others'), run: () => closeWhere(x => x.id !== id && !x.pinned) }, { label: t('Cerrar todas', 'Close all'), run: () => closeWhere(x => !x.pinned) }, {},
              { label: tabs[id].pinned ? t('Soltar', 'Unpin') : t('Fijar', 'Pin'), run: () => patchTab(id, { pinned: !tabs[id].pinned }) }, { label: t('Dividir el editor', 'Split editor'), run: () => { activate(id, index); split() } }, {},
              { label: t('Copiar ruta', 'Copy path'), run: () => void navigator.clipboard.writeText(tabs[id].path) }, { label: t('Mostrar en el sistema', 'Show in system'), run: () => void api.reveal(tabs[id].path), disabled: isUntitled(tabs[id].path) || tabs[id].kind !== 'file' }
            ])}
          >
            {tabs[id].kind === 'file' ? <Badge path={tabs[id].path} /> : <Icon n={{ settings: 'settings', welcome: 'home', preview: 'eye', diff: 'split' }[tabs[id].kind as 'settings']} s={14} />}
            <span>{tabs[id].title}</span>
            {tabs[id].pinned ? <Icon n="pin" s={12} /> : <button className="x" tabIndex={-1} aria-label={t('Cerrar', 'Close')} onClick={e => { e.stopPropagation(); void close(id, index) }}><Icon n="close" s={13} /></button>}
          </div>
        ))}
        <span className="grow" />
      </div>
      {tab?.kind === 'file' && (
        <div className="bar">
          <Crumbs tab={tab} />
          {rich && <button onClick={() => patchTab(tab.id, { mode: tab.mode === 'rich' ? 'text' : 'rich' })}>{tab.mode === 'rich' ? t('Ver como texto', 'View as text') : t('Ver con formato', 'View formatted')}</button>}
          {/\.(html?|md|markdown|svg)$/i.test(tab.path) && <Btn icon="eye" label={`${t('Vista previa', 'Preview')} (${keyOf('preview')})`} onClick={() => void preview(tab.path)} />}
          {docs.has(tab.path) && debuggable(docs.get(tab.path)!.model.getLanguageId()) && <Btn icon="debug" label={`${t('Depurar', 'Debug')} (${keyOf('debug.start')})`} onClick={() => void debugStart(tab.path)} />}
          {!rich && <Btn icon="play" className="run" label={`${t('Ejecutar', 'Run')} (${keyOf('run.file')})`} disabled={busy} onClick={() => void runFile(tab.path)} />}
          <Btn icon="split" label={`${t('Dividir', 'Split')} (${keyOf('editor.split')})`} onClick={split} />
        </div>
      )}
      <div className="view" key={tab?.kind === 'file' && tab.mode !== 'rich' && docs.has(tab.path) ? 'code' : tab?.id ?? 'none'}>
        {!tab ? <div className="empty big"><strong>{t('Nada abierto', 'Nothing open')}</strong><p>{t('Elige un archivo o pulsa', 'Pick a file or press')} <kbd>{keyOf('palette.files')}</kbd></p></div>
          : tab.kind === 'welcome' ? <Home /> : tab.kind === 'settings' ? <SettingsView section={tab.path} /> : tab.kind === 'diff' ? <DiffView tab={tab} key={tab.id} /> : tab.kind === 'preview' ? <Preview path={tab.path} url={tab.url ?? ''} />
            : !docs.has(tab.path) ? <Unsupported path={tab.path} /> : tab.mode === 'rich' ? (/\.ipynb$/i.test(tab.path) ? <Notebook path={tab.path} /> : /\.(csv|tsv)$/i.test(tab.path) ? <Csv path={tab.path} /> : <HttpView path={tab.path} />) : <CodeEditor group={index} tab={tab} />}
      </div>
    </section>
  )
}
export const languageMenu = (e: React.MouseEvent) => {
  const d = docs.get(get().tabs[get().groups[get().focus].active]?.path ?? '')
  if (!d) return
  const ids = ['plaintext', 'python', 'javascript', 'typescript', 'tsx', 'cpp', 'c', 'csharp', 'java', 'go', 'rust', 'php', 'ruby', 'html', 'css', 'json', 'yaml', 'markdown', 'sql', 'shellscript', 'powershell', 'lua', 'kotlin', 'swift']
  menu(e, ids.map(id => ({ label: langName(id), run: async () => { ensureLang(id); monaco.editor.setModelLanguage(d.model, id); set({ langId: id }) } })))
}
