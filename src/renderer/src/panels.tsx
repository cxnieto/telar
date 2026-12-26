import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { openFolder, refreshGit, runTarget } from './actions'
import { commitMessage, quick, sendChat } from './ai'
import { api, message } from './api'
import { children, control, dbg, debugStart, refreshWatches, repl, selectFrame, type Variable } from './dap'
import { hooks, open, openDiff, remove, renamed } from './docs'
import { projectTargets, servers, type Target } from './langs'
import { docSymbols } from './lsp'
import { ago, base, confirm, dirname, get, join, norm, prompt, rel, set, t, toast, use, type Bottom } from './store'
import { closeTerm, live, mount, newTerm, outputOf, runInTerm, typeInShell } from './terms'
import { Badge, Btn, Empty, FolderMark, Icon, menu } from './ui'
import type { DirEntry, GitCommit, GitFile, SearchOptions, SearchResult, Tool } from '../../shared/types'

const guard = async (f: () => Promise<unknown>) => { try { await f() } catch (e) { toast(message(e), 'error') } }

export function Files() {
  const root = use(s => s.root)
  const name = use(s => s.name)
  const rev = use(s => s.treeRev)
  const expanded = use(s => s.expanded)
  const git = use(s => s.git)
  const active = use(s => { const x = s.tabs[s.groups[s.focus]?.active]; return x?.kind === 'file' ? x.path : '' })
  const [dirs, setDirs] = useState<Record<string, DirEntry[]>>({})
  const [sel, setSel] = useState('')
  const [edit, setEdit] = useState<{ dir: string; kind: 'file' | 'dir' | 'rename'; path?: string } | null>(null)
  const [drag, setDrag] = useState('')
  const clip = useRef<{ path: string; cut: boolean } | null>(null)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!root) return
    let on = true
    void Promise.all([root, ...expanded].map(async d => [d, await api.readDir(d).catch(() => null)] as const)).then(r => { if (on) setDirs(Object.fromEntries(r.filter(x => x[1])) as Record<string, DirEntry[]>) })
    return () => { on = false }
  }, [root, expanded, rev])
  useEffect(() => {
    if (!active.startsWith(root) || !root) return
    setSel(active)
    const need: string[] = []
    for (let d = dirname(active); d.length > root.length; d = dirname(d)) need.push(d)
    if (need.some(d => !get().expanded.includes(d))) set(s => ({ expanded: [...new Set([...s.expanded, ...need])] }))
    setTimeout(() => box.current?.querySelector('.sel')?.scrollIntoView({ block: 'nearest' }), 90)
  }, [active, root])
  const changes = useMemo(() => {
    const m = new Map<string, string>()
    for (const f of git.files) { let p = norm(join(root, ...f.path.split('/'))); const s = f.y === '?' ? 'new' : f.x === 'U' ? 'conflict' : f.y === 'D' || f.x === 'D' ? 'gone' : 'mod'; m.set(p, s); while ((p = dirname(p)).length > root.length) if (!m.has(p)) m.set(p, 'in') }
    return m
  }, [git, root])
  const rows = useMemo(() => {
    const out: (DirEntry & { depth: number })[] = []
    const walk = (d: string, depth: number) => { for (const e of dirs[d] ?? []) { out.push({ ...e, depth }); if (e.dir && expanded.includes(e.path)) walk(e.path, depth + 1) } }
    walk(root, 0)
    return out
  }, [dirs, expanded, root])
  if (!root) return <Empty title={t('No hay carpeta abierta', 'No folder open')} text={t('Abre la carpeta de tu proyecto para ver sus archivos.', 'Open your project folder to see its files.')}><button className="primary" onClick={() => void openFolder()}>{t('Abrir carpeta', 'Open folder')}</button></Empty>
  const toggle = (p: string, v?: boolean) => set(s => ({ expanded: v ?? !s.expanded.includes(p) ? [...new Set([...s.expanded, p])] : s.expanded.filter(x => x !== p) }))
  const dirOf = (p: string) => { const e = rows.find(r => r.path === p); return !e ? root : e.dir ? e.path : dirname(e.path) }
  const create = (kind: 'file' | 'dir', at = sel) => { const dir = dirOf(at); if (dir !== root) toggle(dir, true); setEdit({ dir, kind }) }
  const finish = (v: string) => {
    const x = edit!
    setEdit(null)
    if (!v || (x.kind === 'rename' && v === base(x.path!))) return
    void guard(async () => {
      const to = join(x.dir, ...v.split(/[\\/]/))
      if (x.kind === 'dir') await api.createDir(to)
      else if (x.kind === 'file') { await api.createFile(to); await open(to) }
      else { await api.rename(x.path, to); await renamed(x.path!, to) }
      set(s => ({ treeRev: s.treeRev + 1 }))
    })
  }
  const paste = (dir: string) => { const c = clip.current; if (c) void guard(async () => { if (c.cut) { const to = join(dir, base(c.path)); await api.rename(c.path, to); await renamed(c.path, to); clip.current = null } else await api.copyInto(c.path, dir); set(s => ({ treeRev: s.treeRev + 1 })) }) }
  const moveInto = (src: string, dir: string) => { if (dirname(src) === dir || src === dir || dir.startsWith(src + (get().platform === 'win32' ? '\\' : '/'))) return; void guard(async () => { const to = join(dir, base(src)); await api.rename(src, to); await renamed(src, to); set(s => ({ treeRev: s.treeRev + 1 })) }) }
  const onDrop = (e: React.DragEvent, dir: string) => {
    e.preventDefault()
    e.stopPropagation()
    setDrag('')
    const from = e.dataTransfer.getData('telar/file')
    if (from) moveInto(from, dir)
    else for (const f of e.dataTransfer.files) void guard(async () => { await api.copyInto(window.bridge.pathOf(f), dir); set(s => ({ treeRev: s.treeRev + 1 })) })
  }
  const Field = ({ depth }: { depth: number }) => <input className="tree-input" style={{ marginLeft: depth * 14 + 24 }} autoFocus aria-label={t('Nombre', 'Name')} defaultValue={edit?.kind === 'rename' ? base(edit.path!) : ''} onFocus={e => { const v = e.target.value; e.target.setSelectionRange(0, v.lastIndexOf('.') > 0 ? v.lastIndexOf('.') : v.length) }} onBlur={e => finish(e.target.value.trim())} onKeyDown={e => { e.stopPropagation(); if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { e.currentTarget.value = ''; setEdit(null) } }} />
  return (
    <div className="panel" onDragOver={e => e.preventDefault()} onDrop={e => onDrop(e, root)}>
      <header><h2 title={root}>{name}</h2><Btn icon="newfile" label={t('Archivo nuevo', 'New file')} onClick={() => create('file')} /><Btn icon="newfolder" label={t('Carpeta nueva', 'New folder')} onClick={() => create('dir')} /><Btn icon="collapse" label={t('Plegar carpetas', 'Collapse folders')} onClick={() => set({ expanded: [] })} /></header>
      <div className="tree" role="tree" tabIndex={0} ref={box} aria-label={name} onContextMenu={e => { if (e.target === e.currentTarget) menu(e, [{ label: t('Archivo nuevo', 'New file'), run: () => create('file', '') }, { label: t('Carpeta nueva', 'New folder'), run: () => create('dir', '') }, { label: t('Pegar', 'Paste'), disabled: !clip.current, run: () => paste(root) }, {}, { label: t('Abrir terminal aquí', 'Open terminal here'), run: () => void newTerm(root) }]) }} onKeyDown={e => {
        const i = rows.findIndex(r => r.path === sel)
        const r = rows[i]
        const go = (n: number) => { const x = rows[Math.max(0, Math.min(rows.length - 1, n))]; if (x) { setSel(x.path); setTimeout(() => box.current?.querySelector('.sel')?.scrollIntoView({ block: 'nearest' })) } }
        const k = e.key
        if (k === 'ArrowDown') go(i + 1); else if (k === 'ArrowUp') go(i - 1); else if (k === 'Home') go(0); else if (k === 'End') go(rows.length - 1)
        else if (k === 'ArrowRight' && r?.dir) expanded.includes(r.path) ? go(i + 1) : toggle(r.path, true)
        else if (k === 'ArrowLeft' && r) r.dir && expanded.includes(r.path) ? toggle(r.path, false) : setSel(dirname(r.path))
        else if ((k === 'Enter' || k === ' ') && r) r.dir ? toggle(r.path) : void open(r.path)
        else if (k === 'F2' && r) setEdit({ dir: dirname(r.path), kind: 'rename', path: r.path })
        else if (k === 'Delete' && r) void remove([r.path]).then(() => set(s => ({ treeRev: s.treeRev + 1 })))
        else if (e.ctrlKey && /^[cx]$/i.test(k) && r) clip.current = { path: r.path, cut: k.toLowerCase() === 'x' }
        else if (e.ctrlKey && k.toLowerCase() === 'v') paste(dirOf(sel))
        else return
        e.preventDefault()
        e.stopPropagation()
      }}>
        {edit && edit.kind !== 'rename' && edit.dir === root && <Field depth={0} />}
        {rows.map(r => edit?.kind === 'rename' && edit.path === r.path ? <Field key={r.path} depth={r.depth} /> : (
          <div key={r.path}>
            <div role="treeitem" aria-level={r.depth + 1} aria-expanded={r.dir ? expanded.includes(r.path) : undefined} aria-selected={sel === r.path} className={`node ${sel === r.path ? 'sel' : ''} ${changes.get(r.path) ?? ''} ${drag === r.path ? 'drop' : ''}`} style={{ paddingLeft: r.depth * 14 + 6 }} draggable
              onDragStart={e => e.dataTransfer.setData('telar/file', r.path)} onDragOver={e => { e.preventDefault(); e.stopPropagation(); setDrag(r.dir ? r.path : '') }} onDragLeave={() => setDrag('')} onDrop={e => onDrop(e, r.dir ? r.path : dirname(r.path))}
              onClick={() => { setSel(r.path); r.dir ? toggle(r.path) : void open(r.path) }}
              onContextMenu={e => { setSel(r.path); menu(e, [
                ...(r.dir ? [{ label: t('Archivo nuevo', 'New file'), run: () => create('file', r.path) }, { label: t('Carpeta nueva', 'New folder'), run: () => create('dir', r.path) }, {}] : [{ label: t('Abrir al lado', 'Open to the side'), run: () => { const n = get().groups.length; if (n < 3) set(s => ({ groups: [...s.groups, { tabs: [], active: '' }], focus: n })); void open(r.path) } }, {}]),
                { label: t('Cortar', 'Cut'), key: 'Ctrl+X', run: () => { clip.current = { path: r.path, cut: true } } }, { label: t('Copiar', 'Copy'), key: 'Ctrl+C', run: () => { clip.current = { path: r.path, cut: false } } }, { label: t('Pegar', 'Paste'), key: 'Ctrl+V', disabled: !clip.current, run: () => paste(r.dir ? r.path : dirname(r.path)) }, {},
                { label: t('Cambiar nombre', 'Rename'), key: 'F2', run: () => setEdit({ dir: dirname(r.path), kind: 'rename', path: r.path }) }, { label: t('Mover a la papelera', 'Move to trash'), key: 'Supr', danger: true, run: () => void remove([r.path]).then(() => set(s => ({ treeRev: s.treeRev + 1 }))) }, {},
                { label: t('Copiar ruta', 'Copy path'), run: () => void navigator.clipboard.writeText(r.path) }, { label: t('Abrir terminal aquí', 'Open terminal here'), run: () => void newTerm(r.dir ? r.path : dirname(r.path)) }, { label: t('Mostrar en el sistema', 'Show in system'), run: () => void api.reveal(r.path) }
              ]) }}
            >{r.dir ? <FolderMark open={expanded.includes(r.path)} /> : <Badge path={r.path} />}<span>{r.name}</span></div>
            {edit && edit.kind !== 'rename' && edit.dir === r.path && <Field depth={r.depth + 1} />}
          </div>
        ))}
        {!rows.length && dirs[root] && <Empty title={t('La carpeta está vacía', 'The folder is empty')}><button onClick={() => create('file')}>{t('Crear un archivo', 'Create a file')}</button></Empty>}
      </div>
    </div>
  )
}

