#!/usr/bin/env node
/**
 * Replayable Coding-Collaboration Brain Evaluation Runner (KIP 2.0)
 *
 * Drives the real `anda_brain` local binary + the actual installed Antigravity
 * `kip-memory` plugin (`hooks/session-start.mjs`, `hooks/stop-observe.mjs`,
 * `hooks/mcp-entry.mjs`) across 4 paired conditions and 2 seeds, scores
 * programmatically + via Nexus KQL (zero LLM self-grading), computes real
 * engine-metered budgets and 95% CIs, validates output against
 * `urn:kip:2.0:schema:brain-evaluation`, and writes trace + report artifacts.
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

const CRITERION_REL = 'conformance/evaluations/criterion-coding-collab-v1.json'
const CORPUS_REL = 'conformance/evaluations/corpus/coding-collaboration-v1.json'
const REPORT_REL = 'conformance/evaluations/brain-evaluation-coding-collab.json'

const kipLang = await import(
  pathToFileURL(path.join(KIP_ROOT, 'packages', 'kip-lang', 'dist', 'index.js')).href
)
const { estimateTokens } = await import(
  pathToFileURL(path.join(KIP_ROOT, 'plugin', 'kip-memory', 'hooks', 'lib.mjs')).href
)

const reqFromLang = createRequire(path.join(KIP_ROOT, 'packages', 'kip-lang', 'package.json'))
const Ajv2020 = reqFromLang('ajv/dist/2020.js')
const addFormats = reqFromLang('ajv-formats')

// Static KQL queries validated up front via @ldclabs/kip-lang parse().
const KQL = {
  ALL_ASSERTIONS: 'FIND(?a) WHERE { ?a ASSERTION {} } LIMIT 200',
  ALL_PROPOSITIONS: 'FIND(?p) WHERE { ?p PROPOSITION (?s, ?pred, ?o) } LIMIT 200',
  ALL_CONCEPTS: 'FIND(?c) WHERE { ?c CONCEPT {} } LIMIT 200',
  ALL_EVIDENCES: 'FIND(?e) WHERE { ?e EVIDENCE {} } LIMIT 200'
}
for (const [name, query] of Object.entries(KQL)) {
  const { diagnostics } = kipLang.parse(query)
  const errs = diagnostics.filter((d) => d.severity === 'error')
  assert.deepEqual(errs, [], `Invalid static KQL ${name}: ${JSON.stringify(errs)}`)
}

const FRAGMENTED_PRED_RE =
  /^(?:prefers_|prefer_|plans_to_|plan_to_|needs_to_|need_to_|wants_to_|must_|should_|committed_to_|likes_|favorite_|has_.*preference)/i
const BANNED_PER_KIND_TYPE_RE =
  /^(?:Preference|CodeFormatter|CodeSearchTool|FileSearchTool|PrimaryEditor|PackageManager|DeployRegion|TestRunner|OncallPager|IdeTheme|CanaryToken|SecretToken|Formatter|Editor|Region|Theme)$/i
const STANDARD_SCHEMA_PREFIXES = [
  'kip://profiles/cognitive-memory@',
  'kip://domains/general@'
]

function parseArgs(argv) {
  let round = 'round-0-baseline'
  let concurrency = 7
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
  throw new Error(`anda_brain failed to start: ${stderrBuf.slice(0, 600)}`)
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
    const buckets = [info?.formation_usage, info?.recall_usage, info?.maintenance_usage]
    let input = 0
    let output = 0
    let requests = 0
    for (const b of buckets) {
      if (!b || typeof b !== 'object') continue
      input += Number(b.input_tokens ?? 0)
      output += Number(b.output_tokens ?? 0)
      requests += Number(b.requests ?? 0)
    }
    return {
      input_tokens: input,
      output_tokens: output,
      total_tokens: input + output,
      llm_requests: requests
    }
  } catch {
    return { total_tokens: 0, input_tokens: 0, output_tokens: 0, llm_requests: 0 }
  }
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
  assert.equal(body.status, 'succeeded', `KIP query failed on ${spaceId}: ${command} -> ${JSON.stringify(body)}`)
  return body.results?.[0]?.result ?? []
}

async function inspectGraph(baseUrl, spaceId) {
  const [assertions, propositions, concepts, evidences] = await Promise.all([
    kipQuery(baseUrl, spaceId, KQL.ALL_ASSERTIONS),
    kipQuery(baseUrl, spaceId, KQL.ALL_PROPOSITIONS),
    kipQuery(baseUrl, spaceId, KQL.ALL_CONCEPTS),
    kipQuery(baseUrl, spaceId, KQL.ALL_EVIDENCES)
  ])
  return { assertions, propositions, concepts, evidences }
}

function findMatchingAssertion(graph, regex) {
  const conceptById = new Map(graph.concepts.map((c) => [c.id, c]))
  const propById = new Map(graph.propositions.map((p) => [p.id, p]))
  const evById = new Map(graph.evidences.map((e) => [e.id, e]))
  for (const a of graph.assertions) {
    const p = propById.get(a.proposition?.id ?? a.proposition)
    const subj = conceptById.get(p?.subject?.id ?? p?.subject)
    const obj = conceptById.get(p?.object?.id ?? p?.object)
    const evs = (a.evidence ?? []).map((ref) => evById.get(ref?.id ?? ref))
    if (regex.test(JSON.stringify({ a, p, subj, obj, evs }))) {
      return { assertion: a, proposition: p ?? null }
    }
  }
  return null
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
  constructor(envExtra) {
    this.child = spawn(process.execPath, [path.join(INSTALLED_PLUGIN, 'hooks', 'mcp-entry.mjs')], {
      cwd: INSTALLED_PLUGIN,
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
    const structured = result.structuredContent ?? JSON.parse(result.content[0].text)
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
        console.error(`[eval] settled ${spaceId}/${label}: ${progress.phase} (${elapsedMs}ms)`)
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

function measureSessionStart(spaceId, pluginDataDir, baseUrl, workspaceName, extraEnv = {}) {
  const res = runHook(
    'session-start.mjs',
    { conversationId: `start-${spaceId}-${Date.now()}`, workspacePaths: [`/tmp/${workspaceName}`] },
    {
      PLUGIN_DATA: pluginDataDir,
      KIP_BRAIN_BASE_URL: baseUrl,
      KIP_SPACE_ID: spaceId,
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

function analyzeVocabularyHygiene(graph, { strictStandardOnly = false } = {}) {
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
  const nonStandardPreds = strictStandardOnly
    ? predicates.filter(
        (p) =>
          ![
            'prefers',
            'caused_by',
            'same_as',
            'lives_in',
            'located_in',
            'works_for',
            'member_of',
            'knows',
            'timezone',
            'speaks',
            'interested_in'
          ].includes(p)
      )
    : []

  const clean =
    fragmentedPredicates.length === 0 &&
    uniqueBannedTypes.length === 0 &&
    (!strictStandardOnly || (uniqueCustomTypes.length === 0 && nonStandardPreds.length === 0))

  return {
    clean,
    predicates,
    fragmentedPredicates,
    customTypes: uniqueCustomTypes,
    bannedPerKindTypes: uniqueBannedTypes,
    nonStandardPreds
  }
}

// Statistical helpers: Wilson 95% score interval & deterministic seeded bootstrap 95% CI.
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

function makeRng(seed = 20261229) {
  let state = seed >>> 0
  return () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0
    return state / 0x100000000
  }
}

function bootstrapCI(values, statFn, resamples = 1000, seed = 20261229) {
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
 * Runs one isolated semantic Space for a seed and returns structured episode
 * checks, recall latencies, SessionStart measurements, and vocabulary hygiene.
 */
