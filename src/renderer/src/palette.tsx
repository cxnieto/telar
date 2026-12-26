import { useEffect, useMemo, useRef, useState } from 'react'
import { paint, setTheme } from './actions'
import { api } from './api'
import { commands, keyOf, title } from './commands'
import { activeDoc, editor, open } from './docs'
import { docSymbols, workspaceSymbols } from './lsp'
import { base, get, join, set, settings, t, use } from './store'
import { themeList } from './themes'
import { Badge, Icon, Overlay } from './ui'

interface Item { id: string; label: string; detail?: string; key?: string; path?: string; icon?: string; score: number; run: () => unknown; hit?: number[] }
export function fuzzy(q: string, s: string): { score: number; hit: number[] } | null {
  if (!q) return { score: 0, hit: [] }
  const n = q.toLowerCase()
  const h = s.toLowerCase()
  const at = h.lastIndexOf(n)
  if (at >= 0) return { score: 100 - at * 0.05 - s.length * 0.05 + (at === 0 || /[\s/\\._-]/.test(s[at - 1]) ? 40 : 0), hit: Array.from({ length: n.length }, (_, i) => at + i) }
  const hit: number[] = []
  let j = 0
  let score = 0
  for (let i = 0; i < h.length && j < n.length; i++) if (h[i] === n[j]) { score += (hit.at(-1) === i - 1 ? 6 : 1) + (i === 0 || /[\s/\\._-]/.test(s[i - 1]) || (s[i] !== h[i] && s[i - 1] === h[i - 1]) ? 5 : 0); hit.push(i); j++ }
  return j === n.length ? { score: score - s.length * 0.05, hit } : null
}
const Mark = ({ text, hit }: { text: string; hit?: number[] }) => { const s = new Set(hit); return <>{[...text].map((c, i) => (s.has(i) ? <mark key={i}>{c}</mark> : c))}</> }