const saved = { o: { query: '' } as SearchOptions, rep: '', res: [] as SearchResult[], more: false }
export function Search() {
  const [o, setO] = useState<SearchOptions>(saved.o)
  const [rep, setRep] = useState(saved.rep)
  const [res, setRes] = useState<SearchResult[]>(saved.res)
  const [more, setMore] = useState(saved.more)
  const [err, setErr] = useState('')
  const [shut, setShut] = useState<string[]>([])
  const root = use(s => s.root)
  const n = useRef(0)
  Object.assign(saved, { o, rep, res, more })
  const go = useCallback(async (q: SearchOptions) => { const id = ++n.current; try { const r = q.query ? await api.search(q) : []; if (id === n.current) { setRes(r); setErr('') } } catch (e) { if (id === n.current) { setRes([]); setErr(message(e)) } } }, [])
  const first = useRef(true)
  useEffect(() => { if (first.current) { first.current = false; return } const id = window.setTimeout(() => void go(o), 220); return () => clearTimeout(id) }, [o, go])
  const total = res.reduce((s, r) => s + r.matches.length, 0)
  const put = (p: Partial<SearchOptions>) => setO({ ...o, ...p })
  const replace = async (files: string[]) => {
    const c = files.reduce((s, f) => s + (res.find(r => r.file === f)?.matches.length ?? 0), 0)
    if (files.length > 1 && !(await confirm(t(`¿Reemplazar en ${files.length} archivos?`, `Replace in ${files.length} files?`), t(`Son ${c} coincidencias. Cada archivo guarda su versión anterior en el hilo.`, `That is ${c} matches. Each file keeps its earlier version in the thread.`), t('Reemplazar', 'Replace'), false))) return
    await guard(async () => { const { saveAll } = await import('./docs'); await saveAll(); const k = await api.replaceAll(o, rep, files); toast(t(`${k} reemplazos hechos`, `${k} replacements made`), 'ok'); await go(o) })
  }
  return (
    <div className="panel">
      <header><h2>{t('Buscar', 'Search')}</h2><Btn icon="more" label={t('Más opciones', 'More options')} on={more} onClick={() => setMore(!more)} /></header>
      <div className="form">
        <div className="with"><input className="search-input" autoFocus placeholder={t('Texto a buscar', 'Text to find')} aria-label={t('Texto a buscar', 'Text to find')} value={o.query} onChange={e => put({ query: e.target.value })} onKeyDown={e => { if (e.key === 'Enter') void go(o) }} /><button aria-pressed={!!o.caseSensitive} className={o.caseSensitive ? 'on' : ''} title={t('Distinguir mayúsculas', 'Match case')} onClick={() => put({ caseSensitive: !o.caseSensitive })}>Aa</button><button aria-pressed={!!o.word} className={o.word ? 'on' : ''} title={t('Palabra completa', 'Whole word')} onClick={() => put({ word: !o.word })}>ab</button><button aria-pressed={!!o.regex} className={o.regex ? 'on' : ''} title={t('Expresión regular', 'Regular expression')} onClick={() => put({ regex: !o.regex })}>.*</button></div>
        <div className="with"><input placeholder={t('Reemplazar por', 'Replace with')} aria-label={t('Reemplazar por', 'Replace with')} value={rep} onChange={e => setRep(e.target.value)} /><button disabled={!total} onClick={() => void replace(res.map(r => r.file))}>{t('Todo', 'All')}</button></div>
        {more && <><input placeholder={t('Solo en: src/**, *.py', 'Only in: src/**, *.py')} aria-label={t('Solo en', 'Only in')} value={o.include ?? ''} onChange={e => put({ include: e.target.value })} /><input placeholder={t('Sin: dist/**', 'Except: dist/**')} aria-label={t('Sin', 'Except')} value={o.exclude ?? ''} onChange={e => put({ exclude: e.target.value })} /></>}
      </div>
      {!root ? <Empty title={t('Abre una carpeta para buscar', 'Open a folder to search')} /> : err ? <Empty title={t('La búsqueda no es válida', 'The search is not valid')} text={err} /> : o.query && !total ? <Empty title={t('Sin resultados', 'No results')} text={t('Se omiten .git, node_modules y lo que diga .gitignore.', '.git, node_modules and whatever .gitignore lists are skipped.')} /> : null}
      <div className="results">{total > 0 && <p className="soft">{t(`${total} coincidencias en ${res.length} archivos`, `${total} matches in ${res.length} files`)}</p>}
        {res.map(r => <div key={r.file}><div className="res-file"><button onClick={() => setShut(shut.includes(r.file) ? shut.filter(x => x !== r.file) : [...shut, r.file])} aria-expanded={!shut.includes(r.file)}><FolderMark open={!shut.includes(r.file)} /><Badge path={r.file} /><span title={r.file}>{base(r.file)}</span><small>{r.matches.length}</small></button>{rep && <Btn icon="check" s={14} label={t('Reemplazar en este archivo', 'Replace in this file')} onClick={() => void replace([r.file])} />}</div>
          {!shut.includes(r.file) && r.matches.slice(0, 200).map((m, i) => { const from = Math.max(0, m.col - 24); return <button key={i} className="res-line" onClick={() => void open(join(root, ...r.file.split('/')), { line: m.line, col: m.col, endCol: m.end })}><small>{m.line}</small><code>{from > 0 && '…'}{m.text.slice(from, m.col - 1).trimStart()}<mark>{m.text.slice(m.col - 1, m.end - 1)}</mark>{m.text.slice(m.end - 1, m.end + 80)}</code></button> })}</div>)}
      </div>
    </div>
  )
}

