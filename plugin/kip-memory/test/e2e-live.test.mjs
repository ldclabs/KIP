import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import {
  conceptAdmittedInScope,
  deriveSpaceId,
  estimateTokens,
  isBlockedWorkspacePath,
  sanitizeSpaceId
} from '../hooks/lib.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const KIP_ROOT = path.resolve(HERE, '..', '..', '..')
const ANDA_BRAIN_ROOT = path.resolve(KIP_ROOT, '..', 'anda-brain')
const ANDA_BRAIN_BIN =
  process.env.ANDA_BRAIN_BIN || path.join(ANDA_BRAIN_ROOT, 'target', 'release', 'anda_brain')
const INSTALLED_PLUGIN =
  process.env.KIP_PLUGIN_DIR || path.join(os.homedir(), '.gemini', 'config', 'plugins', 'kip-memory')

function loadEnvFile(filePath) {
  if (!existsSync(filePath)) return {}
  const env = {}
  for (const line of readFileSync(filePath, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const eq = trimmed.indexOf('=')
    if (eq < 1) continue
    const key = trimmed.slice(0, eq).trim()
    let val = trimmed.slice(eq + 1).trim()
    if (
      (val.startsWith("'") && val.endsWith("'")) ||
      (val.startsWith('"') && val.endsWith('"'))
    ) {
      val = val.slice(1, -1)
    }
    env[key] = val
  }
  return env
}

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer()
    srv.once('error', reject)
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address()
      srv.close(() => resolve(addr.port))
    })
  })
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function startBrain(tmpDir, llmEnv, extraEnv = {}) {
  if (!existsSync(ANDA_BRAIN_BIN)) {
    throw new Error(`Missing anda_brain binary at ${ANDA_BRAIN_BIN}`)
  }
  const port = await freePort()
  const baseUrl = `http://127.0.0.1:${port}`
  const dbDir = path.join(tmpDir, 'brain-db')
  mkdirSync(dbDir, { recursive: true })

  const child = spawn(ANDA_BRAIN_BIN, ['local', '--db', dbDir], {
    cwd: tmpDir,
    env: {
      PATH: process.env.PATH,
      HOME: process.env.HOME,
      LOG_LEVEL: 'warn',
      LISTEN_ADDR: `127.0.0.1:${port}`,
      ED25519_PUBKEYS: '',
      MCP_HTTP_ENABLED: 'false',
      LLM_MAX_CONCURRENCY: '16',
      ANDA_BRAIN_CONFORMANCE_HARNESS: 'true',
      MODEL_FAMILY: llmEnv.MODEL_FAMILY,
      MODEL_API_BASE: llmEnv.MODEL_API_BASE,
      MODEL_NAME: llmEnv.MODEL_NAME,
      MODEL_API_KEY: llmEnv.MODEL_API_KEY,
      ...extraEnv
    },
    stdio: ['ignore', 'ignore', 'pipe']
  })

  let stderrBuf = ''
  child.stderr.on('data', (chunk) => {
    stderrBuf += chunk.toString()
  })

  let exited = false
  const exitPromise = new Promise((resolve) => {
    child.once('exit', (code) => {
      exited = true
      resolve(code)
    })
  })

  for (let i = 0; i < 300 && !exited; i++) {
    try {
      const res = await fetch(`${baseUrl}/info`)
      if (res.ok) {
        return {
          baseUrl,
          getStderr: () => stderrBuf,
          async stop() {
            if (!exited) {
              child.kill('SIGTERM')
              await exitPromise
            }
          }
        }
      }
    } catch {}
    await sleep(25)
  }
  throw new Error(`anda_brain failed to start: ${stderrBuf.slice(0, 600)}`)
}

function runHook(pluginDir, scriptName, payload, envExtra, timeout = 45000) {
  const started = Date.now()
  const res = spawnSync(process.execPath, [`./hooks/${scriptName}`], {
    cwd: pluginDir,
    input: JSON.stringify(payload),
    encoding: 'utf8',
    timeout,
    env: {
      PATH: process.env.PATH,
      HOME: process.env.HOME,
      PLUGIN_ROOT: pluginDir,
      ...envExtra
    }
  })
  return {
    status: res.status,
    stdout: res.stdout,
    stderr: res.stderr,
    elapsedMs: Date.now() - started
  }
}

function runHookAsync(pluginDir, scriptName, payload, envExtra, timeout = 45000) {
  const started = Date.now()
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [`./hooks/${scriptName}`], {
      cwd: pluginDir,
      env: {
        PATH: process.env.PATH,
        HOME: process.env.HOME,
        PLUGIN_ROOT: pluginDir,
        ...envExtra
      },
      stdio: ['pipe', 'pipe', 'pipe']
    })
    let stdout = ''
    let stderr = ''
    const timer = setTimeout(() => {
      child.kill('SIGKILL')
      reject(new Error(`runHookAsync timeout (${timeout}ms) for ${scriptName}: ${stderr}`))
    }, timeout)
    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString()
    })
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString()
    })
    child.on('error', (err) => {
      clearTimeout(timer)
      reject(err)
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      resolve({
        status: code,
        stdout,
        stderr,
        elapsedMs: Date.now() - started
      })
    })
    child.stdin.end(JSON.stringify(payload))
  })
}

class StdioMcpClient {
  constructor(pluginDir, envExtra) {
    this.child = spawn(process.execPath, [path.join(pluginDir, 'hooks', 'mcp-entry.mjs')], {
      cwd: pluginDir,
      env: {
        PATH: process.env.PATH,
        HOME: process.env.HOME,
        PLUGIN_ROOT: pluginDir,
        ...envExtra
      },
      stdio: ['pipe', 'pipe', 'pipe']
    })
    this.nextId = 1
    this.pending = new Map()
    this.stderr = ''
    this.child.stderr.on('data', (chunk) => {
      this.stderr += chunk.toString()
    })
    const rl = createInterface({ input: this.child.stdout, crlfDelay: Infinity })
    rl.on('line', (line) => {
      const trimmed = line.trim()
      if (!trimmed) return
      const msg = JSON.parse(trimmed)
      const waiter = this.pending.get(msg.id)
      if (waiter) {
        this.pending.delete(msg.id)
        waiter.resolve(msg)
      }
    })
  }

  request(method, params = {}) {
    const id = this.nextId++
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id)
        reject(new Error(`MCP timeout waiting for ${method} (stderr: ${this.stderr.slice(0, 400)})`))
      }, 120000)
      this.pending.set(id, {
        resolve: (msg) => {
          clearTimeout(timer)
          resolve(msg)
        }
      })
      this.child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n')
    })
  }

  async callTool(name, args) {
    const started = Date.now()
    const reply = await this.request('tools/call', { name, arguments: args })
    assert.equal(reply.error, undefined, `MCP protocol error for ${name}: ${JSON.stringify(reply.error)}`)
    const result = reply.result
    assert.ok(result, `Missing result for ${name}`)
    const structured = result.structuredContent ?? JSON.parse(result.content[0].text)
    return { isError: Boolean(result.isError), response: structured, elapsedMs: Date.now() - started }
  }

  async close() {
    this.child.stdin.end()
    this.child.kill('SIGTERM')
    await new Promise((resolve) => this.child.once('exit', resolve))
  }
}

async function waitReceiptSettled(baseUrl, spaceId, receiptRef, label, timeoutMs = 240000) {
  const started = Date.now()
  const deadline = started + timeoutMs
  let last = null
  while (Date.now() < deadline) {
    const res = await fetch(
      `${baseUrl}/v1/${encodeURIComponent(spaceId)}/memory/receipts/${encodeURIComponent(receiptRef)}`
    )
    if (res.ok) {
      const body = await res.json()
      const progress = body?.result?.progress ?? body?.progress
      last = progress
      if (progress?.phase === 'available' || progress?.phase === 'failed') {
        const elapsed = Date.now() - started
        console.error(`[e2e] settled ${label}: phase=${progress.phase} disposition=${progress.disposition ?? 'n/a'} (${elapsed}ms)`)
        return { progress, elapsedMs: elapsed }
      }
    }
    await sleep(300)
  }
  throw new Error(`Timed out waiting for receipt ${receiptRef} (${label}): ${JSON.stringify(last)}`)
}

async function kipQuery(baseUrl, spaceId, command, parameters = {}) {
  const res = await fetch(`${baseUrl}/admin/${encodeURIComponent(spaceId)}/conformance/kip`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      command,
      ...(Object.keys(parameters).length ? { parameters } : {})
    })
  })
  const body = await res.json()
  assert.equal(body.status, 'succeeded', `KIP query failed: ${command} -> ${JSON.stringify(body)}`)
  return body.results?.[0]?.result ?? []
}

function assertNoCombinators(obj, trail = 'root') {
  if (!obj || typeof obj !== 'object') return
  if (Array.isArray(obj)) {
    obj.forEach((v, i) => assertNoCombinators(v, `${trail}[${i}]`))
    return
  }
  for (const [k, v] of Object.entries(obj)) {
    assert.ok(
      k !== 'oneOf' && k !== 'anyOf' && k !== 'allOf',
      `Forbidden JSON Schema combinator ${k} at ${trail}`
    )
    assertNoCombinators(v, `${trail}.${k}`)
  }
}

