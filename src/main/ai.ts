import fsp from 'node:fs/promises'
import path from 'node:path'
import { ctx, getSecret, isSecretFile, needTrust, send, setSecret } from './ctx'
import { decode, guard, listFiles, search, writeText } from './files'
import { execTool } from './proc'
import type { AiProvider, AiTool, ChatMessage, ToolCall } from '../shared/types'

const running = new Map<string, AbortController>()
const base = (p: AiProvider) => p.url.replace(/\/+$/, '')

const headers = (p: AiProvider): Record<string, string> => {
  const key = getSecret(p.id)
  if (key && !/^https:|^http:\/\/(localhost|127\.0\.0\.1|\[::1\])([:/]|$)/.test(p.url)) throw new Error('An API key is only sent over https or to this computer')
  if (p.kind === 'anthropic') return { 'content-type': 'application/json', 'anthropic-version': '2023-06-01', 'x-api-key': key }
  return { 'content-type': 'application/json', ...(key ? { authorization: `Bearer ${key}` } : {}) }
}

export async function* sse(body: AsyncIterable<Uint8Array>): AsyncGenerator<any> {
  const dec = new TextDecoder()
  let buf = ''
  for await (const chunk of body) {
    buf += dec.decode(chunk, { stream: true })
    const lines = buf.split(/\r?\n/)
    buf = lines.pop()!
    for (const l of lines) {
      if (!l.startsWith('data:')) continue
      const d = l.slice(5).trim()
      if (d && d !== '[DONE]') yield JSON.parse(d)
    }
  }
}

export function toAnthropic(messages: ChatMessage[]) {
  const out: { role: string; content: any }[] = []
  for (const m of messages) {
    if (m.role === 'system') continue
    if (m.role === 'tool') {
      const block = { type: 'tool_result', tool_use_id: m.toolCallId, content: m.content || '(empty)' }
      const last = out.at(-1)
      if (last?.role === 'user' && Array.isArray(last.content)) last.content.push(block)
      else out.push({ role: 'user', content: [block] })
    } else if (m.role === 'assistant') {
      const blocks = (m.raw as any[]) ?? [
        ...(m.content ? [{ type: 'text', text: m.content }] : []),
        ...(m.toolCalls ?? []).map(c => ({ type: 'tool_use', id: c.id, name: c.name, input: JSON.parse(c.args || '{}') }))
      ]
      if (blocks.length) out.push({ role: 'assistant', content: blocks })
    } else out.push({ role: 'user', content: m.content })
  }
  return out
}

export const toOpenAi = (messages: ChatMessage[]) => messages.map(m =>
  m.role === 'tool' ? { role: 'tool', tool_call_id: m.toolCallId, content: m.content }
    : m.toolCalls?.length ? { role: 'assistant', content: m.content || null, tool_calls: m.toolCalls.map(c => ({ id: c.id, type: 'function', function: { name: c.name, arguments: c.args || '{}' } })) }
      : { role: m.role, content: m.content })

async function request(url: string, init: RequestInit) {
  const r = await fetch(url, init)
  if (r.ok) return r
  const text = await r.text()
  let msg = text.slice(0, 500)
  try { const j = JSON.parse(text); msg = j.error?.message ?? j.error ?? msg } catch { msg ||= r.statusText }
  throw new Error(`${r.status}: ${msg}`)
}

async function stream(id: string, p: AiProvider, messages: ChatMessage[], tools: AiTool[], maxTokens: number, signal: AbortSignal) {
  const calls: ToolCall[] = []
  let text = ''
  let raw: any[] | undefined
  const emit = (t: string) => { text += t; send('ai', { id, text: t }) }
  if (p.kind === 'anthropic') {
    raw = []
    const system = messages.filter(m => m.role === 'system').map(m => m.content).join('\n\n')
    const r = await request(`${base(p)}/v1/messages`, {
      method: 'POST', signal, headers: headers(p),
      body: JSON.stringify({ model: p.model, max_tokens: maxTokens, stream: true, system, messages: toAnthropic(messages), ...(tools.length ? { tools: tools.map(t => ({ name: t.name, description: t.description, input_schema: t.parameters })) } : {}) })
    })
    const json: Record<number, string> = {}
    for await (const e of sse(r.body as any)) {
      if (e.type === 'error') throw new Error(e.error?.message ?? 'Stream error')
      if (e.type === 'content_block_start') raw[e.index] = { ...e.content_block }
      if (e.type === 'content_block_delta') {
        const b = raw[e.index]
        if (e.delta.type === 'text_delta') { b.text += e.delta.text; emit(e.delta.text) }
        if (e.delta.type === 'input_json_delta') json[e.index] = (json[e.index] ?? '') + e.delta.partial_json
        if (e.delta.type === 'thinking_delta') { b.thinking += e.delta.thinking; send('ai', { id, thinking: e.delta.thinking }) }
        if (e.delta.type === 'signature_delta') b.signature = (b.signature ?? '') + e.delta.signature
      }
      if (e.type === 'content_block_stop' && raw[e.index]?.type === 'tool_use') {
        const b = raw[e.index]
        b.input = JSON.parse(json[e.index] || '{}')
        calls.push({ id: b.id, name: b.name, args: JSON.stringify(b.input) })
      }
    }
    raw = raw.filter(b => b && !(b.type === 'text' && !b.text))
  } else {
    const r = await request(`${base(p)}/v1/chat/completions`, {
      method: 'POST', signal, headers: headers(p),
      body: JSON.stringify({ model: p.model, stream: true, messages: toOpenAi(messages), ...(tools.length ? { tools: tools.map(t => ({ type: 'function', function: t })) } : {}) })
    })
    for await (const e of sse(r.body as any)) {
      if (e.error) throw new Error(e.error.message ?? String(e.error))
      const d = e.choices?.[0]?.delta
      if (!d) continue
      const think = d.reasoning ?? d.reasoning_content
      if (think) send('ai', { id, thinking: think })
      if (d.content) emit(d.content)
      for (const c of d.tool_calls ?? []) {
        const i = c.index ?? calls.length
        calls[i] ??= { id: c.id || `call_${Date.now()}_${i}`, name: '', args: '' }
        if (c.function?.name) calls[i].name += c.function.name
        if (c.function?.arguments) calls[i].args += c.function.arguments
      }
    }
  }
  return { role: 'assistant', content: text, toolCalls: calls.filter(Boolean), raw } as ChatMessage
}

