import { beforeAll, describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ app: { getPath: () => '/tmp/telar-unit', isPackaged: false, getAppPath: () => '.' }, safeStorage: { isEncryptionAvailable: () => false }, dialog: {}, shell: {} }))
beforeAll(() => {
  const g = globalThis as any
  g.window = { bridge: { call: async () => null, on: () => undefined } }
  Object.defineProperty(g, 'navigator', { value: { language: 'es', platform: 'Win32' }, configurable: true })
})

describe('git output', () => {
  it('reads branch, renames, conflicts and names with spaces', async () => {
    const { parseStatus } = await import('../src/main/git')
    const s = parseStatus(['# branch.oid abc', '# branch.head main', '# branch.upstream origin/main', '# branch.ab +2 -1', '1 .M N... 100644 100644 100644 aaa bbb my file.py', '2 R. N... 100644 100644 100644 aaa bbb R100 new name.py', 'old name.py', 'u UU N... 100644 100644 100644 100644 a b c clash.txt', '? extra.txt', ''].join('\0'))
    expect(s).toMatchObject({ branch: 'main', upstream: 'origin/main', ahead: 2, behind: 1 })
    expect(s.files).toEqual([{ x: '.', y: 'M', path: 'my file.py' }, { x: 'R', y: '.', path: 'new name.py', from: 'old name.py' }, { x: 'U', y: 'U', path: 'clash.txt' }, { x: '.', y: '?', path: 'extra.txt' }])
  })
  it('reads hunks without a count as one line', async () => {
    const { parseHunks } = await import('../src/main/git')
    expect(parseHunks('@@ -1 +1,2 @@\n@@ -5,3 +6,0 @@ x')).toEqual([{ oldCount: 1, start: 1, count: 2 }, { oldCount: 3, start: 6, count: 0 }])
  })
})

describe('message frames', () => {
  it('joins split headers and multibyte bodies', async () => {
    const { Frames } = await import('../src/main/proc')
    const body = '{"a":"ñandú"}'
    const raw = Buffer.from(`Content-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`)
    const f = new Frames('header')
    const out: string[] = []
    for (const b of Buffer.concat([raw, raw])) out.push(...f.push(Buffer.from([b])))
    expect(out).toEqual([body, body])
  })
  it('splits lines', async () => { const { Frames } = await import('../src/main/proc'); const f = new Frames('line'); expect([...f.push(Buffer.from('{"a"')), ...f.push(Buffer.from(':1}\n\n{}\n'))]).toEqual(['{"a":1}', '{}']) })
})

describe('encodings', () => {
  it('round-trips each supported encoding', async () => {
    const { decode, encode } = await import('../src/main/files')
    for (const e of ['utf8', 'utf8bom', 'utf16le', 'windows1252']) { const b = encode('año €\r\n', e); expect(decode(b)).toEqual({ text: 'año €\r\n', encoding: e }) }
    expect(() => encode('漢', 'windows1252')).toThrow('ENCODING')
    expect(decode(Buffer.from([1, 0, 2]))).toBeNull()
  })
})

describe('secrets', () => {
  it('spots secret files but not their examples', async () => {
    const { isSecretFile } = await import('../src/main/ctx')
    for (const f of ['.env', 'a/.env.local', 'C:\\x\\.env', 'server.pem', '.ssh/id_ed25519', 'credentials.json']) expect(isSecretFile(f), f).toBe(true)
    for (const f of ['.env.', '.env ', '.env::$DATA', 'a/server.pem..']) expect(isSecretFile(f), f).toBe(true)
    for (const f of ['.env.example', 'environment.ts', 'keyboard.ts', 'key.py']) expect(isSecretFile(f), f).toBe(false)
  })
})

describe('ai formats', () => {
  it('groups tool results for Anthropic and keeps the raw blocks', async () => {
    const { toAnthropic } = await import('../src/main/ai')
    const raw = [{ type: 'thinking', thinking: '', signature: 's' }, { type: 'tool_use', id: '1', name: 'a', input: {} }]
    const r = toAnthropic([{ role: 'system', content: 'x' }, { role: 'user', content: 'hi' }, { role: 'assistant', content: '', raw, toolCalls: [{ id: '1', name: 'a', args: '{}' }] }, { role: 'tool', toolCallId: '1', content: 'one' }, { role: 'tool', toolCallId: '2', content: '' }])
    expect(r.map(m => m.role)).toEqual(['user', 'assistant', 'user'])
    expect(r[1].content).toBe(raw)
    expect(r[2].content).toHaveLength(2)
  })
  it('reads events split across chunks', async () => {
    const { sse } = await import('../src/main/ai')
    const out: unknown[] = []
    const enc = new TextEncoder()
    for await (const e of sse((async function* () { yield enc.encode('data: {"a"'); yield enc.encode(':1}\n\ndata: [DO'); yield enc.encode('NE]\n\n') })())) out.push(e)
    expect(out).toEqual([{ a: 1 }])
  })
})

describe('renderer helpers', () => {
  it('keeps every bundled theme readable', async () => {
    const { contrast, loadTheme, paletteOf, themeList } = await import('../src/renderer/src/themes')
    for (const i of themeList({})) {
      const p = paletteOf(await loadTheme(i.id, {}), '')
      expect(contrast(p.fg, p.bg), `${i.id} text`).toBeGreaterThanOrEqual(7)
      expect(contrast(p.dim, p.panel), `${i.id} dim`).toBeGreaterThanOrEqual(4.4)
      expect(contrast(p.onAccent, p.accent), `${i.id} button`).toBeGreaterThanOrEqual(4)
    }
  })
  it('parses commented json without touching strings', async () => { const { parse } = await import('../src/renderer/src/jsonc'); expect(parse('{ // c\n "a": "http://x, ]", /* b */ "b": [1, 2,], }')).toEqual({ a: 'http://x, ]', b: [1, 2] }) })
  it('splits run commands with quotes', async () => { const { splitCommand } = await import('../src/renderer/src/langs'); expect(splitCommand('g++ "my file.cpp" -o out && "out dir/a"')).toEqual([['g++', 'my file.cpp', '-o', 'out'], ['out dir/a']]) })
  it('detects languages', async () => { const { langOf } = await import('../src/renderer/src/langs'); expect(['a.py', 'Dockerfile', '.env.local', 'x.unknown', 'CMakeLists.txt', 'a.tsx'].map(langOf)).toEqual(['python', 'docker', 'dotenv', 'plaintext', 'cmake', 'tsx']) })
})

describe('what the AI may read', () => {
  it('does not follow a link to a secret or out of the folder', async () => {
    const [fs, os, path] = [await import('node:fs'), await import('node:os'), await import('node:path')]
    const { ctx, trust } = await import('../src/main/ctx')
    const { guard } = await import('../src/main/files')
    const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'telar-')))
    const root = path.join(dir, 'open')
    fs.mkdirSync(root)
    for (const f of ['open/.env', 'open/a.txt', 'outside.txt']) fs.writeFileSync(path.join(dir, f), 'x')
    try { fs.symlinkSync(path.join(root, '.env'), path.join(root, 'notes.txt')); fs.symlinkSync(path.join(dir, 'outside.txt'), path.join(root, 'out.txt')) } catch { return }
    ctx.root = root
    await trust(root)
    await expect(guard('a.txt')).resolves.toBe(path.join(root, 'a.txt'))
    await expect(guard('notes.txt')).rejects.toThrow('secrets')
    await expect(guard('out.txt')).rejects.toThrow('outside')
    ctx.root = ''
  })
})
