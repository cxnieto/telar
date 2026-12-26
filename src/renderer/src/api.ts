import type * as T from '../../shared/types'
import { t } from './store'

declare global { interface Window { bridge: { call: (n: string, a: unknown[]) => Promise<any>; on: (cb: (ch: string, d: any) => void) => void; pathOf: (f: File) => string } } }

interface Api {
  boot(): { settings: any; session: any; target: string | null; platform: string; sep: string; version: string }
  readFile(p: string): T.FileData
  readDir(p: string): T.DirEntry[]
  search(o: T.SearchOptions): T.SearchResult[]
  gitStatus(): T.GitStatus
  gitLog(file?: string, n?: number): T.GitCommit[]
  history(p: string): T.HistoryItem[]
  tools(): T.Tool[]
  listFiles(): string[]
  aiChat(id: string, p: T.AiProvider, m: T.ChatMessage[], tools?: T.AiTool[], max?: number): T.ChatMessage
  python(dir: string): T.Step | null
  exec(cmd: string, args: string[], input?: string): { code: number; out: string }
}
type Promised = { [K in keyof Api]: (...a: Parameters<Api[K]>) => Promise<ReturnType<Api[K]>> } & Record<string, (...a: any[]) => Promise<any>>

export const api = new Proxy({} as Promised, { get: (_t, name: string) => (...args: unknown[]) => window.bridge.call(name, args) })

const subs = new Map<string, Set<(d: any) => void>>()
window.bridge.on((ch, d) => subs.get(ch)?.forEach(f => f(d)))
export const on = (ch: string, f: (d: any) => void) => {
  if (!subs.has(ch)) subs.set(ch, new Set())
  subs.get(ch)!.add(f)
  return () => { subs.get(ch)!.delete(f) }
}

export const message = (e: unknown) => {
  const m = e instanceof Error ? e.message : String(e)
  if (m.includes('UNTRUSTED')) return t('Primero marca esta carpeta como de confianza.', 'Trust this folder first.')
  if (m.includes('NO_GIT')) return t('Git no está instalado. Instálalo desde Herramientas.', 'Git is not installed. Install it from Tools.')
  if (m.includes('OFFLINE') || m.includes('fetch failed')) return t('No hay respuesta del servidor de IA. Revisa que esté abierto y la dirección en Ajustes, IA.', 'The AI server is not answering. Check that it is running and its address in Settings, AI.')
  if (m.includes('EXISTS')) return t('Ya existe un archivo con ese nombre.', 'A file with that name already exists.')
  if (m.includes('ENOENT')) return t('El archivo o la carpeta ya no existe.', 'The file or folder no longer exists.')
  if (/EACCES|EPERM/.test(m)) return t('Windows no deja escribir ahí. Si es una carpeta protegida, autoriza Telar en "Acceso controlado a carpetas".', 'Windows does not allow writing there. If it is a protected folder, allow Telar in "Controlled folder access".')
  if (m.includes('ENCODING')) return t('Hay caracteres que no caben en la codificación del archivo. Cámbiala a UTF-8 en la barra de estado.', 'Some characters do not fit the file encoding. Switch it to UTF-8 in the status bar.')
  return m
}
