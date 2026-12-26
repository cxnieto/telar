import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { change, importTheme, setTheme } from './actions'
import { startMcp, chat } from './ai'
import { api, message } from './api'
import { capturing, chordOf, commands, keyOf, title } from './commands'
import { codeFonts, uiFonts } from './fonts'
import { settings, set, t, toast, use, type Settings } from './store'
import { dyes, loadTheme, paletteOf, themeList, type Palette, type ThemeInfo } from './themes'
import { Btn, Icon } from './ui'
import type { AiProvider } from '../../shared/types'

const Row = ({ name, hint, children }: { name: string; hint?: string; children: ReactNode }) => <div className="row"><div><b>{name}</b>{hint && <small>{hint}</small>}</div><div className="ctl">{children}</div></div>
const Toggle = ({ k, name, hint }: { k: keyof Settings; name: string; hint?: string }) => { const v = use(s => s.settings[k]) as boolean; return <Row name={name} hint={hint}><button role="switch" aria-checked={v} aria-label={name} className="switch" onClick={() => change({ [k]: !v })}><i /></button></Row> }
function Pick<K extends keyof Settings>({ k, name, hint, items }: { k: K; name: string; hint?: string; items: [Settings[K], string][] }) {
  const v = use(s => s.settings[k])
  return <Row name={name} hint={hint}><div className="seg" role="radiogroup" aria-label={name}>{items.map(([id, label]) => <button key={String(id)} role="radio" aria-checked={v === id} className={v === id ? 'on' : ''} onClick={() => change({ [k]: id } as any)}>{label}</button>)}</div></Row>
}
const Num = ({ k, name, min, max, step = 1 }: { k: 'fontSize' | 'lineHeight' | 'tabSize'; name: string; min: number; max: number; step?: number }) => { const v = use(s => s.settings[k]); return <Row name={name}><input type="range" aria-label={name} min={min} max={max} step={step} value={v} onChange={e => change({ [k]: +e.target.value })} /><output>{v}</output></Row> }

const cache = new Map<string, { p: Palette; c: string[] }>()
export function Swatch({ info, onPick, active }: { info: ThemeInfo; onPick: (e: React.MouseEvent) => void; active: boolean }) {
  const [x, setX] = useState(cache.get(info.id))
  const ref = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (x) return
    const o = new IntersectionObserver(async ([e]) => {
      if (!e.isIntersecting) return
      o.disconnect()
      const th = await loadTheme(info.id, settings().customThemes)
      const p = paletteOf(th, '')
      const all = ((th.settings ?? th.tokenColors ?? []) as any[]).map(r => r.settings?.foreground).filter(c => /^#[0-9a-f]{6}/i.test(c ?? ''))
      const v = { p, c: [...new Set(all.map(c => c.slice(0, 7)))].filter(c => c.toLowerCase() !== p.fg.toLowerCase()).slice(1, 6) }
      cache.set(info.id, v)
      setX(v)
    })
    o.observe(ref.current!)
    return () => o.disconnect()
  }, [info.id, x])
  const c = x?.c ?? []
  return (
    <button ref={ref} className={`swatch ${active ? 'on' : ''}`} aria-pressed={active} onClick={onPick} style={x ? { background: x.p.bg, color: x.p.fg, borderColor: active ? x.p.accent : x.p.line } : undefined}>
      <span className="sw-code" aria-hidden="true"><i style={{ background: c[0], width: '26%' }} /><i style={{ background: c[3] ?? c[1], width: '38%' }} /><br /><i style={{ background: 'transparent', width: '10%' }} /><i style={{ background: c[1], width: '45%' }} /><i style={{ background: c[2], width: '18%' }} /><br /><i style={{ background: 'transparent', width: '10%' }} /><i style={{ background: c[4] ?? c[0], width: '22%' }} /><i style={{ background: x?.p.accent, width: '30%' }} /></span>
      <span>{info.name}</span>
    </button>
  )
}