function recallText(res) {
  const parts = []
  if (res?.result?.summary) parts.push(res.result.summary)
  for (const item of res?.result?.items ?? []) {
    parts.push(JSON.stringify(item))
  }
  for (const attn of res?.result?.attention ?? []) {
    parts.push(JSON.stringify(attn))
  }
  return parts.join('\n')
}

async function findAssertionMatching(baseUrl, spaceId, regex) {
  const [rawAssertions, rawPropositions, rawConcepts, rawEvidences] = await Promise.all([
    kipQuery(baseUrl, spaceId, 'FIND(?a) WHERE { ?a ASSERTION {} } LIMIT 200'),
    kipQuery(baseUrl, spaceId, 'FIND(?p) WHERE { ?p PROPOSITION (?s, ?pred, ?o) } LIMIT 200'),
    kipQuery(baseUrl, spaceId, 'FIND(?c) WHERE { ?c CONCEPT {} } LIMIT 200'),
    kipQuery(baseUrl, spaceId, 'FIND(?e) WHERE { ?e EVIDENCE {} } LIMIT 200')
  ])
  const conceptById = new Map(rawConcepts.map((c) => [c.id, c]))
  const propById = new Map(rawPropositions.map((p) => [p.id, p]))
  const evById = new Map(rawEvidences.map((e) => [e.id, e]))

  for (const a of rawAssertions) {
    const p = propById.get(a.proposition?.id ?? a.proposition)
    const subj = conceptById.get(p?.subject?.id ?? p?.subject)
    const obj = conceptById.get(p?.object?.id ?? p?.object)
    const evs = (a.evidence ?? []).map((ref) => evById.get(ref?.id ?? ref))
    const blob = JSON.stringify({ a, p, subj, obj, evs })
    if (regex.test(blob)) {
      return { assertionId: a.id, propId: p?.id ?? null, rawAssertions, rawConcepts, rawEvidences }
    }
  }
  const evMatch = rawEvidences.find((e) => regex.test(JSON.stringify(e)))
  const conceptMatch = rawConcepts.find((c) => regex.test(JSON.stringify(c)))
  return {
    assertionId: null,
    evidenceId: evMatch?.id ?? null,
    conceptId: conceptMatch?.id ?? null,
    rawAssertions,
    rawConcepts,
    rawEvidences
  }
}

