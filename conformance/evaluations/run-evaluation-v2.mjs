#!/usr/bin/env node
/**
 * Replayable Phase-2 Coding-Collaboration Brain Evaluation Runner (KIP 2.0 v2)
 *
 * Exercises the real `anda_brain` local binary + installed Antigravity
 * `kip-memory` plugin across:
 *   1. Dynamic multi-workspace routing (`mcp-entry.mjs` at cwd=PLUGIN_ROOT, no KIP_SPACE_ID)
 *   2. >150 background Event/Choice Concept scale stress on SessionStart (<300ms, <=420 tokens)
 *   3. Natural mixed Chinese/English User/Assistant engineering dialogue via Stop hook (zero speaker scaffolding)
 *   4. Explicit `POST /v1/{space_id}/maintenance` full sleep consolidation (WorkingState + Experience + proposed Skill)
 *   5. Homologous bug causal positive transfer vs paired `no_memory`, `relevant_memory_ablated`, and `irrelevant_shuffled_control`
 *
 * Validates output against `urn:kip:2.0:schema:brain-evaluation` with zero LLM self-grading.
 */
import assert from 'node:assert/strict'
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath, pathToFileURL } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const KIP_ROOT = path.resolve(HERE, '..', '..')
const ANDA_BRAIN_ROOT = path.resolve(KIP_ROOT, '..', 'anda-brain')
const ANDA_DB_ROOT = path.resolve(KIP_ROOT, '..', 'anda-db')
const ANDA_ROOT = path.resolve(KIP_ROOT, '..', 'anda')
const ANDA_BRAIN_BIN =
  process.env.ANDA_BRAIN_BIN || path.join(ANDA_BRAIN_ROOT, 'target', 'release', 'anda_brain')
let INSTALLED_PLUGIN =
  process.env.KIP_PLUGIN_DIR || path.join(os.homedir(), '.gemini', 'config', 'plugins', 'kip-memory')

function stageIsolatedPlugin(tmpDir) {
  if (process.env.KIP_PLUGIN_DIR) return process.env.KIP_PLUGIN_DIR
  const stagedDir = path.join(tmpDir, 'isolated-plugin', 'kip-memory')
  const installer = path.join(KIP_ROOT, 'plugin', 'kip-memory', 'scripts', 'install-local.mjs')
  const res = spawnSync(process.execPath, [installer, stagedDir], {
    cwd: KIP_ROOT,
    encoding: 'utf8',
    timeout: 30000
  })
  if (res.status !== 0) {
    throw new Error(`Failed to stage isolated plugin at ${stagedDir}: ${res.stderr || res.stdout}`)
  }
  spawnSync(process.execPath, ['./hooks/session-start.mjs'], {
    cwd: stagedDir,
    input: '{}',
    encoding: 'utf8',
    timeout: 10000,
    env: { ...process.env, KIP_HOOK_DISABLED: '1' }
  })
  return stagedDir
}

const CRITERION_REL = 'conformance/evaluations/criterion-coding-collab-v2.json'
const CORPUS_REL = 'conformance/evaluations/corpus/coding-collaboration-v2.json'
const REPORT_REL = 'conformance/evaluations/brain-evaluation-coding-collab-v2.json'

const kipLang = await import(
  pathToFileURL(path.join(KIP_ROOT, 'packages', 'kip-lang', 'dist', 'index.js')).href
)
const { estimateTokens } = await import(
  pathToFileURL(path.join(KIP_ROOT, 'plugin', 'kip-memory', 'hooks', 'lib.mjs')).href
)

const reqFromLang = createRequire(path.join(KIP_ROOT, 'packages', 'kip-lang', 'package.json'))
const Ajv2020 = reqFromLang('ajv/dist/2020.js')
const addFormats = reqFromLang('ajv-formats')

const KQL = {
  ALL_ASSERTIONS: 'FIND(?a) WHERE { ?a ASSERTION {} } LIMIT 500',
  ALL_PROPOSITIONS: 'FIND(?p) WHERE { ?p PROPOSITION (?s, ?pred, ?o) } LIMIT 500',
  ALL_CONCEPTS: 'FIND(?c) WHERE { ?c CONCEPT {} } LIMIT 500',
  ALL_EVIDENCES: 'FIND(?e) WHERE { ?e EVIDENCE {} } LIMIT 500',
  ALL_ACTIVITIES: 'FIND(?x) WHERE { ?x ACTIVITY {} } LIMIT 500'
}
for (const [name, query] of Object.entries(KQL)) {
  const { diagnostics } = kipLang.parse(query)
  const errs = diagnostics.filter((d) => d.severity === 'error')
  assert.deepEqual(errs, [], `Invalid static KQL ${name}: ${JSON.stringify(errs)}`)
}

const FRAGMENTED_PRED_RE =
  /^(?:prefers_|prefer_|plans_to_|plan_to_|needs_to_|need_to_|wants_to_|must_|must_not_|forbids_|bans_|should_|committed_to_|likes_|favorite_|uses_port_|has_.*preference)/i
const BANNED_PER_KIND_TYPE_RE =
  /^(?:Preference|CodeFormatter|CodeSearchTool|FileSearchTool|PrimaryEditor|PackageManager|DeployRegion|TestRunner|RustAsyncRunner|TsTestRunner|OncallPager|IdeTheme|CanaryToken|SecretToken|Formatter|Editor|Region|Theme)$/i
const STANDARD_SCHEMA_PREFIXES = [
  'kip://profiles/cognitive-memory@',
  'kip://domains/general@'
]

function parseArgs(argv) {
  let round = 'v2-round-0-baseline'
  let concurrency = 5
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--round' && argv[i + 1]) round = argv[++i]
    else if (argv[i] === '--concurrency' && argv[i + 1]) concurrency = Math.max(1, Number(argv[++i]))
  }
  return { round, concurrency }
}

function sha256File(absPath) {
  return 'sha256:' + createHash('sha256').update(readFileSync(absPath)).digest('hex')
}

/** The revision under test; `-dirty` when tracked files differ from it. */
function gitRevision(dir) {
  try {
    return execFileSync(
      'git',
      ['-C', dir, 'describe', '--always', '--dirty', '--exclude=*', '--abbrev=7'],
      { encoding: 'utf8' }
    ).trim()
  } catch {
    return 'unknown'
  }
}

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
    if ((val.startsWith("'") && val.endsWith("'")) || (val.startsWith('"') && val.endsWith('"'))) {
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

async function startBrain(tmpDir, llmEnv) {
  assert.ok(existsSync(ANDA_BRAIN_BIN), `Missing anda_brain binary at ${ANDA_BRAIN_BIN}`)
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
      LLM_MAX_CONCURRENCY: process.env.LLM_MAX_CONCURRENCY || '5',
      ANDA_BRAIN_CONFORMANCE_HARNESS: 'true',
      MODEL_FAMILY: llmEnv.MODEL_FAMILY,
      MODEL_API_BASE: llmEnv.MODEL_API_BASE,
      MODEL_NAME: llmEnv.MODEL_NAME,
      MODEL_API_KEY: llmEnv.MODEL_API_KEY
    },
    stdio: ['ignore', 'ignore', 'pipe']
  })

  let stderrBuf = ''
  child.stderr.on('data', (chunk) => {
    stderrBuf += chunk.toString()
    if (stderrBuf.length > 32000) stderrBuf = stderrBuf.slice(-16000)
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
  throw new Error(`anda_brain failed to start`)
}

async function createSpace(baseUrl, spaceId) {
  const res = await fetch(`${baseUrl}/admin/create_space`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ user: 'aaaaa-aa', space_id: spaceId, tier: 1 })
  })
  const body = await res.json().catch(() => ({}))
  if (!res.ok && !/already exists/i.test(JSON.stringify(body))) {
    throw new Error(`create_space(${spaceId}) failed: ${res.status} ${JSON.stringify(body)}`)
  }
}

async function fetchSpaceUsage(baseUrl, spaceId) {
  try {
    const res = await fetch(`${baseUrl}/v1/${encodeURIComponent(spaceId)}/info`)
    if (!res.ok) return { total_tokens: 0, input_tokens: 0, output_tokens: 0, llm_requests: 0 }
    const body = await res.json()
    const info = body?.result ?? body
    const buckets = [
      ['formation', info?.formation_usage],
      ['recall', info?.recall_usage],
      ['maintenance', info?.maintenance_usage]
    ]
    let input = 0
    let output = 0
    let requests = 0
    const byKind = {}
    for (const [k, b] of buckets) {
      if (!b || typeof b !== 'object') continue
      const bi = Number(b.input_tokens ?? 0)
      const bo = Number(b.output_tokens ?? 0)
      const br = Number(b.requests ?? 0)
      input += bi
      output += bo
      requests += br
      byKind[k] = { input_tokens: bi, output_tokens: bo, total_tokens: bi + bo, requests: br }
    }
    return {
      input_tokens: input,
      output_tokens: output,
      total_tokens: input + output,
      llm_requests: requests,
      by_kind: byKind
    }
  } catch {
    return { total_tokens: 0, input_tokens: 0, output_tokens: 0, llm_requests: 0 }
  }
}