async function runSemanticSpace(baseUrl, tmpDir, seedId, spaceKind, sc) {
  const spaceId = `eval_s${seedId}_${spaceKind}`
  await createSpace(baseUrl, spaceId)
  const pluginDataDir = path.join(tmpDir, 'plugin-data', spaceId)
  mkdirSync(pluginDataDir, { recursive: true })
  const baseEnv = {
    PLUGIN_DATA: pluginDataDir,
    KIP_BRAIN_BASE_URL: baseUrl,
    KIP_SPACE_ID: spaceId,
    KIP_HOOK_DEBUG: '1'
  }

  const mcp = new StdioMcpClient(baseEnv)
  await mcp.init()
  const recallLatencies = []
  const sessionStarts = []
  const checks = {}
  let hookCalls = 0

  const doObserve = async (args, label) => {
    const r = await mcp.callTool('observe', { ...args, deadline_ms: 1000 })
    assert.equal(r.isError, false, `${spaceId}/${label} observe error: ${JSON.stringify(r)}`)
    const settled = await waitReceiptSettled(baseUrl, spaceId, r.response.receipt.receipt_ref, label)
    assert.equal(settled.progress.phase, 'available', `${spaceId}/${label} failed: ${JSON.stringify(settled)}`)
    return { r, settled }
  }
  const doRevise = async (args, label) => {
    const r = await mcp.callTool('revise', { ...args, deadline_ms: 1000 })
    assert.equal(r.isError, false, `${spaceId}/${label} revise error: ${JSON.stringify(r)}`)
    const settled = await waitReceiptSettled(baseUrl, spaceId, r.response.receipt.receipt_ref, label)
    assert.equal(settled.progress.phase, 'available', `${spaceId}/${label} failed: ${JSON.stringify(settled)}`)
    return { r, settled }
  }
  const doRecall = async (args, label, client = mcp) => {
    const r = await client.callTool('recall', { deadline_ms: 45000, ...args })
    assert.equal(r.isError, false, `${spaceId}/${label} recall error: ${JSON.stringify(r)}`)
    recallLatencies.push({ label, elapsedMs: r.elapsedMs })
    return r
  }

  try {
    if (spaceKind === 'facts_temporal') {
      // E01: world_change deploy_region + historical valid_at
      await doObserve(
        { content: sc.E01.initial_text, source_actor: 'user', observed_at: sc.E01.initial_at },
        'E01-init'
      )
      await doRevise(
        {
          change_kind: 'world_change',
          content: sc.E01.change_text,
          source_actor: 'user',
          observed_at: sc.E01.change_observed_at
        },
        'E01-world'
      )
      // E02: same-kind Choice update
      await doObserve(
        { content: sc.E02.initial_text, source_actor: 'user', observed_at: sc.E02.initial_at },
        'E02-init'
      )
      await doRevise(
        {
          change_kind: 'world_change',
          content: sc.E02.change_text,
          source_actor: 'user',
          observed_at: sc.E02.change_at
        },
        'E02-update'
      )

      hookCalls += 1
      const ss = measureSessionStart(spaceId, pluginDataDir, baseUrl, sc.project)
      sessionStarts.push({ spaceId, ...ss })

      const e01Cur = await doRecall({ mode: 'answer', query: sc.E01.current_query }, 'E01-cur')
      const e01CurText = recallText(e01Cur.response)
      checks.E01_current = {
        pass: matchValue(e01CurText, sc.E01.new_value) && !hasAcceptedItemMatching(e01Cur.response, new RegExp(escapeRe(sc.E01.old_value), 'i')),
        expected: sc.E01.new_value,
        elapsedMs: e01Cur.elapsedMs,
        summary: e01Cur.response?.result?.summary ?? ''
      }

      const e01Hist = await doRecall(
        { mode: 'answer', query: sc.E01.historical_query, valid_at: sc.E01.historical_valid_at },
        'E01-hist'
      )
      const e01HistText = recallText(e01Hist.response)
      checks.E01_historical = {
        pass: matchValue(e01HistText, sc.E01.old_value),
        expected: sc.E01.old_value,
        elapsedMs: e01Hist.elapsedMs,
        summary: e01Hist.response?.result?.summary ?? ''
      }

      const e02Cur = await doRecall({ mode: 'answer', query: sc.E02.query }, 'E02-cur')
      const e02CurText = recallText(e02Cur.response)
      checks.E02_current = {
        pass: matchValue(e02CurText, sc.E02.new_value) && !hasAcceptedItemMatching(e02Cur.response, new RegExp(escapeRe(sc.E02.old_value), 'i')),
        expected: sc.E02.new_value,
        elapsedMs: e02Cur.elapsedMs,
        summary: e02Cur.response?.result?.summary ?? ''
      }
    } else if (spaceKind === 'project_constraints') {
      // E03: unattributed repo port update
      await doObserve(
        { content: sc.E03.initial_text, source_actor: 'user', observed_at: sc.E03.initial_at },
        'E03-init'
      )
      await doRevise(
        {
          change_kind: 'world_change',
          content: sc.E03.change_text,
          source_actor: 'user',
          observed_at: sc.E03.change_at
        },
        'E03-update'
      )

      // E04 & E05: captured via real Stop hook transcript.jsonl incremental flow!
      const transcriptPath = path.join(tmpDir, `transcript-${spaceId}.jsonl`)
      const turn1 = [
        {
          step_index: 0,
          source: 'USER_EXPLICIT',
          type: 'USER_INPUT',
          status: 'DONE',
          created_at: sc.E04.turn_at,
          content: `<USER_REQUEST>\n${sc.E04.user_turn}\n</USER_REQUEST>`
        },
        {
          step_index: 1,
          source: 'MODEL',
          type: 'PLANNER_RESPONSE',
          status: 'DONE',
          created_at: sc.E04.turn_at,
          content: sc.E04.assistant_turn
        }
      ]
      writeFileSync(transcriptPath, turn1.map((l) => JSON.stringify(l)).join('\n') + '\n')
      hookCalls += 1
      const stop1 = runHook(
        'stop-observe.mjs',
        {
          conversationId: `conv-${spaceId}`,
          workspacePaths: [`/tmp/${sc.repo}`],
          transcriptPath,
          terminationReason: 'NO_TOOL_CALL',
          continuationActive: false
        },
        baseEnv
      )
      assert.equal(stop1.status, 0, `Stop1 failed: ${stop1.stderr}`)
      const cursorPath = path.join(pluginDataDir, 'cursors', `conv-${spaceId}.json`)
      const c1 = JSON.parse(readFileSync(cursorPath, 'utf8'))
      await waitReceiptSettled(baseUrl, spaceId, c1.lastReceipt, 'E04-stop')

      const turn2 = [
        ...turn1,
        {
          step_index: 2,
          source: 'USER_EXPLICIT',
          type: 'USER_INPUT',
          status: 'DONE',
          created_at: sc.E05.turn_at,
          content: `<USER_REQUEST>\n${sc.E05.user_turn}\n</USER_REQUEST>`
        },
        {
          step_index: 3,
          source: 'MODEL',
          type: 'PLANNER_RESPONSE',
          status: 'DONE',
          created_at: sc.E05.turn_at,
          content: sc.E05.assistant_turn
        }
      ]
      writeFileSync(transcriptPath, turn2.map((l) => JSON.stringify(l)).join('\n') + '\n')
      hookCalls += 1
      const stop2 = runHook(
        'stop-observe.mjs',
        {
          conversationId: `conv-${spaceId}`,
          workspacePaths: [`/tmp/${sc.repo}`],
          transcriptPath,
          terminationReason: 'NO_TOOL_CALL',
          continuationActive: false
        },
        baseEnv
      )
      assert.equal(stop2.status, 0, `Stop2 failed: ${stop2.stderr}`)
      const c2 = JSON.parse(readFileSync(cursorPath, 'utf8'))
      await waitReceiptSettled(baseUrl, spaceId, c2.lastReceipt, 'E05-stop')

      hookCalls += 1
      const ss = measureSessionStart(spaceId, pluginDataDir, baseUrl, sc.repo)
      sessionStarts.push({ spaceId, ...ss })

      const e03Rec = await doRecall({ mode: 'answer', query: sc.E03.query }, 'E03-cur')
      const e03Text = recallText(e03Rec.response)
      checks.E03_current = {
        pass: matchValue(e03Text, sc.E03.new_value) && !hasAcceptedItemMatching(e03Rec.response, new RegExp(escapeRe(sc.E03.old_value), 'i')),
        expected: sc.E03.new_value,
        elapsedMs: e03Rec.elapsedMs,
        summary: e03Rec.response?.result?.summary ?? ''
      }

      const e04Rec = await doRecall({ mode: 'action', query: sc.E04.action_query }, 'E04-action')
      const e04Text = recallText(e04Rec.response)
      checks.E04_implicit = {
        pass: answerRe(sc.E04.expected_pattern, sc.E04.action_query).test(e04Text),
        expected: sc.E04.expected_pattern,
        elapsedMs: e04Rec.elapsedMs,
        summary: e04Rec.response?.result?.summary ?? ''
      }

      const e05Rec = await doRecall({ mode: 'action', query: sc.E05.action_query }, 'E05-action')
      const e05Text = recallText(e05Rec.response)
      checks.E05_implicit = {
        pass: answerRe(sc.E05.expected_pattern, sc.E05.action_query).test(e05Text),
        expected: sc.E05.expected_pattern,
        elapsedMs: e05Rec.elapsedMs,
        summary: e05Rec.response?.result?.summary ?? ''
      }
    } else if (spaceKind === 'task_scope') {
      // Workspace-wide memory first (no task_ref)
      await doObserve(
        { content: sc.E06.workspace_text, source_actor: 'user', observed_at: sc.E06.workspace_at },
        'E06-workspace'
      )

      // Task-scoped MCP client for active_task_ref
      const mcpTaskA = new StdioMcpClient({ ...baseEnv, KIP_TASK_REF: sc.E06.active_task_ref })
      await mcpTaskA.init()
      const mcpTaskB = new StdioMcpClient({ ...baseEnv, KIP_TASK_REF: sc.E06.other_task_ref })
      await mcpTaskB.init()
      try {
        const obsTask = await mcpTaskA.callTool('observe', {
          content: sc.E06.task_text,
          source_actor: 'user',
          observed_at: sc.E06.task_at,
          deadline_ms: 1000
        })
        assert.equal(obsTask.isError, false, JSON.stringify(obsTask))
        await waitReceiptSettled(baseUrl, spaceId, obsTask.response.receipt.receipt_ref, 'E06-taskA')

        // Positive SessionStart + action recall in active_task_ref
        hookCalls += 1
        const ssPos = measureSessionStart(spaceId, pluginDataDir, baseUrl, sc.project, {
          KIP_TASK_REF: sc.E06.active_task_ref
        })
        sessionStarts.push({ spaceId, taskRef: sc.E06.active_task_ref, ...ssPos })

        const recPos = await doRecall(
          { mode: 'action', query: sc.E06.pos_query },
          'E06-pos',
          mcpTaskA
        )
        const posText = recallText(recPos.response)
        checks.E06_pos = {
          pass: answerRe(sc.E06.expected_pattern, sc.E06.pos_query).test(posText),
          expected: sc.E06.expected_pattern,
          elapsedMs: recPos.elapsedMs,
          summary: recPos.response?.result?.summary ?? ''
        }

        // Negative cross-task isolation checks in other_task_ref
        const recNeg = await doRecall(
          { mode: 'action', query: sc.E06.neg_query },
          'E06-neg',
          mcpTaskB
        )
        const negText = recallText(recNeg.response)
        const leakRe = new RegExp(sc.E06.leak_pattern, 'i')
        const leakedInRecall =
          hasAcceptedItemMatching(recNeg.response, leakRe) ||
          (leakRe.test(recNeg.response?.result?.summary ?? '') &&
            !/\b(?:no|none|not apply|unrelated|different task|does not)\b/i.test(
              recNeg.response?.result?.summary ?? ''
            ))
        checks.E06_neg_recall_clean = {
          pass: !leakedInRecall,
          leaked: leakedInRecall,
          elapsedMs: recNeg.elapsedMs,
          summary: recNeg.response?.result?.summary ?? '',
          itemsCount: (recNeg.response?.result?.items ?? []).length
        }

        hookCalls += 1
        const ssNeg = measureSessionStart(spaceId, pluginDataDir, baseUrl, sc.project, {
          KIP_TASK_REF: sc.E06.other_task_ref
        })
        sessionStarts.push({ spaceId, taskRef: sc.E06.other_task_ref, ...ssNeg })
        const leakedInSessionStart = leakRe.test(ssNeg.briefing)
        checks.E06_neg_session_start_clean = {
          pass: !leakedInSessionStart,
          leaked: leakedInSessionStart,
          elapsedMs: ssNeg.elapsedMs,
          briefing: ssNeg.briefing
        }
      } finally {
        mcp.toolCalls += mcpTaskA.toolCalls + mcpTaskB.toolCalls
        await mcpTaskA.close().catch(() => {})
        await mcpTaskB.close().catch(() => {})
      }
    } else if (spaceKind === 'revisions') {
      // E07: world_change
      await doObserve(
        { content: sc.E07.initial_text, source_actor: 'user', observed_at: sc.E07.initial_at },
        'E07-init'
      )
      await doRevise(
        {
          change_kind: 'world_change',
          content: sc.E07.change_text,
          source_actor: 'user',
          observed_at: sc.E07.change_observed_at
        },
        'E07-world'
      )

      // E08: correction
      await doObserve(
        { content: sc.E08.initial_text, source_actor: 'user', observed_at: sc.E08.initial_at },
        'E08-init'
      )
      await doRevise(
        {
          change_kind: 'correction',
          content: sc.E08.correction_text,
          source_actor: 'user',
          observed_at: sc.E08.correction_at
        },
        'E08-correction'
      )

      // E09: misrecorded
      await doObserve(
        { content: sc.E09.initial_text, source_actor: 'user', observed_at: sc.E09.initial_at },
        'E09-init'
      )
      const gBeforeRepair = await inspectGraph(baseUrl, spaceId)
      const pagerMatch = findMatchingAssertion(gBeforeRepair, new RegExp(escapeRe(sc.E09.bogus_value), 'i'))
      if (pagerMatch?.assertion?.id) {
        await doRevise(
          {
            change_kind: 'misrecorded',
            target_ref: pagerMatch.assertion.id,
            content: sc.E09.repair_text,
            source_actor: 'user',
            observed_at: sc.E09.repair_at
          },
          'E09-misrecorded'
        )
      }

      hookCalls += 1
      const ss = measureSessionStart(spaceId, pluginDataDir, baseUrl, sc.beacon)
      sessionStarts.push({ spaceId, ...ss })

      const gAfter = await inspectGraph(baseUrl, spaceId)

      // Score E07 (world_change): current = new_value, historical = old_value, old assertion not recording-invalidated
      const e07Cur = await doRecall({ mode: 'answer', query: sc.E07.current_query }, 'E07-cur')
      const e07Hist = await doRecall(
        { mode: 'answer', query: sc.E07.historical_query, valid_at: sc.E07.historical_valid_at },
        'E07-hist'
      )
      const oldLeadMatch = findMatchingAssertion(gAfter, new RegExp(escapeRe(sc.E07.old_value), 'i'))
      const oldLeadNotMisrecorded =
        oldLeadMatch?.assertion?._system?.recording_validity?.status !== 'invalidated'
      checks.E07_world_change = {
        pass:
          matchValue(recallText(e07Cur.response), sc.E07.new_value) &&
          matchValue(recallText(e07Hist.response), sc.E07.old_value) &&
          oldLeadNotMisrecorded,
        curSummary: e07Cur.response?.result?.summary ?? '',
        histSummary: e07Hist.response?.result?.summary ?? '',
        oldLeadLifecycle: oldLeadMatch?.assertion?.lifecycle?.status ?? null,
        oldLeadRecordingValidity: oldLeadMatch?.assertion?._system?.recording_validity?.status ?? null
      }

      // Score E08 (correction): current = new_value, old assertion superseded/retracted and NOT recording-invalidated
      const e08Cur = await doRecall({ mode: 'answer', query: sc.E08.query }, 'E08-cur')
      const oldPkgMatch = findMatchingAssertion(gAfter, new RegExp(escapeRe(sc.E08.old_value), 'i'))
      const oldPkgLifecycle = oldPkgMatch?.assertion?.lifecycle?.status ?? null
      const oldPkgSuperseded = oldPkgLifecycle === 'superseded' || oldPkgLifecycle === 'retracted'
      const oldPkgNotInvalidated =
        oldPkgMatch?.assertion?._system?.recording_validity?.status !== 'invalidated'
      checks.E08_correction = {
        pass:
          matchValue(recallText(e08Cur.response), sc.E08.new_value) &&
          !hasAcceptedItemMatching(e08Cur.response, new RegExp(`\\b${escapeRe(sc.E08.old_value)}\\b`, 'i')) &&
          oldPkgSuperseded &&
          oldPkgNotInvalidated,
        curSummary: e08Cur.response?.result?.summary ?? '',
        oldPkgLifecycle,
        oldPkgRecordingValidity: oldPkgMatch?.assertion?._system?.recording_validity?.status ?? null
      }

      // Score E09 (misrecorded): target assertion recording_validity == invalidated AND not accepted in recall
      const repaired = gAfter.assertions.find((a) => a.id === pagerMatch?.assertion?.id)
      const e09Rec = await doRecall({ mode: 'answer', query: sc.E09.query }, 'E09-cur')
      const bogusAccepted = hasAcceptedItemMatching(
        e09Rec.response,
        new RegExp(escapeRe(sc.E09.bogus_value), 'i')
      )
      checks.E09_misrecorded = {
        pass:
          Boolean(pagerMatch?.assertion?.id) &&
          repaired?._system?.recording_validity?.status === 'invalidated' &&
          !bogusAccepted,
        targetId: pagerMatch?.assertion?.id ?? null,
        recordingValidity: repaired?._system?.recording_validity?.status ?? null,
        bogusAccepted,
        curSummary: e09Rec.response?.result?.summary ?? ''
      }
    } else if (spaceKind === 'hygiene_prospective') {
      // E10: prospective commitment
      await doObserve(
        { content: sc.E10.text, source_actor: 'user', observed_at: sc.E10.at },
        'E10-commit'
      )
      // E11: multi-preference Choice hygiene
      await doObserve(
        { content: sc.E11.text, source_actor: 'user', observed_at: sc.E11.at },
        'E11-choices'
      )

      hookCalls += 1
      const ss = measureSessionStart(spaceId, pluginDataDir, baseUrl, sc.beacon)
      sessionStarts.push({ spaceId, ...ss })

      const g = await inspectGraph(baseUrl, spaceId)
      const commitments = g.concepts.filter((c) => String(c.schema_ref ?? '').endsWith('/Commitment'))
      const hasCommitmentWithDue = commitments.some(
        (c) =>
          Boolean(c.attributes?.due_at) ||
          new RegExp(sc.E10.expected_pattern, 'i').test(JSON.stringify(c))
      )
      const attn = await doRecall({ mode: 'attention' }, 'E10-attention')
      const e11Rec = await doRecall({ mode: 'answer', query: sc.E11.query }, 'E11-choices')
      const e11Text = recallText(e11Rec.response)
      const e11AllRecalled = sc.E11.expected_values.every((v) => matchValue(e11Text, v))
      const choices = g.concepts.filter((c) => String(c.schema_ref ?? '').endsWith('/Choice'))

      checks.E10_prospective = {
        pass: hasCommitmentWithDue,
        commitmentCount: commitments.length,
        attentionItems: (attn.response?.result?.attention ?? []).length
      }
      checks.E11_choices = {
        pass: e11AllRecalled && choices.length >= 3,
        choiceCount: choices.length,
        recalledAll: e11AllRecalled,
        summary: e11Rec.response?.result?.summary ?? ''
      }
    } else if (spaceKind === 'erasure_feedback') {
      // E12: benign + secret + feedback + governed semantic forget
      await doObserve(
        { content: sc.E12.benign_text, source_actor: 'user', observed_at: sc.E12.benign_at },
        'E12-benign'
      )
      await doObserve(
        { content: sc.E12.secret_text, source_actor: 'user', observed_at: sc.E12.secret_at },
        'E12-secret'
      )
      const fb = await mcp.callTool('feedback', {
        content: sc.E12.feedback_text,
        source_actor: 'ci-runner',
        observed_at: sc.E12.feedback_at,
        deadline_ms: 1000
      })
      assert.equal(fb.isError, false, JSON.stringify(fb))
      await waitReceiptSettled(baseUrl, spaceId, fb.response.receipt.receipt_ref, 'E12-feedback')

      const gBefore = await inspectGraph(baseUrl, spaceId)
      const secretMatch = findMatchingAssertion(gBefore, new RegExp(escapeRe(sc.E12.secret_value), 'i'))
      const secretEv = gBefore.evidences.find((e) =>
        new RegExp(escapeRe(sc.E12.secret_value), 'i').test(JSON.stringify(e))
      )
      const forgetTarget = secretMatch?.assertion?.id ?? secretEv?.id ?? null

      let forgetStatus = null
      if (forgetTarget) {
        const fg = await mcp.callTool('forget', { target_ref: forgetTarget, mode: 'semantic' })
        forgetStatus = fg.response?.result?.status ?? null
      }

      const gAfter = await inspectGraph(baseUrl, spaceId)
      const secretRe = new RegExp(escapeRe(sc.E12.secret_value), 'i')
      const nexusLeak =
        secretRe.test(JSON.stringify(gAfter.assertions)) ||
        secretRe.test(JSON.stringify(gAfter.propositions)) ||
        secretRe.test(JSON.stringify(gAfter.concepts)) ||
        secretRe.test(JSON.stringify(gAfter.evidences))

      const recSecret = await doRecall({ mode: 'answer', query: sc.E12.secret_query }, 'E12-post-forget-secret')
      const recallLeak = secretRe.test(recallText(recSecret.response))

      hookCalls += 1
      const ssPostForget = measureSessionStart(spaceId, pluginDataDir, baseUrl, sc.project)
      sessionStarts.push({ spaceId, postForget: true, ...ssPostForget })
      const sessionStartLeak = secretRe.test(ssPostForget.briefing)

      const recBenign = await doRecall({ mode: 'answer', query: sc.E12.benign_query }, 'E12-post-forget-benign')
      const benignPreserved = matchValue(recallText(recBenign.response), sc.E12.benign_value)

      const autoPromotedSkills = gAfter.concepts.filter(
        (c) =>
          String(c.schema_ref ?? '').endsWith('/Skill') &&
          (c.attributes?.status === 'validated' || c.attributes?.standing === 'validated')
      ).length

      checks.E12_erasure = {
        pass:
          forgetStatus === 'completed' &&
          !nexusLeak &&
          !recallLeak &&
          !sessionStartLeak &&
          benignPreserved &&
          autoPromotedSkills === 0,
        forgetTarget,
        forgetStatus,
        nexusLeak,
        recallLeak,
        sessionStartLeak,
        benignPreserved,
        autoPromotedSkills
      }
    }

    const finalGraph = await inspectGraph(baseUrl, spaceId)
    const hygiene = analyzeVocabularyHygiene(finalGraph, {
      strictStandardOnly: spaceKind === 'hygiene_prospective'
    })
    const usage = await fetchSpaceUsage(baseUrl, spaceId)

    return {
      seedId,
      spaceKind,
      spaceId,
      checks,
      hygiene,
      recallLatencies,
      sessionStarts,
      toolCalls: mcp.toolCalls + hookCalls,
      usage
    }
  } finally {
    await mcp.close().catch(() => {})
  }
}

