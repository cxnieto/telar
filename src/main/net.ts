import http from 'node:http'
import fsp from 'node:fs/promises'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { ctx, isSecretFile, isTrusted } from './ctx'

const TYPES: Record<string, string> = { html: 'text/html', htm: 'text/html', css: 'text/css', js: 'text/javascript', mjs: 'text/javascript', json: 'application/json', svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', ico: 'image/x-icon', wasm: 'application/wasm', woff2: 'font/woff2', mp3: 'audio/mpeg', mp4: 'video/mp4', txt: 'text/plain', pdf: 'application/pdf' }
let server: http.Server | null = null
let root = ''

export const netApi = {
  preview: async (file: string) => {
    root = ctx.root && !path.relative(ctx.root, file).startsWith('..') && !path.isAbsolute(path.relative(ctx.root, file)) ? ctx.root : path.dirname(file)
    if (!server) {
      server = http.createServer(async (req, res) => {
        const { port } = server!.address() as { port: number }
        if (req.headers.host !== `127.0.0.1:${port}`) { res.writeHead(403).end(); return }
        try {
          const full = path.join(root, decodeURIComponent(new URL(req.url!, 'http://x').pathname))
          const real = await fsp.realpath(full)
          const rel = path.relative(await fsp.realpath(root), real)
          if (rel.startsWith('..') || path.isAbsolute(rel) || isSecretFile(real) || /(^|[\\/])\.git([\\/]|$)/.test(rel)) throw new Error('forbidden')
          const type = TYPES[path.extname(full).slice(1).toLowerCase()] ?? 'application/octet-stream'
          res.writeHead(200, { 'content-type': `${type}; charset=utf-8`, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' }).end(await fsp.readFile(full))
        } catch { res.writeHead(404, { 'content-type': 'text/plain' }).end('404') }
      })
      await new Promise<void>(r => server!.listen(0, '127.0.0.1', r))
    }
    const { port } = server.address() as { port: number }
    return `http://127.0.0.1:${port}/${path.relative(root, file).split(path.sep).map(encodeURIComponent).join('/')}`
  },
  httpSend: async (r: { method: string; url: string; headers: Record<string, string>; body?: string }) => {
    const t = performance.now()
    const res = await fetch(r.url, { method: r.method, headers: r.headers, body: /^(GET|HEAD)$/.test(r.method) ? undefined : r.body, signal: AbortSignal.timeout(60_000) })
    const body = await res.text()
    return { status: res.status, statusText: res.statusText, headers: Object.fromEntries(res.headers), body: body.slice(0, 2_000_000), ms: Math.round(performance.now() - t) }
  },
  sqlTables: (file: string) => {
    const db = new DatabaseSync(file, { readOnly: true })
    try { return (db.prepare("select name from sqlite_master where type in ('table','view') and name not like 'sqlite_%' order by name").all() as { name: string }[]).map(r => r.name) } finally { db.close() }
  },
  sqlQuery: (file: string, sql: string) => {
    const db = new DatabaseSync(file, { readOnly: true })
    try {
      const s = db.prepare(sql)
      const columns = s.columns().map(c => c.name)
      const rows: string[][] = []
      for (const r of s.iterate() as Iterable<Record<string, unknown>>) {
        rows.push(columns.map(c => (r[c] === null ? 'NULL' : r[c] instanceof Uint8Array ? `[${(r[c] as Uint8Array).length} bytes]` : String(r[c]))))
        if (rows.length >= 1000) break
      }
      return { columns, rows }
    } finally { db.close() }
  },
  format: async (file: string, text: string, tabSize: number) => {
    const prettier = await import('prettier')
    const config = isTrusted() ? await prettier.resolveConfig(file, { editorconfig: true }).catch(() => null) : null
    return prettier.format(text, { tabWidth: tabSize, ...config, filepath: file })
  }
}