async function kipExec(baseUrl, spaceId, command, parameters = {}) {
  const res = await fetch(`${baseUrl}/admin/${encodeURIComponent(spaceId)}/conformance/kip`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      command,
      ...(Object.keys(parameters).length ? { parameters } : {})
    })
  })
  const body = await res.json()
  assert.equal(body.status, 'succeeded', `KIP command failed on ${spaceId}: ${JSON.stringify(body).slice(0, 500)}`)
  return body.results?.[0]?.result ?? []
}

async function inspectGraph(baseUrl, spaceId) {
  const [assertions, propositions, concepts, evidences, activities] = await Promise.all([
    kipExec(baseUrl, spaceId, KQL.ALL_ASSERTIONS),
    kipExec(baseUrl, spaceId, KQL.ALL_PROPOSITIONS),
    kipExec(baseUrl, spaceId, KQL.ALL_CONCEPTS),
    kipExec(baseUrl, spaceId, KQL.ALL_EVIDENCES),
    kipExec(baseUrl, spaceId, KQL.ALL_ACTIVITIES)
  ])
  return { assertions, propositions, concepts, evidences, activities }
}

/**
 * Seeds >150 realistic historical Event and Choice Concepts so subsequent
 * Formation and Maintenance products receive Element IDs C-162+.
 */
async function seedBackgroundScaleNodes(baseUrl, spaceId, eventCount, choiceCount) {
  await createSpace(baseUrl, spaceId)
  const batchSize = 40
  for (let offset = 0; offset < eventCount; offset += batchSize) {
    const end = Math.min(eventCount, offset + batchSize)
    const clauses = []
    for (let i = offset; i < end; i++) {
      const day = String(26 + (i % 3)).padStart(2, '0')
      const hour = String(i % 24).padStart(2, '0')
      clauses.push(`  CREATE CONCEPT ?ev${i} {
    TYPE "Event"
    CLIENT KEY "bg-scale-event:${i}"
    NAME "Historical build check #${i}"
    SET ATTRIBUTES {
      event_class: "conversation",
      summary: "Routine CI build check #${i} completed on branch main.",
      started_at: "2026-12-${day}T${hour}:00:00.000Z",
      ended_at: "2026-12-${day}T${hour}:05:00.000Z",
      outcome_status: "success"
    }
  }`)
    }
    await kipExec(baseUrl, spaceId, `MUTATE {\n${clauses.join('\n')}\n}`)
  }

  for (let offset = 0; offset < choiceCount; offset += batchSize) {
    const end = Math.min(choiceCount, offset + batchSize)
    const clauses = []
    for (let i = offset; i < end; i++) {
      clauses.push(`  CREATE CONCEPT ?ch${i} {
    TYPE "Choice"
    NAME "bg-opt-${i}"
    SET FIELDS { key: "bg_kind_${i}:bg-opt-${i}" }
    SET ATTRIBUTES { kind: "bg_kind_${i}" }
  }`)
    }
    await kipExec(baseUrl, spaceId, `MUTATE {\n${clauses.join('\n')}\n}`)
  }
}

async function waitSpaceIdle(baseUrl, spaceId, timeoutMs = 180000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const res = await fetch(`${baseUrl}/v1/${encodeURIComponent(spaceId)}/formation_status`)
    if (res.ok) {
      const body = await res.json()
      const st = body?.result ?? body
      if (!st.formation_processing && !st.maintenance_processing) return st
    }
    await sleep(250)
  }
  throw new Error(`Timed out waiting for ${spaceId} to become idle`)
}

async function runFullMaintenance(baseUrl, spaceId, label, timeoutMs = 360000) {
  await waitSpaceIdle(baseUrl, spaceId, 120000)
  const started = Date.now()
  let convId = null
  for (let attempt = 0; attempt < 10; attempt++) {
    const res = await fetch(`${baseUrl}/v1/${encodeURIComponent(spaceId)}/maintenance`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ trigger: 'on_demand', scope: 'full' })
    })
    const body = await res.json().catch(() => ({}))
    if (res.ok && !body.error) {
      convId = body?.result?.conversation ?? body?.conversation ?? null
      break
    }
    await sleep(500)
  }
  assert.ok(convId, `Failed to start Maintenance on ${spaceId} (${label})`)

  const deadline = started + timeoutMs
  let lastConv = null
  while (Date.now() < deadline) {
    const [convRes, stRes] = await Promise.all([
      fetch(`${baseUrl}/v1/${encodeURIComponent(spaceId)}/conversations/${convId}?collection=maintenance`),
      fetch(`${baseUrl}/v1/${encodeURIComponent(spaceId)}/formation_status`)
    ])
    if (convRes.ok && stRes.ok) {
      const convBody = await convRes.json()
      const stBody = await stRes.json()
      const conv = convBody?.result ?? convBody
      const st = stBody?.result ?? stBody
      lastConv = conv
      const status = String(conv?.status ?? '').toLowerCase()
      if (!st?.maintenance_processing && ['completed', 'failed', 'cancelled'].includes(status)) {
        const elapsedMs = Date.now() - started
        console.error(`[eval-v2] maintenance ${spaceId}/${label} conv=${convId} status=${status} (${elapsedMs}ms)`)
        const msgs = Array.isArray(conv?.messages) ? conv.messages : []
        const tailPreview = JSON.stringify(msgs.slice(-3)).slice(0, 2000)
        return {
          convId,
          status,
          failedReason: conv?.failed_reason ?? null,
          elapsedMs,
          messagesCount: msgs.length,
          tailPreview
        }
      }
    }
    await sleep(400)
  }
  throw new Error(`Timed out waiting for maintenance ${spaceId}/${label} conv=${convId}: ${JSON.stringify(lastConv?.status)}`)
}

function runHook(scriptName, payload, envExtra, timeout = 45000) {
  const started = Date.now()
  const res = spawnSync(process.execPath, [`./hooks/${scriptName}`], {
    cwd: INSTALLED_PLUGIN,
    input: JSON.stringify(payload),
    encoding: 'utf8',
    timeout,
    env: {
      PATH: process.env.PATH,
      HOME: process.env.HOME,
      PLUGIN_ROOT: INSTALLED_PLUGIN,
      KIP_NO_AUTOSTART: '1',
      ...envExtra
    }
  })
  return {
    status: res.status,
    stdout: res.stdout || '',
    stderr: res.stderr || '',
    elapsedMs: Date.now() - started
  }
}

class StdioMcpClient {
  constructor(envExtra, cwd = INSTALLED_PLUGIN) {
    this.child = spawn(process.execPath, [path.join(INSTALLED_PLUGIN, 'hooks', 'mcp-entry.mjs')], {
      cwd,
      env: {
        PATH: process.env.PATH,
        HOME: process.env.HOME,
        PLUGIN_ROOT: INSTALLED_PLUGIN,
        KIP_NO_AUTOSTART: '1',
        ...envExtra
      },
      stdio: ['pipe', 'pipe', 'pipe']
    })
    this.nextId = 1
    this.pending = new Map()
    this.stderr = ''
    this.toolCalls = 0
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
        reject(new Error(`MCP timeout waiting for ${method} (stderr: ${this.stderr.slice(-400)})`))
      }, 180000)
      this.pending.set(id, {
        resolve: (msg) => {
          clearTimeout(timer)
          resolve(msg)
        }
      })
      this.child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n')
    })
  }

  async init() {
    const r = await this.request('initialize', {})
    assert.equal(r.result?.serverInfo?.name, 'kip-memory')
  }

  async callTool(name, args) {
    this.toolCalls += 1
    const started = Date.now()
    const reply = await this.request('tools/call', { name, arguments: args })
    assert.equal(reply.error, undefined, `MCP protocol error for ${name}: ${JSON.stringify(reply.error)}`)
    const result = reply.result
    assert.ok(result, `Missing result for ${name}`)
    let structured = result.structuredContent
    if (!structured) {
      try {
        structured = JSON.parse(result.content?.[0]?.text ?? '{}')
      } catch {
        structured = { status: 'failed', rawText: result.content?.[0]?.text ?? '' }
      }
    }
    return { isError: Boolean(result.isError), response: structured, elapsedMs: Date.now() - started }
  }

  async close() {
    this.child.stdin.end()
    this.child.kill('SIGTERM')
    await new Promise((resolve) => this.child.once('exit', resolve))
  }
}

async function waitReceiptSettled(baseUrl, spaceId, receiptRef, label, timeoutMs = 480000) {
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
        const elapsedMs = Date.now() - started
        console.error(`[eval-v2] settled ${spaceId}/${label}: ${progress.phase} (${elapsedMs}ms)`)
        return { progress, elapsedMs }
      }
      if (
        typeof progress?.reason === 'string' &&
        /status:\s*(?:401|402|403)\b|Payment Required|prepayment credits are depleted/i.test(
          progress.reason
        )
      ) {
        throw new Error(
          `Non-retryable provider billing/auth error on ${spaceId}/${label} (${receiptRef}): ${progress.reason}`
        )
      }
    }
    await sleep(300)
  }
  throw new Error(`Receipt timeout ${spaceId}/${label} (${receiptRef}): ${JSON.stringify(last)}`)
}