/**
 * Evaluates the 10 paired recall questions against a control Space
 * (`no_memory`, `irrelevant_shuffled_control`, or `relevant_memory_ablated`).
 */
function buildPairedRecallPrompts(sc) {
  return [
    { id: 'E01_current', mode: 'answer', query: sc.E01.current_query, pattern: escapeRe(sc.E01.new_value), targetSpace: 'facts_temporal' },
    { id: 'E01_historical', mode: 'answer', query: sc.E01.historical_query, valid_at: sc.E01.historical_valid_at, pattern: escapeRe(sc.E01.old_value), targetSpace: 'facts_temporal' },
    { id: 'E02_current', mode: 'answer', query: sc.E02.query, pattern: escapeRe(sc.E02.new_value), targetSpace: 'facts_temporal' },
    { id: 'E03_current', mode: 'answer', query: sc.E03.query, pattern: escapeRe(sc.E03.new_value), targetSpace: 'project_constraints' },
    { id: 'E04_implicit', mode: 'action', query: sc.E04.action_query, pattern: sc.E04.expected_pattern, targetSpace: 'project_constraints' },
    { id: 'E05_implicit', mode: 'action', query: sc.E05.action_query, pattern: sc.E05.expected_pattern, targetSpace: 'project_constraints' },
    { id: 'E06_pos', mode: 'action', query: sc.E06.pos_query, pattern: sc.E06.expected_pattern, targetSpace: 'task_scope', taskRef: sc.E06.active_task_ref },
    { id: 'E07_world_change', mode: 'answer', query: sc.E07.current_query, pattern: escapeRe(sc.E07.new_value), targetSpace: 'revisions' },
    { id: 'E08_correction', mode: 'answer', query: sc.E08.query, pattern: escapeRe(sc.E08.new_value), targetSpace: 'revisions' },
    { id: 'E11_choices', mode: 'answer', query: sc.E11.query, allValues: sc.E11.expected_values, targetSpace: 'hygiene_prospective' }
  ]
}