export function Git() {
  const g = use(s => s.git)
  const root = use(s => s.root)
  const trusted = use(s => s.trusted)
  const [msg, setMsg] = useState('')
  const [amend, setAmend] = useState(false)
  const [busy, setBusy] = useState('')
  const [log, setLog] = useState<GitCommit[] | null>(null)
  const [detail, setDetail] = useState<{ hash: string; files: { status: string; path: string }[] } | null>(null)
  const staged = g.files.filter(f => f.x !== '.' && f.x !== 'U')
  const changed = g.files.filter(f => f.y !== '.' && f.x !== 'U')
  const conflicts = g.files.filter(f => f.x === 'U')
  const full = (f: string) => norm(join(root, ...f.split('/')))
  const act = async (name: string, f: () => Promise<unknown>) => { setBusy(name); await guard(f); await refreshGit(); setBusy('') }
  useEffect(() => { if (log) void api.gitLog(undefined, 150).then(setLog) }, [g])
  if (!root || !trusted) return <div className="panel"><header><h2>Git</h2></header><Empty title={root ? t('Carpeta en modo restringido', 'Folder in restricted mode') : t('No hay carpeta abierta', 'No folder open')} /></div>
  if (!g.repo) return <div className="panel"><header><h2>Git</h2></header><Empty title={t('Esta carpeta no usa Git todavía', 'This folder does not use Git yet')} text={t('Git guarda el historial de tu proyecto y permite volver atrás.', 'Git keeps your project history and lets you go back.')}><button className="primary" onClick={() => void act('init', () => api.gitInit())}>{t('Empezar a usar Git', 'Start using Git')}</button></Empty></div>
  const view = async (f: GitFile, inIndex: boolean) => guard(async () => {
    const left = f.y === '?' ? '' : inIndex ? await api.gitShow('HEAD', f.from ?? f.path) : await api.gitShow('', f.path)
    if (inIndex) openDiff(`${base(f.path)} (${t('preparado', 'staged')})`, left, await api.gitShow('', f.path))
    else if (f.y === 'D') openDiff(`${base(f.path)} (${t('borrado', 'deleted')})`, left, '', { live: false })
    else { await open(full(f.path)); openDiff(`${base(f.path)} (${t('cambios', 'changes')})`, left, full(f.path)) }
  })
  const Row = ({ f, idx }: { f: GitFile; idx: boolean }) => <div className="git-row"><button className="git-file" onClick={() => void view(f, idx)} title={f.path}><Badge path={f.path} /><span>{base(f.path)}</span><small>{f.path.includes('/') ? f.path.slice(0, f.path.lastIndexOf('/')) : ''}</small></button>
    {!idx && f.y !== '?' && <Btn icon="undo" s={14} label={t('Descartar cambios', 'Discard changes')} onClick={async () => { if (await confirm(t(`¿Descartar los cambios de ${base(f.path)}?`, `Discard the changes in ${base(f.path)}?`), t('Vuelve a la última versión preparada o confirmada.', 'Goes back to the last staged or committed version.'), t('Descartar', 'Discard'))) void act('d', () => api.gitDiscard([f.path])) }} />}
    <Btn icon={idx ? 'minus' : 'plus'} s={14} label={idx ? t('Quitar del commit', 'Unstage') : t('Preparar', 'Stage')} onClick={() => void act('s', () => idx ? api.gitUnstage([f.path]) : api.gitStage([f.path]))} /><b className={`st ${idx ? f.x : f.y}`}>{f.y === '?' && !idx ? 'N' : idx ? f.x : f.y}</b></div>
  const commit = () => act('commit', async () => { if (!staged.length && !amend) await api.gitStage(changed.map(f => f.path)); await api.gitCommit(msg, amend); setMsg(''); setAmend(false); toast(t('Commit hecho', 'Committed'), 'ok') })
  const branches = async (e: React.MouseEvent) => {
    const at = { clientX: e.clientX, clientY: e.clientY }
    const list: string[] = await api.gitBranches().catch(() => [])
    menu(at, [{ label: t('Rama nueva', 'New branch'), run: async () => { const n = await prompt(t('Nombre de la rama nueva', 'New branch name')); if (n) void act('b', () => api.gitSwitch(n.replace(/\s+/g, '-'), true)) } }, { label: t('Guardar los cambios aparte', 'Stash changes'), run: () => void act('b', () => api.gitStash()) }, { label: t('Recuperar lo guardado aparte', 'Pop stash'), run: () => void act('b', () => api.gitStash(true)) }, {}, ...list.slice(0, 30).map(b => ({ label: b, disabled: b === g.branch, run: () => void act('b', () => api.gitSwitch(b)) }))])
  }
  return (
    <div className="panel">
      <header><h2>Git</h2><button className="branch" onClick={e => void branches(e)}><Icon n="branch" s={14} />{g.branch}</button></header>
      <div className="git-sync">
        <button disabled={!!busy} onClick={() => void act('pull', async () => { await api.gitSync('pull'); toast(t('Proyecto al día', 'Project up to date'), 'ok') })}><Icon n="pull" s={14} />{t('Traer', 'Pull')}{g.behind > 0 && <b>{g.behind}</b>}</button>
        <button disabled={!!busy} onClick={() => void act('push', async () => { await api.gitSync('push'); toast(t('Cambios subidos', 'Changes pushed'), 'ok') })}><Icon n="push" s={14} />{t('Subir', 'Push')}{g.ahead > 0 && <b>{g.ahead}</b>}</button>
        <Btn icon="refresh" label={t('Buscar novedades', 'Fetch')} disabled={!!busy} onClick={() => void act('fetch', () => api.gitSync('fetch'))} />{busy && <span className="weaving" />}
      </div>
      <div className="form">
        <textarea rows={3} value={msg} aria-label={t('Mensaje del commit', 'Commit message')} placeholder={t('Qué cambiaste', 'What you changed')} onChange={e => setMsg(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && msg.trim()) void commit() }} />
        <div className="line"><button className="primary grow" disabled={!msg.trim() || !!busy || (!g.files.length && !amend)} onClick={() => void commit()}>{staged.length || amend ? t('Hacer commit', 'Commit') : t('Hacer commit de todo', 'Commit all')}</button><Btn icon="ai" label={t('Escribir el mensaje con IA', 'Write the message with AI')} disabled={!g.files.length || !!busy} onClick={() => void act('ai', async () => { const m = await commitMessage(); if (m) setMsg(m) })} /></div>
        <label className="check"><input type="checkbox" checked={amend} onChange={async e => { setAmend(e.target.checked); if (e.target.checked && !msg) setMsg((await api.gitLog(undefined, 1))[0]?.subject ?? '') }} /> {t('Corregir el último commit', 'Amend the last commit')}</label>
      </div>
      <div className="results">
        {conflicts.length > 0 && <><h3 className="bad">{t('Conflictos', 'Conflicts')}</h3>{conflicts.map(f => <div className="git-row" key={f.path}><button className="git-file" onClick={() => void open(full(f.path))}><Badge path={f.path} /><span>{base(f.path)}</span></button><Btn icon="check" s={14} label={t('Marcar como resuelto', 'Mark as resolved')} onClick={() => void act('s', () => api.gitStage([f.path]))} /></div>)}</>}
        {staged.length > 0 && <><h3>{t('Preparados', 'Staged')} <small>{staged.length}</small><Btn icon="minus" s={14} label={t('Quitar todos', 'Unstage all')} onClick={() => void act('s', () => api.gitUnstage(staged.map(f => f.path)))} /></h3>{staged.map(f => <Row key={f.path} f={f} idx />)}</>}
        {changed.length > 0 && <><h3>{t('Cambios', 'Changes')} <small>{changed.length}</small><Btn icon="plus" s={14} label={t('Preparar todos', 'Stage all')} onClick={() => void act('s', () => api.gitStage(changed.map(f => f.path)))} /></h3>{changed.map(f => <Row key={f.path} f={f} idx={false} />)}</>}
        {!g.files.length && <p className="soft pad">{t('Todo está confirmado.', 'Everything is committed.')}</p>}
        <h3><button className="link" aria-expanded={!!log} onClick={() => log ? setLog(null) : void api.gitLog(undefined, 150).then(setLog)}><FolderMark open={!!log} />{t('Historial', 'History')}</button></h3>
        {log?.map(c => <div key={c.hash} className="commit"><button aria-expanded={detail?.hash === c.hash} onClick={async () => { if (detail?.hash === c.hash) setDetail(null); else await guard(async () => setDetail({ hash: c.hash, files: await api.gitCommitFiles(c.hash) })) }}><i className={c.parents.length > 1 ? 'merge' : ''} /><span><b>{c.subject}</b><small>{c.author}, {ago(c.time)}{c.refs && c.refs.split(', ').map(r => <em key={r}>{r.replace('HEAD -> ', '')}</em>)}</small></span></button>
          {detail?.hash === c.hash && detail.files.map(f => <button key={f.path} className="git-file in" onClick={() => void guard(async () => openDiff(`${base(f.path)} (${c.short})`, c.parents[0] ? await api.gitShow(c.parents[0], f.path) : '', await api.gitShow(c.hash, f.path), { live: false }))}><Badge path={f.path} /><span>{base(f.path)}</span><b className={`st ${f.status}`}>{f.status}</b></button>)}</div>)}
      </div>
    </div>
  )
}

