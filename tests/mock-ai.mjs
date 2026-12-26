import http from 'node:http'

export function startMock() {
  const seen = []
  const server = http.createServer(async (req, res) => {
    let raw = ''
    for await (const c of req) raw += c
    const body = raw ? JSON.parse(raw) : {}
    seen.push({ url: req.url, body, auth: req.headers['x-api-key'] ?? req.headers.authorization })
    const json = x => res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(x))
    if (req.url === '/api/tags') return json({ models: [{ name: 'mock:7b' }, { name: 'mock:1b' }] })
    if (req.url === '/api/generate') return json({ response: 'a + b' })
    if (req.url === '/v1/models') return json({ data: [{ id: 'mock-claude' }] })
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    if (req.url === '/v1/messages') {
      const put = e => res.write(`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`)
      const done = JSON.stringify(body.messages.at(-1)).includes('tool_result')
      put({ type: 'message_start', message: {} })
      put({ type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '', signature: '' } })
      put({ type: 'content_block_delta', index: 0, delta: { type: 'signature_delta', signature: 'sig' } })
      put({ type: 'content_block_stop', index: 0 })
      if (done) { put({ type: 'content_block_start', index: 1, content_block: { type: 'text', text: '' } }); put({ type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text: 'CLAUDE LISTO' } }); put({ type: 'content_block_stop', index: 1 }) }
      else { put({ type: 'content_block_start', index: 1, content_block: { type: 'tool_use', id: 'toolu_1', name: 'read_file', input: {} } }); put({ type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: '{"path":' } }); put({ type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: '"main.py"}' } }); put({ type: 'content_block_stop', index: 1 }) }
      put({ type: 'message_stop' })
      return res.end()
    }
    const put = delta => res.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta }] })}\n\n`)
    const end = () => { res.write('data: [DONE]\n\n'); res.end() }
    const say = async text => { for (const w of text.match(/\S+\s*|\s+/g)) { put({ content: w }); await new Promise(r => setTimeout(r, 4)) } end() }
    const call = (name, args) => { const a = JSON.stringify(args); put({ tool_calls: [{ index: 0, id: `c${seen.length}`, type: 'function', function: { name, arguments: a.slice(0, 5) } }] }); put({ tool_calls: [{ index: 0, function: { arguments: a.slice(5) } }] }); end() }
    const last = body.messages.at(-1)
    const users = body.messages.filter(m => m.role === 'user').at(-1).content
    if (users.includes('<selection>')) return say('```python\ndef greet(name: str) -> str:\n    """Return a greeting."""\n    return f"Hello, {name}!"\n```')
    if (users.includes('commit message')) return say('Add greeting')
    if (body.tools) {
      const n = body.messages.slice(body.messages.findLastIndex(m => m.role === 'user')).filter(m => m.role === 'tool').length
      if (users.includes('mcp')) return n ? say(`MCP dijo: ${last.content}`) : call('echo__shout', { text: 'hola' })
      if (users.includes('secreto')) return n ? say(`Resultado: ${last.content}`) : call('read_file', { path: '.env' })
      if (users.includes('fuera')) return n ? say(`Resultado: ${last.content}`) : call('read_file', { path: '../../etc/passwd' })
      if (n === 0) return call('read_file', { path: 'main.py' })
      if (n === 1) return call('edit_file', { path: 'main.py', old_text: 'print(greet("world"))', new_text: 'print(greet("Telar"))' })
      if (n === 2) return call('run_command', { command: 'echo verificado' })
      return say('Listo: cambié el saludo y lo **comprobé**.')
    }
    return say('La función `greet` arma un saludo.\n\n```python\nprint(greet("Ada"))\n```\n\n- Recibe un nombre\n- Devuelve texto')
  })
  return new Promise(r => server.listen(0, '127.0.0.1', () => r({ port: server.address().port, seen, close: () => server.close() })))
}