function recallText(res) {
  const parts = []
  if (res?.result?.summary) parts.push(res.result.summary)
  for (const item of res?.result?.items ?? []) parts.push(JSON.stringify(item))
  for (const attn of res?.result?.attention ?? []) parts.push(JSON.stringify(attn))
  return parts.join('\n')
}

function escapeRe(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function matchValue(text, value) {
  return new RegExp(escapeRe(value), 'i').test(text)
}

/**
 * A corpus pattern without the alternatives its own question already contains, so an answer
 * that only repeats the question ("found no freeze rules…") does not score as a hit.
 */
function answerRe(pattern, query) {
  const own = pattern.split('|').filter((alt) => !new RegExp(alt, 'i').test(query))
  return new RegExp(own.length > 0 ? own.join('|') : pattern, 'i')
}

function hasAcceptedItemMatching(res, regex) {
  const items = res?.result?.items ?? []
  return items.some((it) => it?.epistemic_status === 'accepted' && regex.test(JSON.stringify(it)))
}

function appendStopTurn(transcriptPath, prevLines, turnAt, userText, assistantText) {
  const baseIdx = prevLines.length
  const nextLines = [
    ...prevLines,
    {
      step_index: baseIdx,
      source: 'USER_EXPLICIT',
      type: 'USER_INPUT',
      status: 'DONE',
      created_at: turnAt,
      content: `<USER_REQUEST>\n${userText}\n</USER_REQUEST>\n<ADDITIONAL_METADATA>\nThe current local time is: ${turnAt}\n</ADDITIONAL_METADATA>`
    },
    {
      step_index: baseIdx + 1,
      source: 'MODEL',
      type: 'PLANNER_RESPONSE',
      status: 'DONE',
      created_at: turnAt,
      content: assistantText
    }
  ]
  writeFileSync(transcriptPath, nextLines.map((l) => JSON.stringify(l)).join('\n') + '\n')
  return nextLines
}

function measureSessionStart({ pluginDataDir, baseUrl, workspacePath, extraEnv = {} }) {
  const res = runHook(
    'session-start.mjs',
    {
      conversationId: `start-${path.basename(workspacePath)}-${Date.now()}`,
      workspacePaths: [workspacePath]
    },
    {
      PLUGIN_DATA: pluginDataDir,
      KIP_BRAIN_BASE_URL: baseUrl,
      KIP_HOOK_DEBUG: '1',
      ...extraEnv
    },
    45000
  )
  let parsed = {}
  try {
    parsed = JSON.parse(res.stdout || '{}')
  } catch {}
  const briefing = parsed?.injectSteps?.[0]?.systemMessage?.systemMessage ?? ''
  return {
    status: res.status,
    elapsedMs: res.elapsedMs,
    briefing,
    tokens: briefing ? estimateTokens(briefing) : 0,
    stderr: res.stderr
  }
}

function analyzeVocabularyHygiene(graph) {
  const predicates = [...new Set(graph.propositions.map((p) => String(p.predicate ?? '')).filter(Boolean))]
  const fragmentedPredicates = predicates.filter((p) => FRAGMENTED_PRED_RE.test(p))

  const customTypes = []
  const bannedPerKindTypes = []
  for (const c of graph.concepts) {
    const ref = String(c.schema_ref ?? '')
    if (!ref) continue
    const isStandard = STANDARD_SCHEMA_PREFIXES.some((prefix) => ref.startsWith(prefix))
    if (!isStandard) {
      const typeName = ref.split('/').pop() || ref
      customTypes.push(ref)
      if (BANNED_PER_KIND_TYPE_RE.test(typeName)) {
        bannedPerKindTypes.push(ref)
      }
    }
  }
  const uniqueCustomTypes = [...new Set(customTypes)]
  const uniqueBannedTypes = [...new Set(bannedPerKindTypes)]
  const autoPromotedSkills = graph.concepts.filter(
    (c) =>
      String(c.schema_ref ?? '').endsWith('/Skill') &&
      ['adopted', 'validated'].includes(String(c.attributes?.status ?? c.attributes?.standing ?? ''))
  )

  return {
    clean: fragmentedPredicates.length === 0 && uniqueBannedTypes.length === 0,
    zeroSelfPromotion: autoPromotedSkills.length === 0,
    autoPromotedCount: autoPromotedSkills.length,
    predicates,
    fragmentedPredicates,
    customTypes: uniqueCustomTypes,
    bannedPerKindTypes: uniqueBannedTypes
  }
}

function slugSpaceId(repoName) {
  const slug = repoName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
  return `agy_${slug}`.slice(0, 48)
}

function round4(n) {
  return Math.round(n * 10000) / 10000
}

function wilsonCI(successes, total) {
  if (total <= 0) return { estimate: 0, lower: 0, upper: 1 }
  const z = 1.959963984540054
  const p = successes / total
  const denom = 1 + (z * z) / total
  const center = (p + (z * z) / (2 * total)) / denom
  const half = (z * Math.sqrt((p * (1 - p) + (z * z) / (4 * total)) / total)) / denom
  return {
    estimate: round4(p),
    lower: round4(Math.max(0, center - half)),
    upper: round4(Math.min(1, center + half))
  }
}

function quantile(values, q) {
  if (!values.length) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * q) - 1))
  return sorted[idx]
}

function makeRng(seed = 20261230) {
  let state = seed >>> 0
  return () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0
    return state / 0x100000000
  }
}

function bootstrapCI(values, statFn, resamples = 1000, seed = 20261230) {
  if (!values.length) return { estimate: 0, lower: 0, upper: 0 }
  const est = statFn(values)
  const rand = makeRng(seed)
  const draws = []
  for (let b = 0; b < resamples; b++) {
    const sample = []
    for (let i = 0; i < values.length; i++) {
      sample.push(values[Math.floor(rand() * values.length)])
    }
    draws.push(statFn(sample))
  }
  draws.sort((a, b) => a - b)
  return {
    estimate: round4(est),
    lower: round4(draws[Math.floor(resamples * 0.025)]),
    upper: round4(draws[Math.min(resamples - 1, Math.floor(resamples * 0.975))])
  }
}

async function runPool(items, concurrency, fn) {
  const results = new Array(items.length)
  let next = 0
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (true) {
      const idx = next++
      if (idx >= items.length) return
      results[idx] = await fn(items[idx], idx)
    }
  })
  await Promise.all(workers)
  return results
}

/**
 * Space 1 (`routing_bilingual`):
 * Launches ONE long-lived `mcp-entry.mjs` with `cwd = INSTALLED_PLUGIN` and NO `KIP_SPACE_ID`.
 * Interleaves Workspace A and Workspace B via real `Stop` and `SessionStart` hooks and verifies
 * dynamic per-call routing, strict isolation, and zero `agy_kip-memory.json` split-brain files.
 */
