import { bundledLanguagesInfo } from 'shiki'
import type { Step } from '../../shared/types'
import { api } from './api'
import { base, dirname, get, settings } from './store'

type Exts = [string, string, string, string]
const MAP: Exts[] = [
  ['python', 'py pyw pyi', 'Py', '#4f9ad6'], ['javascript', 'js mjs cjs', 'JS', '#e3c341'], ['typescript', 'ts mts cts', 'TS', '#4a8fe0'], ['jsx', 'jsx', 'Rx', '#4fc3dc'], ['tsx', 'tsx', 'Rx', '#4f9adc'],
  ['cpp', 'cpp cc cxx hpp hh hxx ino h', 'C+', '#6a93d8'], ['c', 'c', 'C', '#7f9ccc'], ['csharp', 'cs csx', 'C#', '#8f74d6'], ['java', 'java', 'Ja', '#dd7a50'], ['kotlin', 'kt kts', 'Kt', '#a472e8'], ['go', 'go', 'Go', '#43b8d4'], ['rust', 'rs', 'Rs', '#d98a5b'],
  ['php', 'php phtml', 'ph', '#8088c8'], ['ruby', 'rb rake gemspec', 'Rb', '#d85a55'], ['lua', 'lua', 'Lu', '#5d7de0'], ['swift', 'swift', 'Sw', '#ec7050'], ['dart', 'dart', 'Da', '#3aa8d8'], ['zig', 'zig zon', 'Zg', '#eda23c'], ['scala', 'scala sc', 'Sc', '#d95550'],
  ['html', 'html htm', '<>', '#e2703f'], ['css', 'css', '#', '#5a8ee6'], ['scss', 'scss', '#', '#d16d9e'], ['less', 'less', '#', '#6a7fc0'], ['vue', 'vue', 'Vu', '#4fbb87'], ['svelte', 'svelte', 'Sv', '#f0603a'], ['astro', 'astro', 'As', '#e0683f'],
  ['json', 'json webmanifest ipynb', '{}', '#c9a94a'], ['jsonc', 'jsonc', '{}', '#c9a94a'], ['yaml', 'yml yaml', 'Ym', '#cc6470'], ['toml', 'toml', 'Tm', '#b47a5c'], ['xml', 'xml svg xaml csproj uxml props targets', '<>', '#68a86a'], ['ini', 'ini cfg conf editorconfig', '=', '#8a96a4'], ['markdown', 'md markdown', 'M', '#6fa3c9'], ['mdx', 'mdx', 'M', '#d9a441'],
  ['sql', 'sql', 'Sq', '#ca8f4e'], ['shellscript', 'sh bash zsh', '$', '#7ab06c'], ['powershell', 'ps1 psm1 psd1', '>_', '#5c8fd0'], ['bat', 'bat cmd', '>_', '#8a9a72'], ['docker', 'dockerfile', 'Dk', '#4a9be0'], ['make', 'mk', 'Mk', '#a98a60'], ['cmake', 'cmake', 'CM', '#5f9a68'],
  ['r', 'r rmd', 'R', '#5a88c8'], ['julia', 'jl', 'Jl', '#9b62ae'], ['perl', 'pl pm', 'Pl', '#5a88a8'], ['haskell', 'hs', 'λ', '#8a70b8'], ['elixir', 'ex exs', 'Ex', '#8a62a8'], ['erlang', 'erl hrl', 'Er', '#c24a68'], ['clojure', 'clj cljs edn', 'λ', '#6aa84f'], ['fsharp', 'fs fsx', 'F#', '#4a90b8'], ['vb', 'vb', 'VB', '#6a82c0'], ['ocaml', 'ml mli', 'Ml', '#dd8a3a'],
  ['nim', 'nim', 'Nm', '#d8bc48'], ['graphql', 'graphql gql', 'Gq', '#d052a8'], ['proto', 'proto', 'Pb', '#5a9a8a'], ['hcl', 'tf tfvars hcl', 'Tf', '#7f62d0'], ['hlsl', 'hlsl shader cginc compute', 'Sh', '#58b0a0'], ['glsl', 'glsl vert frag', 'Gl', '#58a0b0'], ['gdscript', 'gd', 'Gd', '#4a88b8'], ['solidity', 'sol', 'So', '#8088a0'], ['latex', 'tex', 'Tx', '#4a9a90'], ['asm', 'asm s', 'As', '#8a8ab0'], ['http', 'http rest', 'Ht', '#58b080'], ['csv', 'csv', 'Cs', '#5aa870'], ['tsv', 'tsv', 'Cs', '#5aa870'], ['diff', 'diff patch', '±', '#9a9a9a'], ['prisma', 'prisma', 'Pr', '#5a78a8'], ['pascal', 'pas', 'Pa', '#c0a040'], ['cobol', 'cob cbl', 'Co', '#5070a0'], ['fortran-free-form', 'f90 f95', 'F9', '#7a5aa0'], ['ada', 'adb ads', 'Ad', '#4a9a60'], ['prolog', 'pro', '?-', '#a07050'], ['log', 'log', 'lg', '#8a8a8a']
]
const byExt = new Map<string, Exts>()
for (const m of MAP) for (const e of m[1].split(' ')) byExt.set(e, m)
const byName: Record<string, string> = { dockerfile: 'docker', containerfile: 'docker', makefile: 'make', gnumakefile: 'make', 'cmakelists.txt': 'cmake', gemfile: 'ruby', rakefile: 'ruby', '.gitignore': 'ini', '.gitattributes': 'ini', '.editorconfig': 'ini', '.bashrc': 'shellscript', '.zshrc': 'shellscript', justfile: 'just', 'tsconfig.json': 'jsonc', 'go.mod': 'go', '.env': 'dotenv' }

