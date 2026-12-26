import DOMPurify from 'dompurify'
import { marked } from 'marked'
import { useEffect, useRef } from 'react'
import { api } from './api'
import { docs, editor, newFile, open } from './docs'
import { highlight } from './monaco'
import { dirname, join, t, toast } from './store'

export const clean = (html: string) => DOMPurify.sanitize(html, { FORBID_TAGS: ['style', 'form', 'input', 'iframe'], FORBID_ATTR: ['style', 'id', 'class'] })
const langOf = (c: Element) => c.getAttribute('data-lang') ?? ''

export function Markdown({ text, path, tools }: { text: string; path?: string; tools?: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    let live = true
    const el = ref.current!
    const r = new marked.Renderer()
    r.code = ({ text: c, lang }) => `<pre><code data-lang="${(lang ?? '').replace(/[^\w+#-]/g, '')}">${c.replace(/[&<>]/g, x => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[x]!)}</code></pre>`
    el.innerHTML = DOMPurify.sanitize(marked.parse(text, { renderer: r, async: false, gfm: true }) as string, { FORBID_TAGS: ['style', 'form', 'iframe'], FORBID_ATTR: ['style', 'id', 'class'], ADD_ATTR: ['data-lang'] })
    for (const a of el.querySelectorAll('a')) a.addEventListener('click', e => {
      e.preventDefault()
      const h = a.getAttribute('href') ?? ''
      if (/^https?:/i.test(h)) void api.openExternal(h)
      else if (path && h && !h.startsWith('#')) void open(join(dirname(path), decodeURIComponent(h.split('#')[0])))
    })
    if (path) for (const i of el.querySelectorAll('img')) { const s = i.getAttribute('src') ?? ''; if (!/^(https?|data):/i.test(s)) void api.readFile(join(dirname(path), decodeURIComponent(s))).then(f => { if (f.kind === 'image') i.src = f.url }).catch(() => undefined) }
    for (const c of el.querySelectorAll('pre > code')) {
      const pre = c.parentElement!
      const code = c.textContent ?? ''
      if (tools) {
        const bar = document.createElement('div')
        bar.className = 'code-tools'
        const add = (label: string, run: () => void) => { const b = document.createElement('button'); b.textContent = label; b.onclick = run; bar.append(b) }
        add(t('Copiar', 'Copy'), () => { void navigator.clipboard.writeText(code); toast(t('Copiado', 'Copied'), 'ok') })
        add(t('Insertar', 'Insert'), () => { const e = editor(); if (e?.getModel()) { e.executeEdits('ai', [{ range: e.getSelection()!, text: code, forceMoveMarkers: true }]); e.focus() } else newFile(code) })
        pre.append(bar)
      }
      void highlight(code, langOf(c)).then(h => { if (!live) return; const x = new DOMParser().parseFromString(h, 'text/html').querySelector('code'); if (x) c.replaceChildren(...x.childNodes) }).catch(() => undefined)
    }
    return () => { live = false }
  }, [text, path, tools])
  return <div className="md" ref={ref} />
}
export const docText = (p: string) => docs.get(p)?.model.getValue() ?? ''