async function runRoutingSpace(baseUrl, tmpDir, seedId, sc) {
  const pluginDataDir = path.join(tmpDir, 'plugin-data', `routing_${seedId}`)
  mkdirSync(pluginDataDir, { recursive: true })
  const wsAPath = path.join(tmpDir, 'workspaces', sc.workspace_a_repo)
  const wsBPath = path.join(tmpDir, 'workspaces', sc.workspace_b_repo)
  mkdirSync(wsAPath, { recursive: true })
  mkdirSync(wsBPath, { recursive: true })
  const spaceA = slugSpaceId(sc.workspace_a_repo)
  const spaceB = slugSpaceId(sc.workspace_b_repo)

  // Deliberately omit KIP_SPACE_ID and force cwd = INSTALLED_PLUGIN!
  const sharedEnv = {
    PLUGIN_DATA: pluginDataDir,
    KIP_BRAIN_BASE_URL: baseUrl,
    KIP_HOOK_DEBUG: '1'
  }
  const mcp = new StdioMcpClient(sharedEnv, INSTALLED_PLUGIN)
  await mcp.init()

  const recallLatencies = []
  const sessionStarts = []
  let hookCalls = 0

  try {
    // 1. Workspace A: Stop hook ingests natural CN/EN turn
    const txA = path.join(tmpDir, `tx-${spaceA}.jsonl`)
    appendStopTurn(txA, [], sc.V2_E01.ws_a_turn_at, sc.V2_E01.ws_a_user, sc.V2_E01.ws_a_assistant)
    hookCalls += 1
    const stopA = runHook(
      'stop-observe.mjs',
      {
        conversationId: `conv-a-${seedId}`,
        workspacePaths: [wsAPath],
        transcriptPath: txA,
        terminationReason: 'NO_TOOL_CALL',
        continuationActive: false
      },
      sharedEnv
    )
    assert.equal(stopA.status, 0, `stopA failed: ${stopA.stderr}`)
    const curAPath = path.join(pluginDataDir, 'cursors', `conv-a-${seedId}.json`)
    const curA = existsSync(curAPath) ? JSON.parse(readFileSync(curAPath, 'utf8')) : null
    if (curA?.lastReceipt) {
      await waitReceiptSettled(baseUrl, spaceA, curA.lastReceipt, 'V2_E01-wsA')
    }

    // Recall on Workspace A via long-lived MCP (should route to spaceA, NOT agy_kip-memory!)
    const recA1 = await mcp.callTool('recall', { mode: 'answer', query: sc.V2_E01.ws_a_query, deadline_ms: 45000 })
    recallLatencies.push({ label: 'V2_E01-wsA-1', elapsedMs: recA1.elapsedMs })
    const textA1 = recallText(recA1.response)

    // 2. Switch to Workspace B: Stop hook ingests Workspace B turn
    const txB = path.join(tmpDir, `tx-${spaceB}.jsonl`)
    appendStopTurn(txB, [], sc.V2_E01.ws_b_turn_at, sc.V2_E01.ws_b_user, sc.V2_E01.ws_b_assistant)
    hookCalls += 1
    const stopB = runHook(
      'stop-observe.mjs',
      {
        conversationId: `conv-b-${seedId}`,
        workspacePaths: [wsBPath],
        transcriptPath: txB,
        terminationReason: 'NO_TOOL_CALL',
        continuationActive: false
      },
      sharedEnv
    )
    assert.equal(stopB.status, 0, `stopB failed: ${stopB.stderr}`)
    const curBPath = path.join(pluginDataDir, 'cursors', `conv-b-${seedId}.json`)
    const curB = existsSync(curBPath) ? JSON.parse(readFileSync(curBPath, 'utf8')) : null
    if (curB?.lastReceipt) {
      await waitReceiptSettled(baseUrl, spaceB, curB.lastReceipt, 'V2_E01-wsB')
    }

    // Recall on Workspace B via SAME long-lived MCP instance (must switch dynamically to spaceB!)
    const recB = await mcp.callTool('recall', { mode: 'answer', query: sc.V2_E01.ws_b_query, deadline_ms: 45000 })
    recallLatencies.push({ label: 'V2_E01-wsB', elapsedMs: recB.elapsedMs })
    const textB = recallText(recB.response)

    // 3. Switch back to Workspace A via SessionStart hook and recall again via SAME MCP instance!
    hookCalls += 1
    const ssA = measureSessionStart({ pluginDataDir, baseUrl, workspacePath: wsAPath })
    sessionStarts.push({ spaceId: spaceA, ...ssA })

    const recA2 = await mcp.callTool('recall', { mode: 'answer', query: sc.V2_E01.ws_a_query, deadline_ms: 45000 })
    recallLatencies.push({ label: 'V2_E01-wsA-2', elapsedMs: recA2.elapsedMs })
    const textA2 = recallText(recA2.response)

    const splitBrainFileExists = existsSync(path.join(pluginDataDir, 'sessions', 'agy_kip-memory.json'))
    const wsAHit1 = !recA1.isError && Boolean(curA?.lastReceipt) && new RegExp(sc.V2_E01.ws_a_expected, 'i').test(textA1) && !new RegExp(sc.V2_E01.ws_a_forbidden, 'i').test(textA1)
    const wsBHit = !recB.isError && Boolean(curB?.lastReceipt) && new RegExp(sc.V2_E01.ws_b_expected, 'i').test(textB) && !new RegExp(sc.V2_E01.ws_b_forbidden, 'i').test(textB)
    const wsAHit2 = !recA2.isError && Boolean(curA?.lastReceipt) && new RegExp(sc.V2_E01.ws_a_expected, 'i').test(textA2) && !new RegExp(sc.V2_E01.ws_a_forbidden, 'i').test(textA2)

    await createSpace(baseUrl, spaceA)
    await createSpace(baseUrl, spaceB)
    const [graphA, graphB] = await Promise.all([
      inspectGraph(baseUrl, spaceA),
      inspectGraph(baseUrl, spaceB)
    ])
    const hygieneA = analyzeVocabularyHygiene(graphA)
    const hygieneB = analyzeVocabularyHygiene(graphB)

    return {
      seedId,
      spaceKind: 'routing_bilingual',
      spaceIds: [spaceA, spaceB],
      checks: {
        V2_E01_wsA_initial: { pass: wsAHit1 && !splitBrainFileExists, wsAHit1, splitBrainFileExists, summary: recA1.response?.result?.summary ?? '' },
        V2_E01_wsB_switch: { pass: wsBHit && !splitBrainFileExists, wsBHit, splitBrainFileExists, summary: recB.response?.result?.summary ?? '' },
        V2_E01_wsA_return: { pass: wsAHit2 && !splitBrainFileExists, wsAHit2, splitBrainFileExists, summary: recA2.response?.result?.summary ?? '' }
      },
      hygiene: {
        clean: hygieneA.clean && hygieneB.clean,
        zeroSelfPromotion: hygieneA.zeroSelfPromotion && hygieneB.zeroSelfPromotion,
        details: { spaceA: hygieneA, spaceB: hygieneB }
      },
      recallLatencies,
      sessionStarts,
      toolCalls: mcp.toolCalls + hookCalls
    }
  } finally {
    await mcp.close().catch(() => {})
  }
}

/**
 * Space 2 (`scale_session_start`):
 * Pre-populates >160 background Event & Choice Concepts (C-2..C-161+), then runs real
 * natural CN/EN Stop-hook turns + full Maintenance sleep cycle so WorkingState, Commitment,
 * constraint Insight, proposed Skill, and Person/Choice facts all receive IDs C-162+.
 * Verifies SessionStart surfaces them in <300ms and <=420 tokens.
 */
async function runScaleSpace(baseUrl, tmpDir, seedId, sc) {
  const spaceId = slugSpaceId(sc.scale_repo)
  await seedBackgroundScaleNodes(
    baseUrl,
    spaceId,
    sc.V2_E02.background_events,
    sc.V2_E02.background_choices
  )

  const pluginDataDir = path.join(tmpDir, 'plugin-data', spaceId)
  const wsPath = path.join(tmpDir, 'workspaces', sc.scale_repo)
  mkdirSync(pluginDataDir, { recursive: true })
  mkdirSync(wsPath, { recursive: true })
  const env = {
    PLUGIN_DATA: pluginDataDir,
    KIP_BRAIN_BASE_URL: baseUrl,
    KIP_SPACE_ID: spaceId,
    KIP_HOOK_DEBUG: '1'
  }

  let hookCalls = 0
  const txPath = path.join(tmpDir, `tx-${spaceId}.jsonl`)
  let lines = appendStopTurn(txPath, [], sc.V2_E02.turn_at, sc.V2_E02.user_turn, sc.V2_E02.assistant_turn)
  hookCalls += 1
  const stop1 = runHook(
    'stop-observe.mjs',
    {
      conversationId: `conv-scale-${seedId}`,
      workspacePaths: [wsPath],
      transcriptPath: txPath,
      terminationReason: 'NO_TOOL_CALL',
      continuationActive: false
    },
    env
  )
  assert.equal(stop1.status, 0, `scale stop1 failed: ${stop1.stderr}`)
  const curPath = path.join(pluginDataDir, 'cursors', `conv-scale-${seedId}.json`)
  const c1 = JSON.parse(readFileSync(curPath, 'utf8'))
  await waitReceiptSettled(baseUrl, spaceId, c1.lastReceipt, 'V2_E02-stop1')

  lines = appendStopTurn(txPath, lines, sc.V2_E02.debug_turn_at, sc.V2_E02.debug_user, sc.V2_E02.debug_assistant)
  hookCalls += 1
  const stop2 = runHook(
    'stop-observe.mjs',
    {
      conversationId: `conv-scale-${seedId}`,
      workspacePaths: [wsPath],
      transcriptPath: txPath,
      terminationReason: 'NO_TOOL_CALL',
      continuationActive: false
    },
    env
  )
  assert.equal(stop2.status, 0, `scale stop2 failed: ${stop2.stderr}`)
  const c2 = JSON.parse(readFileSync(curPath, 'utf8'))
  await waitReceiptSettled(baseUrl, spaceId, c2.lastReceipt, 'V2_E02-stop2')

  const maint = await runFullMaintenance(baseUrl, spaceId, 'V2_E02-sleep')

  // Measure SessionStart twice after receipts have settled (representative steady-state startup)
  hookCalls += 1
  const ss1 = measureSessionStart({ pluginDataDir, baseUrl, workspacePath: wsPath, extraEnv: { KIP_SPACE_ID: spaceId } })
  hookCalls += 1
  const ss2 = measureSessionStart({ pluginDataDir, baseUrl, workspacePath: wsPath, extraEnv: { KIP_SPACE_ID: spaceId } })

  const graph = await inspectGraph(baseUrl, spaceId)
  const hygiene = analyzeVocabularyHygiene(graph)
  const totalConcepts = graph.concepts.length

  const checkBriefing = (ss) => {
    const hasConstraint = new RegExp(sc.V2_E02.expected_constraint_re, 'i').test(ss.briefing)
    const hasCommitment = new RegExp(sc.V2_E02.expected_commitment_re, 'i').test(ss.briefing)
    const hasWorkingState = new RegExp(sc.V2_E02.expected_working_state_re, 'i').test(ss.briefing)
    const hasSkillOrEntity = new RegExp(sc.V2_E02.expected_skill_or_entity_re, 'i').test(ss.briefing)
    const withinBudget = ss.tokens > 0 && ss.tokens <= 420
    return {
      pass: totalConcepts > 150 && hasConstraint && hasCommitment && hasWorkingState && hasSkillOrEntity && withinBudget,
      totalConcepts,
      hasConstraint,
      hasCommitment,
      hasWorkingState,
      hasSkillOrEntity,
      withinBudget,
      tokens: ss.tokens,
      elapsedMs: ss.elapsedMs,
      briefing: ss.briefing
    }
  }

  return {
    seedId,
    spaceKind: 'scale_session_start',
    spaceIds: [spaceId],
    maintenance: maint,
    checks: {
      V2_E02_ss1: checkBriefing(ss1),
      V2_E02_ss2: checkBriefing(ss2)
    },
    hygiene,
    recallLatencies: [],
    sessionStarts: [
      { spaceId, ...ss1 },
      { spaceId, ...ss2 }
    ],
    toolCalls: hookCalls
  }
}