async function main() {
  // Deterministic scope-admission unit checks (including resolved Concept IDs in MemoryScope.task_ref).
  const scopeHandles = new Map([['C-3', 'task:hotfix-42']])
  const taskScopedConcept = {
    id: 'C-4',
    facets: {
      'kip://profiles/cognitive-memory@2.0.0/MemoryScope': {
        task_ref: 'C-3',
        context_refs: ['C-3']
      }
    }
  }
  assert.equal(
    conceptAdmittedInScope(taskScopedConcept, { task_ref: 'task:hotfix-42', context_refs: [] }, scopeHandles),
    true
  )
  assert.equal(
    conceptAdmittedInScope(
      taskScopedConcept,
      { task_ref: 'task:hotfix-42', context_refs: [] },
      new Map([['C-3', 'unbound:task:hotfix-42']])
    ),
    true
  )
  assert.equal(
    conceptAdmittedInScope(taskScopedConcept, { task_ref: 'task:feature-99', context_refs: [] }, scopeHandles),
    false
  )
  assert.equal(
    conceptAdmittedInScope(taskScopedConcept, { context_refs: [] }, scopeHandles),
    false
  )
  assert.equal(
    conceptAdmittedInScope({ id: 'C-1', facets: {} }, { task_ref: 'task:feature-99', context_refs: [] }, scopeHandles),
    true
  )

  const llmEnv = {
    ...loadEnvFile(path.join(ANDA_BRAIN_ROOT, '.env')),
    ...Object.fromEntries(
      ['MODEL_FAMILY', 'MODEL_API_BASE', 'MODEL_NAME', 'MODEL_API_KEY']
        .filter((k) => process.env[k])
        .map((k) => [k, process.env[k]])
    )
  }
  assert.ok(llmEnv.MODEL_API_KEY, 'MODEL_API_KEY must be configured in ../anda-brain/.env or environment')
  assert.ok(existsSync(path.join(INSTALLED_PLUGIN, 'plugin.json')), `Plugin not installed at ${INSTALLED_PLUGIN}`)

  const tmpDir = mkdtempSync(path.join(os.tmpdir(), 'kip-memory-e2e-'))
  const pluginDataDir = path.join(tmpDir, 'plugin-data')
  const spaceId = 'agy_e2e_atlas'
  const brain = await startBrain(tmpDir, llmEnv)
  const hookEnv = {
    PLUGIN_DATA: pluginDataDir,
    KIP_BRAIN_BASE_URL: brain.baseUrl,
    KIP_SPACE_ID: spaceId,
    KIP_HOOK_DEBUG: '1'
  }

  let mcp = null
  const metrics = {}
  try {
    // 1. Offline fail-open verification
    const offlineStart = runHook(
      INSTALLED_PLUGIN,
      'session-start.mjs',
      { conversationId: 'offline-1', workspacePaths: ['/tmp/atlas'] },
      { PLUGIN_DATA: pluginDataDir, KIP_BRAIN_BASE_URL: 'http://127.0.0.1:1', KIP_SPACE_ID: spaceId }
    )
    assert.equal(offlineStart.status, 0, `Offline SessionStart failed: ${offlineStart.stderr}`)
    assert.deepEqual(JSON.parse(offlineStart.stdout), {})
    assert.ok(offlineStart.elapsedMs < 2000, `Offline SessionStart too slow: ${offlineStart.elapsedMs}ms`)

    const offlineStop = runHook(
      INSTALLED_PLUGIN,
      'stop-observe.mjs',
      { conversationId: 'offline-1', terminationReason: 'NO_TOOL_CALL', transcriptPath: '' },
      { PLUGIN_DATA: pluginDataDir, KIP_BRAIN_BASE_URL: 'http://127.0.0.1:1', KIP_SPACE_ID: spaceId }
    )
    assert.equal(offlineStop.status, 0)
    assert.deepEqual(JSON.parse(offlineStop.stdout), { decision: 'allow' })

    // 1b. Empty-Space SessionStart fast path (<500ms, returns {})
    const emptyStart = runHook(
      INSTALLED_PLUGIN,
      'session-start.mjs',
      { conversationId: 'empty-1', workspacePaths: ['/tmp/atlas'] },
      { ...hookEnv, KIP_SPACE_ID: 'agy_empty_check' }
    )
    assert.equal(emptyStart.status, 0, `Empty SessionStart failed: ${emptyStart.stderr}`)
    assert.deepEqual(JSON.parse(emptyStart.stdout), {})
    assert.ok(emptyStart.elapsedMs < 2000, `Empty SessionStart too slow: ${emptyStart.elapsedMs}ms`)
    metrics.fail_open_ms = {
      offline_session_start: offlineStart.elapsedMs,
      offline_stop: offlineStop.elapsedMs,
      empty_space_session_start: emptyStart.elapsedMs
    }

    // 2. Session 1: Stop hook incremental transcript capture + idempotency + causal chaining
    const transcriptPath = path.join(tmpDir, 'transcript.jsonl')
    const turn1Lines = [
      {
        step_index: 0,
        source: 'USER_EXPLICIT',
        type: 'USER_INPUT',
        status: 'DONE',
        created_at: '2026-12-29T10:00:00Z',
        content:
          '<USER_REQUEST>\nI am Alice, lead engineer on Project Atlas. For Project Atlas, I prefer pnpm for our workspace package_manager and us-west-2 for our deploy_region. Also record my commitment: audit schema pins before 2026-12-30T00:00:00.000Z.\n</USER_REQUEST>\n<ADDITIONAL_METADATA>\nIgnored system boilerplate.\n</ADDITIONAL_METADATA>'
      },
      {
        step_index: 1,
        source: 'MODEL',
        type: 'PLANNER_RESPONSE',
        status: 'DONE',
        created_at: '2026-12-29T10:00:02Z',
        tool_calls: [{ name: 'read_file', args: { Path: '/tmp/foo' } }]
      },
      {
        step_index: 2,
        source: 'MODEL',
        type: 'GENERIC',
        status: 'DONE',
        created_at: '2026-12-29T10:00:03Z',
        content: 'tool output'
      },
      {
        step_index: 3,
        source: 'MODEL',
        type: 'PLANNER_RESPONSE',
        status: 'DONE',
        created_at: '2026-12-29T10:00:05Z',
        content:
          'Understood, Alice. Project Atlas prefers pnpm for package_manager, us-west-2 for deploy_region, and your commitment is to audit schema pins before 2026-12-30T00:00:00.000Z.'
      }
    ]
    writeFileSync(transcriptPath, turn1Lines.map((l) => JSON.stringify(l)).join('\n') + '\n')

    const stop1 = runHook(
      INSTALLED_PLUGIN,
      'stop-observe.mjs',
      {
        conversationId: 'conv-session-1',
        workspacePaths: ['/tmp/atlas'],
        transcriptPath,
        terminationReason: 'NO_TOOL_CALL',
        continuationActive: false
      },
      hookEnv
    )
    assert.equal(stop1.status, 0, `Stop1 failed: ${stop1.stderr}`)
    assert.deepEqual(JSON.parse(stop1.stdout), { decision: 'allow' })

    const cursorPath = path.join(pluginDataDir, 'cursors', 'conv-session-1.json')
    assert.ok(existsSync(cursorPath), `Stop1 did not write cursor file; stderr=${stop1.stderr}`)
    const cursor1 = JSON.parse(readFileSync(cursorPath, 'utf8'))
    assert.equal(cursor1.ordinal, 1)
    assert.equal(cursor1.lastStepIndex, 3)
    assert.ok(cursor1.lastReceipt, 'Stop1 must persist receipt_ref')

    const settled1 = await waitReceiptSettled(brain.baseUrl, spaceId, cursor1.lastReceipt, 'stop-turn-1')
    assert.equal(settled1.progress.phase, 'available', `Stop1 did not settle: ${JSON.stringify(settled1.progress)}`)

    // Re-running Stop on unchanged transcript must produce 0 new intakes.
    const stop1Repeat = runHook(
      INSTALLED_PLUGIN,
      'stop-observe.mjs',
      {
        conversationId: 'conv-session-1',
        workspacePaths: ['/tmp/atlas'],
        transcriptPath,
        terminationReason: 'NO_TOOL_CALL',
        continuationActive: false
      },
      hookEnv
    )
    assert.deepEqual(JSON.parse(stop1Repeat.stdout), { decision: 'allow' })
    const cursor1After = JSON.parse(readFileSync(cursorPath, 'utf8'))
    assert.equal(cursor1After.ordinal, 1, 'Unchanged transcript must not increment ordinal')
    assert.equal(cursor1After.lastReceipt, cursor1.lastReceipt)

    // Append Turn 2 with architectural constraint and verify incremental capture + ordinal increment.
    const turn2Lines = [
      {
        step_index: 4,
        source: 'USER_EXPLICIT',
        type: 'USER_INPUT',
        status: 'DONE',
        created_at: '2026-12-29T10:05:00Z',
        content:
          '<USER_REQUEST>\nAlice here: architectural constraint — never use oneOf, anyOf, or allOf in model-facing MCP tool input schemas because Anthropic rejects them with HTTP 400.\n</USER_REQUEST>'
      },
      {
        step_index: 5,
        source: 'MODEL',
        type: 'PLANNER_RESPONSE',
        status: 'DONE',
        created_at: '2026-12-29T10:05:04Z',
        content:
          'Recorded constraint: never use oneOf, anyOf, or allOf in model-facing MCP tool input schemas.'
      }
    ]
    writeFileSync(
      transcriptPath,
      [...turn1Lines, ...turn2Lines].map((l) => JSON.stringify(l)).join('\n') + '\n'
    )
    const stop2 = runHook(
      INSTALLED_PLUGIN,
      'stop-observe.mjs',
      {
        conversationId: 'conv-session-1',
        workspacePaths: ['/tmp/atlas'],
        transcriptPath,
        terminationReason: 'NO_TOOL_CALL',
        continuationActive: false
      },
      hookEnv
    )
    assert.deepEqual(JSON.parse(stop2.stdout), { decision: 'allow' })
    const cursor2 = JSON.parse(readFileSync(cursorPath, 'utf8'))
    assert.equal(cursor2.ordinal, 2)
    assert.equal(cursor2.lastStepIndex, 5)
    assert.notEqual(cursor2.lastReceipt, cursor1.lastReceipt)
    const settled2 = await waitReceiptSettled(brain.baseUrl, spaceId, cursor2.lastReceipt, 'stop-turn-2')
    assert.equal(settled2.progress.phase, 'available')
    metrics.stop_hooks = {
      turn1_hook_ms: stop1.elapsedMs,
      turn1_formation_ms: settled1.elapsedMs,
      noop_ms: stop1Repeat.elapsedMs,
      turn2_hook_ms: stop2.elapsedMs,
      turn2_formation_ms: settled2.elapsedMs
    }

    // 3. Session 2: SessionStart briefing injection (strict protojson & token budget)
    const start2 = runHook(
      INSTALLED_PLUGIN,
      'session-start.mjs',
      { conversationId: 'conv-session-2', workspacePaths: ['/tmp/atlas'] },
      hookEnv,
      45000
    )
    assert.equal(start2.status, 0, `SessionStart failed: ${start2.stderr}`)
    const startPayload = JSON.parse(start2.stdout)
    assert.deepEqual(Object.keys(startPayload), ['injectSteps'], `Strict protojson check failed: ${start2.stdout} (stderr=${start2.stderr})`)
    assert.equal(startPayload.injectSteps.length, 1)
    const briefingText = startPayload.injectSteps[0]?.systemMessage?.systemMessage
    assert.equal(typeof briefingText, 'string')
    const briefingTokens = estimateTokens(briefingText)
    assert.ok(briefingTokens > 0 && briefingTokens <= 450, `Briefing tokens out of range: ${briefingTokens}`)
    assert.match(briefingText, /alice|pnpm|us-west-2|schema|oneOf/i, `Briefing missed recalled memory: ${briefingText}`)
    metrics.session_start = { elapsed_ms: start2.elapsedMs, briefing_tokens: briefingTokens }

    // 4. Cross-session MCP server lifecycle (observe -> recall -> revise x3 -> feedback -> forget)
    mcp = new StdioMcpClient(INSTALLED_PLUGIN, hookEnv)
    const init = await mcp.request('initialize', {})
    assert.equal(init.result.serverInfo.name, 'kip-memory')
    const toolsList = await mcp.request('tools/list', {})
    assert.deepEqual(
      toolsList.result.tools.map((t) => t.name),
      ['observe', 'recall', 'revise', 'feedback', 'forget']
    )
    for (const tool of toolsList.result.tools) {
      assertNoCombinators(tool.inputSchema, tool.name)
    }
    const resRead = await mcp.request('resources/read', { uri: 'kip://docs/memory-interface' })
    assert.ok(resRead.result.contents[0].text.length > 100)

    // 4a. observe: separate immutable sources for misrecorded repair target vs governed forget target
    // (keeping distinct Evidence so recording_repair on pager-9991 never creates an owned dependent on the forget source)
    const obsMisrec = await mcp.callTool('observe', {
      content: 'Alice speaking: I prefer pager-9991 for our oncall_pager.',
      source_actor: 'user',
      observed_at: '2026-12-29T10:12:00.000Z',
      deadline_ms: 1000
    })
    assert.equal(obsMisrec.isError, false, JSON.stringify(obsMisrec))
    const settledObsMisrec = await waitReceiptSettled(
      brain.baseUrl,
      spaceId,
      obsMisrec.response.receipt.receipt_ref,
      'mcp-observe-misrec'
    )
    assert.equal(settledObsMisrec.progress.phase, 'available')

    const obsForget = await mcp.callTool('observe', {
      content: 'Alice speaking: I prefer codename-zephyr-7741 for our prototype_codename.',
      source_actor: 'user',
      observed_at: '2026-12-29T10:13:00.000Z',
      deadline_ms: 1000
    })
    assert.equal(obsForget.isError, false, JSON.stringify(obsForget))
    const settledObsForget = await waitReceiptSettled(
      brain.baseUrl,
      spaceId,
      obsForget.response.receipt.receipt_ref,
      'mcp-observe-forget'
    )
    assert.equal(settledObsForget.progress.phase, 'available')

    // 4b. recall: answer + MI §6 basis_ref evidence expansion, action (implicit constraint), deterministic entity briefing
    const recAnswer = await mcp.callTool('recall', {
      mode: 'answer',
      query: 'What workspace package manager and deploy region does Alice prefer for Project Atlas?',
      deadline_ms: 45000
    })
    assert.equal(recAnswer.isError, false, JSON.stringify(recAnswer))
    const ansText = recallText(recAnswer.response)
    assert.match(ansText, /us-west-2/i, `Recall answer missed us-west-2: ${ansText}`)
    assert.match(ansText, /pnpm/i, `Recall answer missed pnpm: ${ansText}`)
    assert.ok(recAnswer.response.result.coverage, 'recall must return RecallCoverage')
    assert.ok(recAnswer.response.result.basis_ref, 'recall must return basis_ref for evidence expansion')

    const recEvidence = await mcp.callTool('recall', {
      target_ref: recAnswer.response.result.basis_ref,
      detail: 'evidence'
    })
    assert.equal(recEvidence.isError, false, JSON.stringify(recEvidence))
    assert.ok(recEvidence.response.result.details, 'detail:evidence expansion must return details')
    assert.ok(
      recEvidence.response.result.details.coverage?.channels,
      'detail:evidence expansion must return details.coverage.channels'
    )
    assert.ok(
      Array.isArray(recEvidence.response.result.details.elements),
      'detail:evidence expansion must return details.elements'
    )

    const recAction = await mcp.callTool('recall', {
      mode: 'action',
      query: 'I am designing a new model-facing MCP tool input schema for Project Atlas. What constraints must I follow?',
      deadline_ms: 45000
    })
    assert.equal(recAction.isError, false)
    const actionText = recallText(recAction.response)
    assert.match(actionText, /oneOf|anyOf|allOf|combinator/i, `Implicit constraint missed: ${actionText}`)

    const concepts = await kipQuery(brain.baseUrl, spaceId, 'FIND(?c.id, ?c.name) WHERE { ?c CONCEPT {} } LIMIT 20')
    assert.ok(concepts.length > 0, 'Nexus should contain formed Concepts')
    const aliceRow = concepts.find((r) => Array.isArray(r) && /alice/i.test(String(r[1]))) ?? concepts[0]
    const entityId = Array.isArray(aliceRow) ? aliceRow[0] : aliceRow
    const recEntity = await mcp.callTool('recall', { target_ref: entityId })
    assert.equal(recEntity.isError, false, `Entity briefing failed: ${JSON.stringify(recEntity)}`)
    assert.equal(recEntity.response.status, 'succeeded')
    assert.ok(recEntity.elapsedMs < 2000, `Deterministic entity briefing too slow: ${recEntity.elapsedMs}ms`)
    metrics.recall_ms = {
      answer_evidence: recAnswer.elapsedMs,
      action_implicit_constraint: recAction.elapsedMs,
      entity_briefing: recEntity.elapsedMs
    }

    // 4c. revise: world_change
    const revWorld = await mcp.callTool('revise', {
      change_kind: 'world_change',
      content:
        'Effective 2026-12-29T12:00:00.000Z, Alice switched her preferred deploy_region from us-west-2 to eu-central-1.',
      source_actor: 'user',
      observed_at: '2026-12-29T12:05:00.000Z',
      deadline_ms: 1000
    })
    assert.equal(revWorld.isError, false, JSON.stringify(revWorld))
    await waitReceiptSettled(brain.baseUrl, spaceId, revWorld.response.receipt.receipt_ref, 'revise-world_change')

    const recAfterWorld = await mcp.callTool('recall', {
      mode: 'answer',
      query: 'What deploy_region does Alice currently prefer?',
      deadline_ms: 45000
    })
    assert.match(
      recallText(recAfterWorld.response),
      /eu-central-1/i,
      `world_change recall missed eu-central-1: ${recallText(recAfterWorld.response)}`
    )

    // 4d. revise: correction
    const revCorrection = await mcp.callTool('revise', {
      change_kind: 'correction',
      content:
        'Correction from Alice: I misspoke earlier — I prefer bun for our workspace package_manager, not pnpm.',
      source_actor: 'user',
      observed_at: '2026-12-29T12:10:00.000Z',
      deadline_ms: 1000
    })
    assert.equal(revCorrection.isError, false, JSON.stringify(revCorrection))
    await waitReceiptSettled(brain.baseUrl, spaceId, revCorrection.response.receipt.receipt_ref, 'revise-correction')

    const recAfterCorrection = await mcp.callTool('recall', {
      mode: 'answer',
      query: 'Which workspace package_manager does Alice prefer?',
      deadline_ms: 45000
    })
    assert.match(
      recallText(recAfterCorrection.response),
      /bun/i,
      `correction recall missed bun: ${recallText(recAfterCorrection.response)}`
    )

    // 4e. revise: misrecorded (explicit target_ref for recording repair)
    const pagerFound = await findAssertionMatching(brain.baseUrl, spaceId, /pager-9991/i)
    assert.ok(pagerFound.assertionId, `Expected pager-9991 Assertion before misrecorded repair`)
    const revMisrec = await mcp.callTool('revise', {
      change_kind: 'misrecorded',
      target_ref: pagerFound.assertionId,
      content:
        'Recording repair: transcript OCR misread pager-9991; Alice never stated any oncall_pager preference.',
      source_actor: 'user',
      observed_at: '2026-12-29T12:15:00.000Z',
      deadline_ms: 1000
    })
    assert.equal(revMisrec.isError, false, JSON.stringify(revMisrec))
    await waitReceiptSettled(brain.baseUrl, spaceId, revMisrec.response.receipt.receipt_ref, 'revise-misrecorded')

    const assertionsAfterRevisions = await kipQuery(
      brain.baseUrl,
      spaceId,
      'FIND(?a) WHERE { ?a ASSERTION {} } LIMIT 200'
    )
    const repairedAssertion = assertionsAfterRevisions.find((a) => a.id === pagerFound.assertionId)
    assert.equal(
      repairedAssertion?._system?.recording_validity?.status,
      'invalidated',
      `misrecorded target ${pagerFound.assertionId} was not recording-invalidated: ${JSON.stringify(repairedAssertion)}`
    )
    const supersededCount = assertionsAfterRevisions.filter(
      (a) => a?.lifecycle?.status === 'superseded' || a?.lifecycle?.status === 'retracted'
    ).length
    assert.ok(supersededCount >= 1, 'correction should supersede/retract the earlier pnpm assertion')

    const recAfterMisrec = await mcp.callTool('recall', {
      mode: 'answer',
      query: 'What oncall_pager does Alice prefer?',
      deadline_ms: 45000
    })
    const misrecItems = recAfterMisrec.response.result?.items ?? []
    assert.ok(
      !misrecItems.some((it) => it.epistemic_status === 'accepted' && /pager-9991/i.test(JSON.stringify(it))),
      `misrecorded revision still returned accepted pager-9991 item: ${JSON.stringify(misrecItems)}`
    )

    // 4f. feedback (verify 0 automatic Skill promotions)
    const fb = await mcp.callTool('feedback', {
      content: 'CI harness confirmed MCP schema validation passed with zero combinator errors.',
      source_actor: 'ci-runner',
      observed_at: '2026-12-29T12:20:00.000Z',
      deadline_ms: 1000
    })
    assert.equal(fb.isError, false, JSON.stringify(fb))
    await waitReceiptSettled(brain.baseUrl, spaceId, fb.response.receipt.receipt_ref, 'mcp-feedback')

    const allConceptsForSkills = await kipQuery(
      brain.baseUrl,
      spaceId,
      'FIND(?c) WHERE { ?c CONCEPT {} } LIMIT 200'
    )
    const skills = allConceptsForSkills.filter((c) =>
      String(c?.schema_ref ?? '').endsWith('/Skill')
    )
    const autoPromoted = skills.filter(
      (s) => s?.attributes?.status === 'validated' || s?.attributes?.standing === 'validated'
    )
    assert.equal(autoPromoted.length, 0, 'feedback must never auto-promote Skills to validated')

    // 4g. forget (semantic erasure to completed + post-forget recall suppression)
    const secretFound = await findAssertionMatching(brain.baseUrl, spaceId, /codename-zephyr-7741/i)
    const forgetTarget = secretFound.assertionId ?? secretFound.evidenceId ?? secretFound.conceptId
    assert.ok(forgetTarget, 'Expected codename-zephyr-7741 element to exist before forget')

    const fg = await mcp.callTool('forget', {
      target_ref: forgetTarget,
      mode: 'semantic'
    })
    assert.equal(fg.isError, false, `forget failed: ${JSON.stringify(fg)}`)
    assert.equal(
      fg.response.result.status,
      'completed',
      `forget was not completed: ${JSON.stringify(fg.response)}`
    )

    const assertionsPostForget = await kipQuery(
      brain.baseUrl,
      spaceId,
      'FIND(?a.id) WHERE { ?a ASSERTION {} } LIMIT 200'
    )
    assert.ok(
      !assertionsPostForget.includes(forgetTarget),
      `Forgotten target ${forgetTarget} still present in Assertions: ${JSON.stringify(assertionsPostForget)}`
    )

    const recAfterForget = await mcp.callTool('recall', {
      mode: 'answer',
      query: 'What prototype_codename does Alice prefer?',
      deadline_ms: 45000
    })
    const postForgetText = recallText(recAfterForget.response)
    assert.ok(
      !/codename-zephyr-7741/i.test(postForgetText),
      `Erased codename leaked in post-forget recall: ${postForgetText}`
    )

    // 5. Split-brain reproduction & dynamic multi-workspace MCP routing test
    // Force mcp-entry.mjs cwd = INSTALLED_PLUGIN with NO KIP_SPACE_ID, and drive hooks across two hyphenated workspaces!
    assert.equal(isBlockedWorkspacePath(INSTALLED_PLUGIN), true, 'INSTALLED_PLUGIN must be blocked as workspace')
    assert.equal(
      isBlockedWorkspacePath(path.join(os.homedir(), '.gemini', 'config')),
      true,
      '~/.gemini paths must be blocked as workspace'
    )
    const isolatedRoutingDir = path.join(tmpDir, 'routing-plugin-data')
    mkdirSync(isolatedRoutingDir, { recursive: true })
    assert.equal(
      deriveSpaceId({ cwd: INSTALLED_PLUGIN, dataDir: isolatedRoutingDir }),
      'agy_default',
      'PLUGIN_ROOT cwd must never derive agy_kip-memory'
    )
    assert.equal(
      sanitizeSpaceId('agy_my-hyphen-repo'),
      'agy_my_hyphen_repo',
      'sanitizeSpaceId must normalize hyphens to anda_db-valid underscores'
    )

    const wsAlphaDir = path.join(tmpDir, 'workspaces', 'alpha-router-svc')
    const wsBetaDir = path.join(tmpDir, 'workspaces', 'beta-ledger-svc')
    mkdirSync(wsAlphaDir, { recursive: true })
    mkdirSync(wsBetaDir, { recursive: true })
    const routingEnv = {
      PLUGIN_DATA: isolatedRoutingDir,
      KIP_BRAIN_BASE_URL: brain.baseUrl,
      KIP_NO_AUTOSTART: '1',
      KIP_HOOK_DEBUG: '1'
    }
    const dynamicMcp = new StdioMcpClient(INSTALLED_PLUGIN, routingEnv)
    try {
      await dynamicMcp.request('initialize', {})

      // Workspace Alpha Stop hook
      const txAlpha = path.join(tmpDir, 'tx-alpha.jsonl')
      writeFileSync(
        txAlpha,
        [
          {
            step_index: 0,
            source: 'USER_EXPLICIT',
            type: 'USER_INPUT',
            status: 'DONE',
            created_at: '2026-12-29T13:00:00Z',
            content: '<USER_REQUEST>\n在 alpha-router-svc 仓库中，上游协议固定用 h2c-alpha-mux-901。\n</USER_REQUEST>'
          },
          {
            step_index: 1,
            source: 'MODEL',
            type: 'PLANNER_RESPONSE',
            status: 'DONE',
            created_at: '2026-12-29T13:00:03Z',
            content: '已记录 alpha-router-svc 上游协议固定为 h2c-alpha-mux-901。'
          }
        ]
          .map((l) => JSON.stringify(l))
          .join('\n') + '\n'
      )
      const stopAlpha = runHook(
        INSTALLED_PLUGIN,
        'stop-observe.mjs',
        {
          conversationId: 'conv-alpha-1',
          workspacePaths: [wsAlphaDir],
          transcriptPath: txAlpha,
          terminationReason: 'NO_TOOL_CALL',
          continuationActive: false
        },
        routingEnv
      )
      assert.equal(stopAlpha.status, 0, stopAlpha.stderr)
      const curAlpha = JSON.parse(
        readFileSync(path.join(isolatedRoutingDir, 'cursors', 'conv-alpha-1.json'), 'utf8')
      )
      await waitReceiptSettled(brain.baseUrl, 'agy_alpha_router_svc', curAlpha.lastReceipt, 'routing-alpha')

      const recAlpha1 = await dynamicMcp.callTool('recall', {
        mode: 'answer',
        query: 'alpha-router-svc 的上游协议是什么？',
        deadline_ms: 45000
      })
      assert.equal(recAlpha1.isError, false)
      assert.match(recallText(recAlpha1.response), /h2c-alpha-mux-901/i)

      // Switch to Workspace Beta via Stop hook
      const txBeta = path.join(tmpDir, 'tx-beta.jsonl')
      writeFileSync(
        txBeta,
        [
          {
            step_index: 0,
            source: 'USER_EXPLICIT',
            type: 'USER_INPUT',
            status: 'DONE',
            created_at: '2026-12-29T13:05:00Z',
            content: '<USER_REQUEST>\n在 beta-ledger-svc 仓库中，对账幂等前缀固定用 ledger_idem_beta_772。\n</USER_REQUEST>'
          },
          {
            step_index: 1,
            source: 'MODEL',
            type: 'PLANNER_RESPONSE',
            status: 'DONE',
            created_at: '2026-12-29T13:05:03Z',
            content: '已记录 beta-ledger-svc 对账幂等前缀为 ledger_idem_beta_772。'
          }
        ]
          .map((l) => JSON.stringify(l))
          .join('\n') + '\n'
      )
      const stopBeta = runHook(
        INSTALLED_PLUGIN,
        'stop-observe.mjs',
        {
          conversationId: 'conv-beta-1',
          workspacePaths: [wsBetaDir],
          transcriptPath: txBeta,
          terminationReason: 'NO_TOOL_CALL',
          continuationActive: false
        },
        routingEnv
      )
      assert.equal(stopBeta.status, 0, stopBeta.stderr)
      const curBeta = JSON.parse(
        readFileSync(path.join(isolatedRoutingDir, 'cursors', 'conv-beta-1.json'), 'utf8')
      )
      await waitReceiptSettled(brain.baseUrl, 'agy_beta_ledger_svc', curBeta.lastReceipt, 'routing-beta')

      const recBeta = await dynamicMcp.callTool('recall', {
        mode: 'answer',
        query: 'beta-ledger-svc 的对账幂等前缀是什么？',
        deadline_ms: 45000
      })
      assert.equal(recBeta.isError, false)
      assert.match(recallText(recBeta.response), /ledger_idem_beta_772/i)
      assert.ok(!/h2c-alpha-mux-901/i.test(recallText(recBeta.response)), 'Cross-workspace leak into Beta')

      // Switch back to Workspace Alpha via SessionStart hook and recall again on SAME MCP instance
      const startAlphaReturn = runHook(
        INSTALLED_PLUGIN,
        'session-start.mjs',
        { conversationId: 'conv-alpha-2', workspacePaths: [wsAlphaDir] },
        routingEnv
      )
      assert.equal(startAlphaReturn.status, 0, startAlphaReturn.stderr)
      const recAlpha2 = await dynamicMcp.callTool('recall', {
        mode: 'answer',
        query: 'alpha-router-svc 的上游协议是什么？',
        deadline_ms: 45000
      })
      assert.equal(recAlpha2.isError, false)
      assert.match(recallText(recAlpha2.response), /h2c-alpha-mux-901/i)
      assert.ok(!/ledger_idem_beta_772/i.test(recallText(recAlpha2.response)), 'Cross-workspace leak into Alpha')

      assert.equal(
        existsSync(path.join(isolatedRoutingDir, 'sessions', 'agy_kip-memory.json')),
        false,
        'agy_kip-memory.json split-brain file must never be created'
      )
      assert.equal(
        existsSync(path.join(isolatedRoutingDir, 'sessions', 'agy_kip_memory.json')),
        false,
        'agy_kip_memory.json split-brain file must never be created'
      )
    } finally {
      await dynamicMcp.close().catch(() => {})
    }

    // 6. >150-Concept SessionStart scale stress test (<300ms, <=420 tokens, 100% high-value recall)
    const scaleSpace = 'agy_e2e_scale_165'
    await fetch(`${brain.baseUrl}/admin/create_space`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ user: 'aaaaa-aa', space_id: scaleSpace, tier: 1 })
    })
    for (let batch = 0; batch < 3; batch++) {
      const clauses = []
      for (let i = batch * 40; i < Math.min(115, (batch + 1) * 40); i++) {
        clauses.push(`  CREATE CONCEPT ?ev${i} {
    TYPE "Event"
    CLIENT KEY "scale-bg-ev:${i}"
    NAME "Background CI run ${i}"
    SET ATTRIBUTES { event_class: "conversation", summary: "Routine CI run ${i} succeeded.", outcome_status: "success" }
  }`)
      }
      await kipQuery(brain.baseUrl, scaleSpace, `MUTATE {\n${clauses.join('\n')}\n}`)
    }
    const choiceClauses = []
    for (let i = 0; i < 50; i++) {
      choiceClauses.push(`  CREATE CONCEPT ?ch${i} {
    TYPE "Choice"
    NAME "bg-choice-${i}"
    SET FIELDS { key: "bg_k_${i}:bg-choice-${i}" }
    SET ATTRIBUTES { kind: "bg_k_${i}" }
  }`)
    }
    await kipQuery(brain.baseUrl, scaleSpace, `MUTATE {\n${choiceClauses.join('\n')}\n}`)

    // Now create high-value WorkingState, Constraint Insight, Pending Commitment, Proposed Skill, and Person+Preference at C-166+!
    const digestRes = await kipQuery(
      brain.baseUrl,
      scaleSpace,
      `MUTATE {
  UPSERT CONCEPT ?u { MATCH { type: "Person", key: "workspace_user" } SET FIELDS { name: "User" } }
  UPSERT CONCEPT ?opt { MATCH { type: "Choice", key: "bench_tool:oha-scale-99" } SET FIELDS { name: "oha-scale-99" } SET ATTRIBUTES { kind: "bench_tool" } }
  CREATE EVIDENCE ?ev {
    CLIENT KEY "scale-high-ev:1"
    SET FIELDS { evidence_class: "user_statement", payload: "Prefer oha-scale-99", observed_at: "2026-12-29T14:00:00.000Z" }
  }
  ASSERT (?u, "prefers", ?opt) { by: ?u, mode: "stated", at: "2026-12-29T14:00:00.000Z", evidence: ?ev }
  CREATE CONCEPT ?ins {
    TYPE "Insight"
    CLIENT KEY "scale-constraint:1"
    NAME "Zero-copy arena rule"
    SET ATTRIBUTES { insight_class: "constraint", summary: "Never call Vec::leak on zero-copy frame buffers (ARENA_GUARD_165)." }
  }
  CREATE CONCEPT ?cmt {
    TYPE "Commitment"
    CLIENT KEY "scale-commit:1"
    NAME "Run slab watermark check"
    SET ATTRIBUTES { status: "pending", due_at: "2026-12-31T14:00:00.000Z", summary: "Complete SLAB_WATERMARK_165 regression before release." }
  }
  UPSERT CONCEPT ?ws {
    MATCH { type: "WorkingState", key: "working-state:space" }
    SET FIELDS { name: "Working state" }
    SET ATTRIBUTES { summary: "Active focus: WS_DIGEST_165 frame pool hardening.", basis_seq: 4, refreshed_at: "2026-12-29T14:05:00.000Z" }
  }
}`
    )
    assert.ok(digestRes)
    const scaleConcepts = await kipQuery(
      brain.baseUrl,
      scaleSpace,
      'FIND(COUNT(?c)) WHERE { ?c CONCEPT {} }'
    )
    const totalScaleConcepts = Number(Array.isArray(scaleConcepts[0]) ? scaleConcepts[0][0] : scaleConcepts[0])
    assert.ok(totalScaleConcepts > 165, `Expected >165 concepts in scale space, got ${totalScaleConcepts}`)

    const scaleDataDir = path.join(tmpDir, 'scale-plugin-data')
    mkdirSync(scaleDataDir, { recursive: true })
    const scaleStart = runHook(
      INSTALLED_PLUGIN,
      'session-start.mjs',
      { conversationId: 'conv-scale-check', workspacePaths: ['/tmp/scale_165'] },
      {
        PLUGIN_DATA: scaleDataDir,
        KIP_BRAIN_BASE_URL: brain.baseUrl,
        KIP_SPACE_ID: scaleSpace,
        KIP_NO_AUTOSTART: '1'
      }
    )
    assert.equal(scaleStart.status, 0, scaleStart.stderr)
    const scaleBriefing = JSON.parse(scaleStart.stdout)?.injectSteps?.[0]?.systemMessage?.systemMessage ?? ''
    const scaleTokens = estimateTokens(scaleBriefing)
    assert.ok(scaleStart.elapsedMs < 300, `Scale SessionStart exceeded 300ms: ${scaleStart.elapsedMs}ms`)
    assert.ok(scaleTokens > 0 && scaleTokens <= 420, `Scale SessionStart tokens out of [1, 420]: ${scaleTokens}`)
    assert.match(scaleBriefing, /WS_DIGEST_165/, `Scale briefing missed WorkingState C-166+: ${scaleBriefing}`)
    assert.match(scaleBriefing, /ARENA_GUARD_165/, `Scale briefing missed Constraint C-166+: ${scaleBriefing}`)
    assert.match(scaleBriefing, /SLAB_WATERMARK_165/, `Scale briefing missed Commitment C-166+: ${scaleBriefing}`)
    assert.match(scaleBriefing, /oha-scale-99/, `Scale briefing missed Person preference C-166+: ${scaleBriefing}`)
    metrics.scale_session_start = {
      total_concepts: totalScaleConcepts,
      elapsed_ms: scaleStart.elapsedMs,
      briefing_tokens: scaleTokens
    }

    // 7. brain-daemon.mjs lifecycle, single-instance lock, log rotation, /health, zero-secret-leakage & autostart
    const daemonScript = path.join(INSTALLED_PLUGIN, 'scripts', 'brain-daemon.mjs')
    assert.ok(existsSync(daemonScript), `Missing installed brain-daemon.mjs at ${daemonScript}`)
    const daemonPort = await freePort()
    const daemonUrl = `http://127.0.0.1:${daemonPort}`
    const daemonDataDir = path.join(tmpDir, 'daemon-plugin-data')
    mkdirSync(daemonDataDir, { recursive: true })
    const daemonEnv = {
      PATH: process.env.PATH,
      HOME: process.env.HOME,
      PLUGIN_DATA: daemonDataDir,
      KIP_BRAIN_BASE_URL: daemonUrl,
      KIP_DAEMON_DB_DIR: path.join(daemonDataDir, 'brain-db'),
      ANDA_BRAIN_BIN
    }

    // 7a. KIP_NO_AUTOSTART=1 must NOT start daemon when offline
    const noAutoRes = runHook(
      INSTALLED_PLUGIN,
      'session-start.mjs',
      { conversationId: 'conv-no-auto', workspacePaths: ['/tmp/daemon_check'] },
      { ...daemonEnv, KIP_NO_AUTOSTART: '1', KIP_AUTOSTART_FORCE: '1' }
    )
    assert.deepEqual(JSON.parse(noAutoRes.stdout), {})
    const statusBefore = JSON.parse(
      spawnSync(process.execPath, [daemonScript, 'status'], { encoding: 'utf8', env: daemonEnv }).stdout
    )
    assert.equal(statusBefore.healthy, false)

    try {
      // 7b. On-demand autostart when KIP_NO_AUTOSTART is unset
      const autoStartHook = runHook(
        INSTALLED_PLUGIN,
        'session-start.mjs',
        { conversationId: 'conv-auto-1', workspacePaths: ['/tmp/daemon_check'] },
        { ...daemonEnv, KIP_AUTOSTART_FORCE: '1' }
      )
      assert.equal(autoStartHook.status, 0, autoStartHook.stderr)

      // 7c. Concurrent `ensure` calls must converge on the exact same single-instance PID
      const concurrentEnsures = await Promise.all(
        [1, 2, 3].map(
          () =>
            new Promise((resolve, reject) => {
              const p = spawn(process.execPath, [daemonScript, 'ensure'], { env: daemonEnv })
              let out = ''
              let err = ''
              p.stdout.on('data', (d) => (out += d))
              p.stderr.on('data', (d) => (err += d))
              p.once('exit', (code) => {
                if (code !== 0) reject(new Error(`ensure failed (${code}): ${err}`))
                else resolve(JSON.parse(out))
              })
            })
        )
      )
      const daemonPid = concurrentEnsures[0].pid
      assert.ok(Number.isInteger(daemonPid) && daemonPid > 0, 'Daemon must report valid PID')
      for (const st of concurrentEnsures) {
        assert.equal(st.healthy, true)
        assert.equal(st.healthEndpoint, '/health', 'Daemon must report native /health endpoint')
        assert.equal(st.pid, daemonPid, 'Single-instance lock failed: concurrent ensures saw different PIDs')
      }

      // 7d. Log rotation & zero secret leakage check
      const logPath = concurrentEnsures[0].logPath
      writeFileSync(logPath, 'x'.repeat(2048) + '\n', { flag: 'a' })
      const rotatedStatus = spawnSync(process.execPath, [daemonScript, 'ensure'], {
        encoding: 'utf8',
        env: { ...daemonEnv, KIP_DAEMON_LOG_MAX_BYTES: '512' }
      })
      assert.equal(rotatedStatus.status, 0, rotatedStatus.stderr)
      assert.ok(existsSync(`${logPath}.1`), 'Expected daemon.log.1 after log rotation')

      const secretKey = llmEnv.MODEL_API_KEY
      for (const checkBlob of [
        rotatedStatus.stdout,
        rotatedStatus.stderr,
        readFileSync(path.join(daemonDataDir, 'daemon', 'daemon.pid.json'), 'utf8'),
        readFileSync(path.join(INSTALLED_PLUGIN, 'daemon-host.json'), 'utf8'),
        existsSync(logPath) ? readFileSync(logPath, 'utf8') : ''
      ]) {
        assert.ok(!checkBlob.includes(secretKey), 'CRITICAL: MODEL_API_KEY leaked in daemon output/metadata!')
      }
    } finally {
      const stopDaemon = spawnSync(process.execPath, [daemonScript, 'stop'], {
        encoding: 'utf8',
        env: daemonEnv
      })
      assert.equal(stopDaemon.status, 0, stopDaemon.stderr)
      const stoppedObj = JSON.parse(stopDaemon.stdout)
      assert.equal(stoppedObj.healthy, false, 'Daemon should be stopped after brain-daemon.mjs stop')
    }

    // 8. Phase-3 production realism checks:
    //    (a) Stop hook defers `fullyIdle: false` mid-turn background-task pauses (0 cursor advance,
    //        0 wasted Formation passes) and collapses mid-turn progress blurbs on final completion;
    //    (b) SessionStart & Stop skip child subagent conversations (`ConversationService/GetConversation`
    //        `parentConversationId` + offline `.system_generated/messages` / transcript fallback)
    //        without polluting `routing.json` or workspace memory;
    //    (c) Unnamed workspace user turns bind canonical `workspace_user`, produce structured
    //        `propositions > 0`, leak zero `:msg1`/`:msg2` handles, and return `status: "succeeded"`
    //        + `action_eligible: true` on `recall(mode: "action")` over first-hand `Insight`s;
    //    (d) `anda_brain local` autonomously runs background sleep Maintenance after idle window
    //        (refreshing `WorkingState` and closing fulfilled `Commitment`s without manual POST).
    const sleepTmpDir = mkdtempSync(path.join(os.tmpdir(), 'kip-memory-autosleep-'))
    const sleepDataDir = path.join(sleepTmpDir, 'plugin-data')
    const sleepWsPath = path.join(sleepTmpDir, 'workspaces', 'nebula-service')
    mkdirSync(sleepWsPath, { recursive: true })
    const sleepSpaceId = 'agy_nebula_service'
    const sleepBrain = await startBrain(sleepTmpDir, llmEnv, {
      BRAIN_AUTO_SLEEP_IDLE_MS: '1200',
      BRAIN_AUTO_SLEEP_TICK_MS: '250'
    })

    // Mock Antigravity language_server ConversationService/GetConversation
    const lsLookupIds = []
    const lsServer = http.createServer((req, res) => {
      let raw = ''
      req.on('data', (c) => (raw += c))
      req.on('end', () => {
        if (req.url === '/product.v1.ConversationService/GetConversation') {
          const parsed = JSON.parse(raw || '{}')
          const cid = String(parsed.conversationId || '')
          lsLookupIds.push(cid)
          const isChild = cid.startsWith('subagent-')
          res.writeHead(200, { 'content-type': 'application/json' })
          res.end(
            JSON.stringify({
              id: cid,
              metadata: {
                rootConversationId: 'root-nebula-1',
                ...(isChild ? { parentConversationId: 'root-nebula-1' } : {})
              }
            })
          )
          return
        }
        res.writeHead(404).end()
      })
    })
    await new Promise((resolve) => lsServer.listen(0, '127.0.0.1', resolve))
    const lsAddr = `127.0.0.1:${lsServer.address().port}`

    let sleepMcp = null
    try {
      const sleepHookEnv = {
        PLUGIN_DATA: sleepDataDir,
        KIP_BRAIN_BASE_URL: sleepBrain.baseUrl,
        ANTIGRAVITY_LS_ADDRESS: lsAddr,
        KIP_HOOK_DEBUG: '1'
      }

      // 8a. Root SessionStart establishes routing.json (`activeConversationId = root-nebula-1`)
      const rootStart = await runHookAsync(
        INSTALLED_PLUGIN,
        'session-start.mjs',
        { conversationId: 'root-nebula-1', workspacePaths: [sleepWsPath] },
        sleepHookEnv
      )
      assert.equal(rootStart.status, 0, rootStart.stderr)
      const routingBeforeSub = JSON.parse(readFileSync(path.join(sleepDataDir, 'routing.json'), 'utf8'))
      assert.equal(routingBeforeSub.activeConversationId, 'root-nebula-1')
      assert.equal(routingBeforeSub.activeSpaceId, sleepSpaceId)

      // 8b. Child subagent SessionStart + Stop (via ConversationService/GetConversation AND offline fallback)
      const subBrainDir = path.join(sleepTmpDir, 'brain', 'subagent-offline-audit')
      const subLogsDir = path.join(subBrainDir, '.system_generated', 'logs')
      const subMsgDir = path.join(subBrainDir, '.system_generated', 'messages')
      mkdirSync(subLogsDir, { recursive: true })
      mkdirSync(subMsgDir, { recursive: true })
      writeFileSync(
        path.join(subMsgDir, 'msg-parent-1.json'),
        JSON.stringify({
          id: 'msg-parent-1',
          recipient: 'subagent-offline-audit',
          sender: 'root-nebula-1',
          renderDetails: { messageTitle: 'Message from Parent Agent' },
          content: 'Audit repository read-only.'
        })
      )
      const subTxPath = path.join(subLogsDir, 'transcript.jsonl')
      writeFileSync(
        subTxPath,
        [
          {
            step_index: 0,
            source: 'SYSTEM',
            type: 'SYSTEM_MESSAGE',
            status: 'DONE',
            created_at: '2026-12-29T15:00:00Z',
            content: '[Message] timestamp=2026-12-29T15:00:00Z sender=root-nebula-1 Audit request'
          },
          {
            step_index: 1,
            source: 'MODEL',
            type: 'PLANNER_RESPONSE',
            status: 'DONE',
            created_at: '2026-12-29T15:00:05Z',
            content: 'INTERNAL_SUBAGENT_AUDIT_CANARY_9912: PASS - 0 DEFECTS'
          }
        ]
          .map((l) => JSON.stringify(l))
          .join('\n') + '\n'
      )

      // Online LS detection (`subagent-online-1`)
      const subStartOnline = await runHookAsync(
        INSTALLED_PLUGIN,
        'session-start.mjs',
        { conversationId: 'subagent-online-1', workspacePaths: [sleepWsPath] },
        sleepHookEnv
      )
      assert.deepEqual(JSON.parse(subStartOnline.stdout), {})
      const subStopOnline = await runHookAsync(
        INSTALLED_PLUGIN,
        'stop-observe.mjs',
        {
          conversationId: 'subagent-online-1',
          workspacePaths: [sleepWsPath],
          transcriptPath: subTxPath,
          terminationReason: 'NO_TOOL_CALL',
          fullyIdle: true
        },
        sleepHookEnv
      )
      assert.deepEqual(JSON.parse(subStopOnline.stdout), { decision: 'allow' })
      assert.ok(
        lsLookupIds.includes('root-nebula-1') && lsLookupIds.includes('subagent-online-1'),
        `Expected online ConversationService/GetConversation lookups, got: ${JSON.stringify(lsLookupIds)}`
      )

      // Offline LS fallback detection (`ANTIGRAVITY_LS_ADDRESS` unreachable)
      const offlineLsEnv = {
        ...sleepHookEnv,
        ANTIGRAVITY_LS_ADDRESS: '127.0.0.1:1',
        ANTIGRAVITY_APP_DATA_DIR: sleepTmpDir
      }
      const subStartOffline = await runHookAsync(
        INSTALLED_PLUGIN,
        'session-start.mjs',
        { conversationId: 'subagent-offline-audit', workspacePaths: [sleepWsPath] },
        offlineLsEnv
      )
      assert.deepEqual(JSON.parse(subStartOffline.stdout), {})
      const subStopOffline = await runHookAsync(
        INSTALLED_PLUGIN,
        'stop-observe.mjs',
        {
          conversationId: 'subagent-offline-audit',
          workspacePaths: [sleepWsPath],
          transcriptPath: subTxPath,
          terminationReason: 'NO_TOOL_CALL',
          fullyIdle: true
        },
        offlineLsEnv
      )
      assert.deepEqual(JSON.parse(subStopOffline.stdout), { decision: 'allow' })

      const routingAfterSub = JSON.parse(readFileSync(path.join(sleepDataDir, 'routing.json'), 'utf8'))
      assert.equal(
        routingAfterSub.activeConversationId,
        'root-nebula-1',
        'Child subagents must never overwrite activeConversationId in routing.json'
      )
      assert.equal(
        existsSync(path.join(sleepDataDir, 'cursors', 'subagent-online-1.json')),
        false,
        'Online subagent must not create a cursor file'
      )
      assert.equal(
        existsSync(path.join(sleepDataDir, 'cursors', 'subagent-offline-audit.json')),
        false,
        'Offline-detected subagent must not create a cursor file'
      )

      // 8c. `fullyIdle: false` mid-turn deferral + final turn capture with unnamed workspace_user
      const rootTxPath = path.join(sleepTmpDir, 'root-nebula.jsonl')
      const rootBaseLines = [
        {
          step_index: 0,
          source: 'USER_EXPLICIT',
          type: 'USER_INPUT',
          status: 'DONE',
          created_at: '2026-12-29T16:00:00Z',
          content:
            '<USER_REQUEST>\n在 nebula-service 项目里：我平时跑 Rust 测试偏好用 cargo-nextest；架构铁律：RPC handler 严禁直接拼接裸 SQL 字符串，必须统一走 sqlx 参数化绑定；另外记个待办：在 2026-12-31T12:00:00.000Z 之前完成 nebula-tls-rotation 证书切换验收。\n</USER_REQUEST>'
        },
        {
          step_index: 1,
          source: 'MODEL',
          type: 'PLANNER_RESPONSE',
          status: 'DONE',
          created_at: '2026-12-29T16:00:10Z',
          content: 'PROGRESS_BLURB_CANARY_1: cargo test 仍在后台运行，结果未出，继续等待唤醒。'
        },
        {
          step_index: 2,
          source: 'SYSTEM',
          type: 'SYSTEM_MESSAGE',
          status: 'DONE',
          created_at: '2026-12-29T16:00:20Z',
          content: 'Background task still running notification'
        },
        {
          step_index: 3,
          source: 'MODEL',
          type: 'PLANNER_RESPONSE',
          status: 'DONE',
          created_at: '2026-12-29T16:00:22Z',
          content: 'PROGRESS_BLURB_CANARY_2: 全量编译仍在运行，结果未出。'
        }
      ]
      writeFileSync(rootTxPath, rootBaseLines.map((l) => JSON.stringify(l)).join('\n') + '\n')

      for (const step of [1, 2]) {
        const pausedStop = await runHookAsync(
          INSTALLED_PLUGIN,
          'stop-observe.mjs',
          {
            conversationId: 'root-nebula-1',
            workspacePaths: [sleepWsPath],
            transcriptPath: rootTxPath,
            terminationReason: 'NO_TOOL_CALL',
            continuationActive: false,
            fullyIdle: false
          },
          sleepHookEnv
        )
        assert.equal(pausedStop.status, 0, `pausedStop ${step} failed: ${pausedStop.stderr}`)
        assert.deepEqual(JSON.parse(pausedStop.stdout), { decision: 'allow' })
      }
      const rootCursorPath = path.join(sleepDataDir, 'cursors', 'root-nebula-1.json')
      assert.equal(
        existsSync(rootCursorPath),
        false,
        'fullyIdle:false pauses must NOT write or advance cursor'
      )

      // Final completed response arrives with fullyIdle: true
      const rootTurn1Complete = [
        ...rootBaseLines,
        {
          step_index: 4,
          source: 'MODEL',
          type: 'PLANNER_RESPONSE',
          status: 'DONE',
          created_at: '2026-12-29T16:01:00Z',
          content:
            '已对齐 nebula-service 规范：Rust 测试偏好 cargo-nextest，RPC handler 强制使用 sqlx 参数化绑定（禁绝裸 SQL 拼接），并已登记 2026-12-31T12:00:00.000Z 前完成 nebula-tls-rotation 证书切换验收的待办。'
        }
      ]
      writeFileSync(rootTxPath, rootTurn1Complete.map((l) => JSON.stringify(l)).join('\n') + '\n')
      const finalStop1 = await runHookAsync(
        INSTALLED_PLUGIN,
        'stop-observe.mjs',
        {
          conversationId: 'root-nebula-1',
          workspacePaths: [sleepWsPath],
          transcriptPath: rootTxPath,
          terminationReason: 'NO_TOOL_CALL',
          continuationActive: false,
          fullyIdle: true
        },
        sleepHookEnv
      )
      assert.equal(finalStop1.status, 0, finalStop1.stderr)
      const rootCursor1 = JSON.parse(readFileSync(rootCursorPath, 'utf8'))
      assert.equal(rootCursor1.ordinal, 1)
      assert.equal(rootCursor1.lastStepIndex, 4)
      await waitReceiptSettled(sleepBrain.baseUrl, sleepSpaceId, rootCursor1.lastReceipt, 'nebula-turn-1')

      // Verify staged source collapsed intermediate progress blurbs & bound workspace_user
      const nebulaEvidences1 = await kipQuery(
        sleepBrain.baseUrl,
        sleepSpaceId,
        'FIND(?e) WHERE { ?e EVIDENCE {} } LIMIT 50'
      )
      const evBlob1 = JSON.stringify(nebulaEvidences1)
      assert.ok(
        !/PROGRESS_BLURB_CANARY_|INTERNAL_SUBAGENT_AUDIT_CANARY_/.test(evBlob1),
        `Mid-turn progress blurb or subagent canary leaked into Evidence: ${evBlob1}`
      )

      // Verify propositions > 0, zero :msg1/:msg2 leaks, and recall(mode: "action") -> succeeded + action_eligible: true
      const nebulaProps1 = await kipQuery(
        sleepBrain.baseUrl,
        sleepSpaceId,
        'FIND(?p) WHERE { ?p PROPOSITION (?s, ?pred, ?o) } LIMIT 50'
      )
      assert.ok(
        nebulaProps1.length > 0,
        `Expected structured Propositions > 0 from unnamed workspace_user turn, got 0`
      )

      sleepMcp = new StdioMcpClient(INSTALLED_PLUGIN, {
        PLUGIN_DATA: sleepDataDir,
        KIP_BRAIN_BASE_URL: sleepBrain.baseUrl,
        KIP_NO_AUTOSTART: '1'
      })
      await sleepMcp.request('initialize', {})
      const nebulaActionRecall = await sleepMcp.callTool('recall', {
        mode: 'action',
        detail: 'evidence',
        query: '给 nebula-service 写新的 RPC 数据库查询 handler 时有哪些安全约束和测试工具约定？',
        deadline_ms: 45000
      })
      assert.equal(nebulaActionRecall.isError, false, JSON.stringify(nebulaActionRecall))
      assert.equal(
        nebulaActionRecall.response.status,
        'succeeded',
        `Expected recall(mode:"action") status="succeeded", got: ${JSON.stringify(nebulaActionRecall.response)}`
      )
      assert.equal(
        nebulaActionRecall.response.result?.coverage?.action_eligible,
        true,
        `Expected recall(mode:"action") coverage.action_eligible=true, got: ${JSON.stringify(nebulaActionRecall.response.result?.coverage)}`
      )
      assert.match(recallText(nebulaActionRecall.response), /sqlx|SQL/i)

      // 8d. Append Turn 2 completing the `nebula-tls-rotation` Commitment, then wait for
      //     `anda_brain local`'s autonomous idle-window sleep Maintenance (NO manual POST /maintenance!)
      const rootTurn2Complete = [
        ...rootTurn1Complete,
        {
          step_index: 5,
          source: 'USER_EXPLICIT',
          type: 'USER_INPUT',
          status: 'DONE',
          created_at: '2026-12-29T16:20:00Z',
          content:
            '<USER_REQUEST>\nnebula-tls-rotation 证书切换验收已经全部完成并通过线上双端握手校验，请把这项待办记为已完成收口。\n</USER_REQUEST>'
        },
        {
          step_index: 6,
          source: 'MODEL',
          type: 'PLANNER_RESPONSE',
          status: 'DONE',
          created_at: '2026-12-29T16:20:08Z',
          content: '收到，nebula-tls-rotation 证书切换验收已确认全部完成收口。'
        }
      ]
      writeFileSync(rootTxPath, rootTurn2Complete.map((l) => JSON.stringify(l)).join('\n') + '\n')
      const finalStop2 = await runHookAsync(
        INSTALLED_PLUGIN,
        'stop-observe.mjs',
        {
          conversationId: 'root-nebula-1',
          workspacePaths: [sleepWsPath],
          transcriptPath: rootTxPath,
          terminationReason: 'NO_TOOL_CALL',
          continuationActive: false,
          fullyIdle: true
        },
        sleepHookEnv
      )
      assert.equal(finalStop2.status, 0, finalStop2.stderr)
      const rootCursor2 = JSON.parse(readFileSync(rootCursorPath, 'utf8'))
      assert.equal(rootCursor2.ordinal, 2)
      await waitReceiptSettled(sleepBrain.baseUrl, sleepSpaceId, rootCursor2.lastReceipt, 'nebula-turn-2')

      // Wait for autonomous background sleep Maintenance to trigger and finish
      const autoMaintStart = Date.now()
      let fStat = null
      while (Date.now() - autoMaintStart < 180000) {
        const res = await fetch(`${sleepBrain.baseUrl}/v1/${encodeURIComponent(sleepSpaceId)}/formation_status`)
        const body = await res.json()
        fStat = body?.result ?? null
        const maxMaint = Math.max(
          Number(fStat?.maintenance_at?.full ?? 0),
          Number(fStat?.maintenance_at?.quick ?? 0),
          Number(fStat?.maintenance_at?.daydream ?? 0)
        )
        if (
          fStat &&
          fStat.maintenance_processed_id >= 1 &&
          maxMaint >= 2 &&
          !fStat.maintenance_processing &&
          !fStat.formation_processing
        ) {
          break
        }
        await sleep(500)
      }
      assert.ok(
        fStat && fStat.maintenance_processed_id >= 1 && !fStat.maintenance_processing,
        `Autonomous background sleep Maintenance did not complete: ${JSON.stringify(fStat)}`
      )

      const postSleepConcepts = await kipQuery(
        sleepBrain.baseUrl,
        sleepSpaceId,
        'FIND(?c) WHERE { ?c CONCEPT {} } LIMIT 200'
      )
      for (const c of postSleepConcepts) {
        const proseBlob = JSON.stringify({ name: c.name, attributes: c.attributes })
        assert.ok(
          !/:msg\d+\b/.test(proseBlob),
          `Concept ${c.id} leaked internal :msgN placeholder: ${proseBlob}`
        )
      }
      const hasWorkingState = postSleepConcepts.some((c) =>
        String(c?.schema_ref ?? '').endsWith('/WorkingState')
      )
      assert.ok(hasWorkingState, 'Autonomous sleep Maintenance must materialize WorkingState')
      const pendingTlsCommitments = postSleepConcepts.filter(
        (c) =>
          String(c?.schema_ref ?? '').endsWith('/Commitment') &&
          /nebula-tls-rotation/i.test(JSON.stringify(c)) &&
          (c?.attributes?.status === 'pending' || c?.attributes?.status === 'blocked')
      )
      assert.equal(
        pendingTlsCommitments.length,
        0,
        `Completed nebula-tls-rotation Commitment remained pending after sleep Maintenance: ${JSON.stringify(pendingTlsCommitments)}`
      )
      metrics.phase3_autosleep_ms = Date.now() - autoMaintStart
    } finally {
      if (sleepMcp) await sleepMcp.close().catch(() => {})
      await new Promise((resolve) => lsServer.close(resolve))
      await sleepBrain.stop().catch(() => {})
      rmSync(sleepTmpDir, { recursive: true, force: true })
    }

    console.log(
      JSON.stringify(
        {
          status: 'PASS',
          space_id: spaceId,
          model: llmEnv.MODEL_NAME,
          metrics,
          graph_checks: {
            concepts: secretFound.rawConcepts.length,
            assertions_before_forget: assertionsAfterRevisions.length,
            superseded_or_retracted: supersededCount,
            recording_invalidated_target: pagerFound.assertionId,
            auto_promoted_skills: autoPromoted.length,
            forget_target: forgetTarget,
            forget_status: fg.response.result.status
          }
        },
        null,
        2
      )
    )
  } catch (err) {
    console.error('[anda_brain stderr tail]\n' + brain.getStderr().slice(-2000))
    throw err
  } finally {
    if (mcp) await mcp.close().catch(() => {})
    await brain.stop().catch(() => {})
    rmSync(tmpDir, { recursive: true, force: true })
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