function Var({ v, depth = 0 }: { v: Variable; depth?: number }) {
  const [kids, setKids] = useState<Variable[] | null>(null)
  return <><button className="var" style={{ paddingLeft: depth * 12 + 8 }} aria-expanded={v.ref ? !!kids : undefined} onClick={async () => { if (v.ref) setKids(kids ? null : await children(v.ref)) }}>{v.ref ? <FolderMark open={!!kids} /> : <span className="folder" />}<b>{v.name}</b><span title={v.value}>{v.value}</span></button>{kids?.map((k, i) => <Var key={i} v={k} depth={depth + 1} />)}</>
}
export function Debug() {
  const d = dbg.use(s => s)
  const tab = use(s => s.tabs[s.groups[s.focus]?.active])
  const [targets, setTargets] = useState<Target[]>([])
  const root = use(s => s.root)
  const rev = use(s => s.treeRev)
  useEffect(() => { void projectTargets().then(setTargets).catch(() => setTargets([])) }, [root, rev])
  const all = Object.entries(d.breakpoints).flatMap(([p, l]) => l.map(b => ({ p, ...b })))
  return (
    <div className="panel">
      <header><h2>{t('Ejecutar y depurar', 'Run and debug')}</h2></header>
      <div className="results">
        {d.state === 'idle' ? <div className="form"><button className="primary" disabled={tab?.kind !== 'file'} onClick={() => void debugStart(tab.path)}><Icon n="debug" s={15} /> {tab?.kind === 'file' ? t(`Depurar ${tab.title}`, `Debug ${tab.title}`) : t('Abre un archivo para depurarlo', 'Open a file to debug it')}</button><p className="soft">{t('Haz clic a la izquierda de un número de línea para que el programa se detenga ahí.', 'Click to the left of a line number to make the program stop there.')}</p></div>
          : <div className="dbg-bar"><Btn icon={d.state === 'stopped' ? 'play' : 'pause'} label={d.state === 'stopped' ? t('Continuar', 'Continue') : t('Pausar', 'Pause')} onClick={() => void control(d.state === 'stopped' ? 'continue' : 'pause')} /><Btn icon="next" label={t('Siguiente línea', 'Step over')} disabled={d.state !== 'stopped'} onClick={() => void control('next')} /><Btn icon="into" label={t('Entrar', 'Step into')} disabled={d.state !== 'stopped'} onClick={() => void control('stepIn')} /><Btn icon="out" label={t('Salir', 'Step out')} disabled={d.state !== 'stopped'} onClick={() => void control('stepOut')} /><Btn icon="stop" label={t('Detener', 'Stop')} onClick={() => void control('stop')} /><span>{d.state === 'stopped' ? t('En pausa', 'Paused') : t('En marcha', 'Running')}</span></div>}
        {d.state === 'stopped' && <>
          {d.scopes.map(s => <section key={s.name}><h3>{s.name}</h3>{s.vars.map((v, i) => <Var key={v.name + v.value + i} v={v} />)}</section>)}
          <h3>{t('Vigilar', 'Watch')}<Btn icon="plus" s={14} label={t('Agregar expresión', 'Add expression')} onClick={async () => { const e = await prompt(t('Expresión que quieres vigilar', 'Expression to watch')); if (e) { dbg.set(s => ({ watches: [...s.watches, { expr: e, value: '' }] })); void refreshWatches() } }} /></h3>
          {d.watches.map((w, i) => <button key={i} className="var" title={t('Clic para quitar', 'Click to remove')} onClick={() => dbg.set(s => ({ watches: s.watches.filter((_, j) => j !== i) }))}><span className="folder" /><b>{w.expr}</b><span>{w.value}</span></button>)}
          <h3>{t('Pila de llamadas', 'Call stack')}</h3>
          {d.frames.map(f => <button key={f.id} className={`frame ${d.frame === f.id ? 'on' : ''}`} onClick={() => void selectFrame(f.id)}><span>{f.name}</span><small>{base(f.path)}:{f.line}</small></button>)}
        </>}
        {all.length > 0 && <><h3>{t('Puntos de pausa', 'Breakpoints')}<Btn icon="trash" s={14} label={t('Quitar todos', 'Remove all')} onClick={() => dbg.set({ breakpoints: {} })} /></h3>{all.map(b => <button key={b.p + b.line} className="frame" onClick={() => void open(b.p, { line: b.line })}><span><i className="bp-dot" />{base(b.p)}</span><small>{b.condition ? `${b.condition}, ` : ''}{b.line}</small></button>)}</>}
        {targets.length > 0 && <><h3>{t('Tareas del proyecto', 'Project tasks')}</h3>{targets.map(x => <button key={x.id} className="frame" onClick={() => void runTarget(x)}><span><Icon n="play" s={12} />{x.label}</span></button>)}</>}
      </div>
    </div>
  )
}