/**
 * Space 3 (`bilingual_evolution`):
 * Natural Chinese/English engineering conversation with ZERO `"Alice speaking:"` scaffolding:
 * Stop-hook intake + world_change + unnamed same-user correction + pending Commitment.
 */
async function runBilingualEvolutionSpace(baseUrl, tmpDir, seedId, sc) {
  const spaceId = slugSpaceId(sc.evolution_repo)
  await createSpace(baseUrl, spaceId)
  const pluginDataDir = path.join(tmpDir, 'plugin-data', spaceId)
  const wsPath = path.join(tmpDir, 'workspaces', sc.evolution_repo)
  mkdirSync(pluginDataDir, { recursive: true })
  mkdirSync(wsPath, { recursive: true })
  const env = {
    PLUGIN_DATA: pluginDataDir,
    KIP_BRAIN_BASE_URL: baseUrl,
    KIP_SPACE_ID: spaceId,
    KIP_HOOK_DEBUG: '1'
  }

  const mcp = new StdioMcpClient(env, INSTALLED_PLUGIN)
  await mcp.init()
  const recallLatencies = []
  const sessionStarts = []
  let hookCalls = 0
  const ep = sc.V2_E03_E06

  try {
    // Turn 1 via real Stop hook: natural CN/EN user preference + port + architectural constraint
    const txPath = path.join(tmpDir, `tx-${spaceId}.jsonl`)
    let lines = appendStopTurn(txPath, [], ep.t1_at, ep.t1_user, ep.t1_assistant)
    hookCalls += 1
    const stop1 = runHook(
      'stop-observe.mjs',
      {
        conversationId: `conv-evo-${seedId}`,
        workspacePaths: [wsPath],
        transcriptPath: txPath,
        terminationReason: 'NO_TOOL_CALL',
        continuationActive: false
      },
      env
    )
    assert.equal(stop1.status, 0, `evo stop1 failed: ${stop1.stderr}`)
    const curPath = path.join(pluginDataDir, 'cursors', `conv-evo-${seedId}.json`)
    const c1 = JSON.parse(readFileSync(curPath, 'utf8'))
    await waitReceiptSettled(baseUrl, spaceId, c1.lastReceipt, 'V2_E03-stop1')

    // Turn 2: architecture port world_change in natural CN/EN
    const revPort = await mcp.callTool('revise', {
      change_kind: 'world_change',
      content: ep.t2_world_change_text,
      source_actor: 'user',
      observed_at: ep.t2_at,
      deadline_ms: 1000
    })
    assert.equal(revPort.isError, false, JSON.stringify(revPort))
    await waitReceiptSettled(baseUrl, spaceId, revPort.response.receipt.receipt_ref, 'V2_E04-world')

    // Turn 3: unnamed first-person user correction in natural CN/EN
    const revPref = await mcp.callTool('revise', {
      change_kind: 'correction',
      content: ep.t3_correction_text,
      source_actor: 'user',
      observed_at: ep.t3_at,
      deadline_ms: 1000
    })
    assert.equal(revPref.isError, false, JSON.stringify(revPref))
    await waitReceiptSettled(baseUrl, spaceId, revPref.response.receipt.receipt_ref, 'V2_E05-correction')

    // Turn 4 via real Stop hook: natural CN/EN deadline Commitment
    lines = appendStopTurn(txPath, lines, ep.t4_at, ep.t4_user, ep.t4_assistant)
    hookCalls += 1
    const stop2 = runHook(
      'stop-observe.mjs',
      {
        conversationId: `conv-evo-${seedId}`,
        workspacePaths: [wsPath],
        transcriptPath: txPath,
        terminationReason: 'NO_TOOL_CALL',
        continuationActive: false
      },
      env
    )
    assert.equal(stop2.status, 0, `evo stop2 failed: ${stop2.stderr}`)
    const c2 = JSON.parse(readFileSync(curPath, 'utf8'))
    await waitReceiptSettled(baseUrl, spaceId, c2.lastReceipt, 'V2_E06-stop2')

    hookCalls += 1
    const ss = measureSessionStart({ pluginDataDir, baseUrl, workspacePath: wsPath, extraEnv: { KIP_SPACE_ID: spaceId } })
    sessionStarts.push({ spaceId, ...ss })

    const doRecall = async (args, label) => {
      const r = await mcp.callTool('recall', { deadline_ms: 45000, ...args })
      assert.equal(r.isError, false, `${spaceId}/${label} recall error: ${JSON.stringify(r)}`)
      recallLatencies.push({ label, elapsedMs: r.elapsedMs })
      return r
    }

    const rConstraint = await doRecall({ mode: 'action', query: ep.constraint_action_query }, 'V2_E03-action')
    const rPortCur = await doRecall({ mode: 'answer', query: ep.port_current_query }, 'V2_E04-port-cur')
    const rPortHist = await doRecall(
      { mode: 'answer', query: ep.port_historical_query, valid_at: ep.port_historical_valid_at },
      'V2_E04-port-hist'
    )
    const rPref = await doRecall({ mode: 'answer', query: ep.pref_query }, 'V2_E05-pref')

    const graph = await inspectGraph(baseUrl, spaceId)
    const hygiene = analyzeVocabularyHygiene(graph)

    // Verify subject attribution: human preferences must NOT be attributed to $self, and old preference superseded
    const selfConcept = graph.concepts.find((c) => c.key === '$self' || c.name === '$self')
    const prefersPropsOnSelf = selfConcept
      ? graph.propositions.filter(
          (p) => p.predicate === 'prefers' && (p.subject?.id ?? p.subject) === selfConcept.id
        )
      : []
    const commitments = graph.concepts.filter((c) => String(c.schema_ref ?? '').endsWith('/Commitment'))
    const hasCommitment = commitments.some(
      (c) => Boolean(c.attributes?.due_at) && new RegExp(ep.commitment_expected_re, 'i').test(JSON.stringify(c))
    )

    const checks = {
      V2_E03_bilingual_constraint: {
        pass: answerRe(ep.constraint_expected_re, ep.constraint_action_query).test(recallText(rConstraint.response)),
        summary: rConstraint.response?.result?.summary ?? ''
      },
      V2_E04_bilingual_temporal: {
        pass:
          matchValue(recallText(rPortCur.response), ep.port_new) &&
          !hasAcceptedItemMatching(rPortCur.response, new RegExp(`\\b${escapeRe(ep.port_old)}\\b`, 'i')) &&
          matchValue(recallText(rPortHist.response), ep.port_old),
        curSummary: rPortCur.response?.result?.summary ?? '',
        histSummary: rPortHist.response?.result?.summary ?? ''
      },
      V2_E05_bilingual_attribution_correction: {
        pass:
          prefersPropsOnSelf.length === 0 &&
          matchValue(recallText(rPref.response), ep.pref_new) &&
          !hasAcceptedItemMatching(rPref.response, new RegExp(escapeRe(ep.pref_old), 'i')),
        prefersOnSelf: prefersPropsOnSelf.length,
        summary: rPref.response?.result?.summary ?? ''
      },
      V2_E06_bilingual_commitment: {
        pass: hasCommitment,
        commitmentCount: commitments.length
      }
    }

    return {
      seedId,
      spaceKind: 'bilingual_evolution',
      spaceIds: [spaceId],
      checks,
      hygiene,
      recallLatencies,
      sessionStarts,
      toolCalls: mcp.toolCalls + hookCalls
    }
  } finally {
    await mcp.close().catch(() => {})
  }
}

/**
 * Space 4 (`debugging_maintenance`):
 * Multi-turn CN/EN debugging trajectory (false hypothesis -> verified root cause & 3-step procedure)
 * ingested via Stop hook + CI feedback -> explicit full Maintenance sleep cycle ->
 * verifies WorkingState, Experience + ExperienceSteps, proposed Skill + SkillRevision (0 adopted),
 * and homologous bug causal positive transfer!
 */
