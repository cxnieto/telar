import * as monaco from 'monaco-editor'
import EditorWorker from 'monaco-editor/editor/editor.worker.js?worker'
import CssWorker from 'monaco-editor/languages/features/css/css.worker.js?worker'
import HtmlWorker from 'monaco-editor/languages/features/html/html.worker.js?worker'
import JsonWorker from 'monaco-editor/languages/features/json/json.worker.js?worker'
import { bundledLanguages, createHighlighter, type Highlighter, type ThemeRegistrationRaw } from 'shiki'
import { createOnigurumaEngine } from 'shiki/engine/oniguruma'
import { EncodedTokenMetadata, FontStyle, INITIAL, type StateStack } from 'shiki/textmate'

self.MonacoEnvironment = {
  getWorker: (_id, label) => (label === 'json' ? new JsonWorker() : /css|less/.test(label) ? new CssWorker() : /html|handlebars|razor/.test(label) ? new HtmlWorker() : new EditorWorker())
}

const none = { completionItems: false, hovers: false, documentSymbols: false, definitions: false, references: false, documentHighlights: false, rename: false, diagnostics: false, documentRangeFormattingEdits: false, signatureHelp: false, onTypeFormattingEdits: false, codeActions: false, inlayHints: false }
const ts = (monaco as any).typescript ?? (monaco.languages as any).typescript
const json = (monaco as any).json ?? (monaco.languages as any).json
json?.jsonDefaults.setModeConfiguration({ ...json.jsonDefaults.modeConfiguration, tokens: false })
ts?.javascriptDefaults.setModeConfiguration(none)
ts?.typescriptDefaults.setModeConfiguration(none)

let hl: Highlighter
let current = ''
const colorMap: string[] = []
const loaded = new Set<string>()
const key = (color: string, style: number) => `${color.replace('#', '').toLowerCase().slice(0, 6)}${style & FontStyle.Italic ? 'i' : ''}${style & FontStyle.Bold ? 'b' : ''}${style & FontStyle.Underline ? 'u' : ''}${style & FontStyle.Strikethrough ? 's' : ''}`

class LineState implements monaco.languages.IState {
  constructor(readonly stack: StateStack) {}
  clone() { return new LineState(this.stack) }
  equals(o: monaco.languages.IState) { return o instanceof LineState && o.stack.equals(this.stack) }
}

const tokens = (lang: string): monaco.languages.TokensProvider => ({
  getInitialState: () => new LineState(INITIAL),
  tokenize(line, state) {
    if (line.length > 10000) return { endState: state, tokens: [{ startIndex: 0, scopes: '' }] }
    const r = hl.getLanguage(lang as any).tokenizeLine2(line, (state as LineState).stack, 400)
    const out = []
    for (let i = 0; i < r.tokens.length; i += 2) {
      const m = r.tokens[i + 1]
      out.push({ startIndex: r.tokens[i], scopes: key(colorMap[EncodedTokenMetadata.getForeground(m)] ?? '', EncodedTokenMetadata.getFontStyle(m)) })
    }
    return { endState: new LineState(r.ruleStack), tokens: out }
  }
})
// A factory replaces Monaco's own lazy tokenizer; setting the provider directly loses the race against it.
const useShiki = (lang: string) => monaco.languages.registerTokensProviderFactory(lang, {
  create: async () => {
    await hl.loadLanguage(lang as any)
    if (current) hl.setTheme(current)
    return tokens(lang)
  }
})

export async function initHighlighter() {
  hl = await createHighlighter({ themes: [], langs: [], engine: createOnigurumaEngine(import('shiki/wasm')) })
  for (const l of monaco.languages.getLanguages()) if (l.id in bundledLanguages) { loaded.add(l.id); useShiki(l.id) }
}

export function ensureLang(lang: string) {
  if (lang === 'plaintext' || loaded.has(lang) || !(lang in bundledLanguages)) return
  loaded.add(lang)
  monaco.languages.register({ id: lang })
  const hash = /^(yaml|toml|make|cmake|docker|shellscript|nim|gdscript|dotenv|just|r|julia|elixir|python)$/.test(lang)
  monaco.languages.setLanguageConfiguration(lang, {
    comments: lang === 'jsx' || lang === 'tsx' || !hash ? { lineComment: '//', blockComment: ['/*', '*/'] } : { lineComment: '#' },
    brackets: [['{', '}'], ['[', ']'], ['(', ')']],
    autoClosingPairs: ['{}', '[]', '()', '""', "''", '``'].map(p => ({ open: p[0], close: p[1], notIn: p[0] === p[1] ? ['string', 'comment'] : ['string'] })),
    surroundingPairs: ['{}', '[]', '()', '""', "''", '``', '<>'].map(p => ({ open: p[0], close: p[1] })),
    onEnterRules: [{ beforeText: /[{[(]\s*$/, afterText: /^\s*[}\])]/, action: { indentAction: monaco.languages.IndentAction.IndentOutdent } }, { beforeText: /[{[(]\s*$/, action: { indentAction: monaco.languages.IndentAction.Indent } }]
  })
  useShiki(lang)
}

export async function applyTheme(id: string, theme: ThemeRegistrationRaw, overrides: Record<string, string>) {
  if (hl.getLoadedThemes().includes(id)) await hl.loadTheme({ ...theme, name: id })
  else await hl.loadTheme(theme)
  colorMap.splice(0, Infinity, ...hl.setTheme(id).colorMap)
  current = id
  const rules: monaco.editor.ITokenThemeRule[] = []
  for (const c of new Set(colorMap.filter(Boolean))) for (let s = 0; s < 16; s++) {
    const style = [s & 1 && 'italic', s & 2 && 'bold', s & 4 && 'underline', s & 8 && 'strikethrough'].filter(Boolean).join(' ')
    const foreground = c.replace('#', '').toLowerCase().slice(0, 6)
    rules.push({ token: `${foreground}${s & 1 ? 'i' : ''}${s & 2 ? 'b' : ''}${s & 4 ? 'u' : ''}${s & 8 ? 's' : ''}`, foreground, fontStyle: style })
  }
  const colors: Record<string, string> = {}
  for (const [k, v] of Object.entries({ ...theme.colors, ...overrides })) if (typeof v === 'string' && /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(v)) colors[k] = v.length < 6 ? '#' + [...v.slice(1)].map(x => x + x).join('') : v
  monaco.editor.defineTheme('telar', { base: theme.type === 'light' ? 'vs' : 'vs-dark', inherit: true, rules, colors })
  monaco.editor.setTheme('telar')
}
export const highlight = async (code: string, lang: string) => {
  const id = lang in bundledLanguages ? lang : 'text'
  if (id !== 'text') await hl.loadLanguage(id as any)
  return hl.codeToHtml(code, { lang: id, theme: current })
}
export { monaco }
