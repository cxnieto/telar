import { api, on } from './api'
import { docs, hooks, open, pathOf, uriOf, type Doc } from './docs'
import { servers, type ServerDef } from './langs'
import { monaco } from './monaco'
import { get, set, type Problem } from './store'

type Json = any
export class Rpc {
  private n = 0
  private wait = new Map<number, { res: (v: any) => void; rej: (e: Error) => void }>()
  private offs: (() => void)[] = []
  onNotify: (method: string, params: Json) => void = () => undefined
  onRequest: (method: string, params: Json) => Json = () => null
  onExit: () => void = () => undefined
  constructor(readonly id: string) {
    this.offs = [
      on('rpc', d => { if (d.id === id) this.receive(JSON.parse(d.msg)) }),
      on('rpcExit', d => { if (d.id !== id) return; this.wait.forEach(w => w.rej(new Error('closed'))); this.wait.clear(); this.offs.forEach(f => f()); this.onExit() })
    ]
  }
  private receive(m: Json) {
    if (m.method && m.id !== undefined) this.send({ jsonrpc: '2.0', id: m.id, result: this.onRequest(m.method, m.params) ?? null })
    else if (m.method) this.onNotify(m.method, m.params)
    else {
      const w = this.wait.get(m.id)
      this.wait.delete(m.id)
      m.error ? w?.rej(new Error(m.error.message)) : w?.res(m.result)
    }
  }
  send(m: Json) { void api.rpcSend(this.id, JSON.stringify(m)) }
  notify(method: string, params: Json) { this.send({ jsonrpc: '2.0', method, params }) }
  request(method: string, params: Json, token?: monaco.CancellationToken): Promise<any> {
    const id = ++this.n
    this.send({ jsonrpc: '2.0', id, method, params })
    token?.onCancellationRequested(() => { if (this.wait.has(id)) this.notify('$/cancelRequest', { id }) })
    return new Promise((res, rej) => this.wait.set(id, { res, rej }))
  }
}

