import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import { describe, test } from 'node:test'
import { spawn } from 'node:child_process'
import Ajv2020 from '../../kip-lang/node_modules/ajv/dist/2020.js'
import addFormats from '../../kip-lang/node_modules/ajv-formats/dist/index.js'
import { KipMcpServer, MEMORY_INTERFACE_TOOLS } from '../dist/index.js'

const repoRoot = new URL('../../../', import.meta.url)
const ajv = new Ajv2020({ strict: false, allErrors: true })
addFormats(ajv)
for (const file of await readdir(new URL('schemas/', repoRoot))) {
  if (file.endsWith('.json')) {
    ajv.addSchema(JSON.parse(await readFile(new URL('schemas/' + file, repoRoot), 'utf8')))
  }
}
const validateMemoryRequest = ajv.getSchema('urn:kip:2.0:schema:memory#/$defs/Request')

function assertNoSchemaCombinators(node, path = '$') {
  if (!node || typeof node !== 'object') return
  if (Array.isArray(node)) {
    node.forEach((item, idx) => assertNoSchemaCombinators(item, `${path}[${idx}]`))
    return
  }
  for (const forbidden of ['oneOf', 'anyOf', 'allOf']) {
    assert.equal(
      Object.hasOwn(node, forbidden),
      false,
      `MCP tool schema must not contain ${forbidden} at ${path}`
    )
  }
  for (const [key, value] of Object.entries(node)) {
    assertNoSchemaCombinators(value, `${path}.${key}`)
  }
}

