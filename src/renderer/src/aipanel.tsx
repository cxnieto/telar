import { useEffect, useRef, useState } from 'react'
import { change, openSettings } from './actions'
import { approve, chat, clearChat, provider, quick, sendChat, stopChat, type UiMessage, type UiTool } from './ai'
import { api } from './api'
import { openDiff } from './docs'
import { fuzzy } from './palette'
import { Markdown } from './md'
import { activeTab, base, set, t, use } from './store'
import { Badge, Btn, Icon } from './ui'

const verbs = (x: UiTool): string => ({ list_files: t('Lista los archivos', 'Lists the files'), read_file: t(`Lee ${x.args.path}`, `Reads ${x.args.path}`), search: t(`Busca "${x.args.query}"`, `Searches "${x.args.query}"`), diagnostics: t('Revisa los problemas', 'Checks the problems'), edit_file: t(`Cambia ${x.args.path}`, `Changes ${x.args.path}`), write_file: t(`Escribe ${x.args.path}`, `Writes ${x.args.path}`), run_command: t('Ejecuta un comando', 'Runs a command') })[x.name] ?? x.name.replace('__', ': ')
function Tool({ x }: { x: UiTool }) {
  const [openIt, setOpen] = useState(false)
  const count = x.change && { add: x.change.after.split('\n').length, old: x.change.before.split('\n').length }
  return (
    <div className={`tool ${x.state}`}>
      <button className="tool-head" onClick={() => setOpen(!openIt)} aria-expanded={openIt}><i />{verbs(x)}<Icon n={openIt ? 'down' : 'chevron'} s={13} /></button>
      {x.name === 'run_command' && <pre>{x.args.command}</pre>}
      {!['list_files', 'read_file', 'search', 'diagnostics', 'edit_file', 'write_file', 'run_command'].includes(x.name) && (openIt || x.state === 'ask') && <pre>{JSON.stringify(x.args, null, 2)}</pre>}
      {x.change && count && <div className="tool-row"><small>{x.change.before ? t(`${count.old} a ${count.add} líneas`, `${count.old} to ${count.add} lines`) : t(`Archivo nuevo, ${count.add} líneas`, `New file, ${count.add} lines`)}</small><button onClick={() => openDiff(`${base(x.change!.path)} (${t('propuesta de la IA', 'AI proposal')} ${x.id.slice(-4)})`, x.change!.before, x.change!.after)}>{t('Ver el cambio', 'View the change')}</button></div>}
      {x.state === 'ask' && <div className="tool-row"><button className="primary" onClick={() => approve(x.id, true)}>{x.name === 'run_command' ? t('Ejecutar', 'Run') : t('Permitir', 'Allow')}</button><button onClick={() => approve(x.id, false)}>{t('Rechazar', 'Reject')}</button>{x.name !== 'run_command' && <button onClick={() => approve(x.id, true, true)}>{x.change ? t('Permitir todos los cambios', 'Allow all changes') : t('Permitir siempre', 'Always allow')}</button>}</div>}
      {openIt && x.result && <pre className="tool-out">{x.result.slice(0, 6000)}</pre>}
    </div>
  )
}
const Message = ({ m, live }: { m: UiMessage; live: boolean }) => (
  <div className={`msg ${m.role}`}>
    {m.context.length > 0 && <div className="ctx">{m.context.map(c => <span key={c}>{c}</span>)}</div>}
    {m.thinking && <details><summary>{t('Razonamiento', 'Reasoning')}</summary><p>{m.thinking}</p></details>}
    {m.role === 'assistant' ? m.text ? <Markdown text={m.text} tools /> : live && !m.tools.length && <span className="weaving" role="status" aria-label={t('Pensando', 'Thinking')} /> : <p>{m.text}</p>}
    {m.tools.map(x => <Tool key={x.id} x={x} />)}
    {m.role === 'error' && <button onClick={() => openSettings('ai')}>{t('Abrir ajustes de IA', 'Open AI settings')}</button>}
  </div>
)