export const ext = (p: string) => (base(p).includes('.') ? base(p).split('.').pop()!.toLowerCase() : '')
export const langOf = (p: string) => {
  const n = base(p).toLowerCase()
  if (byName[n]) return byName[n]
  if (n.startsWith('.env')) return 'dotenv'
  const e = ext(p)
  return byExt.get(e)?.[0] ?? (e && bundledLanguagesInfo.some(l => l.id === e) ? e : 'plaintext')
}
export const badge = (p: string): [string, string] => {
  const m = byExt.get(ext(p)) ?? MAP.find(x => x[0] === byName[base(p).toLowerCase()])
  if (m) return [m[2], m[3]]
  if (/\.(png|jpe?g|gif|webp|bmp|ico|avif)$/i.test(p)) return ['▣', '#b482d0']
  if (/\.(mp3|wav|ogg|mp4|webm)$/i.test(p)) return ['♪', '#d07a9a']
  if (/\.(zip|7z|rar|gz|tar)$/i.test(p)) return ['▤', '#a89060']
  if (/\.(db|sqlite3?)$/i.test(p)) return ['⛁', '#58a0b8']
  return [ext(p).slice(0, 2) || '·', '#8a93a3']
}
export const langName = (id: string) => (id === 'plaintext' ? 'Texto' : bundledLanguagesInfo.find(l => l.id === id)?.name ?? id)