describe('@ldclabs/kip-mcp server', () => {
  test('all five Memory Interface tool schemas omit oneOf/anyOf/allOf combinators', () => {
    assert.deepEqual(
      MEMORY_INTERFACE_TOOLS.map((t) => t.name),
      ['observe', 'recall', 'revise', 'feedback', 'forget']
    )
    for (const tool of MEMORY_INTERFACE_TOOLS) {
      assertNoSchemaCombinators(tool.inputSchema, tool.name)
      assert.equal(tool.inputSchema.type, 'object', tool.name)
    }
  })

  test('handles initialize, ping, tools/list, resources/list, and resources/read', async () => {
    const server = new KipMcpServer({
      session: { space_id: 'personal://alice', scope: { task_ref: 'task-1' }, outstanding: [] },
      transport: async () => ({ kip_memory: '2.0', operation: 'recall', status: 'succeeded' })
    })

    const init = await server.handleMessage({ jsonrpc: '2.0', id: 1, method: 'initialize' })
    assert.equal(init.result.serverInfo.name, '@ldclabs/kip-mcp')
    assert.equal(await server.handleMessage({ jsonrpc: '2.0', method: 'notifications/initialized' }), null)
    assert.deepEqual((await server.handleMessage({ jsonrpc: '2.0', id: 2, method: 'ping' })).result, {})

    const tools = await server.handleMessage({ jsonrpc: '2.0', id: 3, method: 'tools/list' })
    assert.equal(tools.result.tools.length, 5)

    const resources = await server.handleMessage({ jsonrpc: '2.0', id: 4, method: 'resources/list' })
    const uris = resources.result.resources.map((r) => r.uri)
    assert.ok(uris.includes('kip://docs/memory-interface'))
    assert.ok(uris.includes('kip://docs/vocabulary-basic'))

    const basicVocab = await server.handleMessage({
      jsonrpc: '2.0',
      id: 5,
      method: 'resources/read',
      params: { uri: 'kip://docs/vocabulary-basic' }
    })
    assert.match(basicVocab.result.contents[0].text, /memory_basic/)
    assert.doesNotMatch(basicVocab.result.contents[0].text, /TrialRecord/)
  })

  test('executes all five intents with schema-valid requests, receipt barrier tracking, and attention cursor', async () => {
    const sent = []
    const server = new KipMcpServer({
      session: {
        space_id: 'personal://alice',
        scope: { task_ref: 'task-9', context_refs: ['ctx-work'] },
        outstanding: []
      },
      transport: async (req) => {
        assert.ok(
          validateMemoryRequest(req),
          `${req.operation}: ${JSON.stringify(validateMemoryRequest.errors)}`
        )
        sent.push(req)
        if (req.operation === 'observe') {
          return {
            kip_memory: '2.0',
            operation: 'observe',
            status: 'pending',
            receipt: { receipt_ref: 'rcpt-1', operation: 'observe', space_id: 'personal://alice', accepted_seq: 10 },
            progress: { receipt_ref: 'rcpt-1', phase: 'recorded' }
          }
        }
        if (req.operation === 'recall' && req.input.mode === 'attention') {
          return {
            kip_memory: '2.0',
            operation: 'recall',
            status: 'succeeded',
            result: {
              summary: 'One commitment is due.',
              items: [],
              uncertainties: [],
              basis_ref: 'basis-att',
              coverage: { complete: true },
              after: [],
              attention: [],
              attention_cursor: 'att:12:act-1'
            }
          }
        }
        if (req.operation === 'recall') {
          return {
            kip_memory: '2.0',
            operation: 'recall',
            status: 'succeeded',
            result: {
              summary: 'Briefing complete.',
              items: [],
              uncertainties: [],
              basis_ref: 'basis-1',
              coverage: { complete: true },
              after: [{ receipt_ref: 'rcpt-1', phase: 'available', disposition: 'formed', resolved_seq: 11, available_seq: 11 }]
            }
          }
        }
        return {
          kip_memory: '2.0',
          operation: req.operation,
          status: 'succeeded',
          receipt: { receipt_ref: `rcpt-${req.operation}`, operation: req.operation, space_id: 'personal://alice', accepted_seq: 12 },
          progress: { receipt_ref: `rcpt-${req.operation}`, phase: 'available', disposition: req.operation === 'forget' ? 'erased' : 'formed', resolved_seq: 12, available_seq: 12 }
        }
      }
    })

    // 1. observe -> retains pending receipt
    const obsReply = await server.handleMessage({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: 'observe', arguments: { source_ref: 'msg-101' } }
    })
    assert.equal(obsReply.result.isError, undefined)
    assert.deepEqual(server.sessionSnapshot().outstanding, ['rcpt-1'])

    // 2. recall (deterministic entity briefing with target_ref only) -> sends after: ['rcpt-1'] and clears it
    const briefReply = await server.handleMessage({
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: { name: 'recall', arguments: { target_ref: 'C-alice', mode: 'answer' } }
    })
    assert.equal(briefReply.result.isError, undefined)
    assert.deepEqual(sent[1].input.after, ['rcpt-1'])
    assert.equal(sent[1].input.target_ref, 'C-alice')
    assert.equal(sent[1].input.query, undefined)
    assert.deepEqual(server.sessionSnapshot().outstanding, [])

    // 3. attention recall -> saves cursor and forwards it on the next attention call
    await server.handleMessage({
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: { name: 'recall', arguments: { mode: 'attention' } }
    })
    assert.equal(server.sessionSnapshot().attention_cursor, 'att:12:act-1')
    await server.handleMessage({
      jsonrpc: '2.0',
      id: 4,
      method: 'tools/call',
      params: { name: 'recall', arguments: { mode: 'attention' } }
    })
    assert.equal(sent[3].input.attention_cursor, 'att:12:act-1')

    // 4. revise, feedback, forget
    await server.handleMessage({
      jsonrpc: '2.0',
      id: 5,
      method: 'tools/call',
      params: { name: 'revise', arguments: { source_ref: 'msg-102', target_ref: 'A-1', change_kind: 'world_change' } }
    })
    await server.handleMessage({
      jsonrpc: '2.0',
      id: 6,
      method: 'tools/call',
      params: { name: 'feedback', arguments: { source_ref: 'fb-1', decision_ref: 'ACT-1' } }
    })
    await server.handleMessage({
      jsonrpc: '2.0',
      id: 7,
      method: 'tools/call',
      params: { name: 'forget', arguments: { target_ref: 'E-1', mode: 'payload_only' } }
    })

    // 5. invalid input fails cleanly as MCP tool error without crashing server
    const bad = await server.handleMessage({
      jsonrpc: '2.0',
      id: 8,
      method: 'tools/call',
      params: { name: 'recall', arguments: { mode: 'answer' } }
    })
    assert.equal(bad.result.isError, true)
    assert.match(bad.result.content[0].text, /query.*target_ref/)
  })

  test('partial recall clears only available receipts and failed mutations do not stall the barrier', async () => {
    const server = new KipMcpServer({
      session: {
        space_id: 'personal://alice',
        scope: { task_ref: 'task-10' },
        outstanding: ['rcpt-ready', 'rcpt-slow']
      },
      transport: async (req) => {
        if (req.operation === 'observe') {
          return {
            kip_memory: '2.0',
            operation: 'observe',
            status: 'failed',
            receipt: { receipt_ref: 'rcpt-failed', operation: 'observe', space_id: 'personal://alice', accepted_seq: 20 },
            progress: { receipt_ref: 'rcpt-failed', phase: 'failed', error: { code: 'KIP_4001', message: 'rejected' } },
            error: { code: 'KIP_4001', message: 'rejected' }
          }
        }
        return {
          kip_memory: '2.0',
          operation: 'recall',
          status: 'partial',
          result: {
            summary: 'Partial recall while rcpt-slow is still recorded.',
            items: [],
            uncertainties: ['rcpt-slow pending'],
            basis_ref: 'basis-partial',
            coverage: { complete: false, pending_receipts: ['rcpt-slow'] },
            after: [
              { receipt_ref: 'rcpt-ready', phase: 'available', disposition: 'formed', resolved_seq: 18, available_seq: 18 },
              { receipt_ref: 'rcpt-slow', phase: 'recorded' }
            ]
          }
        }
      }
    })

    const obsFail = await server.handleMessage({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: 'observe', arguments: { source_ref: 'msg-bad' } }
    })
    assert.equal(obsFail.result.isError, true)
    assert.deepEqual(server.sessionSnapshot().outstanding, ['rcpt-ready', 'rcpt-slow'])

    const partialRecall = await server.handleMessage({
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: { name: 'recall', arguments: { query: 'status' } }
    })
    assert.equal(partialRecall.result.isError, undefined)
    assert.deepEqual(server.sessionSnapshot().outstanding, ['rcpt-slow'])
  })

  test('CLI stdio framing answers initialize and tools/list over stdin/stdout', async () => {
    const cliPath = new URL('../dist/cli.js', import.meta.url).pathname
    const child = spawn(process.execPath, [cliPath], {
      env: { ...process.env, KIP_SPACE_ID: 'personal://cli-test' },
      stdio: ['pipe', 'pipe', 'pipe']
    })

    const lines = []
    let buffer = ''
    const waitForTwo = new Promise((resolve, reject) => {
      child.stdout.on('data', (chunk) => {
        buffer += chunk.toString('utf8')
        let nl
        while ((nl = buffer.indexOf('\n')) !== -1) {
          lines.push(JSON.parse(buffer.slice(0, nl)))
          buffer = buffer.slice(nl + 1)
          if (lines.length === 2) resolve()
        }
      })
      child.on('error', reject)
      setTimeout(() => reject(new Error('CLI stdio test timed out')), 5000)
    })

    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize' }) + '\n')
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' }) + '\n')
    await waitForTwo
    child.stdin.end()
    await new Promise((resolve) => child.on('close', resolve))

    assert.equal(lines[0].id, 1)
    assert.equal(lines[0].result.serverInfo.name, '@ldclabs/kip-mcp')
    assert.equal(lines[1].id, 2)
    assert.equal(lines[1].result.tools.length, 5)
  })
})