const range = (r: Json): monaco.IRange => ({ startLineNumber: r.start.line + 1, startColumn: r.start.character + 1, endLineNumber: r.end.line + 1, endColumn: r.end.character + 1 })
const pos = (p: monaco.IPosition) => ({ line: p.lineNumber - 1, character: p.column - 1 })
const lspRange = (r: monaco.IRange) => ({ start: { line: r.startLineNumber - 1, character: r.startColumn - 1 }, end: { line: r.endLineNumber - 1, character: r.endColumn - 1 } })
const md = (c: Json): monaco.IMarkdownString[] => (Array.isArray(c) ? c : [c]).filter(Boolean).map(x => ({ value: typeof x === 'string' ? x : x.language ? '```' + x.language + '\n' + x.value + '\n```' : x.kind === 'plaintext' ? x.value.replace(/[\\`*_{}[\]()#+\-.!<>]/g, '\\$&') : x.value }))
const locations = async (r: Json): Promise<monaco.languages.Location[]> => {
  const list = (Array.isArray(r) ? r : r ? [r] : []).map((l: Json) => ({ uri: monaco.Uri.parse(l.targetUri ?? l.uri), range: range(l.targetSelectionRange ?? l.range) }))
  await Promise.all([...new Set(list.slice(0, 60).map(l => pathOf(l.uri)))].map(p => peek(p)))
  return list.map(l => ({ ...l, uri: uriOf(pathOf(l.uri)) }))
}
const peeked = new Set<string>()
async function peek(p: string) {
  if (docs.has(p) || monaco.editor.getModel(uriOf(p))) return
  try {
    const r = await api.readFile(p)
    if (r.kind === 'text' && !monaco.editor.getModel(uriOf(p))) { monaco.editor.createModel(r.text, undefined, uriOf(p)); peeked.add(p) }
  } catch { return }
}

const running = new Map<string, Client>()
const failures = new Map<string, number>()
const status = (id: string, s: 'starting' | 'ready' | 'missing' | 'failed' | null) => set(x => { const all = { ...x.servers }; s ? (all[id] = s) : delete all[id]; return { servers: all } })

class Client {
  rpc: Rpc
  caps: Json = {}
  ready: Promise<void>
  disposables: monaco.IDisposable[] = []
  versions = new Map<string, number>()
  constructor(readonly def: ServerDef, cmd: [string, ...string[]]) {
    this.rpc = new Rpc(`lsp:${def.id}:${Date.now()}`)
    this.rpc.onRequest = (m, p) => {
      if (m === 'workspace/configuration') return p.items.map((i: Json) => (i.section ? i.section.split('.').reduce((o: Json, k: string) => o?.[k], def.config ?? {}) ?? null : def.config ?? {}))
      if (m === 'workspace/applyEdit') { void applyEdit(p.edit); return { applied: true } }
      if (m === 'workspace/workspaceFolders') return this.folders()
      return null
    }
    this.rpc.onNotify = (m, p) => { if (m === 'textDocument/publishDiagnostics') this.diagnostics(p) }
    this.rpc.onExit = () => {
      this.disposables.forEach(d => d.dispose())
      if (running.get(def.id) !== this) return
      running.delete(def.id)
      const n = (failures.get(def.id) ?? 0) + 1
      failures.set(def.id, n)
      status(def.id, 'failed')
      if (n < 3) setTimeout(() => { for (const d of docs.values()) if (def.langs.includes(d.model.getLanguageId())) void attach(d) }, 1500)
    }
    status(def.id, 'starting')
    this.ready = this.start(cmd)
  }
  folders() { const r = get().root; return r ? [{ uri: monaco.Uri.file(r).toString(), name: get().name }] : null }
  async start([cmd, ...args]: [string, ...string[]]) {
    await api.rpcStart(this.rpc.id, { cmd, args, framing: 'header' })
    const root = get().root
    const doc = { dynamicRegistration: false }
    const r = await this.rpc.request('initialize', {
      processId: null, clientInfo: { name: 'Telar' }, rootUri: root ? monaco.Uri.file(root).toString() : null, rootPath: root || null, workspaceFolders: this.folders(), initializationOptions: this.def.init ?? {},
      capabilities: {
        general: { positionEncodings: ['utf-16'] },
        workspace: { applyEdit: true, configuration: true, workspaceFolders: true, workspaceEdit: { documentChanges: true } },
        textDocument: {
          synchronization: { didSave: true }, publishDiagnostics: { relatedInformation: false },
          completion: { ...doc, contextSupport: true, completionItem: { snippetSupport: true, documentationFormat: ['markdown', 'plaintext'], resolveSupport: { properties: ['documentation', 'detail', 'additionalTextEdits'] }, insertReplaceSupport: false, labelDetailsSupport: true } },
          hover: { contentFormat: ['markdown', 'plaintext'] }, signatureHelp: { signatureInformation: { documentationFormat: ['markdown', 'plaintext'], parameterInformation: { labelOffsetSupport: true }, activeParameterSupport: true } },
          definition: { linkSupport: true }, references: doc, rename: { prepareSupport: false }, documentSymbol: { hierarchicalDocumentSymbolSupport: true }, formatting: doc, inlayHint: doc, documentHighlight: doc,
          codeAction: { codeActionLiteralSupport: { codeActionKind: { valueSet: ['quickfix', 'refactor', 'source'] } }, resolveSupport: { properties: ['edit'] }, dataSupport: true }, diagnostic: doc
        }
      }
    })
    this.caps = r.capabilities
    this.rpc.notify('initialized', {})
    if (this.def.config) this.rpc.notify('workspace/didChangeConfiguration', { settings: this.def.config })
    this.register()
    status(this.def.id, 'ready')
  }
  opened(d: Doc) {
    const uri = d.model.uri.toString()
    if (this.versions.has(uri)) return
    this.versions.set(uri, d.model.getVersionId())
    const id = d.model.getLanguageId()
    this.rpc.notify('textDocument/didOpen', { textDocument: { uri, languageId: { jsx: 'javascriptreact', tsx: 'typescriptreact' }[id] ?? id, version: d.model.getVersionId(), text: d.model.getValue() } })
    this.pull(d)
  }
  private pulls = new Map<string, number>()
  pull(d: Doc) {
    if (!this.caps.diagnosticProvider) return
    const uri = d.model.uri.toString()
    clearTimeout(this.pulls.get(uri))
    this.pulls.set(uri, window.setTimeout(() => {
      if (!d.model.isDisposed()) void this.rpc.request('textDocument/diagnostic', { textDocument: { uri } }).then(r => { if (r?.kind === 'full') this.diagnostics({ uri, diagnostics: r.items }) }).catch(() => undefined)
    }, 350))
  }
  changed(d: Doc, e: monaco.editor.IModelContentChangedEvent) {
    const uri = d.model.uri.toString()
    if (!this.versions.has(uri)) return
    const kind = this.caps.textDocumentSync?.change ?? this.caps.textDocumentSync ?? 1
    this.rpc.notify('textDocument/didChange', {
      textDocument: { uri, version: d.model.getVersionId() },
      contentChanges: kind === 2 && !e.isFlush ? e.changes.map(c => ({ range: lspRange(c.range), text: c.text })) : [{ text: d.model.getValue() }]
    })
    this.pull(d)
  }
  diagnostics(p: Json) {
    const path = pathOf(monaco.Uri.parse(p.uri))
    const model = monaco.editor.getModel(uriOf(path))
    const sev = ['', 'error', 'warning', 'info', 'info'] as const
    if (model) monaco.editor.setModelMarkers(model, this.def.id, p.diagnostics.map((x: Json) => ({ ...range(x.range), message: x.message, source: x.source, code: x.code ? String(x.code) : undefined, tags: x.tags, severity: [0, 8, 4, 2, 1][x.severity ?? 1] })))
    set(s => ({ problems: [...s.problems.filter(q => q.path !== path || q.source !== this.def.id), ...p.diagnostics.filter((x: Json) => (x.severity ?? 1) < 4).map((x: Json): Problem => ({ path, line: x.range.start.line + 1, col: x.range.start.character + 1, endLine: x.range.end.line + 1, endCol: x.range.end.character + 1, severity: sev[x.severity ?? 1] || 'error', message: x.message, source: this.def.id }))] }))
  }
  doc = (m: monaco.editor.ITextModel) => ({ textDocument: { uri: m.uri.toString() } })
  register() {
    const L = monaco.languages
    const c = this.caps
    const sel = this.def.langs
    const add = (d: monaco.IDisposable) => this.disposables.push(d)
    const ask = (m: string, p: Json, k?: monaco.CancellationToken) => this.rpc.request(m, p, k).catch(() => null)
    if (c.completionProvider) add(L.registerCompletionItemProvider(sel, {
      triggerCharacters: c.completionProvider.triggerCharacters,
      provideCompletionItems: async (m, p, ctx, k) => {
        const r = await ask('textDocument/completion', { ...this.doc(m), position: pos(p), context: { triggerKind: ctx.triggerKind + 1, triggerCharacter: ctx.triggerCharacter } }, k)
        const w = m.getWordUntilPosition(p)
        const def = { startLineNumber: p.lineNumber, endLineNumber: p.lineNumber, startColumn: w.startColumn, endColumn: w.endColumn }
        const items: Json[] = Array.isArray(r) ? r : r?.items ?? []
        const d = r?.itemDefaults
        return {
          incomplete: !!r?.isIncomplete,
          suggestions: items.map(i => ({
            label: i.labelDetails ? { label: i.label, detail: i.labelDetails.detail, description: i.labelDetails.description } : i.label,
            kind: KINDS[i.kind ?? 1] ?? 18, insertText: i.textEdit?.newText ?? i.textEditText ?? i.insertText ?? i.label, insertTextRules: (i.insertTextFormat ?? d?.insertTextFormat) === 2 ? 4 : undefined,
            range: i.textEdit ? range(i.textEdit.range ?? i.textEdit.insert) : d?.editRange ? range(d.editRange.insert ?? d.editRange) : def, detail: i.detail, documentation: i.documentation ? md(i.documentation)[0] : undefined,
            sortText: i.sortText, filterText: i.filterText, preselect: i.preselect, commitCharacters: i.commitCharacters, additionalTextEdits: i.additionalTextEdits?.map((e: Json) => ({ range: range(e.range), text: e.newText })), tags: i.deprecated ? [1] : i.tags, _raw: { data: d?.data, ...i }
          }) as any)
        }
      },
      resolveCompletionItem: async (i: any, k) => {
        if (!c.completionProvider.resolveProvider) return i
        const r = await ask('completionItem/resolve', i._raw, k)
        return r ? { ...i, detail: r.detail ?? i.detail, documentation: r.documentation ? md(r.documentation)[0] : i.documentation, additionalTextEdits: r.additionalTextEdits?.map((e: Json) => ({ range: range(e.range), text: e.newText })) ?? i.additionalTextEdits } : i
      }
    }))
    if (c.hoverProvider) add(L.registerHoverProvider(sel, { provideHover: async (m, p, k) => { const r = await ask('textDocument/hover', { ...this.doc(m), position: pos(p) }, k); return r ? { contents: md(r.contents), range: r.range && range(r.range) } : null } }))
    if (c.signatureHelpProvider) add(L.registerSignatureHelpProvider(sel, {
      signatureHelpTriggerCharacters: c.signatureHelpProvider.triggerCharacters, signatureHelpRetriggerCharacters: c.signatureHelpProvider.retriggerCharacters,
      provideSignatureHelp: async (m, p, k) => {
        const r = await ask('textDocument/signatureHelp', { ...this.doc(m), position: pos(p) }, k)
        if (!r?.signatures?.length) return null
        return { dispose: () => undefined, value: { activeSignature: r.activeSignature ?? 0, activeParameter: r.activeParameter ?? 0, signatures: r.signatures.map((s: Json) => ({ label: s.label, documentation: s.documentation && md(s.documentation)[0], activeParameter: s.activeParameter ?? undefined, parameters: (s.parameters ?? []).map((q: Json) => ({ label: q.label, documentation: q.documentation && md(q.documentation)[0] })) })) } }
      }
    }))
    const go = (m: string) => async (model: monaco.editor.ITextModel, p: monaco.Position, k: monaco.CancellationToken) => locations(await ask(m, { ...this.doc(model), position: pos(p) }, k))
    if (c.definitionProvider) add(L.registerDefinitionProvider(sel, { provideDefinition: go('textDocument/definition') }))
    if (c.typeDefinitionProvider) add(L.registerTypeDefinitionProvider(sel, { provideTypeDefinition: go('textDocument/typeDefinition') }))
    if (c.implementationProvider) add(L.registerImplementationProvider(sel, { provideImplementation: go('textDocument/implementation') }))
    if (c.referencesProvider) add(L.registerReferenceProvider(sel, { provideReferences: async (m, p, _x, k) => locations(await ask('textDocument/references', { ...this.doc(m), position: pos(p), context: { includeDeclaration: true } }, k)) }))
    if (c.documentHighlightProvider) add(L.registerDocumentHighlightProvider(sel, { provideDocumentHighlights: async (m, p, k) => ((await ask('textDocument/documentHighlight', { ...this.doc(m), position: pos(p) }, k)) ?? []).map((h: Json) => ({ range: range(h.range), kind: (h.kind ?? 1) - 1 })) }))
    if (c.renameProvider) add(L.registerRenameProvider(sel, {
      provideRenameEdits: async (m, p, newName) => {
        const r = await this.rpc.request('textDocument/rename', { ...this.doc(m), position: pos(p), newName }).catch(e => ({ error: e.message }))
        if (r?.error) return { edits: [], rejectReason: r.error }
        await applyEdit(r)
        return { edits: [] }
      }
    }))
    if (c.documentSymbolProvider) add(L.registerDocumentSymbolProvider(sel, { provideDocumentSymbols: async (m, k) => symbols((await ask('textDocument/documentSymbol', this.doc(m), k)) ?? []) }))
    if (c.documentFormattingProvider) add(L.registerDocumentFormattingEditProvider(sel, { provideDocumentFormattingEdits: async (m, o, k) => ((await ask('textDocument/formatting', { ...this.doc(m), options: o }, k)) ?? []).map((e: Json) => ({ range: range(e.range), text: e.newText })) }))
    if (c.inlayHintProvider) add(L.registerInlayHintsProvider(sel, { provideInlayHints: async (m, r, k) => ({ dispose: () => undefined, hints: ((await ask('textDocument/inlayHint', { ...this.doc(m), range: lspRange(r) }, k)) ?? []).map((h: Json) => ({ position: { lineNumber: h.position.line + 1, column: h.position.character + 1 }, label: typeof h.label === 'string' ? h.label : h.label.map((x: Json) => x.value).join(''), kind: h.kind, paddingLeft: h.paddingLeft, paddingRight: h.paddingRight })) }) }))
    if (c.codeActionProvider) add(L.registerCodeActionProvider(sel, {
      provideCodeActions: async (m, r, ctx, k) => {
        const diagnostics = ctx.markers.map(x => ({ range: lspRange(x), message: x.message, code: typeof x.code === 'object' ? x.code.value : x.code, source: x.source, severity: { 8: 1, 4: 2, 2: 3, 1: 4 }[x.severity] }))
        const list: Json[] = (await ask('textDocument/codeAction', { ...this.doc(m), range: lspRange(r), context: { diagnostics, ...(ctx.only ? { only: [ctx.only] } : {}) } }, k)) ?? []
        return { dispose: () => undefined, actions: list.filter(a => !a.disabled).map(a => ({ title: a.title, kind: a.kind ?? 'quickfix', isPreferred: a.isPreferred, command: { id: 'telar.action', title: a.title, arguments: [this.def.id, a] } })) }
      }
    }))
  }
}
const KINDS = [0, 18, 0, 1, 2, 3, 4, 5, 7, 8, 9, 12, 13, 15, 17, 27, 19, 20, 21, 23, 16, 14, 6, 10, 11, 24]
const symbols = (list: Json[]): monaco.languages.DocumentSymbol[] => list.map(s => ({ name: s.name, detail: s.detail ?? '', kind: s.kind - 1, tags: s.tags ?? [], range: range(s.range ?? s.location.range), selectionRange: range(s.selectionRange ?? s.location.range), children: symbols(s.children ?? []) }))

export async function applyEdit(e: Json) {
  if (!e) return
  const all: [string, Json[]][] = e.documentChanges ? e.documentChanges.filter((c: Json) => c.edits).map((c: Json) => [c.textDocument.uri, c.edits]) : Object.entries(e.changes ?? {})
  for (const [uri, edits] of all) {
    const p = pathOf(monaco.Uri.parse(uri))
    const d = docs.get(p)
    if (d) {
      d.model.pushStackElement()
      d.model.pushEditOperations([], edits.map(x => ({ range: range(x.range), text: x.newText })), () => null)
      d.model.pushStackElement()
      continue
    }
    const r = await api.readFile(p)
    if (r.kind !== 'text') continue
    const tmp = monaco.editor.createModel(r.text)
    tmp.applyEdits(edits.map(x => ({ range: range(x.range), text: x.newText })))
    await api.writeFile(p, tmp.getValue(), { encoding: r.encoding, mtime: r.mtime })
    tmp.dispose()
  }
}

monaco.editor.registerCommand('telar.action', async (_a, id: string, action: Json) => {
  const c = running.get(id)
  if (!c) return
  const a = !action.edit && !action.command && c.caps.codeActionProvider?.resolveProvider ? await c.rpc.request('codeAction/resolve', action).catch(() => action) : action
  await applyEdit(a.edit)
  const cmd = typeof a.command === 'string' ? a : a.command
  if (cmd?.command) await c.rpc.request('workspace/executeCommand', { command: cmd.command, arguments: cmd.arguments }).catch(() => null)
})
monaco.editor.registerEditorOpener({
  openCodeEditor: (_s, uri, sel) => {
    const at = sel && ('startLineNumber' in sel ? { line: sel.startLineNumber, col: sel.startColumn, endCol: sel.endLineNumber === sel.startLineNumber ? sel.endColumn : undefined } : { line: sel.lineNumber, col: sel.column })
    void open(pathOf(uri), at)
    return true
  }
})

const pendingStart = new Map<string, Promise<Client | null>>()
async function attach(d: Doc) {
  const def = servers.find(s => s.langs.includes(d.model.getLanguageId()))
  if (!def || d.untitled || (get().root && !get().trusted)) return
  let c = running.get(def.id) ?? null
  if (!c) {
    if (!pendingStart.has(def.id)) pendingStart.set(def.id, (async () => {
      for (const cmd of def.cmds) if (cmd[0][0] === '@' || (await api.hasTool(cmd[0]))) { const x = new Client(def, cmd); running.set(def.id, x); return x }
      status(def.id, 'missing')
      return null
    })().finally(() => pendingStart.delete(def.id)))
    c = await pendingStart.get(def.id)!
  }
  if (!c) return
  try { await c.ready; if (!d.model.isDisposed()) c.opened(d) } catch { status(def.id, 'failed') }
}
export const stopAll = () => { for (const [id, c] of [...running]) { running.delete(id); void api.rpcStop(c.rpc.id) } failures.clear(); set({ servers: {}, problems: [] }) }
export const attachAll = () => { for (const d of docs.values()) void attach(d) }
export const restartServers = () => { stopAll(); setTimeout(attachAll, 300) }
export const serverFor = (lang: string) => servers.find(s => s.langs.includes(lang))
export async function workspaceSymbols(query: string) {
  const out: { name: string; kind: number; path: string; line: number; col: number; container: string }[] = []
  await Promise.all([...running.values()].filter(c => c.caps.workspaceSymbolProvider).map(async c => {
    const r = await Promise.race([c.rpc.request('workspace/symbol', { query }).catch(() => []), new Promise<any[]>(f => setTimeout(() => f([]), 1500))])
    for (const s of r ?? []) if (s.location?.range) out.push({ name: s.name, kind: s.kind, path: pathOf(monaco.Uri.parse(s.location.uri)), line: s.location.range.start.line + 1, col: s.location.range.start.character + 1, container: s.containerName ?? '' })
  }))
  return out.slice(0, 60)
}
export async function docSymbols(path: string): Promise<monaco.languages.DocumentSymbol[]> {
  const d = docs.get(path)
  if (!d) return []
  const c = running.get(serverFor(d.model.getLanguageId())?.id ?? '')
  if (c?.caps.documentSymbolProvider && c.versions.has(d.model.uri.toString())) return symbols((await c.rpc.request('textDocument/documentSymbol', c.doc(d.model)).catch(() => [])) ?? [])
  const out: monaco.languages.DocumentSymbol[] = []
  const markdown = d.model.getLanguageId() === 'markdown'
  const re = markdown ? /^(#{1,6})\s+(.+)$/ : /^\s*(?:export\s+|public\s+|private\s+|protected\s+|static\s+|async\s+|abstract\s+|pub\s+|local\s+)*(class|struct|interface|enum|trait|impl|namespace|module|function|func|fn|def|sub|type|mixin|table)\s+([\w$.:]+)/i
  d.model.getLinesContent().forEach((l, i) => {
    const m = l.match(re)
    if (m) { const r = { startLineNumber: i + 1, endLineNumber: i + 1, startColumn: 1, endColumn: l.length + 1 }; out.push({ name: markdown ? '  '.repeat(m[1].length - 1) + m[2] : m[2], detail: '', kind: markdown ? 14 : /class|struct|interface|trait|type|enum/i.test(m[1]) ? 4 : 11, tags: [], range: r, selectionRange: r }) }
  })
  return out
}

hooks.open.add(d => { peeked.delete(d.path); void attach(d) })
hooks.change.add((d, e) => running.get(serverFor(d.model.getLanguageId())?.id ?? '')?.changed(d, e))
hooks.save.add(d => { const c = running.get(serverFor(d.model.getLanguageId())?.id ?? ''); if (c?.versions.has(d.model.uri.toString())) c.rpc.notify('textDocument/didSave', { ...c.doc(d.model), text: d.model.getValue() }) })
hooks.close.add(d => { const c = running.get(serverFor(d.model.getLanguageId())?.id ?? ''); if (c?.versions.delete(d.model.uri.toString())) c.rpc.notify('textDocument/didClose', c.doc(d.model)) })
on('fs', (paths: string[]) => { for (const c of running.values()) c.rpc.notify('workspace/didChangeWatchedFiles', { changes: paths.slice(0, 200).map(p => ({ uri: monaco.Uri.file(p).toString(), type: 2 })) }) })