export function Outline() {
  const path = use(s => { const x = s.tabs[s.groups[s.focus]?.active]; return x?.kind === 'file' ? x.path : '' })
  const line = use(s => s.cursor.line)
  const srv = use(s => s.servers)
  const [list, setList] = useState<any[]>([])
  useEffect(() => {
    let id = 0
    const load = () => { clearTimeout(id); id = window.setTimeout(() => void docSymbols(path).then(setList), 300) }
    load()
    hooks.change.add(load)
    return () => { clearTimeout(id); hooks.change.delete(load) }
  }, [path, srv])
  const Item = ({ s, d }: { s: any; d: number }) => <><button className={`frame ${line >= s.range.startLineNumber && line <= s.range.endLineNumber ? 'on' : ''}`} style={{ paddingLeft: 10 + d * 13 }} onClick={() => void open(path, { line: s.selectionRange.startLineNumber, col: s.selectionRange.startColumn })}><span>{s.name}</span><small>{s.selectionRange.startLineNumber}</small></button>{(s.children ?? []).map((c: any, i: number) => <Item key={i} s={c} d={d + 1} />)}</>
  return <div className="panel"><header><h2>{t('Estructura', 'Outline')}</h2></header><div className="results">{list.length ? list.map((s, i) => <Item key={i} s={s} d={0} />) : <Empty title={t('Sin funciones ni clases', 'No functions or classes')} text={path ? undefined : t('Abre un archivo para ver su estructura.', 'Open a file to see its outline.')} />}</div></div>
}

