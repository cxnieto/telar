import { useEffect, useMemo, useState } from 'react'
import { api, message } from './api'
import { hooks, viewers } from './docs'
import { docText, Markdown } from './md'
import { highlight } from './monaco'
import { base, t, toast } from './store'
import { Btn, Empty } from './ui'

export function useDocText(path: string, delay = 200) {
  const [text, setText] = useState(() => docText(path))
  useEffect(() => {
    setText(docText(path))
    let id = 0
    const f = (d: { path: string }) => { if (d.path === path) { clearTimeout(id); id = window.setTimeout(() => setText(docText(path)), delay) } }
    hooks.change.add(f)
    hooks.open.add(f)
    return () => { clearTimeout(id); hooks.change.delete(f); hooks.open.delete(f) }
  }, [path, delay])
  return text
}

export function Grid({ columns, rows }: { columns: string[]; rows: string[][] }) {
  const [sort, setSort] = useState<[number, 1 | -1] | null>(null)
  const [filter, setFilter] = useState('')
  const [limit, setLimit] = useState(200)
  const shown = useMemo(() => {
    const q = filter.toLowerCase()
    const r = q ? rows.filter(x => x.some(c => c.toLowerCase().includes(q))) : [...rows]
    if (sort) r.sort((a, b) => { const [x, y] = [a[sort[0]] ?? '', b[sort[0]] ?? '']; return (x !== '' && y !== '' && !isNaN(+x) && !isNaN(+y) ? +x - +y : x.localeCompare(y)) * sort[1] })
    return r
  }, [rows, sort, filter])
  return (
    <div className="grid-view">
      <div className="bar"><input placeholder={t('Filtrar filas', 'Filter rows')} aria-label={t('Filtrar filas', 'Filter rows')} value={filter} onChange={e => setFilter(e.target.value)} /><span>{t(`${shown.length} filas, ${columns.length} columnas`, `${shown.length} rows, ${columns.length} columns`)}</span></div>
      <div className="grid-scroll" onScroll={e => { const x = e.currentTarget; if (x.scrollTop + x.clientHeight > x.scrollHeight - 400 && limit < shown.length) setLimit(limit + 300) }}>
        <table><thead><tr><th />{columns.map((c, i) => <th key={i} aria-sort={sort?.[0] === i ? (sort[1] === 1 ? 'ascending' : 'descending') : undefined}><button onClick={() => setSort(sort?.[0] === i ? (sort[1] === 1 ? [i, -1] : null) : [i, 1])}>{c}{sort?.[0] === i ? (sort[1] === 1 ? ' ↑' : ' ↓') : ''}</button></th>)}</tr></thead>
          <tbody>{shown.slice(0, limit).map((r, i) => <tr key={i}><td>{i + 1}</td>{columns.map((_, j) => <td key={j} title={r[j]} className={r[j] !== '' && !isNaN(+r[j]) ? 'num' : ''}>{r[j]}</td>)}</tr>)}</tbody></table>
      </div>
    </div>
  )
}
export function parseCsv(text: string, sep?: string) {
  const first = text.slice(0, text.search(/\r?\n|$/))
  sep ??= [',', ';', '\t', '|'].map(s => [s, first.split(s).length] as const).sort((a, b) => b[1] - a[1])[0][0]
  const rows: string[][] = [[]]
  let cell = ''
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quoted) { if (c === '"' && text[i + 1] === '"') { cell += '"'; i++ } else if (c === '"') quoted = false; else cell += c }
    else if (c === '"' && !cell) quoted = true
    else if (c === sep) { rows.at(-1)!.push(cell); cell = '' }
    else if (c === '\n') { rows.at(-1)!.push(cell.replace(/\r$/, '')); cell = ''; rows.push([]) }
    else cell += c
  }
  rows.at(-1)!.push(cell)
  if (rows.at(-1)!.length === 1 && !rows.at(-1)![0]) rows.pop()
  return rows
}
export function Csv({ path }: { path: string }) {
  const text = useDocText(path)
  const rows = useMemo(() => parseCsv(text, /\.tsv$/i.test(path) ? '\t' : undefined), [text, path])
  return rows.length ? <Grid columns={rows[0]} rows={rows.slice(1)} /> : <Empty title={t('El archivo está vacío', 'The file is empty')} />
}

