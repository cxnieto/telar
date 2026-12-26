import readline from 'node:readline'
const out = (id, result) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, result }) + '\n')
readline.createInterface({ input: process.stdin }).on('line', l => {
  const m = JSON.parse(l)
  if (m.method === 'initialize') out(m.id, { protocolVersion: '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'echo', version: '1' } })
  if (m.method === 'tools/list') out(m.id, { tools: [{ name: 'shout', description: 'Upper case', inputSchema: { type: 'object', properties: { text: { type: 'string' } } } }] })
  if (m.method === 'tools/call') out(m.id, { content: [{ type: 'text', text: m.params.arguments.text.toUpperCase() }] })
})