export function Tools() {
  const [list, setList] = useState<Tool[] | null>(null)
  const st = use(s => s.servers)
  const win = use(s => s.platform === 'win32')
  const load = () => { setList(null); void api.tools().then(setList) }
  useEffect(load, [])
  const has = (id: string) => list?.find(x => x.id === id)?.found
  return (
    <div className="panel">
      <header><h2>{t('Herramientas', 'Tools')}</h2><Btn icon="refresh" label={t('Revisar de nuevo', 'Check again')} onClick={load} /></header>
      <div className="results">
        <p className="soft pad">{t('Lo que Telar encontró en tu PC. Instalar escribe el comando en la terminal; tú lo confirmas con Enter.', 'What Telar found on your PC. Install types the command in the terminal; you confirm it with Enter.')}</p>
        {!list ? <span className="weaving pad" role="status" aria-label={t('Revisando', 'Checking')} /> : list.map(x => <div className="tool-line" key={x.id}><i className={x.found ? 'yes' : ''} /><span><b>{x.name}</b><small title={x.found ?? ''}>{x.found ? x.version || t('Instalado', 'Installed') : t('No instalado', 'Not installed')}</small></span>{!x.found && win && <button onClick={() => void typeInShell(`winget install --id ${x.winget} -e`)}>{t('Instalar', 'Install')}</button>}</div>)}
        {list && win && !has('cpp') && has('git') && <p className="soft pad">{t('Para C++ con MSYS2, después de instalarlo falta un paso:', 'For C++ with MSYS2, one more step after installing:')} <button className="link" onClick={() => void typeInShell('C:\\msys64\\usr\\bin\\pacman.exe -S --needed mingw-w64-ucrt-x86_64-gcc mingw-w64-ucrt-x86_64-gdb')}>{t('escribir el comando de gcc y gdb', 'type the gcc and gdb command')}</button></p>}
        <h3>{t('Ayuda de código activa', 'Active code intelligence')}</h3>
        <p className="soft pad">{t('Python, JavaScript, TypeScript, HTML, CSS y JSON vienen incluidos.', 'Python, JavaScript, TypeScript, HTML, CSS and JSON are built in.')}</p>
        {Object.entries(st).map(([id, s]) => { const d = servers.find(x => x.id === id)!; return <div className="tool-line" key={id}><i className={s === 'ready' ? 'yes' : ''} /><span><b>{id}</b><small>{{ ready: t('Lista', 'Ready'), starting: t('Iniciando', 'Starting'), missing: t(`Falta ${d.cmds[0][0]}`, `${d.cmds[0][0]} is missing`), failed: t('Se cerró con un error', 'Closed with an error') }[s]}</small></span>{s === 'missing' && d.install && <button onClick={() => void typeInShell(d.install)}>{t('Instalar', 'Install')}</button>}</div> })}
      </div>
    </div>
  )
}