const has = async (...cmds: string[]) => { for (const c of cmds) if (await api.hasTool(c)) return c; return cmds[0] }
export const splitCommand = (s: string): Step[] => s.split('&&').map(part => [...part.matchAll(/"([^"]*)"|(\S+)/g)].map(m => m[1] ?? m[2])).filter(a => a.length) as Step[]

export async function runSteps(file: string, lang = langOf(file)): Promise<Step[] | null> {
  const dir = dirname(file)
  const win = get().platform === 'win32'
  const tmp = await api.tempDir()
  const out = `${tmp}${win ? '\\' : '/'}${base(file).replace(/\.\w+$/, '')}${win ? '.exe' : ''}`
  const custom = settings().run[lang]
  if (custom) return splitCommand(custom).map(s => s.map(a => a.replaceAll('{file}', file).replaceAll('{dir}', dir).replaceAll('{out}', out)) as Step)
  const one = async (cmds: string[], ...args: string[]): Promise<Step[]> => [[await has(...cmds), ...args, file]]
  switch (lang) {
    case 'python': return [[...((await api.python(get().root || dir)) ?? ['python']), file]]
    case 'javascript': case 'typescript': return one(['node'])
    case 'tsx': case 'jsx': return one(['bun', 'deno'])
    case 'cpp': return [[await has('g++', 'clang++'), '-std=c++20', '-g', '-Wall', file, '-o', out], [out]]
    case 'c': return [[await has('gcc', 'clang'), '-std=c17', '-g', '-Wall', file, '-o', out], [out]]
    case 'rust': return [['rustc', '-g', file, '-o', out], [out]]
    case 'go': return [['go', 'run', file]]
    case 'zig': return [['zig', 'run', file]]
    case 'java': return one(['java'])
    case 'csharp': return [['dotnet', 'run', file]]
    case 'fsharp': return [['dotnet', 'fsi', file]]
    case 'php': return one(['php'])
    case 'ruby': return one(['ruby'])
    case 'lua': return one(['lua', 'lua54', 'luajit'])
    case 'perl': return one(['perl'])
    case 'r': return one(['Rscript'])
    case 'julia': return one(['julia'])
    case 'dart': return [['dart', 'run', file]]
    case 'swift': return one(['swift'])
    case 'kotlin': return [[await has('kotlinc'), '-script', file]]
    case 'scala': return [['scala', 'run', file]]
    case 'haskell': return one(['runghc'])
    case 'ocaml': return one(['ocaml'])
    case 'elixir': return one(['elixir'])
    case 'erlang': return one(['escript'])
    case 'nim': return [['nim', 'c', '-r', file]]
    case 'gdscript': return [[await has('godot'), '--headless', '--script', file]]
    case 'shellscript': return one(['bash'])
    case 'powershell': return one(['pwsh', 'powershell'], '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File')
    case 'bat': return [['cmd', '/c', file]]
    default: return null
  }
}

export interface Target { id: string; label: string; steps: Step[]; cwd?: string }
export async function projectTargets(): Promise<Target[]> {
  const root = get().root
  if (!root) return []
  const s = get().platform === 'win32' ? '\\' : '/'
  const names = (await api.readDir(root)).map(e => e.name)
  const text = async (n: string) => { const r = await api.readFile(root + s + n); return r.kind === 'text' ? r.text : '' }
  const out: Target[] = []
  const add = (label: string, ...steps: Step[]) => out.push({ id: label, label, steps })
  if (names.includes('package.json')) {
    const pm = names.includes('pnpm-lock.yaml') ? 'pnpm' : names.includes('yarn.lock') ? 'yarn' : names.some(n => n.startsWith('bun.lock')) ? 'bun' : 'npm'
    try { for (const k of Object.keys(JSON.parse(await text('package.json')).scripts ?? {})) add(`${pm} run ${k}`, [pm, 'run', k]) } catch { add(`${pm} install`, [pm, 'install']) }
    if (!names.includes('node_modules')) out.unshift({ id: 'install', label: `${pm} install`, steps: [[pm, 'install']] })
  }
  if (names.includes('Cargo.toml')) { add('cargo run', ['cargo', 'run']); add('cargo test', ['cargo', 'test']); add('cargo build --release', ['cargo', 'build', '--release']) }
  if (names.includes('go.mod')) { add('go run .', ['go', 'run', '.']); add('go test ./...', ['go', 'test', './...']) }
  if (names.includes('CMakeLists.txt')) add('cmake build', ['cmake', '-S', '.', '-B', 'build'], ['cmake', '--build', 'build'])
  if (names.some(n => /^makefile$/i.test(n))) add('make', ['make'])
  if (names.some(n => /\.(csproj|sln|slnx)$/.test(n)) && !names.includes('ProjectSettings')) { add('dotnet run', ['dotnet', 'run']); add('dotnet test', ['dotnet', 'test']) }
  if (names.includes('pom.xml')) add('mvn package', ['mvn', 'package'])
  if (names.includes(get().platform === 'win32' ? 'gradlew.bat' : 'gradlew')) add('gradle build', [root + s + (get().platform === 'win32' ? 'gradlew.bat' : 'gradlew'), 'build'])
  const py = await api.python(root)
  if (py) {
    if (names.includes('manage.py')) add('django runserver', [...py, 'manage.py', 'runserver'])
    if (names.includes('requirements.txt')) add('pip install -r requirements.txt', [...py, '-m', 'pip', 'install', '-r', 'requirements.txt'])
    if (names.includes('tests') || names.includes('pytest.ini') || names.includes('pyproject.toml')) add('pytest', [...py, '-m', 'pytest'])
  }
  if (names.some(n => /^(docker-)?compose\.ya?ml$/.test(n))) add('docker compose up', ['docker', 'compose', 'up'])
  return out
}

export interface ServerDef { id: string; langs: string[]; cmds: [string, ...string[]][]; install: string; init?: unknown; config?: Record<string, unknown> }
export const servers: ServerDef[] = [
  { id: 'typescript', langs: ['javascript', 'typescript', 'jsx', 'tsx'], cmds: [['@typescript', '--lsp', '--stdio']], install: '' },
  { id: 'python', langs: ['python'], cmds: [['@pyright', '--stdio']], install: '', config: { python: { analysis: { typeCheckingMode: 'standard', autoSearchPaths: true, useLibraryCodeForTypes: true, autoImportCompletions: true } } } },
  { id: 'cpp', langs: ['cpp', 'c'], cmds: [['clangd', '--background-index', '--header-insertion=never']], install: 'winget install --id LLVM.LLVM -e' },
  { id: 'csharp', langs: ['csharp'], cmds: [['csharp-ls'], ['omnisharp', '-lsp']], install: 'dotnet tool install --global csharp-ls' },
  { id: 'go', langs: ['go'], cmds: [['gopls']], install: 'go install golang.org/x/tools/gopls@latest' },
  { id: 'rust', langs: ['rust'], cmds: [['rust-analyzer']], install: 'rustup component add rust-analyzer' },
  { id: 'php', langs: ['php'], cmds: [['intelephense', '--stdio'], ['phpactor', 'language-server']], install: 'npm install -g intelephense' },
  { id: 'java', langs: ['java'], cmds: [['jdtls']], install: '' },
  { id: 'kotlin', langs: ['kotlin'], cmds: [['kotlin-lsp', '--stdio'], ['kotlin-language-server']], install: '' },
  { id: 'ruby', langs: ['ruby'], cmds: [['ruby-lsp'], ['solargraph', 'stdio']], install: 'gem install ruby-lsp' },
  { id: 'lua', langs: ['lua'], cmds: [['lua-language-server']], install: 'winget install --id LuaLS.lua-language-server -e' },
  { id: 'zig', langs: ['zig'], cmds: [['zls']], install: '' },
  { id: 'dart', langs: ['dart'], cmds: [['dart', 'language-server']], install: '' },
  { id: 'swift', langs: ['swift'], cmds: [['sourcekit-lsp']], install: '' },
  { id: 'bash', langs: ['shellscript'], cmds: [['bash-language-server', 'start']], install: 'npm install -g bash-language-server' },
  { id: 'yaml', langs: ['yaml'], cmds: [['yaml-language-server', '--stdio']], install: 'npm install -g yaml-language-server' },
  { id: 'docker', langs: ['docker'], cmds: [['docker-langserver', '--stdio']], install: 'npm install -g dockerfile-language-server-nodejs' },
  { id: 'svelte', langs: ['svelte'], cmds: [['svelteserver', '--stdio']], install: 'npm install -g svelte-language-server' },
  { id: 'terraform', langs: ['hcl'], cmds: [['terraform-ls', 'serve']], install: '' },
  { id: 'latex', langs: ['latex'], cmds: [['texlab']], install: '' },
  { id: 'toml', langs: ['toml'], cmds: [['taplo', 'lsp', 'stdio']], install: '' },
  { id: 'haskell', langs: ['haskell'], cmds: [['haskell-language-server-wrapper', '--lsp']], install: '' },
  { id: 'ocaml', langs: ['ocaml'], cmds: [['ocamllsp']], install: '' },
  { id: 'elixir', langs: ['elixir'], cmds: [['elixir-ls'], ['language_server']], install: '' }
]

export const debuggable = (lang: string) => ['python', 'cpp', 'c', 'rust', 'csharp'].includes(lang)

export const templates: { id: string; name: string; es: string; en: string; files: Record<string, string>; open: string }[] = [
  { id: 'python', name: 'Python', es: 'Script con función y prueba', en: 'Script with a function and a test', open: 'main.py', files: { 'main.py': 'def greet(name: str) -> str:\n    return f"Hello, {name}"\n\n\nif __name__ == "__main__":\n    print(greet("world"))\n', 'tests/test_main.py': 'from main import greet\n\n\ndef test_greet():\n    assert greet("Ada") == "Hello, Ada"\n', 'pyproject.toml': '[project]\nname = "app"\nversion = "0.1.0"\nrequires-python = ">=3.11"\n\n[tool.pytest.ini_options]\npythonpath = ["."]\n', '.gitignore': '__pycache__/\n.venv/\n.env\n' } },
  { id: 'cpp', name: 'C++', es: 'Consola con CMake', en: 'Console app with CMake', open: 'main.cpp', files: { 'main.cpp': '#include <iostream>\n#include <string>\n#include <vector>\n\nusing namespace std;\n\nint main() {\n    vector<string> names{"Ada", "Grace", "Linus"};\n    for (const auto& name : names) {\n        cout << "Hello, " << name << "\\n";\n    }\n}\n', 'CMakeLists.txt': 'cmake_minimum_required(VERSION 3.20)\nproject(app LANGUAGES CXX)\nset(CMAKE_CXX_STANDARD 20)\nadd_executable(app main.cpp)\n', '.gitignore': 'build/\n*.exe\n' } },
  { id: 'web', name: 'Web', es: 'Página con vista previa', en: 'Page with live preview', open: 'index.html', files: { 'index.html': '<!doctype html>\n<html lang="es">\n  <head>\n    <meta charset="utf-8" />\n    <meta name="viewport" content="width=device-width" />\n    <title>App</title>\n    <link rel="stylesheet" href="style.css" />\n  </head>\n  <body>\n    <h1>Hola</h1>\n    <button id="count">0</button>\n    <script src="main.js"></script>\n  </body>\n</html>\n', 'style.css': 'body {\n  font-family: system-ui, sans-serif;\n  display: grid;\n  place-content: center;\n  min-height: 100vh;\n  margin: 0;\n}\n', 'main.js': "const button = document.querySelector('#count')\nlet count = 0\nbutton.addEventListener('click', () => {\n  button.textContent = ++count\n})\n" } },
  { id: 'node', name: 'Node.js + TypeScript', es: 'Servidor HTTP sin dependencias', en: 'HTTP server without dependencies', open: 'server.ts', files: { 'server.ts': "import { createServer } from 'node:http'\n\nconst port = Number(process.env.PORT ?? 3000)\n\ncreateServer((_req, res) => {\n  res.setHeader('content-type', 'application/json')\n  res.end(JSON.stringify({ ok: true }))\n}).listen(port, () => console.log(`http://localhost:${port}`))\n", 'package.json': '{\n  "name": "app",\n  "private": true,\n  "type": "module",\n  "scripts": {\n    "dev": "node --watch server.ts"\n  }\n}\n', 'requests.http': 'GET http://localhost:3000\n' } },
  { id: 'csharp', name: 'C#', es: 'Consola .NET', en: '.NET console app', open: 'Program.cs', files: { 'Program.cs': 'var names = new[] { "Ada", "Grace", "Linus" };\nforeach (var name in names)\n    Console.WriteLine($"Hello, {name}");\n', 'App.csproj': '<Project Sdk="Microsoft.NET.Sdk">\n  <PropertyGroup>\n    <OutputType>Exe</OutputType>\n    <TargetFramework>net10.0</TargetFramework>\n    <ImplicitUsings>enable</ImplicitUsings>\n    <Nullable>enable</Nullable>\n  </PropertyGroup>\n</Project>\n', '.gitignore': 'bin/\nobj/\n' } },
  { id: 'java', name: 'Java', es: 'Una clase lista para ejecutar', en: 'One class ready to run', open: 'Main.java', files: { 'Main.java': 'import java.util.List;\n\npublic class Main {\n    public static void main(String[] args) {\n        for (var name : List.of("Ada", "Grace", "Linus")) {\n            System.out.println("Hello, " + name);\n        }\n    }\n}\n' } },
  { id: 'go', name: 'Go', es: 'Módulo con main', en: 'Module with main', open: 'main.go', files: { 'main.go': 'package main\n\nimport "fmt"\n\nfunc main() {\n\tfor _, name := range []string{"Ada", "Grace", "Linus"} {\n\t\tfmt.Println("Hello,", name)\n\t}\n}\n', 'go.mod': 'module app\n\ngo 1.24\n' } },
  { id: 'rust', name: 'Rust', es: 'Proyecto de Cargo', en: 'Cargo project', open: 'src/main.rs', files: { 'src/main.rs': 'fn main() {\n    for name in ["Ada", "Grace", "Linus"] {\n        println!("Hello, {name}");\n    }\n}\n', 'Cargo.toml': '[package]\nname = "app"\nversion = "0.1.0"\nedition = "2024"\n', '.gitignore': 'target/\n' } },
  { id: 'notebook', name: 'Cuaderno de Python', es: 'Celdas con gráficos y variables', en: 'Cells with charts and variables', open: 'notebook.ipynb', files: { 'notebook.ipynb': JSON.stringify({ cells: [{ cell_type: 'markdown', metadata: {}, source: ['# Cuaderno\n', 'Ejecuta una celda con Shift+Enter.'] }, { cell_type: 'code', metadata: {}, execution_count: null, outputs: [], source: ['values = [n ** 2 for n in range(10)]\n', 'values'] }], metadata: { kernelspec: { display_name: 'Python 3', language: 'python', name: 'python3' } }, nbformat: 4, nbformat_minor: 5 }, null, 1) } }
]
export const serverLabel = (lang: string) => servers.find(s => s.langs.includes(lang))?.id ?? ''