const begin = (id: string) => { running.get(id)?.abort(); const c = new AbortController(); running.set(id, c); return c }

export const aiApi = {
  setKey: (id: string, key: string) => setSecret(id, key.trim()),
  hasKey: (id: string) => !!getSecret(id),
  aiChat: async (id: string, p: AiProvider, messages: ChatMessage[], tools: AiTool[] = [], maxTokens = 16000) => {
    const c = begin(id)
    try { return await stream(id, p, messages, tools, maxTokens, c.signal) } catch (e: any) {
      if (c.signal.aborted) throw new Error('ABORTED')
      if (e?.cause?.code === 'ECONNREFUSED') throw new Error('OFFLINE')
      throw e
    } finally { if (running.get(id) === c) running.delete(id) }
  },
  aiStop: (id: string) => running.get(id)?.abort(),
  aiFim: async (p: AiProvider, prefix: string, suffix: string, file: string) => {
    if (isSecretFile(file)) return ''
    const c = begin('fim')
    try {
      if (p.kind === 'ollama') {
        const r = await request(`${base(p)}/api/generate`, {
          method: 'POST', signal: c.signal, headers: headers(p),
          body: JSON.stringify({ model: p.fim || p.model, prompt: prefix, suffix, stream: false, keep_alive: '30m', options: { num_predict: 96, temperature: 0.1, stop: ['<|endoftext|>', '<|fim_pad|>', '<|file_sep|>', '\n\n\n'] } })
        })
        return ((await r.json()) as any).response ?? ''
      }
      const r = await request(`${base(p)}/v1/completions`, { method: 'POST', signal: c.signal, headers: headers(p), body: JSON.stringify({ model: p.fim || p.model, prompt: prefix, suffix, max_tokens: 96, temperature: 0.1 }) })
      return ((await r.json()) as any).choices?.[0]?.text ?? ''
    } catch { return '' }
  },
  aiModels: async (p: AiProvider): Promise<string[]> => {
    const signal = AbortSignal.timeout(6000)
    if (p.kind === 'ollama') return ((await (await request(`${base(p)}/api/tags`, { signal, headers: headers(p) })).json()) as any).models.map((m: any) => m.name)
    return ((await (await request(`${base(p)}/v1/models`, { signal, headers: headers(p) })).json()) as any).data.map((m: any) => m.id)
  },
  toolList: async (dir = '.') => {
    const prefix = path.relative(ctx.root, await guard(dir)).replaceAll('\\', '/')
    const files = (await listFiles()).filter(f => (!prefix || f.startsWith(prefix + '/')) && !isSecretFile(f))
    return files.slice(0, 600).join('\n') + (files.length > 600 ? `\n… ${files.length - 600} more` : '')
  },
  toolRead: async (file: string) => {
    const d = decode(await fsp.readFile(await guard(file)))
    if (!d) throw new Error('Not a text file')
    return d.text.length > 120_000 ? d.text.slice(0, 120_000) + '\n[truncated]' : d.text
  },
  toolSearch: async (query: string, regex = false) => {
    needTrust()
    const r = (await search({ query, regex })).filter(f => !isSecretFile(f.file))
    return r.flatMap(f => f.matches.map(m => `${f.file}:${m.line}: ${m.text.trim()}`)).slice(0, 150).join('\n') || 'No matches'
  },
  toolWrite: async (file: string, text: string) => writeText(await guard(file), text, { kind: 'ai' }),
  toolExec: async (command: string) => {
    needTrust()
    const r = process.platform === 'win32'
      ? await execTool('pwsh', ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', command], { timeout: 180_000 }).then(x => (x.code === 127 ? execTool('powershell', ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', command], { timeout: 180_000 }) : x))
      : await execTool('bash', ['-c', command], { timeout: 180_000 })
    return `exit code ${r.code}\n${r.out.slice(-20_000)}`
  }
}