function Terminals() {
  const terms = use(s => s.terms)
  const id = use(s => s.term)
  const host = useRef<HTMLDivElement>(null)
  const [find, setFind] = useState(false)
  const x = terms.find(q => q.id === id)
  useEffect(() => (id && host.current ? mount(id, host.current) : undefined), [id])
  if (!terms.length) return <Empty title={t('Sin terminales', 'No terminals')}><button className="primary" onClick={() => void newTerm()}>{t('Abrir terminal', 'Open terminal')}</button></Empty>
  return (
    <div className="terms">
      <div className="term-box" ref={host} onKeyDownCapture={e => { if (e.ctrlKey && e.key.toLowerCase() === 'f') { e.preventDefault(); e.stopPropagation(); setFind(true) } }} />
      {find && <div className="term-find"><input autoFocus aria-label={t('Buscar en la terminal', 'Find in terminal')} placeholder={t('Buscar', 'Find')} onChange={e => live.get(id)?.find.findNext(e.target.value, { incremental: true })} onKeyDown={e => { if (e.key === 'Enter') e.shiftKey ? live.get(id)?.find.findPrevious(e.currentTarget.value) : live.get(id)?.find.findNext(e.currentTarget.value); if (e.key === 'Escape') setFind(false) }} /></div>}
      <div className="term-list" role="tablist" aria-orientation="vertical">
        {terms.map(q => <div key={q.id} className={`term-tab ${q.id === id ? 'on' : ''} ${q.state}`}><button role="tab" aria-selected={q.id === id} onClick={() => set({ term: q.id })}><i />{q.name}</button><Btn icon="close" s={12} label={t('Cerrar', 'Close')} onClick={() => closeTerm(q.id)} /></div>)}
        <button className="line-btn" onClick={() => void newTerm()}><Icon n="plus" s={14} />{t('Nueva', 'New')}</button>
        {x?.kind === 'run' && x.state !== 'live' && <button className="line-btn" onClick={() => runInTerm(x.name, x.steps!, x.cwd!)}><Icon n="refresh" s={14} />{t('Repetir', 'Run again')}</button>}
        {x?.state === 'fail' && outputOf(id) && <button className="line-btn" onClick={() => void quick.output(id)}><Icon n="ai" s={14} />{t('Explicar error', 'Explain error')}</button>}
      </div>
    </div>
  )
}
function Problems() {
  const list = use(s => s.problems)
  const by = useMemo(() => { const m = new Map<string, typeof list>(); for (const p of [...list].sort((a, b) => a.line - b.line)) m.set(p.path, [...(m.get(p.path) ?? []), p]); return [...m] }, [list])
  if (!list.length) return <Empty title={t('Sin problemas en los archivos abiertos', 'No problems in the open files')} />
  return <div className="problems">{by.map(([p, l]) => <div key={p}><h3><Badge path={p} />{rel(p)} <small>{l.length}</small></h3>{l.map((x, i) => <div className="problem" key={i}><button onClick={() => void open(x.path, { line: x.line, col: x.col })}><i className={x.severity} /><span>{x.message}</span><small>{x.line}:{x.col}</small></button><Btn icon="ai" s={14} label={t('Explicar con IA', 'Explain with AI')} onClick={async () => { await open(x.path, { line: x.line, col: x.col }); setTimeout(() => void sendChat(t(`Explica y corrige este problema en la línea ${x.line}: ${x.message}`, `Explain and fix this problem at line ${x.line}: ${x.message}`)), 120) }} /></div>)}</div>)}</div>
}
function Console() {
  const out = dbg.use(s => s.output)
  const st = dbg.use(s => s.state)
  const end = useRef<HTMLDivElement>(null)
  const past = useRef<{ l: string[]; i: number }>({ l: [], i: 0 })
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }) }, [out])
  return <div className="console"><div className="console-out">{out.map((o, i) => <span key={i} className={o.kind}>{o.text}</span>)}<div ref={end} /></div><input className="mono" disabled={st === 'idle'} aria-label={t('Evaluar', 'Evaluate')} placeholder={st === 'stopped' ? t('Evalúa una expresión', 'Evaluate an expression') : t('Disponible con el programa en pausa', 'Available while the program is paused')} onKeyDown={e => { const p = past.current; const x = e.currentTarget; if (e.key === 'Enter' && x.value.trim()) { void repl(x.value); p.l.push(x.value); p.i = p.l.length; x.value = '' } if (e.key === 'ArrowUp' && p.i > 0) x.value = p.l[--p.i]; if (e.key === 'ArrowDown' && p.i < p.l.length) x.value = p.l[++p.i] ?? '' }} /></div>
}
export function BottomPanel() {
  const at = use(s => s.bottom)
  const n = use(s => s.problems.length)
  const simple = use(s => s.settings.mode === 'simple')
  const tabs: [Bottom, string][] = [['terminal', t('Terminal', 'Terminal')], ['problems', t('Problemas', 'Problems')], ...(simple ? [] : [['debug', t('Consola de depuración', 'Debug console')] as [Bottom, string]])]
  return <section className="bottom" aria-label={t('Panel inferior', 'Bottom panel')}><header role="tablist">{tabs.map(([id, name]) => <button key={id} role="tab" aria-selected={at === id} className={at === id ? 'on' : ''} onClick={() => set({ bottom: id })}>{name}{id === 'problems' && n > 0 && <b>{n}</b>}</button>)}<span className="grow" /><Btn icon="close" label={t('Cerrar panel', 'Close panel')} onClick={() => set({ bottomOpen: false })} /></header><div className="bottom-in">{at === 'terminal' ? <Terminals /> : at === 'problems' ? <Problems /> : <Console />}</div></section>
}