export function AiPanel() {
  const c = chat.use(s => s)
  const s = use(x => x.settings)
  const tab = use(activeTab)
  const [text, setText] = useState('')
  const [files, setFiles] = useState<string[]>([])
  const [models, setModels] = useState<string[]>([])
  const end = useRef<HTMLDivElement>(null)
  const stick = useRef(true)
  const p = provider()
  const at = text.match(/@([^\s@]*)$/)
  const hits = at ? files.map(f => ({ f, m: fuzzy(at[1], f) })).filter(x => x.m).sort((a, b) => b.m!.score - a.m!.score).slice(0, 7) : []
  useEffect(() => { if (stick.current) end.current?.scrollIntoView({ block: 'end' }) }, [c.messages])
  useEffect(() => { let on = true; void api.aiModels(p).then(m => on && setModels(m)).catch(() => on && setModels([])); return () => { on = false } }, [p.id, p.url])
  useEffect(() => { if (at) void api.listFiles().then(setFiles) }, [!!at])
  const attach = (f: string) => { chat.set(x => ({ files: [...new Set([...x.files, f])] })); setText(text.replace(/@[^\s@]*$/, '')) }
  const send = () => { if (!text.trim() || c.busy) return; stick.current = true; void sendChat(text); setText('') }
  return (
    <aside className="ai" aria-label={t('IA', 'AI')}>
      <header><Icon n="ai" /><div className="seg" role="radiogroup" aria-label={t('Modo', 'Mode')}><button role="radio" aria-checked={c.mode === 'ask'} className={c.mode === 'ask' ? 'on' : ''} onClick={() => chat.set({ mode: 'ask' })}>{t('Preguntar', 'Ask')}</button><button role="radio" aria-checked={c.mode === 'agent'} className={c.mode === 'agent' ? 'on' : ''} onClick={() => chat.set({ mode: 'agent' })}>{t('Agente', 'Agent')}</button></div><span className="grow" /><Btn icon="plus" label={t('Conversación nueva', 'New conversation')} onClick={clearChat} /><Btn icon="settings" label={t('Ajustes de IA', 'AI settings')} onClick={() => openSettings('ai')} /><Btn icon="close" label={t('Cerrar', 'Close')} onClick={() => set({ ai: false })} /></header>
      <div className="msgs" onScroll={e => { const x = e.currentTarget; stick.current = x.scrollHeight - x.scrollTop - x.clientHeight < 60 }}>
        {!c.messages.length && <div className="ai-start">
          <h3>{c.mode === 'ask' ? t('Pregunta sobre tu código', 'Ask about your code') : t('Pide una tarea completa', 'Ask for a whole task')}</h3>
          <p>{c.mode === 'ask' ? t('Ve el archivo abierto o lo que tengas seleccionado. Escribe @ para sumar otros archivos.', 'It sees the open file or your selection. Type @ to add other files.') : t('Busca, edita y ejecuta por su cuenta. Te pide permiso antes de cambiar un archivo o correr un comando.', 'It searches, edits and runs on its own. It asks before changing a file or running a command.')}</p>
          {c.mode === 'ask' && tab?.kind === 'file' && <div className="chips"><button onClick={quick.explain}>{t('Explicar', 'Explain')}</button><button onClick={quick.fix}>{t('Corregir', 'Fix')}</button><button onClick={quick.tests}>{t('Escribir pruebas', 'Write tests')}</button><button onClick={quick.review}>{t('Revisar', 'Review')}</button></div>}
          {!models.length && <p className="note">{p.kind === 'ollama' ? t('Ollama no responde. Ábrelo, o instálalo desde Herramientas.', 'Ollama is not answering. Open it, or install it from Tools.') : t('El proveedor no responde todavía.', 'The provider is not answering yet.')} <button className="link" onClick={() => openSettings('ai')}>{t('Ajustes de IA', 'AI settings')}</button></p>}
        </div>}
        {c.messages.map((m, i) => <Message key={m.id} m={m} live={c.busy && i === c.messages.length - 1} />)}
        <div ref={end} />
      </div>
      <div className="ai-box">
        {hits.length > 0 && <div className="mentions">{hits.map(h => <button key={h.f} onClick={() => attach(h.f)}><Badge path={h.f} />{base(h.f)}<small>{h.f}</small></button>)}</div>}
        <div className="ctx">
          {tab?.kind === 'file' && <button aria-pressed={c.includeActive} className={c.includeActive ? '' : 'off'} title={t('Incluir el archivo abierto', 'Include the open file')} onClick={() => chat.set({ includeActive: !c.includeActive })}>{tab.title}</button>}
          {c.files.map(f => <button key={f} title={t('Quitar', 'Remove')} onClick={() => chat.set({ files: c.files.filter(x => x !== f) })}>{base(f)} <Icon n="close" s={11} /></button>)}
        </div>
        <textarea className="ai-input" rows={3} value={text} aria-label={t('Mensaje', 'Message')} placeholder={c.mode === 'ask' ? t('Escribe tu pregunta', 'Write your question') : t('Describe la tarea', 'Describe the task')} onChange={e => setText(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); hits.length ? attach(hits[0].f) : send() } }} />
        <div className="ai-foot">
          <select aria-label={t('Modelo', 'Model')} value={p.model} onChange={e => change({ providers: s.providers.map(x => (x.id === p.id ? { ...x, model: e.target.value } : x)) })}>{[...new Set([p.model, ...models])].filter(Boolean).map(m => <option key={m}>{m}</option>)}</select>
          <span className="grow" />
          {c.busy ? <button onClick={stopChat}><Icon n="stop" s={13} /> {t('Detener', 'Stop')}</button> : <button className="primary" disabled={!text.trim()} onClick={send}>{t('Enviar', 'Send')}</button>}
        </div>
      </div>
    </aside>
  )
}