function Look() {
  const s = use(x => x.settings)
  const [all, setAll] = useState(false)
  const [q, setQ] = useState('')
  const list = useMemo(() => themeList(s.customThemes), [s.customThemes])
  const shown = list.filter(i => (all || q ? true : i.own) && i.name.toLowerCase().includes(q.toLowerCase()))
  return <>
    <h2>{t('Tema', 'Theme')}</h2>
    <div className="bar"><input className="grow" placeholder={t(`Buscar entre ${list.length} temas`, `Search ${list.length} themes`)} aria-label={t('Buscar tema', 'Search theme')} value={q} onChange={e => setQ(e.target.value)} /><button onClick={() => setAll(!all)}>{all ? t('Ver solo los de Telar', 'Show only Telar themes') : t('Ver todos', 'Show all')}</button><button onClick={() => void importTheme()}>{t('Importar de VS Code', 'Import from VS Code')}</button></div>
    <div className="swatches">{shown.map(i => <Swatch key={i.id} info={i} active={s.theme === i.id} onPick={e => setTheme(i.id, { x: e.clientX || innerWidth / 2, y: e.clientY || innerHeight / 2 })} />)}</div>
    <Row name={t('Color de acento', 'Accent color')} hint={t('Botones, cursor y selección', 'Buttons, cursor and selection')}><input type="color" aria-label={t('Color de acento', 'Accent color')} value={s.accent || dyes[s.theme]?.accent || '#8fb8ff'} onChange={e => change({ accent: e.target.value })} />{s.accent && <button onClick={() => change({ accent: '' })}>{t('Usar el del tema', 'Use the theme one')}</button>}</Row>
    <h2>{t('Letra del código', 'Code font')}</h2>
    <div className="fonts">{codeFonts.map(f => <button key={f.id} aria-pressed={s.font === f.id} className={s.font === f.id ? 'on' : ''} onClick={() => change({ font: f.id })}><code style={{ fontFamily: `"${f.id}"`, fontVariantLigatures: s.ligatures ? 'normal' : 'none' }}>{'if (a != b) => 0O 1lI'}</code><span><b>{f.name}</b><small>{t(f.es, f.en)}</small></span></button>)}</div>
    <Num k="fontSize" name={t('Tamaño', 'Size')} min={10} max={28} /><Num k="lineHeight" name={t('Espacio entre líneas', 'Line spacing')} min={1.2} max={2.2} step={0.1} />
    <Toggle k="ligatures" name={t('Ligaduras', 'Ligatures')} hint={t('Une símbolos como => y !=', 'Joins symbols like => and !=')} />
    <Row name={t('Letra de la interfaz', 'Interface font')}><select aria-label={t('Letra de la interfaz', 'Interface font')} value={s.uiFont} onChange={e => change({ uiFont: e.target.value })}>{uiFonts.map(f => <option key={f.id} value={f.id}>{f.name}</option>)}</select></Row>
    <h2>{t('Movimiento y efectos', 'Motion and effects')}</h2>
    <Pick k="motion" name={t('Animaciones', 'Animations')} hint={t('Si Windows pide menos movimiento, Telar lo respeta', 'If Windows asks for less motion, Telar respects it')} items={[['full', t('Todas', 'All')], ['calm', t('Pocas', 'Few')], ['off', t('Ninguna', 'None')]]} />
    <Pick k="particles" name={t('Partículas al escribir', 'Particles while typing')} items={[['off', t('No', 'Off')], ['soft', t('Suaves', 'Soft')], ['strong', t('Intensas', 'Strong')]]} />
    <Pick k="ambient" name={t('Fondo vivo', 'Living background')} items={[['auto', t('Según el tema', 'By theme')], ['threads', t('Hilos', 'Threads')], ['embers', t('Brasas', 'Embers')], ['rain', t('Lluvia', 'Rain')], ['fireflies', t('Luciérnagas', 'Fireflies')], ['snow', t('Nieve', 'Snow')], ['stars', t('Estrellas', 'Stars')], ['off', t('No', 'Off')]]} />
    <Toggle k="ambientEditor" name={t('Fondo vivo también sobre el editor', 'Living background over the editor too')} hint={t('Muy tenue; gasta algo más de batería', 'Very faint; uses a bit more battery')} />
    <Toggle k="sounds" name={t('Sonidos', 'Sounds')} hint={t('Teclas y resultado de cada ejecución', 'Keys and the result of each run')} />
  </>
}
function EditorPart() {
  const plat = use(s => s.platform)
  return <>
    <h2>{t('Uso', 'Use')}</h2>
    <Pick k="lang" name={t('Idioma', 'Language')} items={[['es', 'Español'], ['en', 'English']]} />
    <Pick k="mode" name={t('Modo', 'Mode')} hint={t('El simple esconde Git, depuración y detalles del editor', 'Simple hides Git, debugging and editor details')} items={[['simple', t('Simple', 'Simple')], ['full', t('Completo', 'Full')]]} />
    <Pick k="autoSave" name={t('Guardado automático', 'Auto save')} items={[['delay', t('Tras 1 segundo', 'After 1 second')], ['focus', t('Al salir del editor', 'When leaving the editor')], ['off', t('No', 'Off')]]} />
    <Toggle k="formatOnSave" name={t('Dar formato al guardar', 'Format on save')} hint={t('Solo cuando guardas con el atajo', 'Only when you save with the shortcut')} /><Toggle k="trimOnSave" name={t('Quitar espacios al final de las líneas al guardar', 'Trim trailing spaces on save')} />
    <h2>{t('Apariencia del editor', 'Editor appearance')}</h2>
    <Num k="tabSize" name={t('Espacios por tabulación', 'Spaces per tab')} min={2} max={8} />
    <Pick k="lineNumbers" name={t('Números de línea', 'Line numbers')} items={[['on', t('Sí', 'On')], ['relative', t('Relativos', 'Relative')], ['off', t('No', 'Off')]]} />
    <Pick k="cursor" name={t('Cursor', 'Cursor')} items={[['line', t('Línea', 'Line')], ['block', t('Bloque', 'Block')], ['underline', t('Subrayado', 'Underline')]]} />
    <Toggle k="smoothCursor" name={t('Cursor con movimiento suave', 'Smooth cursor')} /><Toggle k="wrap" name={t('Ajustar líneas largas', 'Wrap long lines')} /><Toggle k="minimap" name={t('Minimapa', 'Minimap')} /><Toggle k="sticky" name={t('Mantener visible la función actual', 'Keep the current function visible')} /><Toggle k="whitespace" name={t('Mostrar espacios', 'Show whitespace')} /><Toggle k="blame" name={t('Quién escribió cada línea', 'Who wrote each line')} hint={t('Según Git, junto al cursor', 'From Git, next to the cursor')} />
    {plat === 'win32' && <Shell />}
  </>
}
function Shell() {
  const v = use(s => s.settings.shell)
  const [list, setList] = useState<{ name: string }[]>([])
  useEffect(() => { void api.shells().then(setList) }, [])
  return <Row name={t('Terminal', 'Terminal')}><select aria-label="Terminal" value={v || list[0]?.name} onChange={e => change({ shell: e.target.value })}>{list.map(x => <option key={x.name}>{x.name}</option>)}</select></Row>
}
function Json<K extends 'run' | 'snippets' | 'mcp'>({ k, name, hint, example, after }: { k: K; name: string; hint: string; example: string; after?: () => void }) {
  const v = use(s => s.settings[k])
  const [text, setText] = useState(Object.keys(v).length ? JSON.stringify(v, null, 2) : '')
  const [err, setErr] = useState('')
  return <div className="json"><b>{name}</b><small>{hint}</small><textarea spellCheck={false} aria-label={name} rows={6} placeholder={example} value={text} onChange={e => { setText(e.target.value); setErr('') }} /><div><button onClick={() => { try { const x = text.trim() ? JSON.parse(text) : {}; if (typeof x !== 'object' || Array.isArray(x)) throw new Error('{ }'); change({ [k]: x } as any); toast(t('Guardado', 'Saved'), 'ok'); after?.() } catch (e) { setErr(message(e)) } }}>{t('Guardar', 'Save')}</button>{err && <em className="bad">{t('El JSON tiene un error: ', 'The JSON has an error: ')}{err}</em>}</div></div>
}
function Provider({ p }: { p: AiProvider }) {
  const s = use(x => x.settings)
  const [models, setModels] = useState<string[]>([])
  const [has, setHas] = useState(false)
  const [state, setState] = useState('')
  const key = useRef<HTMLInputElement>(null)
  const put = (q: Partial<AiProvider>) => change({ providers: s.providers.map(x => (x.id === p.id ? { ...x, ...q } : x)) })
  const test = async () => { setState('…'); try { const m = await api.aiModels(p); setModels(m); setState(t(`Conectado: ${m.length} modelos`, `Connected: ${m.length} models`)) } catch (e) { setState(message(e)) } }
  useEffect(() => { void api.hasKey(p.id).then(setHas) }, [p.id])
  return (
    <fieldset className={`provider ${s.provider === p.id ? 'on' : ''}`}>
      <legend><label><input type="radio" name="provider" checked={s.provider === p.id} onChange={() => change({ provider: p.id })} /> {p.name}</label></legend>
      <label>{t('Dirección', 'Address')}<input value={p.url} onChange={e => put({ url: e.target.value.trim() })} /></label>
      <label>{t('Modelo', 'Model')}<input list={`m-${p.id}`} value={p.model} onChange={e => put({ model: e.target.value.trim() })} /><datalist id={`m-${p.id}`}>{models.map(m => <option key={m}>{m}</option>)}</datalist></label>
      {p.kind !== 'anthropic' && <label>{t('Modelo para autocompletar', 'Model for autocomplete')}<input list={`m-${p.id}`} value={p.fim ?? ''} placeholder={p.model} onChange={e => put({ fim: e.target.value.trim() })} /></label>}
      {p.kind !== 'ollama' && <label>{t('Clave', 'Key')}<span className="key"><input ref={key} type="password" autoComplete="off" placeholder={has ? t('Guardada y cifrada', 'Saved and encrypted') : t('Sin clave', 'No key')} /><button onClick={async () => { await api.setKey(p.id, key.current!.value); key.current!.value = ''; setHas(await api.hasKey(p.id)); toast(t('Clave actualizada', 'Key updated'), 'ok') }}>{t('Guardar', 'Save')}</button></span></label>}
      <div><button onClick={() => void test()}>{t('Probar conexión', 'Test connection')}</button> <span aria-live="polite">{state}</span></div>
      {p.kind === 'ollama' && <small>{t('Gratis y en tu PC: tu código no sale de ella. Descarga los modelos con: ollama pull qwen2.5-coder:7b y ollama pull qwen2.5-coder:1.5b-base', 'Free and on your PC: your code stays there. Download the models with: ollama pull qwen2.5-coder:7b and ollama pull qwen2.5-coder:1.5b-base')}</small>}
      {p.kind === 'anthropic' && <small>{t('De pago por uso. Lo que envíes al chat sale a los servidores de Anthropic.', 'Paid per use. What you send to the chat goes to Anthropic servers.')}</small>}
    </fieldset>
  )
}
function Ai() {
  const s = use(x => x.settings)
  const mcp = chat.use(x => x.mcp)
  return <>
    <h2>{t('Modelo', 'Model')}</h2>
    {s.providers.map(p => <Provider key={p.id} p={p} />)}
    <h2>{t('Comportamiento', 'Behavior')}</h2>
    <Toggle k="autocomplete" name={t('Autocompletar con IA mientras escribes', 'AI autocomplete while typing')} hint={t('Texto gris que aceptas con Tab. Necesita un modelo que complete en medio, como qwen2.5-coder', 'Grey text you accept with Tab. Needs a fill-in-the-middle model such as qwen2.5-coder')} />
    <div className="json"><b>{t('Instrucciones para la IA', 'Instructions for the AI')}</b><textarea aria-label={t('Instrucciones para la IA', 'Instructions for the AI')} rows={4} defaultValue={s.aiInstructions} onBlur={e => change({ aiInstructions: e.target.value })} /></div>
    <p className="note">{t('Los archivos .env, claves y certificados nunca se envían a la IA, y el agente no puede abrirlos.', '.env files, keys and certificates are never sent to the AI, and the agent cannot open them.')}</p>
    <h2>{t('Servidores MCP', 'MCP servers')}</h2>
    <Json k="mcp" name={t('Herramientas extra para el agente', 'Extra tools for the agent')} hint={t('Mismo formato que Claude Desktop, sin la capa "mcpServers".', 'Same format as Claude Desktop, without the "mcpServers" layer.')} example={'{\n  "unity-lens": { "command": "unity-lens", "args": [] }\n}'} after={() => void startMcp()} />
    {Object.entries(mcp).map(([n, m]) => <Row key={n} name={n} hint={m.error ?? m.tools.map(x => x.name).join(', ')}><span className={m.state === 'ready' ? 'good' : m.state === 'failed' ? 'bad' : ''}>{{ ready: t(`${m.tools.length} herramientas`, `${m.tools.length} tools`), starting: t('Iniciando', 'Starting'), failed: t('Falló', 'Failed') }[m.state]}</span></Row>)}
  </>
}
function Keys() {
  const s = use(x => x.settings)
  const [q, setQ] = useState('')
  const [wait, setWait] = useState('')
  useEffect(() => {
    if (!wait) return
    capturing.on = true
    let first = ''
    let timer = 0
    const end = (k?: string) => { capturing.on = false; clearTimeout(timer); setWait(''); if (k !== undefined) { const clash = k && commands.find(c => c.id !== wait && keyOf(c.id) === k); change({ keys: { ...settings().keys, [wait]: k } }); if (clash) toast(t(`También lo usa: ${title(clash)}`, `Also used by: ${title(clash)}`)) } }
    const f = (e: KeyboardEvent) => {
      e.preventDefault()
      e.stopPropagation()
      if (e.key === 'Escape') return end()
      if (e.key === 'Backspace' && !e.ctrlKey) return end('')
      const c = chordOf(e)
      if (!c) return
      if (first) return end(`${first} ${c}`)
      first = c
      if (c.startsWith('Ctrl+')) timer = window.setTimeout(() => end(first), 900)
      else end(c)
    }
    addEventListener('keydown', f, true)
    return () => { removeEventListener('keydown', f, true); capturing.on = false; clearTimeout(timer) }
  }, [wait])
  const list = commands.filter(c => (title(c) + keyOf(c.id)).toLowerCase().includes(q.toLowerCase()))
  return <>
    <h2>{t('Atajos', 'Shortcuts')}</h2>
    <Pick k="keymap" name={t('Partir de los atajos de', 'Start from the shortcuts of')} items={[['vscode', 'VS Code'], ['jetbrains', 'JetBrains'], ['sublime', 'Sublime Text']]} />
    <Toggle k="vim" name={t('Teclas de Vim en el editor', 'Vim keys in the editor')} />
    <div className="bar"><input className="grow" placeholder={t('Buscar atajo', 'Search shortcut')} aria-label={t('Buscar atajo', 'Search shortcut')} value={q} onChange={e => setQ(e.target.value)} />{Object.keys(s.keys).length > 0 && <button onClick={() => change({ keys: {} })}>{t('Deshacer mis cambios', 'Undo my changes')}</button>}</div>
    <div className="keys">{list.map(c => <button key={c.id} onClick={() => setWait(c.id)}><span>{title(c)}</span>{wait === c.id ? <em>{t('Pulsa las teclas. Esc cancela, Retroceso lo quita', 'Press the keys. Esc cancels, Backspace removes it')}</em> : keyOf(c.id) ? <kbd>{keyOf(c.id)}</kbd> : <small>{t('Sin atajo', 'None')}</small>}</button>)}</div>
  </>
}
const Run = () => <>
  <h2>{t('Ejecutar', 'Run')}</h2>
  <Json k="run" name={t('Comandos por lenguaje', 'Commands by language')} hint={t('Reemplaza cómo se ejecuta un lenguaje. Usa {file}, {dir} y {out}, y && para varios pasos.', 'Replaces how a language runs. Use {file}, {dir} and {out}, and && for several steps.')} example={'{\n  "cpp": "g++ -O2 \\"{file}\\" -o \\"{out}\\" && \\"{out}\\"",\n  "python": "uv run \\"{file}\\""\n}'} />
  <h2>{t('Fragmentos', 'Snippets')}</h2>
  <Json k="snippets" name={t('Tus fragmentos por lenguaje', 'Your snippets by language')} hint={t('Escribe el prefijo en el editor y acéptalo. $1, $2 son las paradas del cursor.', 'Type the prefix in the editor and accept it. $1, $2 are cursor stops.')} example={'{\n  "csharp": [{ "prefix": "log", "body": "Debug.Log($1);" }]\n}'} />
</>

export function SettingsView({ section }: { section: string }) {
  const [at, setAt] = useState(section || 'look')
  useEffect(() => { if (section) setAt(section) }, [section])
  const parts: [string, string, string, () => ReactNode][] = [['look', 'palette', t('Apariencia', 'Appearance'), Look], ['editor', 'newfile', t('Editor', 'Editor'), EditorPart], ['ai', 'ai', t('IA', 'AI'), Ai], ['keys', 'regex', t('Teclado', 'Keyboard'), Keys], ['run', 'play', t('Ejecutar y fragmentos', 'Run and snippets'), Run]]
  const Part = parts.find(p => p[0] === at)?.[3] ?? Look
  return <div className="settings"><nav aria-label={t('Secciones', 'Sections')}>{parts.map(([id, icon, name]) => <button key={id} className={at === id ? 'on' : ''} aria-current={at === id} onClick={() => setAt(id)}><Icon n={icon} />{name}</button>)}<span className="grow" /><Btn icon="refresh" label={t('Ver el recorrido', 'Take the tour')} text={t('Recorrido', 'Tour')} onClick={() => set({ tour: 0 })} /></nav><div className="settings-in" key={at}><Part /></div></div>
}