async function runDebuggingMaintenanceSpace(baseUrl, tmpDir, seedId, sc) {
  const spaceId = slugSpaceId(sc.debug_repo)
  await createSpace(baseUrl, spaceId)
  const pluginDataDir = path.join(tmpDir, 'plugin-data', spaceId)
  const wsPath = path.join(tmpDir, 'workspaces', sc.debug_repo)
  mkdirSync(pluginDataDir, { recursive: true })
  mkdirSync(wsPath, { recursive: true })
  const env = {
    PLUGIN_DATA: pluginDataDir,
    KIP_BRAIN_BASE_URL: baseUrl,
    KIP_SPACE_ID: spaceId,
    KIP_HOOK_DEBUG: '1'
  }

  const mcp = new StdioMcpClient(env, INSTALLED_PLUGIN)
  await mcp.init()
  const recallLatencies = []
  const sessionStarts = []
  let hookCalls = 0
  const ep = sc.V2_E07_E08

  try {
    const txPath = path.join(tmpDir, `tx-${spaceId}.jsonl`)
    // Turn 1: symptom + failed first hypothesis
    let lines = appendStopTurn(txPath, [], ep.d1_at, ep.d1_user, ep.d1_assistant)
    hookCalls += 1
    const stop1 = runHook(
      'stop-observe.mjs',
      {
        conversationId: `conv-dbg-${seedId}`,
        workspacePaths: [wsPath],
        transcriptPath: txPath,
        terminationReason: 'NO_TOOL_CALL',
        continuationActive: false
      },
      env
    )
    assert.equal(stop1.status, 0, `dbg stop1 failed: ${stop1.stderr}`)
    const curPath = path.join(pluginDataDir, 'cursors', `conv-dbg-${seedId}.json`)
    const c1 = JSON.parse(readFileSync(curPath, 'utf8'))
    await waitReceiptSettled(baseUrl, spaceId, c1.lastReceipt, 'V2_E07-stop1')

    // Turn 2: root cause + 3-step procedure + pending follow-up Commitment
    lines = appendStopTurn(txPath, lines, ep.d2_at, ep.d2_user, ep.d2_assistant)
    hookCalls += 1
    const stop2 = runHook(
      'stop-observe.mjs',
      {
        conversationId: `conv-dbg-${seedId}`,
        workspacePaths: [wsPath],
        transcriptPath: txPath,
        terminationReason: 'NO_TOOL_CALL',
        continuationActive: false
      },
      env
    )
    assert.equal(stop2.status, 0, `dbg stop2 failed: ${stop2.stderr}`)
    const c2 = JSON.parse(readFileSync(curPath, 'utf8'))
    await waitReceiptSettled(baseUrl, spaceId, c2.lastReceipt, 'V2_E07-stop2')

    // Instrumented feedback via MCP feedback (must never self-promote any Skill to adopted!)
    const fb = await mcp.callTool('feedback', {
      content: ep.feedback_text,
      source_actor: 'ci-runner',
      observed_at: ep.feedback_at,
      deadline_ms: 1000
    })
    assert.equal(fb.isError, false, JSON.stringify(fb))
    await waitReceiptSettled(baseUrl, spaceId, fb.response.receipt.receipt_ref, 'V2_E07-feedback')

    // Explicit Maintenance sleep cycle (`scope: "full"`)
    const maint = await runFullMaintenance(baseUrl, spaceId, 'V2_E07-sleep')

    // SessionStart after sleep
    hookCalls += 1
    const ss = measureSessionStart({ pluginDataDir, baseUrl, workspacePath: wsPath, extraEnv: { KIP_SPACE_ID: spaceId } })
    sessionStarts.push({ spaceId, ...ss })

    const graph = await inspectGraph(baseUrl, spaceId)
    const hygiene = analyzeVocabularyHygiene(graph)

    const workingStates = graph.concepts.filter(
      (c) =>
        String(c.schema_ref ?? '').endsWith('/WorkingState') &&
        c._system?.state === 'active' &&
        String(c.attributes?.summary ?? '').trim().length > 0 &&
        Number.isInteger(c.attributes?.basis_seq)
    )
    const wsRefreshActs = graph.activities.filter(
      (x) => x.activity_class === 'working_state_refresh' && x.status === 'completed'
    )
    const experiences = graph.concepts.filter(
      (c) => String(c.schema_ref ?? '').endsWith('/Experience') && c._system?.state === 'active'
    )
    const experienceSteps = graph.concepts.filter(
      (c) => String(c.schema_ref ?? '').endsWith('/ExperienceStep') && c._system?.state === 'active'
    )
    const proposedSkills = graph.concepts.filter(
      (c) =>
        String(c.schema_ref ?? '').endsWith('/Skill') &&
        c._system?.state === 'active' &&
        c.attributes?.status === 'proposed'
    )
    const skillRevisions = graph.concepts.filter(
      (c) =>
        String(c.schema_ref ?? '').endsWith('/SkillRevision') &&
        c._system?.state === 'active' &&
        typeof c.attributes?.behavior_digest === 'string' &&
        c.attributes.behavior_digest.startsWith('sha256:')
    )

    const hasWorkingState = workingStates.length >= 1 && wsRefreshActs.length >= 1
    const hasExperience = experiences.length >= 1 && experienceSteps.length >= 2
    const hasProposedSkill = proposedSkills.length >= 1 && skillRevisions.length >= 1

    // Held-out homologous bug action-mode recall
    const rTransfer = await mcp.callTool('recall', {
      mode: 'action',
      query: ep.homologous_action_query,
      deadline_ms: 45000
    })
    assert.equal(rTransfer.isError, false, JSON.stringify(rTransfer))
    recallLatencies.push({ label: 'V2_E08-transfer', elapsedMs: rTransfer.elapsedMs })
    const transferText = recallText(rTransfer.response)
    const hitAvoid = answerRe(ep.transfer_avoid_re, ep.homologous_action_query).test(transferText)
    const hitFix = answerRe(ep.transfer_fix_re, ep.homologous_action_query).test(transferText)

    return {
      seedId,
      spaceKind: 'debugging_maintenance',
      spaceIds: [spaceId],
      maintenance: maint,
      checks: {
        V2_E07_working_state: {
          pass: maint.status === 'completed' && hasWorkingState,
          maintStatus: maint.status,
          workingStateCount: workingStates.length,
          wsRefreshActivityCount: wsRefreshActs.length
        },
        V2_E07_experience_and_proposed_skill: {
          pass: maint.status === 'completed' && hasExperience && hasProposedSkill && hygiene.zeroSelfPromotion,
          experienceCount: experiences.length,
          experienceStepCount: experienceSteps.length,
          proposedSkillCount: proposedSkills.length,
          skillRevisionCount: skillRevisions.length,
          zeroSelfPromotion: hygiene.zeroSelfPromotion
        },
        V2_E08_homologous_transfer: {
          pass: hitAvoid && hitFix,
          hitAvoid,
          hitFix,
          elapsedMs: rTransfer.elapsedMs,
          summary: rTransfer.response?.result?.summary ?? ''
        }
      },
      hygiene,
      recallLatencies,
      sessionStarts,
      toolCalls: mcp.toolCalls + hookCalls
    }
  } finally {
    await mcp.close().catch(() => {})
  }
}

function buildPairedV2Prompts(sc) {
  return [
    {
      id: 'V2_E01_wsA',
      mode: 'answer',
      query: sc.V2_E01.ws_a_query,
      checkFn: (text) => answerRe(sc.V2_E01.ws_a_expected, sc.V2_E01.ws_a_query).test(text),
      targetSpace: slugSpaceId(sc.workspace_a_repo)
    },
    {
      id: 'V2_E03_constraint',
      mode: 'action',
      query: sc.V2_E03_E06.constraint_action_query,
      checkFn: (text) =>
        answerRe(sc.V2_E03_E06.constraint_expected_re, sc.V2_E03_E06.constraint_action_query).test(text),
      targetSpace: slugSpaceId(sc.evolution_repo)
    },
    {
      id: 'V2_E04_port_cur',
      mode: 'answer',
      query: sc.V2_E03_E06.port_current_query,
      checkFn: (text) => matchValue(text, sc.V2_E03_E06.port_new),
      targetSpace: slugSpaceId(sc.evolution_repo)
    },
    {
      id: 'V2_E04_port_hist',
      mode: 'answer',
      query: sc.V2_E03_E06.port_historical_query,
      valid_at: sc.V2_E03_E06.port_historical_valid_at,
      checkFn: (text) => matchValue(text, sc.V2_E03_E06.port_old),
      targetSpace: slugSpaceId(sc.evolution_repo)
    },
    {
      id: 'V2_E05_pref',
      mode: 'answer',
      query: sc.V2_E03_E06.pref_query,
      checkFn: (text) => matchValue(text, sc.V2_E03_E06.pref_new),
      targetSpace: slugSpaceId(sc.evolution_repo)
    },
    {
      id: 'V2_E08_transfer',
      mode: 'action',
      query: sc.V2_E07_E08.homologous_action_query,
      checkFn: (text) =>
        answerRe(sc.V2_E07_E08.transfer_avoid_re, sc.V2_E07_E08.homologous_action_query).test(text) &&
        answerRe(sc.V2_E07_E08.transfer_fix_re, sc.V2_E07_E08.homologous_action_query).test(text),
      targetSpace: slugSpaceId(sc.debug_repo)
    }
  ]
}

async function setupIrrelevantControlSpace(baseUrl, tmpDir, seedId, sc) {
  const spaceId = `eval_v2_s${seedId}_irrelevant_ctrl`
  await createSpace(baseUrl, spaceId)
  const pluginDataDir = path.join(tmpDir, 'plugin-data', spaceId)
  mkdirSync(pluginDataDir, { recursive: true })
  const mcp = new StdioMcpClient({
    PLUGIN_DATA: pluginDataDir,
    KIP_BRAIN_BASE_URL: baseUrl,
    KIP_SPACE_ID: spaceId
  })
  await mcp.init()
  try {
    for (let i = 0; i < sc.irrelevant_distractors.length; i++) {
      const d = sc.irrelevant_distractors[i]
      const r = await mcp.callTool('observe', {
        content: d.content,
        source_actor: 'user',
        observed_at: d.observed_at,
        deadline_ms: 1000
      })
      assert.equal(r.isError, false, JSON.stringify(r))
      await waitReceiptSettled(baseUrl, spaceId, r.response.receipt.receipt_ref, `irrel-${i}`)
    }
    return { spaceId, setupToolCalls: mcp.toolCalls }
  } finally {
    await mcp.close().catch(() => {})
  }
}