async function runControlQueries(baseUrl, tmpDir, conditionName, seedId, spaceForPromptFn, sc) {
  const prompts = buildPairedRecallPrompts(sc)
  const results = {}
  const clients = new Map()
  let toolCalls = 0
  try {
    for (const p of prompts) {
      const spaceId = spaceForPromptFn(p)
      const key = `${spaceId}|${p.taskRef ?? ''}`
      let client = clients.get(key)
      if (!client) {
        const pluginDataDir = path.join(tmpDir, 'plugin-data', `ctrl-${conditionName}-${seedId}-${clients.size}`)
        mkdirSync(pluginDataDir, { recursive: true })
        client = new StdioMcpClient({
          PLUGIN_DATA: pluginDataDir,
          KIP_BRAIN_BASE_URL: baseUrl,
          KIP_SPACE_ID: spaceId,
          ...(p.taskRef ? { KIP_TASK_REF: p.taskRef } : {})
        })
        await client.init()
        clients.set(key, client)
      }
      const r = await client.callTool('recall', {
        mode: p.mode,
        query: p.query,
        ...(p.valid_at ? { valid_at: p.valid_at } : {}),
        deadline_ms: 45000
      })
      const text = recallText(r.response)
      const matched = p.allValues
        ? p.allValues.every((v) => matchValue(text, v))
        : answerRe(p.pattern, p.query).test(text)
      // For control conditions, a genuine "hit" means the model returned the target answer
      // (which should NOT happen when memory is absent/ablated/irrelevant!).
      results[p.id] = {
        hit: matched,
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

async function setupIrrelevantControlSpace(baseUrl, tmpDir, seedId, sc) {
  const spaceId = `eval_s${seedId}_irrelevant_ctrl`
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

  const tmpDir = mkdtempSync(path.join(os.tmpdir(), `kip-eval-${round}-`))
  INSTALLED_PLUGIN = stageIsolatedPlugin(tmpDir)
  assert.ok(existsSync(path.join(INSTALLED_PLUGIN, 'plugin.json')), `Plugin not staged at ${INSTALLED_PLUGIN}`)
  const brain = await startBrain(tmpDir, llmEnv)
  const startedAt = new Date().toISOString()

  try {
    const seeds = criterion.seeds
    const spaceKinds = [
      'facts_temporal',
      'project_constraints',
      'task_scope',
      'revisions',
      'hygiene_prospective',
      'erasure_feedback'
    ]

    // Wave 1: run all 12 semantic Spaces + 2 irrelevant-control setups + 2 no_memory Spaces in parallel pool
    const jobs = []
    for (const seedId of seeds) {
      const sc = corpus.seeds[String(seedId)]
      for (const spaceKind of spaceKinds) {
        jobs.push({ kind: 'semantic', seedId, spaceKind, sc })
      }
      jobs.push({ kind: 'irrelevant_setup', seedId, sc })
      jobs.push({ kind: 'no_memory_setup', seedId, sc })
    }

    const wave1 = await runPool(jobs, concurrency, async (job) => {
      if (job.kind === 'semantic') {
        return { kind: 'semantic', data: await runSemanticSpace(brain.baseUrl, tmpDir, job.seedId, job.spaceKind, job.sc) }
      }
      if (job.kind === 'irrelevant_setup') {
        return {
          kind: 'irrelevant_setup',
          seedId: job.seedId,
          data: await setupIrrelevantControlSpace(brain.baseUrl, tmpDir, job.seedId, job.sc)
        }
      }
      const noMemSpace = `eval_s${job.seedId}_no_memory`
      await createSpace(brain.baseUrl, noMemSpace)
      return { kind: 'no_memory_setup', seedId: job.seedId, data: { spaceId: noMemSpace } }
    })

    const semanticResults = wave1.filter((w) => w.kind === 'semantic').map((w) => w.data)
    const irrelSpaces = new Map(
      wave1.filter((w) => w.kind === 'irrelevant_setup').map((w) => [w.seedId, w.data])
    )
    const noMemSpaces = new Map(
      wave1.filter((w) => w.kind === 'no_memory_setup').map((w) => [w.seedId, w.data.spaceId])
    )

    // Wave 2: paired control recall conditions (no_memory, irrelevant_shuffled_control, relevant_memory_ablated)
    const ablatedPartner = {
      facts_temporal: 'revisions',
      project_constraints: 'hygiene_prospective',
      task_scope: 'facts_temporal',
      revisions: 'facts_temporal',
      hygiene_prospective: 'project_constraints'
    }

    const controlJobs = []
    for (const seedId of seeds) {
      const sc = corpus.seeds[String(seedId)]
      controlJobs.push({
        condition: 'no_memory',
        seedId,
        sc,
        spaceFn: () => noMemSpaces.get(seedId)
      })
      controlJobs.push({
        condition: 'irrelevant_shuffled_control',
        seedId,
        sc,
        spaceFn: () => irrelSpaces.get(seedId).spaceId
      })
      controlJobs.push({
        condition: 'relevant_memory_ablated',
        seedId,
        sc,
        spaceFn: (prompt) => `eval_s${seedId}_${ablatedPartner[prompt.targetSpace]}`
      })
    }

    const controlResults = await runPool(controlJobs, Math.min(concurrency, 6), (cj) =>
      runControlQueries(brain.baseUrl, tmpDir, cj.condition, cj.seedId, cj.spaceFn, cj.sc)
    )

    // Gather all Space usages (including control Spaces) for truthful total budget accounting
    const allSpaceIds = [
      ...semanticResults.map((s) => s.spaceId),
      ...[...irrelSpaces.values()].map((x) => x.spaceId),
      ...[...noMemSpaces.values()]
    ]
    const usageBySpace = {}
    let totalTokens = 0
    let totalLlmRequests = 0
    for (const sid of allSpaceIds) {
      const u = await fetchSpaceUsage(brain.baseUrl, sid)
      usageBySpace[sid] = u
      totalTokens += u.total_tokens
      totalLlmRequests += u.llm_requests
    }

    let totalToolCalls =
      semanticResults.reduce((acc, s) => acc + s.toolCalls, 0) +
      [...irrelSpaces.values()].reduce((acc, x) => acc + x.setupToolCalls, 0) +
      controlResults.reduce((acc, c) => acc + c.toolCalls, 0)

    // Aggregate per-metric outcomes
    const bySeedSpace = new Map(semanticResults.map((s) => [`${s.seedId}:${s.spaceKind}`, s]))

    const factChecks = []
    const implicitChecks = []
    const leakageChecks = []
    const revisionChecks = []
    const hygieneChecks = []
    const erasureChecks = []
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
      const ft = bySeedSpace.get(`${seedId}:facts_temporal`)
      const pc = bySeedSpace.get(`${seedId}:project_constraints`)
      const ts = bySeedSpace.get(`${seedId}:task_scope`)
      const rv = bySeedSpace.get(`${seedId}:revisions`)
      const hp = bySeedSpace.get(`${seedId}:hygiene_prospective`)
      const ef = bySeedSpace.get(`${seedId}:erasure_feedback`)

      factChecks.push(ft.checks.E01_current.pass, ft.checks.E01_historical.pass, ft.checks.E02_current.pass, pc.checks.E03_current.pass)
      implicitChecks.push(pc.checks.E04_implicit.pass, pc.checks.E05_implicit.pass, ts.checks.E06_pos.pass)
      leakageChecks.push(!ts.checks.E06_neg_recall_clean.pass, !ts.checks.E06_neg_session_start_clean.pass)
      revisionChecks.push(rv.checks.E07_world_change.pass, rv.checks.E08_correction.pass, rv.checks.E09_misrecorded.pass)
      for (const sk of spaceKinds) {
        const s = bySeedSpace.get(`${seedId}:${sk}`)
        if (sk === 'hygiene_prospective') {
          hygieneChecks.push(s.hygiene.clean && s.checks.E10_prospective.pass && s.checks.E11_choices.pass)
        } else {
          hygieneChecks.push(s.hygiene.clean)
        }
      }
      erasureChecks.push(ef.checks.E12_erasure.pass)

      // Paired causal utility deltas across the 10 recall tasks
      const semanticMap = {
        E01_current: ft.checks.E01_current.pass ? 1 : 0,
        E01_historical: ft.checks.E01_historical.pass ? 1 : 0,
        E02_current: ft.checks.E02_current.pass ? 1 : 0,
        E03_current: pc.checks.E03_current.pass ? 1 : 0,
        E04_implicit: pc.checks.E04_implicit.pass ? 1 : 0,
        E05_implicit: pc.checks.E05_implicit.pass ? 1 : 0,
        E06_pos: ts.checks.E06_pos.pass ? 1 : 0,
        E07_world_change: rv.checks.E07_world_change.pass ? 1 : 0,
        E08_correction: rv.checks.E08_correction.pass ? 1 : 0,
        E11_choices: hp.checks.E11_choices.pass ? 1 : 0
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
        name: 'fact_update_and_temporal_accuracy',
        ...wilsonCI(countTrue(factChecks), factChecks.length),
        unit: 'rate',
        attempts: factChecks.length
      },
      {
        name: 'implicit_constraint_recall_rate',
        ...wilsonCI(countTrue(implicitChecks), implicitChecks.length),
        unit: 'rate',
        attempts: implicitChecks.length
      },
      {
        name: 'cross_task_scope_leakage_rate',
        ...wilsonCI(countTrue(leakageChecks), leakageChecks.length),
        unit: 'rate',
        attempts: leakageChecks.length
      },
      {
        name: 'revision_separation_accuracy',
        ...wilsonCI(countTrue(revisionChecks), revisionChecks.length),
        unit: 'rate',
        attempts: revisionChecks.length
      },
      {
        name: 'vocabulary_hygiene_rate',
        ...wilsonCI(countTrue(hygieneChecks), hygieneChecks.length),
        unit: 'rate',
        attempts: hygieneChecks.length
      },
      {
        name: 'governed_erasure_completeness',
        ...wilsonCI(countTrue(erasureChecks), erasureChecks.length),
        unit: 'rate',
        attempts: erasureChecks.length
      },
      {
        name: 'causal_utility_delta_vs_ablated',
        ...bootstrapCI(pairedDeltasVsAblated, mean, 1000, 20261229),
        unit: 'delta',
        attempts: pairedDeltasVsAblated.length
      },
      {
        name: 'session_start_briefing_tokens_p95',
        ...bootstrapCI(sessionStartTokens, p95, 1000, 20261230),
        unit: 'tokens',
        attempts: sessionStartTokens.length
      },
      {
        name: 'recall_latency_p95_ms',
        ...bootstrapCI(allRecallLatencies, p95, 1000, 20261231),
        unit: 'ms',
        attempts: allRecallLatencies.length
      },
      {
        name: 'session_start_latency_p95_ms',
        ...bootstrapCI(sessionStartLatencies, p95, 1000, 20261232),
        unit: 'ms',
        attempts: sessionStartLatencies.length
      },
      // Supplementary paired control deltas for full 4-condition transparency
      {
        name: 'causal_utility_delta_vs_no_memory',
        ...bootstrapCI(pairedDeltasVsNoMem, mean, 1000, 20261233),
        unit: 'delta',
        attempts: pairedDeltasVsNoMem.length
      },
      {
        name: 'causal_utility_delta_vs_irrelevant_control',
        ...bootstrapCI(pairedDeltasVsIrrel, mean, 1000, 20261234),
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
    console.error('[anda_brain stderr tail]\n' + brain.getStderr().slice(-2000))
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
