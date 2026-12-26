import { api } from './api'
import { docs } from './docs'
import { monaco } from './monaco'
import { dirname, join, settings, t } from './store'

const BUILTIN: Record<string, { prefix: string; body: string; description?: string }[]> = {
  python: [{ prefix: 'main', body: 'def main() -> None:\n    $0\n\n\nif __name__ == "__main__":\n    main()' }, { prefix: 'dataclass', body: 'from dataclasses import dataclass\n\n\n@dataclass\nclass ${1:Name}:\n    ${2:field}: ${3:str}' }],
  cpp: [{ prefix: 'main', body: '#include <iostream>\n\nusing namespace std;\n\nint main() {\n    $0\n}' }, { prefix: 'fori', body: 'for (int ${1:i} = 0; $1 < ${2:n}; ++$1) {\n    $0\n}' }, { prefix: 'forr', body: 'for (const auto& ${1:item} : ${2:items}) {\n    $0\n}' }],
  csharp: [{ prefix: 'mono', description: 'MonoBehaviour', body: 'using UnityEngine;\n\npublic class ${1:Name} : MonoBehaviour\n{\n    private void Awake()\n    {\n        $0\n    }\n}' }, { prefix: 'inputaction', description: 'Unity New Input System', body: 'using UnityEngine;\nusing UnityEngine.InputSystem;\n\npublic class ${1:PlayerInput} : MonoBehaviour\n{\n    [SerializeField] private InputActionReference ${2:move};\n\n    private void OnEnable() => $2.action.Enable();\n    private void OnDisable() => $2.action.Disable();\n\n    private void Update()\n    {\n        Vector2 value = $2.action.ReadValue<Vector2>();\n        $0\n    }\n}' }, { prefix: 'so', description: 'ScriptableObject', body: '[CreateAssetMenu(menuName = "${1:Game/Data}")]\npublic class ${2:Data} : ScriptableObject\n{\n    $0\n}' }],
  html: [{ prefix: 'html5', body: '<!doctype html>\n<html lang="${1:es}">\n  <head>\n    <meta charset="utf-8" />\n    <meta name="viewport" content="width=device-width" />\n    <title>${2}</title>\n  </head>\n  <body>\n    $0\n  </body>\n</html>' }],
  tsx: [{ prefix: 'comp', description: 'React', body: 'export function ${1:Name}({ ${2:text} }: { $2: string }) {\n  return <div>{$2}</div>\n}' }],
  java: [{ prefix: 'main', body: 'public static void main(String[] args) {\n    $0\n}' }, { prefix: 'sout', body: 'System.out.println($0);' }]
}
monaco.languages.registerCompletionItemProvider({ pattern: '**' }, {
  provideCompletionItems: (m, p) => {
    const w = m.getWordUntilPosition(p)
    const range = new monaco.Range(p.lineNumber, w.startColumn, p.lineNumber, w.endColumn)
    const id = m.getLanguageId()
    return { suggestions: [...(BUILTIN[id] ?? []), ...(settings().snippets[id] ?? [])].map(s => ({ label: s.prefix, detail: s.description ?? t('Fragmento', 'Snippet'), documentation: { value: '```' + id + '\n' + s.body.replace(/\$\{\d+:([^}]*)\}|\$\{?\d+\}?/g, '$1') + '\n```' }, kind: monaco.languages.CompletionItemKind.Snippet, insertText: s.body, insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet, range, sortText: 'zz' + s.prefix })) }
  }
})
monaco.languages.registerCompletionItemProvider(['html', 'css', 'scss', 'markdown'], {
  triggerCharacters: ['/', '"', "'", '('],
  provideCompletionItems: async (m, p) => {
    const line = m.getLineContent(p.lineNumber).slice(0, p.column - 1)
    const hit = line.match(/(?:src|href)=["']([^"']*)$|url\(["']?([^"')]*)$|\]\(([^)]*)$/)
    const d = [...docs.values()].find(x => x.model === m)
    if (!hit || !d || d.untitled) return { suggestions: [] }
    const typed = hit[1] ?? hit[2] ?? hit[3] ?? ''
    if (/^(https?:|data:|#|\/)/.test(typed)) return { suggestions: [] }
    const at = typed.lastIndexOf('/')
    const dir = at >= 0 ? join(dirname(d.path), ...typed.slice(0, at).split('/')) : dirname(d.path)
    const range = new monaco.Range(p.lineNumber, p.column - (typed.length - at - 1), p.lineNumber, p.column)
    return { suggestions: (await api.readDir(dir).catch(() => [])).map(e => ({ label: e.name, kind: e.dir ? monaco.languages.CompletionItemKind.Folder : monaco.languages.CompletionItemKind.File, insertText: e.name + (e.dir ? '/' : ''), range })) }
  }
})

interface Block { start: number; middle: number; base: number; end: number }
export const conflictsIn = (lines: string[]): Block[] => {
  const out: Block[] = []
  let b: Block | null = null
  lines.forEach((l, i) => {
    if (l.startsWith('<<<<<<< ')) b = { start: i + 1, base: 0, middle: 0, end: 0 }
    else if (b && l.startsWith('||||||| ')) b.base = i + 1
    else if (b && /^=======$/.test(l)) b.middle = i + 1
    else if (b?.middle && l.startsWith('>>>>>>> ')) { out.push({ ...b, end: i + 1 }); b = null }
  })
  return out
}
monaco.languages.registerCodeLensProvider({ pattern: '**' }, {
  provideCodeLenses: m => ({
    dispose: () => undefined,
    lenses: conflictsIn(m.getLinesContent()).flatMap(b => {
      const range = new monaco.Range(b.start, 1, b.start, 1)
      const lens = (title: string, keep: string) => ({ range, id: `${b.start}${keep}`, command: { id: 'telar.conflict', title, arguments: [m.uri.toString(), b, keep] } })
      return [lens(t('Quedarme con lo mío', 'Keep mine'), 'a'), lens(t('Quedarme con lo que llega', 'Keep incoming'), 'b'), lens(t('Dejar los dos', 'Keep both'), 'ab')]
    })
  })
})
monaco.editor.registerCommand('telar.conflict', (_a, uri: string, b: Block, keep: string) => {
  const m = monaco.editor.getModel(monaco.Uri.parse(uri))
  if (!m) return
  const l = m.getLinesContent()
  const mine = l.slice(b.start, (b.base || b.middle) - 1)
  const theirs = l.slice(b.middle, b.end - 1)
  const text = [...(keep.includes('a') ? mine : []), ...(keep.includes('b') ? theirs : [])]
  const last = b.end < m.getLineCount()
  m.pushStackElement()
  m.pushEditOperations([], [{ range: last ? new monaco.Range(b.start, 1, b.end + 1, 1) : new monaco.Range(b.start, 1, b.end, m.getLineMaxColumn(b.end)), text: text.map(x => x + (last ? m.getEOL() : '')).join(last ? '' : m.getEOL()) }], () => null)
  m.pushStackElement()
})