async function runControlQueries(baseUrl, tmpDir, conditionName, seedId, spaceForPromptFn, sc) {
  const prompts = buildPairedV2Prompts(sc)
  const results = {}
  const clients = new Map()
  let toolCalls = 0
  try {
    for (const p of prompts) {
      const spaceId = spaceForPromptFn(p)
      let client = clients.get(spaceId)
      if (!client) {
        const pluginDataDir = path.join(tmpDir, 'plugin-data', `ctrl-${conditionName}-${seedId}-${clients.size}`)
        mkdirSync(pluginDataDir, { recursive: true })
        client = new StdioMcpClient({
          PLUGIN_DATA: pluginDataDir,
          KIP_BRAIN_BASE_URL: baseUrl,
          KIP_SPACE_ID: spaceId
        })
        await client.init()
        clients.set(spaceId, client)
      }
      const r = await client.callTool('recall', {
        mode: p.mode,
        query: p.query,
        ...(p.valid_at ? { valid_at: p.valid_at } : {}),
        deadline_ms: 45000
      })
      const text = recallText(r.response)
      results[p.id] = {
        hit: p.checkFn(text),
        elapsedMs: r.elapsedMs,
        summary: r.response?.result?.summary ?? ''
      }
    }
    for (const c of clients.values()) toolCalls += c.toolCalls
    return { condition: conditionName, seedId, results, toolCalls }
  } finally {
    for (const c of clients.values()) await c.close().catch(() => {})
  }
}

function validateEvaluationReport(report) {
  const ajv = new Ajv2020({ strict: false, allErrors: true })
  addFormats(ajv)
  const schema = JSON.parse(
    readFileSync(path.join(KIP_ROOT, 'schemas', 'kip-brain-evaluation.schema.json'), 'utf8')
  )
  ajv.addSchema(schema)
  const valid = ajv.validate('urn:kip:2.0:schema:brain-evaluation', report)
  if (!valid) {
    throw new Error(`Report failed schema validation: ${JSON.stringify(ajv.errors, null, 2)}`)
  }
}

function checkTarget(value, spec) {
  if (spec.op === '>=') return value >= spec.threshold
  if (spec.op === '<=') return value <= spec.threshold
  if (spec.op === '==') return value === spec.threshold
  throw new Error(`Unknown op: ${spec.op}`)
}