function Sqlite({ path }: { path: string }) {
  const [tables, setTables] = useState<string[]>([])
  const [sql, setSql] = useState('')
  const [data, setData] = useState<{ columns: string[]; rows: string[][] } | null>(null)
  const [error, setError] = useState('')
  const go = async (q: string) => { setError(''); try { setData(await api.sqlQuery(path, q)) } catch (e) { setError(message(e)) } }
  const pick = (n: string) => { const q = `select * from "${n.replaceAll('"', '""')}" limit 1000`; setSql(q); void go(q) }
  useEffect(() => { void api.sqlTables(path).then(x => { setTables(x); if (x[0]) pick(x[0]) }).catch(e => setError(message(e))) }, [path])
  return (
    <div className="sqlite">
      <div className="bar">{tables.map(n => <button key={n} onClick={() => pick(n)}>{n}</button>)}</div>
      <div className="bar"><input className="grow mono" aria-label="SQL" value={sql} onChange={e => setSql(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') void go(sql) }} /><button className="primary" onClick={() => void go(sql)}>{t('Consultar', 'Query')}</button></div>
      {error ? <Empty title={t('La consulta falló', 'The query failed')} text={error} /> : data && <Grid {...data} />}
      <p className="note">{t('Se abre en modo de solo lectura: ninguna consulta puede cambiar los datos.', 'Opened read-only: no query can change the data.')}</p>
    </div>
  )
}
const kb = (n: number) => (n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`)
export function Unsupported({ path }: { path: string }) {
  const d = viewers.get(path)
  const [zoom, setZoom] = useState(1)
  if (!d) return <Empty title={t('No se pudo abrir', 'Could not open')} />
  if (d.kind === 'sqlite') return <Sqlite path={path} />
  if (d.kind === 'image') return <div className="image" onWheel={e => { if (e.ctrlKey) setZoom(z => Math.min(16, Math.max(0.1, z * (e.deltaY < 0 ? 1.15 : 0.87)))) }}><img src={d.url} alt={base(path)} style={{ transform: `scale(${zoom})`, imageRendering: zoom > 2 ? 'pixelated' : 'auto' }} /><div className="float"><Btn icon="minus" label={t('Alejar', 'Zoom out')} onClick={() => setZoom(zoom * 0.8)} />{Math.round(zoom * 100)}%<Btn icon="plus" label={t('Acercar', 'Zoom in')} onClick={() => setZoom(zoom * 1.25)} /><span>{kb(d.size)}</span></div></div>
  return <Empty title={d.kind === 'large' ? t('El archivo es muy grande para el editor', 'The file is too large for the editor') : t('Este archivo no es de texto', 'This is not a text file')} text={kb(d.size)}><button onClick={() => void api.reveal(path)}>{t('Mostrar en el sistema', 'Show in system')}</button></Empty>
}

const SIZES: [string, string][] = [['', 'Todo'], ['390', '390'], ['768', '768'], ['1280', '1280']]
export function Preview({ path, url }: { path: string; url: string }) {
  const [rev, setRev] = useState(0)
  const [width, setWidth] = useState('')
  const text = useDocText(path, 150)
  useEffect(() => { const f = () => setRev(r => r + 1); hooks.save.add(f); return () => { hooks.save.delete(f) } }, [])
  if (!url) return <div className="md-page"><Markdown text={text} path={path} /></div>
  return (
    <div className="preview">
      <div className="bar"><Btn icon="refresh" label={t('Recargar', 'Reload')} onClick={() => setRev(rev + 1)} /><span className="grow mono">{url}</span>{SIZES.map(([v, n]) => <button key={v} aria-pressed={width === v} className={width === v ? 'on' : ''} onClick={() => setWidth(v)}>{v ? n : t('Todo', 'Full')}</button>)}<Btn icon="out" label={t('Abrir en el navegador', 'Open in browser')} onClick={() => void api.openExternal(url)} /></div>
      <div className="frame"><iframe key={rev} title={base(path)} src={url} sandbox="allow-scripts allow-same-origin allow-forms allow-modals" style={width ? { width: `${width}px` } : undefined} /></div>
    </div>
  )
}

export interface HttpRequest { name: string; method: string; url: string; headers: Record<string, string>; body: string }
export function parseHttp(text: string): HttpRequest[] {
  const vars: Record<string, string> = {}
  for (const m of text.matchAll(/^@(\w+)\s*=\s*(.+)$/gm)) vars[m[1]] = m[2].trim()
  const fill = (s: string) => s.replace(/\{\{\s*(\w+)\s*\}\}/g, (m, k) => vars[k] ?? m)
  return text.split(/^###.*$/m).flatMap((block, i, all) => {
    const lines = block.replace(/\r/g, '').split('\n').filter(l => !/^\s*(#|\/\/|@\w+\s*=)/.test(l))
    while (lines.length && !lines[0].trim()) lines.shift()
    const m = lines[0]?.match(/^(?:(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\s+)?(\S+)/i)
    if (!m) return []
    const at = lines.findIndex((l, n) => n > 0 && !l.trim())
    const head = lines.slice(1, at < 0 ? undefined : at)
    const names = [...text.matchAll(/^###(.*)$/gm)].map(x => x[1].trim())
    return [{ name: (all.length > names.length ? names[i - 1] : names[i]) || '', method: (m[1] ?? 'GET').toUpperCase(), url: fill(m[2]), headers: Object.fromEntries(head.flatMap(h => { const c = h.indexOf(':'); return c > 0 ? [[h.slice(0, c).trim(), fill(h.slice(c + 1).trim())]] : [] })), body: at < 0 ? '' : fill(lines.slice(at + 1).join('\n').trim()) }]
  })
}
export function HttpView({ path }: { path: string }) {
  const text = useDocText(path)
  const list = useMemo(() => parseHttp(text), [text])
  const [res, setRes] = useState<{ status: number; statusText: string; headers: Record<string, string>; body: string; ms: number } | null>(null)
  const [html, setHtml] = useState('')
  const [busy, setBusy] = useState(-1)
  const send = async (r: HttpRequest, i: number) => {
    setBusy(i)
    try {
      const x = await api.httpSend(r)
      setRes(x)
      const json = /json/.test(x.headers['content-type'] ?? '')
      setHtml(await highlight(json ? JSON.stringify(JSON.parse(x.body), null, 2) : x.body.slice(0, 200000), json ? 'json' : /html/.test(x.headers['content-type'] ?? '') ? 'html' : 'text'))
    } catch (e) { toast(`${r.url}: ${message(e)}`, 'error') }
    setBusy(-1)
  }
  if (!list.length) return <Empty title={t('Escribe una petición', 'Write a request')} text={t('Cambia a texto y escribe, por ejemplo: GET https://api.github.com. Separa varias con ###.', 'Switch to text and write, for example: GET https://api.github.com. Separate several with ###.')} />
  return (
    <div className="http">
      <div className="http-list">{list.map((r, i) => <button key={i} onClick={() => void send(r, i)} disabled={busy >= 0}><b className={r.method.toLowerCase()}>{r.method}</b><span>{r.name || r.url}</span>{busy === i ? <span className="weaving" /> : <span>{t('Enviar', 'Send')}</span>}</button>)}</div>
      <div className="http-res">{res ? <><div className="bar"><b className={res.status < 400 ? 'good' : 'bad'}>{res.status} {res.statusText}</b><span>{res.ms} ms</span><span>{kb(res.body.length)}</span><details><summary>{t('Cabeceras', 'Headers')}</summary><pre>{Object.entries(res.headers).map(([k, v]) => `${k}: ${v}`).join('\n')}</pre></details></div><div className="shiki-out" dangerouslySetInnerHTML={{ __html: html }} /></> : <Empty title={t('Aquí sale la respuesta', 'The response shows up here')} />}</div>
    </div>
  )
}
