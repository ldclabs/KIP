import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer } from 'node:http'
import { describe, test } from 'node:test'
import { execFile, spawn } from 'node:child_process'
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
const validateMemoryResponse = ajv.getSchema('urn:kip:2.0:schema:memory#/$defs/Response')

function coverage(scope, pending = []) {
  const complete = pending.length === 0
  const channels = Object.fromEntries(['constraints', 'commitments', 'dependencies', 'failures', 'experiences', 'skills', 'evidence']
    .map(name => [name, complete ? 'complete' : 'incomplete']))
  return { scope, complete, channels, pending_receipts: pending, unverified_preconditions: [], action_eligible: complete }
}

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
    const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
    assert.equal(init.result.serverInfo.version, pkg.version)
    assert.equal(await server.handleMessage({ jsonrpc: '2.0', method: 'notifications/initialized' }), null)
    assert.deepEqual((await server.handleMessage({ jsonrpc: '2.0', id: 2, method: 'ping' })).result, {})

    const tools = await server.handleMessage({ jsonrpc: '2.0', id: 3, method: 'tools/list' })
    assert.equal(tools.result.tools.length, 5)

    const resources = await server.handleMessage({ jsonrpc: '2.0', id: 4, method: 'resources/list' })
    const uris = resources.result.resources.map((r) => r.uri)
    assert.ok(uris.includes('kip://docs/memory-interface'))
    assert.ok(uris.includes('kip://docs/vocabulary-basic'))

    for (const uri of uris) {
      const reply = await server.handleMessage({
        jsonrpc: '2.0', id: 5, method: 'resources/read', params: { uri }
      })
      assert.ok(reply.result?.contents[0].text.length > 0, uri)
      if (uri === 'kip://docs/vocabulary-basic') {
        assert.match(reply.result.contents[0].text, /memory_basic/)
        assert.doesNotMatch(reply.result.contents[0].text, /TrialRecord/)
      }
    }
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
            result: { summary: 'Source recorded.', memory_refs: [] },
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
              coverage: coverage(req.scope),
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
              coverage: coverage(req.scope),
              after: [{ receipt_ref: 'rcpt-1', phase: 'available', disposition: 'formed', resolved_seq: 11, available_seq: 11 }]
            }
          }
        }
        return {
          kip_memory: '2.0',
          operation: req.operation,
          status: 'succeeded',
          result: req.operation === 'forget'
            ? { status: 'completed', summary: 'Erased.', plan_ref: 'plan-1', coverage_ref: 'coverage-1' }
            : { summary: 'Processing complete.', memory_refs: [] },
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

    // 3. attention & query-less resume recall -> saves cursor and forwards it on subsequent attention/resume calls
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
    const resumeReply = await server.handleMessage({
      jsonrpc: '2.0',
      id: 401,
      method: 'tools/call',
      params: { name: 'recall', arguments: { mode: 'resume', detail: 'brief' } }
    })
    assert.equal(resumeReply.result.isError, undefined)
    assert.equal(sent[4].input.mode, 'resume')
    assert.equal(sent[4].input.query, undefined)
    assert.equal(sent[4].input.target_ref, undefined)
    assert.equal(sent[4].input.attention_cursor, 'att:12:act-1')

    // 4. revise, feedback, forget
    for (const [id, name, args] of [
      [5, 'revise', { source_ref: 'msg-102', target_ref: 'A-1', change_kind: 'world_change' }],
      [6, 'feedback', { source_ref: 'fb-1', decision_ref: 'ACT-1' }],
      [7, 'forget', { target_ref: 'E-1', mode: 'payload_only' }]
    ]) {
      const reply = await server.handleMessage({ jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: args } })
      assert.equal(reply.result.isError, undefined, name)
      assert.ok(validateMemoryResponse(reply.result.structuredContent), JSON.stringify(validateMemoryResponse.errors))
    }

    // 5. standalone MCP mode: inline `content` stages automatically via `stage` before `observe`
    const standaloneSent = []
    const standaloneServer = new KipMcpServer({
      session: { space_id: 'personal://alice', scope: { task_ref: 'task-9' }, outstanding: [] },
      transport: async (req) => {
        assert.ok(validateMemoryRequest(req), JSON.stringify(validateMemoryRequest.errors))
        standaloneSent.push(req)
        if (req.operation === 'stage') {
          return {
            kip_memory: '2.0',
            operation: 'stage',
            status: 'succeeded',
            result: {
              source_ref: 'staged-src-1',
              source_digest: 'sha256:' + 'c'.repeat(64),
              captured_at: '2026-09-01T08:00:00.000Z'
            }
          }
        }
        return {
          kip_memory: '2.0',
          operation: req.operation,
          status: 'succeeded',
          result: { summary: 'Staged and formed.', memory_refs: ['A-9'] },
          receipt: { receipt_ref: 'rcpt-staged', operation: req.operation, space_id: 'personal://alice', accepted_seq: 20 },
          progress: { receipt_ref: 'rcpt-staged', phase: 'available', disposition: 'formed', resolved_seq: 20, available_seq: 20 }
        }
      }
    })
    const stagedReply = await standaloneServer.handleMessage({
      jsonrpc: '2.0',
      id: 90,
      method: 'tools/call',
      params: {
        name: 'observe',
        arguments: {
          content: 'Alice prefers dark mode.',
          observed_at: '2026-09-01T08:00:00.000Z',
          source_kind: 'message'
        }
      }
    })
    assert.equal(stagedReply.result.isError, undefined)
    assert.equal(standaloneSent.length, 2)
    assert.equal(standaloneSent[0].operation, 'stage')
    assert.equal(standaloneSent[1].operation, 'observe')
    assert.equal(standaloneSent[1].input.source_ref, 'staged-src-1')
    assert.deepEqual(standaloneServer.sessionSnapshot().outstanding, ['rcpt-staged'])

    const bothGiven = await standaloneServer.handleMessage({
      jsonrpc: '2.0',
      id: 91,
      method: 'tools/call',
      params: { name: 'observe', arguments: { source_ref: 's1', content: 'both' } }
    })
    assert.equal(bothGiven.result.isError, true)
    assert.match(bothGiven.result.content[0].text, /exactly one of source_ref or content/)

    // 6. invalid input fails cleanly as MCP tool error without crashing server
    const bad = await server.handleMessage({
      jsonrpc: '2.0',
      id: 8,
      method: 'tools/call',
      params: { name: 'recall', arguments: { mode: 'answer' } }
    })
    assert.equal(bad.result.isError, true)
    assert.match(bad.result.content[0].text, /query.*target_ref/)
  })

  test('overlapping calls retain the intake barrier until a recall accounts for it', async () => {
    for (const phase of ['recorded', 'available']) {
      let finishIntake
      const intake = new Promise(resolve => { finishIntake = resolve })
      const sent = []
      const server = new KipMcpServer({
        session: { space_id: 's', scope: {}, outstanding: [] },
        transport: async request => {
          sent.push(request)
          if (request.operation === 'observe') return intake
          return { kip_memory: '2.0', operation: 'recall', status: 'partial',
            result: { after: [{ receipt_ref: 'r', phase: 'available', resolved_seq: 1, available_seq: 1, disposition: 'formed' }] } }
        }
      })
      const call = (id, name, args) => server.handleMessage({
        jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: args }
      })
      const write = call(1, 'observe', { source_ref: 'src' })
      const read = call(2, 'recall', { query: 'latest?' })
      finishIntake({ kip_memory: '2.0', operation: 'observe', status: phase === 'available' ? 'succeeded' : 'pending',
        result: { summary: 'Recorded.' }, receipt: { receipt_ref: 'r', operation: 'observe', space_id: 's', accepted_seq: 1 },
        progress: { receipt_ref: 'r', phase, ...(phase === 'available' ? { disposition: 'formed', resolved_seq: 1, available_seq: 1 } : {}) } })
      for (const reply of await Promise.all([write, read])) assert.equal(reply.result.isError, undefined)
      assert.deepEqual(sent[1].input.after, ['r'])
      assert.deepEqual(server.sessionSnapshot().outstanding, [])
    }
  })

  test('invalid tool arguments and mismatched upstream responses cannot advance the session', async () => {
    let calls = 0
    const server = new KipMcpServer({
      session: { space_id: 's', scope: {}, outstanding: ['r'] },
      transport: async () => {
        calls++
        return { kip_memory: '2.0', operation: 'recall', status: 'succeeded', result: { after: [] } }
      }
    })
    const call = args => server.handleMessage({ jsonrpc: '2.0', id: 1, method: 'tools/call',
      params: { name: 'observe', arguments: { source_ref: 'src', ...args } } })
    for (const args of [{ requires: 'memory_learning' }, { idempotency_key: 7 }, { deadline_ms: '500' }]) {
      assert.equal((await call(args)).result.isError, true)
    }
    assert.equal((await call({ scope: { task_ref: 'other' } })).error.code, -32602)
    assert.equal(calls, 0)
    assert.equal((await call({})).result.isError, true)
    const missingBarrier = await server.handleMessage({ jsonrpc: '2.0', id: 2, method: 'tools/call',
      params: { name: 'recall', arguments: { query: 'latest?' } } })
    assert.equal(missingBarrier.result.isError, true)
    assert.deepEqual(server.sessionSnapshot().outstanding, ['r'])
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
              coverage: coverage(req.scope, ['rcpt-slow']),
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

  test('partial forget reports incomplete erasure coverage without stalling future recall barriers', async () => {
    const server = new KipMcpServer({
      session: {
        space_id: 'personal://alice',
        scope: {},
        outstanding: []
      },
      transport: async (req) => {
        assert.ok(validateMemoryRequest(req), JSON.stringify(validateMemoryRequest.errors))
        if (req.operation === 'forget') {
          return {
            kip_memory: '2.0',
            operation: 'forget',
            status: 'partial',
            receipt: {
              receipt_ref: 'rcpt-forget-partial',
              operation: 'forget',
              space_id: 'personal://alice',
              accepted_seq: 32
            },
            progress: {
              receipt_ref: 'rcpt-forget-partial',
              phase: 'recorded',
              reason: 'sources were not enumerated'
            },
            result: {
              status: 'partial',
              plan_ref: 'plan-1',
              summary: 'C-34 was purged, but sources were not enumerated',
              coverage_ref: 'plan-1'
            },
            warnings: ['partial: sources were not enumerated']
          }
        }
        throw new Error('unexpected operation: ' + req.operation)
      }
    })

    const reply = await server.handleMessage({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: 'forget', arguments: { target_ref: 'C-34', mode: 'semantic' } }
    })
    assert.equal(reply.result.isError, undefined)
    assert.ok(validateMemoryResponse(reply.result.structuredContent))
    assert.deepEqual(server.sessionSnapshot().outstanding, [])
  })

  test('the CLI restores receipts and attention cursors before calling the HTTP endpoint', async t => {
    const dir = await mkdtemp(join(tmpdir(), 'kip-mcp-session-'))
    t.after(() => rm(dir, { recursive: true, force: true }))
    const sent = []
    const http = createServer(async (req, res) => {
      let body = ''
      for await (const chunk of req) body += chunk
      const request = JSON.parse(body)
      sent.push(request)
      const response = request.operation === 'observe'
        ? { kip_memory: '2.0', operation: 'observe', status: 'pending',
            receipt: { operation: 'observe', space_id: 's', accepted_seq: 1, receipt_ref: 'r' },
            progress: { phase: 'recorded', receipt_ref: 'r' }, result: { summary: 'Recorded.', memory_refs: [] } }
        : { kip_memory: '2.0', operation: 'recall', status: 'succeeded', result: {
            summary: 'Attention delivered.', basis_ref: 'b', coverage: coverage(request.scope),
            items: [], uncertainties: [], attention: [], attention_cursor: 'cursor-1',
            after: request.input.after.map(ref => ({ receipt_ref: ref, phase: 'available',
              disposition: 'formed', resolved_seq: 2, available_seq: 2 })) } }
      res.end(JSON.stringify(response))
    })
    await new Promise((resolve, reject) => http.once('error', reject).listen(0, '127.0.0.1', resolve))
    t.after(() => new Promise(resolve => http.close(resolve)))
    const env = { ...process.env, KIP_SPACE_ID: 's', KIP_TASK_REF: 't', KIP_CONTEXT_REFS: '',
      KIP_MEMORY_URL: `http://127.0.0.1:${http.address().port}/memory`, KIP_SESSION_FILE: join(dir, 'session.json') }
    const run = (name, args) => new Promise((resolve, reject) => {
      const child = execFile(process.execPath, [new URL('../dist/cli.js', import.meta.url).pathname], { env }, (error, stdout) => {
        if (error) reject(error)
        else resolve(JSON.parse(stdout).result)
      })
      child.stdin.end(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) + '\n')
    })
    for (const [name, args] of [['observe', { source_ref: 'msg' }], ['recall', { mode: 'attention' }], ['recall', { mode: 'attention' }]]) {
      const result = await run(name, args)
      assert.equal(result.isError, undefined)
      assert.ok(validateMemoryResponse(result.structuredContent), JSON.stringify(validateMemoryResponse.errors))
    }
    assert.deepEqual(sent[1].input.after, ['r'])
    assert.deepEqual(sent[2].input.after, [])
    assert.equal(sent[2].input.attention_cursor, 'cursor-1')
  })

  test('retrying unanswered inline content reuses its capture; an answered statement is new', async () => {
    const sent = []
    const lost = new Set()
    const digest = (key) => createHash('sha256').update(key).digest('hex')
    const server = new KipMcpServer({
      session: { space_id: 'personal://alice', scope: {}, outstanding: [] },
      transport: async (req) => {
        assert.ok(validateMemoryRequest(req), JSON.stringify(validateMemoryRequest.errors))
        sent.push(structuredClone(req))
        if (lost.delete(req.operation)) throw new Error('connection reset')
        if (req.operation === 'stage') {
          return { kip_memory: '2.0', operation: 'stage', status: 'succeeded',
            result: { source_ref: 'src:' + digest(req.idempotency_key), source_digest: 'sha256:' + 'c'.repeat(64),
              captured_at: '2026-09-01T08:00:00.000Z' } }
        }
        const receipt_ref = 'rcpt:' + digest(req.idempotency_key)
        return { kip_memory: '2.0', operation: req.operation, status: 'pending',
          result: { summary: 'Recorded.', memory_refs: [] },
          receipt: { receipt_ref, operation: req.operation, space_id: 'personal://alice', accepted_seq: 1 },
          progress: { receipt_ref, phase: 'recorded' } }
      }
    })
    const observe = async (args) => {
      const from = sent.length
      const reply = await server.handleMessage({ jsonrpc: '2.0', id: 1, method: 'tools/call',
        params: { name: 'observe', arguments: args } })
      return { isError: reply.result.isError === true, requests: sent.slice(from) }
    }
    const later = () => new Promise(resolve => setTimeout(resolve, 5))
    const content = 'I prefer dark mode.'

    lost.add('stage')
    const noStage = await observe({ content })
    assert.ok(noStage.isError)
    await later()
    lost.add('observe')
    const noObserve = await observe({ content })
    assert.ok(noObserve.isError)
    await later()
    const retried = await observe({ content })
    assert.equal(retried.isError, false)
    assert.deepEqual(noObserve.requests[0], noStage.requests[0])
    assert.deepEqual(retried.requests, noObserve.requests)
    assert.equal(server.sessionSnapshot().outstanding.length, 1)

    // The answered call is closed: the same words said again are a new observation.
    await later()
    const again = await observe({ content })
    assert.notEqual(again.requests[0].idempotency_key, retried.requests[0].idempotency_key)
    assert.notEqual(again.requests[1].idempotency_key, retried.requests[1].idempotency_key)
    assert.equal(server.sessionSnapshot().outstanding.length, 2)

    // A caller's key has one meaning on every retry, up to the wire limit, so no clock reading joins it.
    const idempotency_key = 'k'.repeat(1024)
    const first = await observe({ content, idempotency_key })
    await later()
    const second = await observe({ content, idempotency_key })
    assert.equal(first.isError, false)
    assert.equal(first.requests[0].input.observed_at, undefined)
    assert.deepEqual(second.requests, first.requests)

    // Distinct intents or targets sharing identical inline text never evict each other's open capture.
    const callTool = async (name, args) => {
      const from = sent.length
      const reply = await server.handleMessage({ jsonrpc: '2.0', id: 1, method: 'tools/call',
        params: { name, arguments: args } })
      return { isError: reply.result.isError === true, requests: sent.slice(from) }
    }
    lost.add('revise')
    const revA1 = await callTool('revise', { content: 'Move deadline to Friday.', target_ref: 'C-1', change_kind: 'world_change' })
    assert.equal(revA1.isError, true)
    await later()
    const revB = await callTool('revise', { content: 'Move deadline to Friday.', target_ref: 'C-2', change_kind: 'world_change' })
    assert.equal(revB.isError, false)
    await later()
    const revA2 = await callTool('revise', { content: 'Move deadline to Friday.', target_ref: 'C-1', change_kind: 'world_change' })
    assert.equal(revA2.isError, false)
    assert.deepEqual(revA2.requests, revA1.requests)
    assert.equal(server.sessionSnapshot().open_captures, undefined)
  })

  test('the CLI persists open inline captures across restarts when an upstream write is unanswered', async t => {
    const dir = await mkdtemp(join(tmpdir(), 'kip-mcp-capture-'))
    t.after(() => rm(dir, { recursive: true, force: true }))
    const sent = []
    let dropFirstObserve = true
    const digest = (key) => createHash('sha256').update(key).digest('hex')
    const http = createServer(async (req, res) => {
      let body = ''
      for await (const chunk of req) body += chunk
      const request = JSON.parse(body)
      sent.push(request)
      if (request.operation === 'stage') {
        res.end(JSON.stringify({
          kip_memory: '2.0', operation: 'stage', status: 'succeeded',
          result: { source_ref: 'src:' + digest(request.idempotency_key), source_digest: 'sha256:' + 'd'.repeat(64),
            captured_at: request.input.observed_at }
        }))
        return
      }
      if (request.operation === 'observe' && dropFirstObserve) {
        dropFirstObserve = false
        req.socket.destroy()
        return
      }
      const receipt_ref = 'rcpt:' + digest(request.idempotency_key)
      res.end(JSON.stringify({
        kip_memory: '2.0', operation: 'observe', status: 'pending',
        receipt: { operation: 'observe', space_id: 's', accepted_seq: 1, receipt_ref },
        progress: { phase: 'recorded', receipt_ref },
        result: { summary: 'Recorded.', memory_refs: [] }
      }))
    })
    await new Promise((resolve, reject) => http.once('error', reject).listen(0, '127.0.0.1', resolve))
    t.after(() => new Promise(resolve => http.close(resolve)))
    const sessionPath = join(dir, 'session.json')
    const env = { ...process.env, KIP_SPACE_ID: 's', KIP_TASK_REF: 't', KIP_CONTEXT_REFS: '',
      KIP_MEMORY_URL: `http://127.0.0.1:${http.address().port}/memory`, KIP_SESSION_FILE: sessionPath }
    const run = (args) => new Promise((resolve, reject) => {
      const child = execFile(process.execPath, [new URL('../dist/cli.js', import.meta.url).pathname], { env }, (error, stdout) => {
        if (error) reject(error)
        else resolve(JSON.parse(stdout).result)
      })
      child.stdin.end(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'observe', arguments: args } }) + '\n')
    })

    const attempt1 = await run({ content: 'Deploy window is 02:00 UTC.' })
    assert.equal(attempt1.isError, true)
    await new Promise(resolve => setTimeout(resolve, 10))
    const attempt2 = await run({ content: 'Deploy window is 02:00 UTC.' })
    assert.equal(attempt2.isError, undefined)
    assert.equal(sent.length, 4)
    assert.deepEqual(sent[2], sent[0])
    assert.deepEqual(sent[3], sent[1])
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
      setTimeout(() => reject(new Error('CLI stdio test timed out')), 5000).unref()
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