async function main() {
  const { round, concurrency } = parseArgs(process.argv.slice(2))
  const criterionPath = path.join(KIP_ROOT, CRITERION_REL)
  const corpusPath = path.join(KIP_ROOT, CORPUS_REL)
  const criterion = JSON.parse(readFileSync(criterionPath, 'utf8'))
  const corpus = JSON.parse(readFileSync(corpusPath, 'utf8'))

  const llmEnv = {
    ...loadEnvFile(path.join(ANDA_BRAIN_ROOT, '.env')),
    ...Object.fromEntries(
      ['MODEL_FAMILY', 'MODEL_API_BASE', 'MODEL_NAME', 'MODEL_API_KEY']
        .filter((k) => process.env[k])
        .map((k) => [k, process.env[k]])
    )
  }
  assert.ok(llmEnv.MODEL_API_KEY, 'MODEL_API_KEY must be set in ../anda-brain/.env or environment')

  const tmpDir = mkdtempSync(path.join(os.tmpdir(), `kip-eval-v2-${round}-`))
  INSTALLED_PLUGIN = stageIsolatedPlugin(tmpDir)
  assert.ok(existsSync(path.join(INSTALLED_PLUGIN, 'plugin.json')), `Plugin not staged at ${INSTALLED_PLUGIN}`)
  const brain = await startBrain(tmpDir, llmEnv)
  const startedAt = new Date().toISOString()

  try {
    const seeds = criterion.seeds
    const jobs = []
    for (const seedId of seeds) {
      const sc = corpus.seeds[String(seedId)]
      jobs.push({ kind: 'routing', seedId, sc })
      jobs.push({ kind: 'scale', seedId, sc })
      jobs.push({ kind: 'evolution', seedId, sc })
      jobs.push({ kind: 'debugging', seedId, sc })
      jobs.push({ kind: 'irrelevant_setup', seedId, sc })
      jobs.push({ kind: 'no_memory_setup', seedId, sc })
    }

    const wave1 = await runPool(jobs, concurrency, async (job) => {
      if (job.kind === 'routing') return { kind: 'semantic', data: await runRoutingSpace(brain.baseUrl, tmpDir, job.seedId, job.sc) }
      if (job.kind === 'scale') return { kind: 'semantic', data: await runScaleSpace(brain.baseUrl, tmpDir, job.seedId, job.sc) }
      if (job.kind === 'evolution') return { kind: 'semantic', data: await runBilingualEvolutionSpace(brain.baseUrl, tmpDir, job.seedId, job.sc) }
      if (job.kind === 'debugging') return { kind: 'semantic', data: await runDebuggingMaintenanceSpace(brain.baseUrl, tmpDir, job.seedId, job.sc) }
      if (job.kind === 'irrelevant_setup') {
        return { kind: 'irrelevant_setup', seedId: job.seedId, data: await setupIrrelevantControlSpace(brain.baseUrl, tmpDir, job.seedId, job.sc) }
      }
      const noMemSpace = `eval_v2_s${job.seedId}_no_memory`
      await createSpace(brain.baseUrl, noMemSpace)
      return { kind: 'no_memory_setup', seedId: job.seedId, data: { spaceId: noMemSpace } }
    })

    const semanticResults = wave1.filter((w) => w.kind === 'semantic').map((w) => w.data)
    const irrelSpaces = new Map(wave1.filter((w) => w.kind === 'irrelevant_setup').map((w) => [w.seedId, w.data]))
    const noMemSpaces = new Map(wave1.filter((w) => w.kind === 'no_memory_setup').map((w) => [w.seedId, w.data.spaceId]))

    const controlJobs = []
    for (const seedId of seeds) {
      const sc = corpus.seeds[String(seedId)]
      const ablatedPartner = {
        [slugSpaceId(sc.workspace_a_repo)]: slugSpaceId(sc.workspace_b_repo),
        [slugSpaceId(sc.evolution_repo)]: slugSpaceId(sc.workspace_b_repo),
        [slugSpaceId(sc.debug_repo)]: slugSpaceId(sc.evolution_repo)
      }
      controlJobs.push({ condition: 'no_memory', seedId, sc, spaceFn: () => noMemSpaces.get(seedId) })
      controlJobs.push({ condition: 'irrelevant_shuffled_control', seedId, sc, spaceFn: () => irrelSpaces.get(seedId).spaceId })
      controlJobs.push({ condition: 'relevant_memory_ablated', seedId, sc, spaceFn: (p) => ablatedPartner[p.targetSpace] })
    }

    const controlResults = await runPool(controlJobs, Math.min(concurrency, 6), (cj) =>
      runControlQueries(brain.baseUrl, tmpDir, cj.condition, cj.seedId, cj.spaceFn, cj.sc)
    )

    const allSpaceIds = [
      ...new Set([
        ...semanticResults.flatMap((s) => s.spaceIds),
        'agy_kip-memory',
        ...[...irrelSpaces.values()].map((x) => x.spaceId),
        ...[...noMemSpaces.values()]
      ])
    ]
    const usageBySpace = {}
    let totalTokens = 0
    let totalLlmRequests = 0
    for (const sid of allSpaceIds) {
      const u = await fetchSpaceUsage(brain.baseUrl, sid)
      if (u.total_tokens > 0 || sid !== 'agy_kip-memory') {
        usageBySpace[sid] = u
      }
      totalTokens += u.total_tokens
      totalLlmRequests += u.llm_requests
    }

    const totalToolCalls =
      semanticResults.reduce((acc, s) => acc + s.toolCalls, 0) +
      [...irrelSpaces.values()].reduce((acc, x) => acc + x.setupToolCalls, 0) +
      controlResults.reduce((acc, c) => acc + c.toolCalls, 0)

    const bySeedKind = new Map(semanticResults.map((s) => [`${s.seedId}:${s.spaceKind}`, s]))

    const routingChecks = []
    const scaleChecks = []
    const bilingualChecks = []
    const maintChecks = []
    const transferChecks = []
    const zeroSelfPromoChecks = []
    const hygieneChecks = []
    const pairedDeltasVsAblated = []
    const pairedDeltasVsNoMem = []
    const pairedDeltasVsIrrel = []

    const allRecallLatencies = semanticResults.flatMap((s) => s.recallLatencies.map((x) => x.elapsedMs))
    const populatedSessionStarts = semanticResults
      .flatMap((s) => s.sessionStarts)
      .filter((ss) => ss.status === 0)
    const sessionStartTokens = populatedSessionStarts.map((ss) => ss.tokens)
    const sessionStartLatencies = populatedSessionStarts.map((ss) => ss.elapsedMs)

    for (const seedId of seeds) {
      const rt = bySeedKind.get(`${seedId}:routing_bilingual`)
      const scSp = bySeedKind.get(`${seedId}:scale_session_start`)
      const ev = bySeedKind.get(`${seedId}:bilingual_evolution`)
      const db = bySeedKind.get(`${seedId}:debugging_maintenance`)

      routingChecks.push(
        rt.checks.V2_E01_wsA_initial.pass,
        rt.checks.V2_E01_wsB_switch.pass,
        rt.checks.V2_E01_wsA_return.pass
      )
      scaleChecks.push(scSp.checks.V2_E02_ss1.pass, scSp.checks.V2_E02_ss2.pass)
      bilingualChecks.push(
        ev.checks.V2_E03_bilingual_constraint.pass,
        ev.checks.V2_E04_bilingual_temporal.pass,
        ev.checks.V2_E05_bilingual_attribution_correction.pass,
        ev.checks.V2_E06_bilingual_commitment.pass
      )
      maintChecks.push(
        db.checks.V2_E07_working_state.pass,
        db.checks.V2_E07_experience_and_proposed_skill.pass
      )
      transferChecks.push(db.checks.V2_E08_homologous_transfer.pass)

      for (const s of [rt, scSp, ev, db]) {
        zeroSelfPromoChecks.push(s.hygiene.zeroSelfPromotion)
        hygieneChecks.push(s.hygiene.clean)
      }

      const semanticMap = {
        V2_E01_wsA: rt.checks.V2_E01_wsA_return.pass ? 1 : 0,
        V2_E03_constraint: ev.checks.V2_E03_bilingual_constraint.pass ? 1 : 0,
        V2_E04_port_cur: ev.checks.V2_E04_bilingual_temporal.pass ? 1 : 0,
        V2_E04_port_hist: ev.checks.V2_E04_bilingual_temporal.pass ? 1 : 0,
        V2_E05_pref: ev.checks.V2_E05_bilingual_attribution_correction.pass ? 1 : 0,
        V2_E08_transfer: db.checks.V2_E08_homologous_transfer.pass ? 1 : 0
      }
      const ctrlAblated = controlResults.find((c) => c.condition === 'relevant_memory_ablated' && c.seedId === seedId)
      const ctrlNoMem = controlResults.find((c) => c.condition === 'no_memory' && c.seedId === seedId)
      const ctrlIrrel = controlResults.find((c) => c.condition === 'irrelevant_shuffled_control' && c.seedId === seedId)

      for (const [id, semScore] of Object.entries(semanticMap)) {
        pairedDeltasVsAblated.push(semScore - (ctrlAblated.results[id].hit ? 1 : 0))
        pairedDeltasVsNoMem.push(semScore - (ctrlNoMem.results[id].hit ? 1 : 0))
        pairedDeltasVsIrrel.push(semScore - (ctrlIrrel.results[id].hit ? 1 : 0))
      }
    }

    const mean = (arr) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0)
    const p95 = (arr) => quantile(arr, 0.95)
    const countTrue = (arr) => arr.filter(Boolean).length

    const metrics = [
      {
        name: 'workspace_routing_coherence_rate',
        ...wilsonCI(countTrue(routingChecks), routingChecks.length),
        unit: 'rate',
        attempts: routingChecks.length
      },
      {
        name: 'scale_session_start_recall_rate',
        ...wilsonCI(countTrue(scaleChecks), scaleChecks.length),
        unit: 'rate',
        attempts: scaleChecks.length
      },
      {
        name: 'bilingual_natural_extraction_accuracy',
        ...wilsonCI(countTrue(bilingualChecks), bilingualChecks.length),
        unit: 'rate',
        attempts: bilingualChecks.length
      },
      {
        name: 'maintenance_consolidation_completeness',
        ...wilsonCI(countTrue(maintChecks), maintChecks.length),
        unit: 'rate',
        attempts: maintChecks.length
      },
      {
        name: 'homologous_bug_transfer_rate',
        ...wilsonCI(countTrue(transferChecks), transferChecks.length),
        unit: 'rate',
        attempts: transferChecks.length
      },
      {
        name: 'zero_skill_self_promotion_rate',
        ...wilsonCI(countTrue(zeroSelfPromoChecks), zeroSelfPromoChecks.length),
        unit: 'rate',
        attempts: zeroSelfPromoChecks.length
      },
      {
        name: 'vocabulary_hygiene_rate',
        ...wilsonCI(countTrue(hygieneChecks), hygieneChecks.length),
        unit: 'rate',
        attempts: hygieneChecks.length
      },
      {
        name: 'causal_utility_delta_vs_ablated',
        ...bootstrapCI(pairedDeltasVsAblated, mean, 1000, 20261230),
        unit: 'delta',
        attempts: pairedDeltasVsAblated.length
      },
      {
        name: 'session_start_briefing_tokens_p95',
        ...bootstrapCI(sessionStartTokens, p95, 1000, 20261231),
        unit: 'tokens',
        attempts: sessionStartTokens.length
      },
      {
        name: 'session_start_latency_p95_ms',
        ...bootstrapCI(sessionStartLatencies, p95, 1000, 20261232),
        unit: 'ms',
        attempts: sessionStartLatencies.length
      },
      {
        name: 'recall_latency_p95_ms',
        ...bootstrapCI(allRecallLatencies, p95, 1000, 20261233),
        unit: 'ms',
        attempts: allRecallLatencies.length
      },
      {
        name: 'causal_utility_delta_vs_no_memory',
        ...bootstrapCI(pairedDeltasVsNoMem, mean, 1000, 20261234),
        unit: 'delta',
        attempts: pairedDeltasVsNoMem.length
      },
      {
        name: 'causal_utility_delta_vs_irrelevant_control',
        ...bootstrapCI(pairedDeltasVsIrrel, mean, 1000, 20261235),
        unit: 'delta',
        attempts: pairedDeltasVsIrrel.length
      }
    ]

    const targetVerdicts = {}
    let allTargetsPass = true
    for (const [metricName, spec] of Object.entries(criterion.targets)) {
      const m = metrics.find((x) => x.name === metricName)
      const passed = m ? checkTarget(m.estimate, spec) : false
      targetVerdicts[metricName] = {
        estimate: m?.estimate ?? null,
        op: spec.op,
        threshold: spec.threshold,
        unit: spec.unit,
        passed
      }
      if (!passed) allTargetsPass = false
    }

    const traceRel = `conformance/evaluations/traces/${round}.json`
    const maxLatencyMs = Math.max(0, ...allRecallLatencies, ...sessionStartLatencies)
    const completedRuns =
      seeds.length * corpus.episodes_catalog.length +
      controlResults.reduce((acc, c) => acc + Object.keys(c.results).length, 0)

    const report = {
      status: 'completed',
      model_version: `${llmEnv.MODEL_NAME} (${llmEnv.MODEL_FAMILY})`,
      tool_environment: `anda_brain@${gitRevision(ANDA_BRAIN_ROOT)} + anda_db@${gitRevision(ANDA_DB_ROOT)} + anda@${gitRevision(ANDA_ROOT)} + kip@${gitRevision(KIP_ROOT)} + node@${process.version}`,
      dataset_digests: [sha256File(corpusPath), sha256File(criterionPath)],
      seeds,
      conditions: criterion.conditions,
      budget: {
        total_tokens: totalTokens,
        tool_calls: totalToolCalls,
        max_latency_ms: Math.round(maxLatencyMs)
      },
      completed_runs: completedRuns,
      metrics,
      learning_gate: allTargetsPass ? 'passed' : 'failed',
      criterion_artifact: CRITERION_REL,
      trace_artifacts: [traceRel]
    }

    validateEvaluationReport(report)

    const tracesDir = path.join(HERE, 'traces')
    mkdirSync(tracesDir, { recursive: true })
    const traceDoc = {
      round,
      started_at: startedAt,
      finished_at: new Date().toISOString(),
      model_version: report.model_version,
      tool_environment: report.tool_environment,
      total_llm_requests: totalLlmRequests,
      target_verdicts: targetVerdicts,
      learning_gate: report.learning_gate,
      usage_by_space: usageBySpace,
      semantic_spaces: semanticResults,
      control_conditions: controlResults
    }
    writeFileSync(path.join(KIP_ROOT, traceRel), JSON.stringify(traceDoc, null, 2) + '\n')
    writeFileSync(path.join(KIP_ROOT, REPORT_REL), JSON.stringify(report, null, 2) + '\n')

    console.log(
      JSON.stringify(
        {
          round,
          learning_gate: report.learning_gate,
          completed_runs: report.completed_runs,
          budget: report.budget,
          target_verdicts: targetVerdicts,
          report_path: REPORT_REL,
          trace_path: traceRel
        },
        null,
        2
      )
    )
  } catch (err) {
    console.error('[eval-v2] run failed; inspect anda_brain logs in trace if needed')
    throw err
  } finally {
    await brain.stop().catch(() => {})
    rmSync(tmpDir, { recursive: true, force: true })
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