let files: string[] = []
export function Palette() {
  const p = use(s => s.palette)!
  const [q, setQ] = useState(p.query)
  const [at, setAt] = useState(0)
  const [rev, setRev] = useState(0)
  const [symbols, setSymbols] = useState<Item[]>([])
  const list = useRef<HTMLDivElement>(null)
  const recent = use(s => s.tabs)
  const mode = q.startsWith('>') ? 'commands' : q.startsWith('@') ? 'symbols' : q.startsWith(':') ? 'line' : p.mode
  const text = q.replace(/^[>@:]/, '').trim()
  const close = () => set({ palette: null })
  useEffect(() => { if (get().root && /all|files/.test(p.mode)) void api.listFiles().then(f => { files = f; setRev(r => r + 1) }) }, [p.mode])
  useEffect(() => {
    let on = true
    const id = window.setTimeout(async () => {
      if (mode === 'symbols') {
        const d = activeDoc()
        const flat = (l: any[], depth = 0): Item[] => l.flatMap(s => [{ id: `${s.name}${s.range.startLineNumber}`, label: s.name, detail: `${t('línea', 'line')} ${s.selectionRange.startLineNumber}`, icon: 'outline', score: 0, run: () => open(d!.path, { line: s.selectionRange.startLineNumber, col: s.selectionRange.startColumn }) }, ...flat(s.children ?? [], depth + 1)])
        const r = d ? flat(await docSymbols(d.path)) : []
        if (on) setSymbols(r)
      } else if (mode === 'all' && text.length > 1) {
        const r = await workspaceSymbols(text)
        if (on) setSymbols(r.map(s => ({ id: `s${s.path}${s.line}${s.name}`, label: s.name, detail: base(s.path), icon: 'outline', score: 0, run: () => open(s.path, { line: s.line, col: s.col }) })))
      } else setSymbols([])
    }, mode === 'all' ? 180 : 0)
    return () => { on = false; clearTimeout(id) }
  }, [mode, text])
  const items = useMemo(() => {
    const out: Item[] = []
    const add = (i: Omit<Item, 'score'>, boost = 0, hay = i.label) => { const m = fuzzy(text, hay); if (m) out.push({ ...i, score: m.score + boost, hit: hay === i.label ? m.hit : undefined }) }
    if (mode === 'line') return [{ id: 'l', label: text ? t(`Ir a la línea ${parseInt(text) || 1}`, `Go to line ${parseInt(text) || 1}`) : t('Escribe el número de línea', 'Type the line number'), icon: 'outline', score: 0, run: () => { const e = editor(); const [l, c] = text.split(':').map(Number); if (e && l) { e.setPosition({ lineNumber: l, column: c || 1 }); e.revealLineInCenter(l); e.focus() } } }]
    if (mode === 'themes') { for (const x of themeList(settings().customThemes)) add({ id: x.id, label: x.name, detail: x.light ? t('Claro', 'Light') : t('Oscuro', 'Dark'), icon: 'palette', run: () => setTheme(x.id) }, x.own ? 1 : 0); return text ? out.sort((a, b) => b.score - a.score) : out }
    if (mode === 'commands' || (mode === 'all' && text)) for (const c of commands) if (!c.when || c.when()) add({ id: c.id, label: title(c), key: keyOf(c.id), icon: 'chevron', run: c.run }, mode === 'all' ? -14 : 0)
    if (mode === 'files' || mode === 'all') {
      const opened = new Set(Object.values(recent).filter(x => x.kind === 'file').map(x => x.path))
      if (!text) for (const x of opened) out.push({ id: x, label: base(x), detail: t('abierto', 'open'), path: x, score: 5, run: () => open(x) })
      for (const f of files) {
        const full = join(get().root, ...f.split('/'))
        if (!text && (out.length > 60 || opened.has(full))) continue
        const m = fuzzy(text, base(f)) ?? (text ? fuzzy(text, f) && { score: (fuzzy(text, f)?.score ?? 0) - 30, hit: undefined } : null)
        if (m) out.push({ id: f, label: base(f), detail: f.includes('/') ? f.slice(0, f.lastIndexOf('/')) : '', path: full, score: m.score + (opened.has(full) ? 6 : 0), hit: m.hit, run: () => open(full) })
      }
    }
    if (mode === 'symbols' || mode === 'all') for (const s of symbols) add(s, mode === 'all' ? -6 : 0)
    return mode === 'symbols' && !text ? out : out.sort((a, b) => b.score - a.score).slice(0, 120)
  }, [mode, text, rev, symbols, recent])
  useEffect(() => { setAt(0) }, [text, mode])
  useEffect(() => { list.current?.children[at]?.scrollIntoView({ block: 'nearest' }) }, [at])
  useEffect(() => { if (mode !== 'themes' || !items[at]) return; const id = window.setTimeout(() => void paint(items[at].id), 90); return () => clearTimeout(id) }, [mode, at, items])
  const picked = useRef(false)
  useEffect(() => () => { if (mode === 'themes' && !picked.current) void paint() }, [mode])
  const pick = (i: Item) => { picked.current = true; close(); setTimeout(() => void i.run(), 0) }
  return (
    <Overlay onClose={close} className="top">
      <div className="palette" role="dialog" aria-label={t('Buscar', 'Search')}>
        <div className="palette-in"><Icon n="search" /><input autoFocus role="combobox" aria-expanded="true" aria-controls="palette-list" aria-activedescendant={items[at] ? `p-${at}` : undefined} aria-label={t('Buscar', 'Search')} value={q} placeholder={{ all: t('Archivos, comandos y símbolos', 'Files, commands and symbols'), files: t('Nombre del archivo', 'File name'), commands: t('Qué quieres hacer', 'What do you want to do'), symbols: t('Función o clase de este archivo', 'Function or class in this file'), line: t('Línea, o línea:columna', 'Line, or line:column'), themes: t('Muévete con las flechas para probar cada tema', 'Move with the arrows to try each theme') }[mode]} onChange={e => setQ(e.target.value)} onKeyDown={e => {
          const step = { ArrowDown: 1, ArrowUp: -1, PageDown: 10, PageUp: -10 }[e.key]
          if (step) { e.preventDefault(); setAt(a => Math.max(0, Math.min(items.length - 1, Math.abs(step) === 1 ? (a + step + items.length) % items.length : a + step))) }
          if (e.key === 'Enter' && items[at]) { e.preventDefault(); pick(items[at]) }
        }} /></div>
        <div className="palette-list" id="palette-list" role="listbox" ref={list}>
          {items.map((i, n) => <div key={i.id} id={`p-${n}`} role="option" aria-selected={n === at} className={n === at ? 'on' : ''} onPointerMove={e => { if (e.movementX || e.movementY) setAt(n) }} onClick={() => pick(i)}>{i.path ? <Badge path={i.path} /> : <Icon n={i.icon!} s={15} />}<span><Mark text={i.label} hit={i.hit} /></span>{i.detail && <small>{i.detail}</small>}{i.key && <kbd>{i.key}</kbd>}</div>)}
          {!items.length && <p>{t('Nada coincide. Prueba con menos letras.', 'Nothing matches. Try fewer letters.')}</p>}
        </div>
        {mode !== 'themes' && <footer><span><kbd>&gt;</kbd> {t('comandos', 'commands')}</span><span><kbd>@</kbd> {t('símbolos', 'symbols')}</span><span><kbd>:</kbd> {t('línea', 'line')}</span></footer>}
      </div>
    </Overlay>
  )
}
