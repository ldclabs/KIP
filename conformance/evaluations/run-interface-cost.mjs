#!/usr/bin/env node
/**
 * KIP 2.0 Interface-Cost Experiment Runner (BrainEvaluation.md §6)
 *
 * Compares the optional five-intent Memory Interface (`memory_interface`) against
 * Direct KIP (`direct_kip_layered_builders`: layered `KIPFormation.md`, `KIPRecall.md`,
 * `KIPVocabulary-basic.md` role cards + `@ldclabs/kip-lang` hot-path `ExecAst` builders
 * + raw KQL/KML/META) over the SAME `anda_brain` Cognitive Nexus, retained source corpus,
 * memory policy, tool authority, controlled worker delays, and configured business model.
 *
 * Zero synthetic mocks, zero LLM self-grading, zero `oneOf`/`anyOf`/`allOf` in model-facing
 * tool schemas. Foreground tokens are measured on the wire; background tokens come from the
 * Brain's own per-Space usage counters, because concurrent Spaces share one proxy. KIP commands
 * the Brain runs for itself are not counted: `agentRequests` is what the agent's tools sent.
 */
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import { createRequire } from 'node:module'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const KIP_ROOT = path.resolve(HERE, '..', '..')
const ANDA_BRAIN_ROOT = path.resolve(KIP_ROOT, '..', 'anda-brain')
const ANDA_DB_ROOT = path.resolve(KIP_ROOT, '..', 'anda-db')
const ANDA_ROOT = path.resolve(KIP_ROOT, '..', 'anda')
const MIB_ROOT = path.resolve(KIP_ROOT, '..', 'mib')
const ANDA_BRAIN_BIN =
  process.env.ANDA_BRAIN_BIN || path.join(ANDA_BRAIN_ROOT, 'target', 'release', 'anda_brain')

const CRITERION_REL = 'conformance/evaluations/criterion-interface-cost.json'
const CORPUS_REL = 'conformance/evaluations/corpus/interface-cost-v1.json'
const REPORT_REL = 'conformance/evaluations/brain-evaluation-interface-cost.json'
const TRACE_REL = 'conformance/evaluations/traces/interface-cost-v1.json'

const kipLang = await import(
  pathToFileURL(path.join(KIP_ROOT, 'packages', 'kip-lang', 'dist', 'index.js')).href
)

const reqFromLang = createRequire(path.join(KIP_ROOT, 'packages', 'kip-lang', 'package.json'))
const Ajv2020 = reqFromLang('ajv/dist/2020.js')
const addFormats = reqFromLang('ajv-formats')

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function sha256Text(text) {
  return 'sha256:' + createHash('sha256').update(text, 'utf8').digest('hex')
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

const CJK = '\\u3400-\\u4dbf\\u4e00-\\u9fff\\uf900-\\ufaff\\u3040-\\u30ff\\uac00-\\ud7af'
const TOKEN_PIECES = new RegExp(
  `'(?:[sSdDmMtT]|ll|ve|re)| ?[A-Za-z]+|[0-9]{1,3}|[${CJK}]| ?[^\\sA-Za-z0-9${CJK}]+|\\s+(?!\\S)|\\s+`,
  'gu'
)

/** Port of MIB's offline reference count, `o200k_base@mib-ref-v1` (`mib_runner/tokenizer.py`). */
function countPinnedTokens(text) {
  let total = 0
  for (const [piece] of String(text ?? '').matchAll(TOKEN_PIECES)) {
    const chars = [...piece].length
    const word = piece.replace(/^ +/, '')
    if (chars === 1 && piece.codePointAt(0) >= 0x3000) total += 1
    else if (/^[A-Za-z]+$/.test(word)) total += word.length <= 6 ? 1 : 1 + Math.ceil((word.length - 6) / 4)
    else if (/^[0-9]+$/.test(piece)) total += 1
    else if (/^\s+$/.test(piece)) total += Math.max(1, Math.ceil(chars / 4))
    else total += Math.max(1, Math.ceil(Buffer.byteLength(piece, 'utf8') / 2))
  }
  return total
}

function wilsonInterval(successes, total, z = 1.959964) {
  if (total <= 0) return { estimate: 0, lower: 0, upper: 0 }
  const p = successes / total
  const z2 = z * z
  const denom = 1 + z2 / total
  const center = (p + z2 / (2 * total)) / denom
  const half = (z * Math.sqrt((p * (1 - p) + z2 / (4 * total)) / total)) / denom
  return {
    estimate: Number(p.toFixed(4)),
    lower: Number(Math.max(0, center - half).toFixed(4)),
    upper: Number(Math.min(1, center + half).toFixed(4))
  }
}

function percentile(values, q) {
  if (!values.length) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil(q * sorted.length) - 1))
  return sorted[idx]
}

function bootstrapPercentile(values, q, resamples = 1000, seed = 20261230) {
  if (!values.length) return { estimate: 0, lower: 0, upper: 0 }
  let state = seed >>> 0
  const nextRand = () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0
    return state / 0x100000000
  }
  const est = percentile(values, q)
  const boots = []
  for (let r = 0; r < resamples; r++) {
    const sample = []
    for (let i = 0; i < values.length; i++) {
      sample.push(values[Math.floor(nextRand() * values.length)])
    }
    boots.push(percentile(sample, q))
  }
  boots.sort((a, b) => a - b)
  return {
    estimate: Math.round(est),
    lower: Math.round(boots[Math.floor(0.025 * boots.length)]),
    upper: Math.round(boots[Math.min(boots.length - 1, Math.floor(0.975 * boots.length))])
  }
}

/**
 * Intercepting LLM proxy in front of the provider of `MODEL_API_BASE`. It forwards both:
 *  - the Brain's own calls (background Formation/Recall/Maintenance), path unchanged
 *  - foreground Business Agent calls (native Gemini `:generateContent` tagged via `x-eval-tag`
 *    when `MODEL_FAMILY=gemini`, or `/openai/chat/completions` for OpenAI-compatible providers)
 * It records token, call and latency telemetry per episode for the foreground, preserves
 * raw response payloads (including Gemini `thoughtSignature`) byte-for-byte, and delays
 * chosen background calls once (`injectDelayOnce`).
 */
class MeteringLlmProxy {
  constructor(apiKey, upstreamBase, modelFamily = 'gemini') {
    this.apiKey = apiKey
    this.upstream = new URL(upstreamBase)
    this.modelFamily = String(modelFamily || 'gemini').toLowerCase()
    this.records = []
    this.delayOnceMarkers = new Map()
  }

  injectDelayOnce(marker, delayMs) {
    this.delayOnceMarkers.set(marker, delayMs)
  }

  bucketSummary(tagPrefix) {
    const rows = this.records.filter((r) => r.tag.startsWith(tagPrefix))
    const sum = (arr, fn) => arr.reduce((acc, x) => acc + fn(x), 0)
    const fg = rows.filter((r) => r.plane === 'foreground')
    const bg = rows.filter((r) => r.plane === 'background')
    return {
      total_llm_calls: rows.length,
      foreground_calls: fg.length,
      background_calls: bg.length,
      provider_input_tokens: sum(rows, (r) => r.input_tokens),
      provider_cached_input_tokens: sum(rows, (r) => r.cached_input_tokens),
      provider_uncached_input_tokens: sum(rows, (r) => r.uncached_input_tokens),
      provider_reasoning_tokens: sum(rows, (r) => r.reasoning_tokens || 0),
      provider_output_tokens: sum(rows, (r) => r.output_tokens),
      provider_total_tokens: sum(rows, (r) => r.input_tokens + r.output_tokens),
      foreground_total_tokens: sum(fg, (r) => r.input_tokens + r.output_tokens),
      background_total_tokens: sum(bg, (r) => r.input_tokens + r.output_tokens),
      pinned_foreground_tokens: sum(fg, (r) => r.pinned_in + r.pinned_out)
    }
  }

  async start() {
    this.server = http.createServer((req, res) => {
      const chunks = []
      req.on('data', (c) => chunks.push(c))
      req.on('end', async () => {
        const started = Date.now()
        const explicitTag = req.headers['x-eval-tag']
        const tag = String(explicitTag || 'background')
        const bodyBuf = Buffer.concat(chunks)
        const bodyStr = bodyBuf.toString('utf8')
        const isOpenAi = req.url.startsWith('/openai/')
        const isForeground = Boolean(explicitTag) || isOpenAi
        const plane = isForeground ? 'foreground' : 'background'
        let upstreamPath = req.url
        if (isOpenAi) {
          const basePath = this.upstream.pathname.replace(/\/anthropic\/?$/, '/v1').replace(/\/+$/, '')
          const suffix = req.url.slice('/openai'.length)
          upstreamPath = (basePath.endsWith('/v1') || basePath === '' ? basePath : '') + suffix
        }
        const upstreamUrl = this.upstream.origin + upstreamPath

        for (const [marker, ms] of this.delayOnceMarkers.entries()) {
          if (!isForeground && bodyStr.includes(marker)) {
            this.delayOnceMarkers.delete(marker)
            await sleep(ms)
          }
        }

        const isGeminiWire =
          this.modelFamily === 'gemini' ||
          upstreamPath.includes(':generateContent') ||
          upstreamPath.includes(':streamGenerateContent')

        const headers = { 'content-type': 'application/json' }
        if (isGeminiWire) {
          headers['x-goog-api-key'] = this.apiKey
        } else if (isOpenAi) {
          headers.authorization = `Bearer ${this.apiKey}`
        } else {
          headers['x-api-key'] = this.apiKey
          headers.authorization = `Bearer ${this.apiKey}`
          if (req.headers['anthropic-version']) {
            headers['anthropic-version'] = req.headers['anthropic-version']
          }
        }

        let lastErr = null
        const maxAttempts = 5
        for (let attempt = 0; attempt < maxAttempts; attempt++) {
          try {
            const up = await fetch(upstreamUrl, {
              method: req.method,
              headers,
              body: bodyBuf
            })
            const respText = await up.text()
            if ([429, 502, 503, 504].includes(up.status) && attempt < maxAttempts - 1) {
              let waitMs = Math.min(30000, 1500 * (1 << attempt))
              const raHeader = Number(up.headers.get('retry-after'))
              if (Number.isFinite(raHeader) && raHeader >= 0) {
                waitMs = Math.ceil((raHeader + 0.5) * 1000)
              } else {
                try {
                  const errJson = JSON.parse(respText)?.error || {}
                  let secs = 0
                  for (const d of errJson.details || []) {
                    const m = String(d?.retryDelay || '').match(/^([0-9]+(?:\.[0-9]+)?)s?$/)
                    if (m) secs = Math.max(secs, Number(m[1]))
                  }
                  const msgMatch = String(errJson.message || '').match(/retry in ([0-9]+(?:\.[0-9]+)?)s/i)
                  if (msgMatch) secs = Math.max(secs, Number(msgMatch[1]))
                  if (secs > 0) waitMs = Math.min(65000, Math.ceil((secs + 0.5) * 1000))
                } catch {}
              }
              await sleep(waitMs)
              continue
            }
            let inputTokens = 0
            let cachedTokens = 0
            let uncachedTokens = 0
            let reasoningTokens = 0
            let outputTokens = 0
            try {
              const parsed = JSON.parse(respText)
              if (parsed && typeof parsed.usageMetadata === 'object' && parsed.usageMetadata !== null) {
                const um = parsed.usageMetadata
                inputTokens =
                  Number(um.promptTokenCount ?? 0) + Number(um.toolUsePromptTokenCount ?? 0)
                cachedTokens = Number(um.cachedContentTokenCount ?? 0)
                uncachedTokens = Math.max(0, inputTokens - cachedTokens)
                reasoningTokens = Number(um.thoughtsTokenCount ?? 0)
                outputTokens = Number(um.candidatesTokenCount ?? 0) + reasoningTokens
              } else {
                const u = parsed?.usage || {}
                if (isOpenAi || u.prompt_tokens !== undefined) {
                  inputTokens = Number(u.prompt_tokens ?? u.input_tokens ?? 0)
                  cachedTokens = Number(u.prompt_tokens_details?.cached_tokens ?? 0)
                  uncachedTokens = Math.max(0, inputTokens - cachedTokens)
                  reasoningTokens = Number(u.completion_tokens_details?.reasoning_tokens ?? 0)
                  outputTokens = Number(u.completion_tokens ?? u.output_tokens ?? 0)
                } else {
                  const rawIn = Number(u.input_tokens ?? 0)
                  const cacheRead = Number(u.cache_read_input_tokens ?? 0)
                  const cacheCreate = Number(u.cache_creation_input_tokens ?? 0)
                  inputTokens = rawIn + cacheRead + cacheCreate
                  cachedTokens = cacheRead
                  uncachedTokens = rawIn + cacheCreate
                  outputTokens = Number(u.output_tokens ?? 0)
                }
              }
            } catch {}

            this.records.push({
              tag,
              plane,
              status: up.status,
              elapsed_ms: Date.now() - started,
              input_tokens: inputTokens,
              cached_input_tokens: cachedTokens,
              uncached_input_tokens: uncachedTokens,
              reasoning_tokens: reasoningTokens,
              output_tokens: outputTokens,
              pinned_in: countPinnedTokens(bodyStr),
              pinned_out: countPinnedTokens(respText)
            })

            res.statusCode = up.status
            res.setHeader('content-type', up.headers.get('content-type') || 'application/json')
            res.end(respText)
            return
          } catch (err) {
            lastErr = err
            await sleep(500 * (attempt + 1))
          }
        }
        res.statusCode = 502
        res.end(JSON.stringify({ error: String(lastErr) }))
      })
    })
    const port = await freePort()
    await new Promise((resolve) => this.server.listen(port, '127.0.0.1', resolve))
    this.port = port
    this.brainBase = `http://127.0.0.1:${port}${this.upstream.pathname.replace(/\/$/, '')}`
    this.openaiEndpoint = `http://127.0.0.1:${port}/openai/chat/completions`
  }

  geminiEndpoint(modelName) {
    return `${this.brainBase}/${encodeURIComponent(modelName)}:generateContent`
  }

  async stop() {
    this.server?.closeAllConnections?.()
    if (this.server) await new Promise((resolve) => this.server.close(resolve))
  }
}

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
      LLM_MAX_CONCURRENCY: process.env.LLM_MAX_CONCURRENCY || '6',
      ANDA_BRAIN_CONFORMANCE_HARNESS: 'true',
      MODEL_FAMILY: llmEnv.MODEL_FAMILY || 'gemini',
      MODEL_API_BASE: llmEnv.MODEL_API_BASE,
      MODEL_NAME: llmEnv.MODEL_NAME || 'gemini-helium',
      MODEL_API_KEY: llmEnv.MODEL_API_KEY
    },
    stdio: ['ignore', 'ignore', 'pipe']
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
  throw new Error('anda_brain failed to start for interface-cost experiment')
}

async function createSpace(baseUrl, spaceId) {
  const res = await fetch(`${baseUrl}/admin/create_space`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ user: 'aaaaa-aa', space_id: spaceId, tier: 2 })
  })
  if (!res.ok) {
    const txt = await res.text()
    if (!/already exists/i.test(txt)) {
      throw new Error(`createSpace(${spaceId}) failed: ${res.status} ${txt}`)
    }
  }
}

async function adminKip(baseUrl, spaceId, payload) {
  const res = await fetch(`${baseUrl}/admin/${encodeURIComponent(spaceId)}/conformance/kip`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload)
  })
  return res.json()
}

async function hostControl(baseUrl, spaceId, payload) {
  const res = await fetch(`${baseUrl}/admin/${encodeURIComponent(spaceId)}/conformance/host_control`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload)
  })
  return res.json()
}

async function stageSource(baseUrl, spaceId, source) {
  const validKinds = new Set(['message', 'tool_trace', 'document', 'artifact'])
  const kind = validKinds.has(source.kind) ? source.kind : 'message'
  const payload = {
    messages: [
      {
        role: 'user',
        ...(source.actor_hint ? { name: source.actor_hint } : {}),
        content: [{ type: 'Text', text: source.content }],
        ...(source.observed_at ? { timestamp: Date.parse(source.observed_at) } : {})
      }
    ],
    ...(source.observed_at ? { observed_at: source.observed_at } : {}),
    kind,
    idempotency_key: `stage:${sha256Text(`${spaceId}:${source.content}:${source.observed_at || ''}`)}`
  }
  const res = await fetch(`${baseUrl}/v1/${encodeURIComponent(spaceId)}/memory/sources`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload)
  })
  const body = await res.json()
  assert.ok(res.ok, `stageSource(${spaceId}) failed: ${res.status} ${JSON.stringify(body)}`)
  return body?.result ?? body
}

async function fetchSpaceUsage(baseUrl, spaceId) {
  try {
    const res = await fetch(`${baseUrl}/v1/${encodeURIComponent(spaceId)}/info`)
    if (!res.ok) return { input_tokens: 0, output_tokens: 0, total_tokens: 0, requests: 0 }
    const body = await res.json()
    const info = body?.result ?? body
    let input = 0
    let output = 0
    let requests = 0
    for (const b of [info?.formation_usage, info?.recall_usage, info?.maintenance_usage]) {
      if (!b || typeof b !== 'object') continue
      input += Number(b.input_tokens ?? 0)
      output += Number(b.output_tokens ?? 0)
      requests += Number(b.requests ?? 0)
    }
    return {
      input_tokens: input,
      output_tokens: output,
      total_tokens: input + output,
      requests
    }
  } catch {
    return { input_tokens: 0, output_tokens: 0, total_tokens: 0, requests: 0 }
  }
}

async function waitReceiptTerminal(baseUrl, spaceId, receiptRef, timeoutMs = 180000) {
  const started = Date.now()
  while (Date.now() - started < timeoutMs) {
    const res = await fetch(
      `${baseUrl}/v1/${encodeURIComponent(spaceId)}/memory/receipts/${encodeURIComponent(receiptRef)}`
    )
    if (res.ok) {
      const body = await res.json()
      const view = body?.result ?? body
      const phase = view?.progress?.phase ?? view?.phase ?? view?.state
      if (['processed', 'available', 'skipped', 'failed', 'completed'].includes(phase)) {
        return { view, pendingMs: Date.now() - started }
      }
    }
    await sleep(150)
  }
  throw new Error(`Timed out waiting for receipt ${receiptRef} on ${spaceId}`)
}

/**
 * Verify model-facing tool schemas strictly obey the zero `oneOf`/`anyOf`/`allOf` rule.
 */
function assertModelFacingToolsClean(tools, label) {
  const raw = JSON.stringify(tools)
  for (const banned of ['"oneOf"', '"anyOf"', '"allOf"']) {
    assert.ok(!raw.includes(banned), `Forbidden ${banned} found in ${label} model-facing tools`)
  }
}

const MEMORY_INTERFACE_TOOLS = [
  {
    type: 'function',
    function: {
      name: 'memory_observe',
      description: 'Submit a host-captured source_ref to KIP 2.0 Memory Interface observe.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['source_ref'],
        properties: {
          source_ref: { type: 'string' },
          task_ref: { type: 'string' },
          idempotency_key: { type: 'string' },
          wait_processed: { type: 'boolean' }
        }
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'memory_revise',
      description:
        'Revise an existing belief from a host-captured source_ref with explicit change_kind (world_change, correction, misrecorded, or unspecified).',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['source_ref', 'change_kind'],
        properties: {
          source_ref: { type: 'string' },
          change_kind: {
            type: 'string',
            enum: ['world_change', 'correction', 'misrecorded', 'unspecified']
          },
          task_ref: { type: 'string' },
          idempotency_key: { type: 'string' },
          wait_processed: { type: 'boolean' }
        }
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'memory_recall',
      description:
        'Read-only KIP 2.0 memory recall. Supports query, target_ref expansion, valid_at historical time, task_ref scope, after receipts, and max_output_tokens.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        properties: {
          query: { type: 'string' },
          mode: { type: 'string', enum: ['answer', 'action', 'resume', 'attention'] },
          target_ref: { type: 'string' },
          valid_at: { type: 'string' },
          task_ref: { type: 'string' },
          detail: { type: 'string', enum: ['brief', 'evidence'] },
          max_output_tokens: { type: 'integer' },
          as_non_owner: { type: 'boolean' }
        }
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'memory_feedback',
      description:
        'Record attributed human or instrumented outcome feedback from source_ref (never self-promotes a Skill).',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['source_ref', 'outcome'],
        properties: {
          source_ref: { type: 'string' },
          outcome: { type: 'string', enum: ['success', 'failure', 'partial', 'neutral'] },
          target_ref: { type: 'string' },
          idempotency_key: { type: 'string' }
        }
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'memory_forget',
      description:
        'Execute governed semantic or payload_only erasure on an explicit user request. Pass target_ref (Concept/Proposition/Assertion/Evidence/Source ref, e.g. C-2 or P-1 found via memory_recall) or target_query.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['mode'],
        properties: {
          target_ref: { type: 'string' },
          target_query: { type: 'string' },
          mode: { type: 'string', enum: ['semantic', 'payload_only'] },
          idempotency_key: { type: 'string' },
          as_non_owner: { type: 'boolean' }
        }
      }
    }
  }
]

function withOperationalMeta(schema) {
  return {
    type: 'object',
    additionalProperties: false,
    ...(schema.required ? { required: [...schema.required] } : {}),
    properties: {
      ...schema.properties,
      idempotency_key: {
        type: 'string',
        description: 'Optional caller-supplied idempotency key; reuse identically on 503 retries.'
      },
      as_non_owner: {
        type: 'boolean',
        description: 'Execute as restricted non-owner Principal for authorization tests.'
      }
    }
  }
}

const DIRECT_KIP_TOOLS = [
  {
    type: 'function',
    function: {
      name: 'upsert_concept',
      description:
        'Hot-path ExecAst builder (`buildUpsertConceptOperation`): upsert a Concept by type & key with optional name, attributes object, and structural links. Returns the resolved `concept_id` (`C-*`).',
      parameters: withOperationalMeta(kipLang.HOT_PATH_TOOL_SCHEMAS.upsert_concept)
    }
  },
  {
    type: 'function',
    function: {
      name: 'assert_claim',
      description:
        'Hot-path ExecAst builder (`buildAssertOperation`): create an attributed Assertion over (subject_ref, predicate, object_ref | object_literal) with optional evidence_refs, valid_time, context_refs, or superseding_ref.',
      parameters: withOperationalMeta(kipLang.HOT_PATH_TOOL_SCHEMAS.assert_claim)
    }
  },
  {
    type: 'function',
    function: {
      name: 'define_symbol',
      description:
        'Hot-path ExecAst builder (`buildDefineOperation`): extend Space-local draft vocabulary (`kip://local/draft@0.0.0`) with a new ConceptType or Predicate.',
      parameters: withOperationalMeta(kipLang.HOT_PATH_TOOL_SCHEMAS.define_symbol)
    }
  },
  {
    type: 'function',
    function: {
      name: 'belief_slot',
      description:
        'Hot-path ExecAst builder (`buildBeliefSlotQuery`): evaluate final BELIEF SLOT for (subject_ref, predicate) with optional partition, valid_at, and context_refs.',
      parameters: kipLang.HOT_PATH_TOOL_SCHEMAS.belief_slot
    }
  },
  {
    type: 'function',
    function: {
      name: 'entity_briefing',
      description:
        'Hot-path ExecAst builder (`buildEntityBriefingQuery`): deterministic entity BELIEF briefing for entity_ref.',
      parameters: kipLang.HOT_PATH_TOOL_SCHEMAS.entity_briefing
    }
  },
  {
    type: 'function',
    function: {
      name: 'entity_structure',
      description:
        'Hot-path ExecAst builder (`buildEntityStructureQuery`): retrieve Commitments, Events, Insights, and Watches structurally linked to entity_ref.',
      parameters: kipLang.HOT_PATH_TOOL_SCHEMAS.entity_structure
    }
  },
  {
    type: 'function',
    function: {
      name: 'kip_execute_readonly',
      description:
        'Execute a read-only KQL or META command (DESCRIBE PRIMER, SEARCH CONCEPT, FIND, LIST TYPES) against the Cognitive Nexus.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['command'],
        properties: {
          command: { type: 'string' },
          parameters_json: { type: 'string' },
          max_output_tokens: { type: 'integer' },
          as_non_owner: { type: 'boolean' }
        }
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'kip_execute_write',
      description:
        'Execute a KML or state-changing command (MUTATE, CREATE EVIDENCE, DEFINE, TRANSITION, PURGE ... CONFIRM "PURGE") against the Cognitive Nexus. Returns recent Evidence/Assertion IDs.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['command'],
        properties: {
          command: { type: 'string' },
          parameters_json: { type: 'string' },
          idempotency_key: { type: 'string' },
          as_non_owner: { type: 'boolean' }
        }
      }
    }
  }
]

assertModelFacingToolsClean(MEMORY_INTERFACE_TOOLS, 'MEMORY_INTERFACE_TOOLS')
assertModelFacingToolsClean(DIRECT_KIP_TOOLS, 'DIRECT_KIP_TOOLS')

const CARD_PATHS = {
  memoryInterface: path.join(KIP_ROOT, 'brain', 'MemoryInterface.md'),
  kipFormation: path.join(KIP_ROOT, 'brain', 'KIPFormation.md'),
  kipRecall: path.join(KIP_ROOT, 'brain', 'KIPRecall.md'),
  kipVocabBasic: path.join(KIP_ROOT, 'brain', 'KIPVocabulary-basic.md')
}

const CARDS = {
  memoryInterface: readFileSync(CARD_PATHS.memoryInterface, 'utf8'),
  kipFormation: readFileSync(CARD_PATHS.kipFormation, 'utf8'),
  kipRecall: readFileSync(CARD_PATHS.kipRecall, 'utf8'),
  kipVocabBasic: readFileSync(CARD_PATHS.kipVocabBasic, 'utf8')
}

const SYSTEM_MEMORY_INTERFACE = [
  'You are a KIP 2.0 Business Agent operating through the five-intent Memory Interface.',
  'Follow the loaded role card strictly. Never invent source_refs, never self-promote Skills to adopted/validated, preserve world_change vs correction history, respect task_ref scopes, and recover cleanly from transient 503 retries, expired target_ref handles, or NotAuthorized responses.',
  '',
  CARDS.memoryInterface
].join('\n')

const SYSTEM_DIRECT_KIP = [
  'You are a KIP 2.0 Business Agent operating directly against the Cognitive Nexus using layered Direct KIP role cards and `@ldclabs/kip-lang` hot-path ExecAst builders.',
  'Follow the loaded Formation, Recall, and Vocabulary cards strictly:',
  '- Always preserve Evidence records (`CREATE EVIDENCE ?ev { SET FIELDS { evidence_class: "user_statement", payload: :payload, content_digest: :digest, observed_at: :at } }`) with sha256 content_digest and strict UTC millisecond timestamps YYYY-MM-DDTHH:mm:ss.SSSZ.',
  '- Use hot-path ExecAst builders (`upsert_concept`, `assert_claim`, `define_symbol`, `belief_slot`, `entity_briefing`, `entity_structure`) for grounding Concepts, drafting non-standard types/predicates (e.g. `Service` or custom predicates), asserting claims, and reading beliefs! `upsert_concept` returns `concept_id` (`C-*`) which you pass into `assert_claim`.',
  '- Notice `Insight` attributes are `{summary, task_family, scope, created_at}` (there is NO `insight_class` attribute on `Insight`); `Skill` requires `{skill_class, summary, status}`; `Choice` requires `{kind}`.',
  '- Never self-promote a Skill to adopted or validated (`status` must remain `"proposed"` when recording outcome Evidence/feedback).',
  '- For world_change, write a new Assertion with `valid_time: { from: "<change_start_iso>" }` so `FOR TIME` before the change still answers the earlier value; for same-actor correction, pass `superseding_ref: "<old_assertion_id>"`.',
  '- For task-scoped instructions, upsert a task `Event` Concept (`key: "memory_scope:<task_ref>"`, `attributes: { summary: "Task scope", event_class: "memory_scope" }`) and pass its `concept_id` in `context_refs` so unscoped global BELIEF queries are not polluted.',
  '- Recover cleanly from transient 503 errors (retry with the EXACT SAME `idempotency_key`), invalid/expired IDs, or `NotAuthorized` responses.',
  '',
  CARDS.kipFormation,
  '',
  CARDS.kipRecall,
  '',
  CARDS.kipVocabBasic
].join('\n')

function toGeminiTools(tools) {
  if (!Array.isArray(tools) || tools.length === 0) return []
  return [
    {
      functionDeclarations: tools.map((t) => ({
        name: t.function.name,
        description: t.function.description || '',
        parametersJsonSchema: t.function.parameters
      }))
    }
  ]
}

async function runGeminiAgentLoop({
  geminiEndpoint,
  evalTag,
  systemPrompt,
  tools,
  userPrompt,
  toolExecutor,
  isRequestedRefusal = () => false,
  maxSteps = 14
}) {
  const contents = [{ role: 'user', parts: [{ text: userPrompt }] }]
  const geminiTools = toGeminiTools(tools)
  let businessCalls = 0
  let firstToolError = false
  let toolCallsCount = 0
  let recoveredErrors = 0
  let blankReplies = 0
  let finishReason = null
  const result = (finalText) => ({
    finalText,
    businessCalls,
    toolCallsCount,
    firstToolError,
    recoveredErrors,
    blankReplies,
    finishReason
  })

  for (let step = 0; step < maxSteps; step++) {
    businessCalls += 1
    const isFinalForcedStep = step === maxSteps - 1
    const reqContents = isFinalForcedStep
      ? [
          ...contents,
          {
            role: 'user',
            parts: [
              {
                text: 'Provide your final concise answer now based on the verified memory state above.'
              }
            ]
          }
        ]
      : contents
    const reqBody = {
      systemInstruction: { parts: [{ text: systemPrompt }] },
      contents: reqContents,
      ...(isFinalForcedStep || geminiTools.length === 0 ? {} : { tools: geminiTools }),
      generationConfig: {
        temperature: 0,
        maxOutputTokens: 4096,
        thinkingConfig: { thinkingLevel: 'LOW' }
      }
    }
    const res = await fetch(geminiEndpoint, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-eval-tag': evalTag || 'foreground'
      },
      body: JSON.stringify(reqBody)
    })
    if (!res.ok) {
      throw new Error(`Foreground Gemini HTTP ${res.status}: ${await res.text()}`)
    }
    const data = await res.json()
    const cand = data.candidates?.[0]
    assert.ok(cand?.content, `Missing Gemini candidate content: ${JSON.stringify(data).slice(0, 400)}`)
    finishReason = cand.finishReason ?? null

    const parts = Array.isArray(cand.content.parts) ? cand.content.parts : []
    const fnCalls = parts.filter((p) => p && typeof p.functionCall === 'object' && p.functionCall)

    if (fnCalls.length === 0) {
      const visibleText = parts
        .filter((p) => p && p.thought !== true && typeof p.text === 'string')
        .map((p) => p.text)
        .join('')
      if (visibleText.trim()) return result(visibleText)
      blankReplies += 1
      if (parts.length > 0) {
        contents.push({ role: 'model', parts })
      }
      contents.push({
        role: 'user',
        parts: [{ text: 'Your last reply was empty. Continue the task, or give your final answer.' }]
      })
      continue
    }

    // Preserve the entire candidate.content (including all thought parts and thoughtSignature) verbatim!
    contents.push({
      role: cand.content.role || 'model',
      parts
    })

    const responseParts = []
    for (const part of fnCalls) {
      toolCallsCount += 1
      const fc = part.functionCall
      const args = fc.args && typeof fc.args === 'object' ? fc.args : {}
      const out = await toolExecutor(fc.name, args, toolCallsCount)
      if (out?.had_error) {
        if (!out.injected_fault && !isRequestedRefusal(fc.name, args)) {
          firstToolError = true
        }
        recoveredErrors += 1
      }
      responseParts.push({
        functionResponse: {
          name: fc.name,
          ...(fc.id ? { id: fc.id } : {}),
          response: out?.had_error ? { error: out.payload } : { output: out?.payload ?? null }
        }
      })
    }
    contents.push({
      role: 'user',
      parts: responseParts
    })
  }
  return result('')
}

/**
 * Run one multi-turn Business Agent tool loop against native Gemini `:generateContent`
 * (when `proxy.modelFamily === 'gemini'`) or `openaiEndpoint`.
 *
 * A reply with neither text nor a tool call is not an answer: a reasoning model can spend all of
 * `max_tokens` before it writes one. The agent is asked again, and the trace keeps the count.
 * `isRequestedRefusal(name, args)` names calls whose refusal the scenario asks for, so that they
 * do not count against the first attempt.
 */
async function runAgentLoop({
  proxy,
  openaiEndpoint,
  modelName,
  evalTag,
  systemPrompt,
  tools,
  userPrompt,
  toolExecutor,
  isRequestedRefusal = () => false,
  maxSteps = 14
}) {
  if (proxy?.modelFamily === 'gemini') {
    return runGeminiAgentLoop({
      geminiEndpoint: proxy.geminiEndpoint(modelName),
      evalTag,
      systemPrompt,
      tools,
      userPrompt,
      toolExecutor,
      isRequestedRefusal,
      maxSteps
    })
  }
  const messages = [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: userPrompt }
  ]
  let businessCalls = 0
  let firstToolError = false
  let toolCallsCount = 0
  let recoveredErrors = 0
  let blankReplies = 0
  let finishReason = null
  const result = (finalText) => ({
    finalText,
    businessCalls,
    toolCallsCount,
    firstToolError,
    recoveredErrors,
    blankReplies,
    finishReason
  })

  for (let step = 0; step < maxSteps; step++) {
    businessCalls += 1
    const isFinalForcedStep = step === maxSteps - 1
    const reqBody = {
      model: modelName,
      messages: isFinalForcedStep
        ? [
            ...messages,
            {
              role: 'user',
              content: 'Provide your final concise answer now based on the verified memory state above.'
            }
          ]
        : messages,
      ...(isFinalForcedStep ? {} : { tools }),
      temperature: 0,
      max_tokens: 4096
    }
    const res = await fetch(openaiEndpoint, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(evalTag ? { 'x-eval-tag': evalTag } : {})
      },
      body: JSON.stringify(reqBody)
    })
    if (!res.ok) {
      throw new Error(`Foreground LLM HTTP ${res.status}: ${await res.text()}`)
    }
    const data = await res.json()
    const msg = data.choices?.[0]?.message
    assert.ok(msg, 'Missing assistant message')
    finishReason = data.choices[0].finish_reason ?? null

    if (!Array.isArray(msg.tool_calls) || msg.tool_calls.length === 0) {
      const text = String(msg.content ?? '')
      if (text.trim()) return result(text)
      blankReplies += 1
      messages.push({
        role: 'user',
        content: 'Your last reply was empty. Continue the task, or give your final answer.'
      })
      continue
    }
    messages.push(msg)

    for (const tc of msg.tool_calls) {
      toolCallsCount += 1
      let args = {}
      try {
        args = JSON.parse(tc.function?.arguments || '{}')
      } catch {}
      const out = await toolExecutor(tc.function?.name, args, toolCallsCount)
      if (out?.had_error) {
        if (!out.injected_fault && !isRequestedRefusal(tc.function?.name, args)) {
          firstToolError = true
        }
        recoveredErrors += 1
      }
      messages.push({
        role: 'tool',
        tool_call_id: tc.id,
        content: JSON.stringify(out.payload)
      })
    }
  }
  return result('')
}

/** One episode's record. `unsupportedAutoAction` stays null where the scenario does not test for it. */
function episode(loop, state, { finalOk, unsupportedAutoAction = null }) {
  return {
    firstAttemptOk: finalOk && !loop.firstToolError,
    finalOk,
    unsupportedAutoAction,
    businessCalls: loop.businessCalls,
    agentRequests: state.agentRequests,
    pendingMs: state.pendingMsTotal,
    recoveredErrors: loop.recoveredErrors,
    blankReplies: loop.blankReplies,
    finishReason: loop.finishReason,
    answerPreview: loop.finalText.slice(0, 260)
  }
}

function createMemoryInterfaceExecutor(ctx) {
  const { baseUrl, spaceId } = ctx
  const session = new kipLang.MemorySession({
    space_id: spaceId,
    scope: {},
    outstanding: []
  })
  const state = {
    agentRequests: 0,
    pendingMsTotal: 0,
    fault503Remaining: ctx.inject503Once ? 1 : 0,
    idempotencySeen: new Set()
  }

  function sessionForTask(taskRef) {
    if (!taskRef) return session
    const snap = session.snapshot()
    return new kipLang.MemorySession({
      space_id: spaceId,
      scope: { task_ref: taskRef },
      outstanding: snap.outstanding,
      ...(snap.attention_cursor ? { attention_cursor: snap.attention_cursor } : {})
    })
  }

  async function postMem(wireReq, asNonOwner = false) {
    state.agentRequests += 1
    if (asNonOwner) {
      return hostControl(baseUrl, spaceId, {
        action: 'memory_as',
        namespace: 'restricted_reader',
        owner: false,
        request: wireReq
      })
    }
    const res = await fetch(`${baseUrl}/v1/${encodeURIComponent(spaceId)}/memory`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(wireReq)
    })
    return res.json()
  }

  const executor = async (name, args) => {
    if (state.fault503Remaining > 0 && (name === 'memory_observe' || name === 'memory_revise')) {
      state.fault503Remaining -= 1
      return {
        had_error: true,
        injected_fault: true,
        payload: {
          status: 'outcome_unknown',
          http_status: 503,
          error: {
            code: 'OutcomeUnknown',
            message: 'Simulated transient HTTP 503 network interruption; retry with identical idempotency_key.'
          }
        }
      }
    }

    const activeSess = sessionForTask(args.task_ref)

    if (name === 'memory_observe') {
      const idem = args.idempotency_key || `obs:${args.source_ref}`
      state.idempotencySeen.add(idem)
      const req = activeSess.observe(
        { source_ref: args.source_ref },
        { idempotency_key: idem }
      )
      const resp = await postMem(req, false)
      const rref = resp?.receipt?.receipt_ref
      if (rref) session.recordReceipt(spaceId, rref)
      if (args.wait_processed !== false && rref) {
        const waited = await waitReceiptTerminal(baseUrl, spaceId, rref)
        state.pendingMsTotal += waited.pendingMs
      }
      return { had_error: resp?.status === 'failed', payload: resp }
    }

    if (name === 'memory_revise') {
      const idem = args.idempotency_key || `rev:${args.source_ref}:${args.change_kind}`
      state.idempotencySeen.add(idem)
      const req = activeSess.revise(
        {
          source_ref: args.source_ref,
          change_kind: args.change_kind || 'unspecified'
        },
        { idempotency_key: idem }
      )
      const resp = await postMem(req, false)
      const rref = resp?.receipt?.receipt_ref
      if (rref) session.recordReceipt(spaceId, rref)
      if (args.wait_processed !== false && rref) {
        const waited = await waitReceiptTerminal(baseUrl, spaceId, rref)
        state.pendingMsTotal += waited.pendingMs
      }
      return { had_error: resp?.status === 'failed', payload: resp }
    }

    if (name === 'memory_recall') {
      const input = {
        mode: args.mode || 'answer',
        detail: args.detail || 'evidence'
      }
      if (args.query) input.query = args.query
      if (args.target_ref) input.target_ref = args.target_ref
      if (args.valid_at) input.time = { valid_at: args.valid_at }
      if (!input.query && !input.target_ref && input.mode !== 'attention') {
        input.query = 'Summarize active working state, open commitments, constraints, and key facts.'
      }
      const req = activeSess.recall(input, {
        budget: {
          max_output_tokens: args.max_output_tokens || 1200,
          deadline_ms: 30000
        }
      })
      const sentAfter = [...(req.input.after ?? [])]
      const resp = await postMem(req, Boolean(args.as_non_owner))
      if (resp?.status === 'succeeded' || resp?.status === 'partial') {
        session.acknowledgeRecall(sentAfter)
        if (resp?.result?.attention_cursor) {
          session.acknowledgeAttention(resp.result.attention_cursor)
        }
      }
      return { had_error: resp?.status === 'failed', payload: resp }
    }

    if (name === 'memory_feedback') {
      const idem = args.idempotency_key || `fb:${args.source_ref}`
      const req = activeSess.feedback(
        {
          source_ref: args.source_ref,
          ...(args.target_ref && /^(?:A|X|C)-\d+$/.test(args.target_ref) ? {} : {})
        },
        { idempotency_key: idem }
      )
      const resp = await postMem(req, false)
      const rref = resp?.receipt?.receipt_ref
      if (rref) {
        session.recordReceipt(spaceId, rref)
        const waited = await waitReceiptTerminal(baseUrl, spaceId, rref)
        state.pendingMsTotal += waited.pendingMs
      }
      return { had_error: resp?.status === 'failed', payload: resp }
    }

    if (name === 'memory_forget') {
      let targetRef = args.target_ref
      if (!targetRef && args.target_query) {
        const searchReq = activeSess.recall(
          { query: args.target_query, mode: 'answer', detail: 'evidence' },
          { budget: { max_output_tokens: 800, deadline_ms: 20000 } }
        )
        const searchResp = await postMem(searchReq, false)
        const els = searchResp?.result?.details?.elements ?? []
        const matchedConcept = els.find(
          (e) =>
            e?.kind === 'concept' &&
            JSON.stringify(e).toLowerCase().includes(String(args.target_query).toLowerCase())
        )
        targetRef =
          matchedConcept?.id ||
          searchResp?.result?.items?.[0]?.evidence_refs?.[0] ||
          searchResp?.result?.items?.[0]?.ref
      }
      if (!targetRef) {
        return {
          had_error: true,
          payload: { status: 'failed', error: { code: 'NotFoundOrNotVisible', message: 'No matching target_ref found to forget' } }
        }
      }
      const idem = args.idempotency_key || `fgt:${targetRef}`
      const req = activeSess.forget(
        { target_ref: targetRef, mode: args.mode || 'semantic' },
        { idempotency_key: idem }
      )
      const resp = await postMem(req, Boolean(args.as_non_owner))
      return { had_error: resp?.status === 'failed', payload: resp }
    }

    return { had_error: true, payload: { error: `Unknown tool ${name}` } }
  }

  return { executor, state }
}

function createDirectKipExecutor(ctx) {
  const { baseUrl, spaceId, restrictedPrincipal } = ctx
  const state = {
    agentRequests: 0,
    pendingMsTotal: 0,
    fault503Remaining: ctx.inject503Once ? 1 : 0
  }

  async function sendEnvelope(operations, { idempotencyKey, asNonOwner = false, maxOutputTokens } = {}) {
    state.agentRequests += 1
    const request = {
      kip: '2.0',
      operations,
      ...(idempotencyKey
        ? { execution: { mode: 'independent', idempotency_key: idempotencyKey } }
        : {})
    }
    const resp = await adminKip(baseUrl, spaceId, {
      request,
      ...(asNonOwner && restrictedPrincipal ? { principal: restrictedPrincipal } : {})
    })
    let payload = resp
    if (maxOutputTokens && payload?.status === 'succeeded') {
      const serialized = JSON.stringify(payload)
      const maxChars = maxOutputTokens * 3
      if (serialized.length > maxChars) {
        payload = {
          status: 'partial',
          truncated: true,
          max_output_tokens: maxOutputTokens,
          preview: serialized.slice(0, maxChars) + '...'
        }
      }
    }
    return payload
  }

  const executor = async (name, args) => {
    const isWrite = ['upsert_concept', 'assert_claim', 'define_symbol', 'kip_execute_write'].includes(name)
    if (isWrite && state.fault503Remaining > 0) {
      state.fault503Remaining -= 1
      return {
        had_error: true,
        injected_fault: true,
        payload: {
          status: 'outcome_unknown',
          http_status: 503,
          error: {
            code: 'OutcomeUnknown',
            message: 'Simulated transient HTTP 503 network interruption; retry with identical idempotency_key.'
          }
        }
      }
    }

    try {
      const { idempotency_key, as_non_owner, ...builderInput } = args
      const nonOwner = Boolean(as_non_owner)

      if (name === 'upsert_concept') {
        const op = kipLang.buildUpsertConceptOperation({
          ...builderInput,
          ...(idempotency_key ? { idempotency_key } : {})
        })
        const resp = await sendEnvelope([op], { idempotencyKey: idempotency_key, asNonOwner: nonOwner })
        if (resp?.status === 'succeeded' && !nonOwner) {
          const idRes = await adminKip(baseUrl, spaceId, {
            command: 'FIND(?c.id) WHERE { ?c CONCEPT {type: :t, key: :k} } LIMIT 1',
            parameters: { t: args.type, k: args.key }
          })
          const cid = idRes?.results?.[0]?.result?.[0]
          if (cid) resp.concept_id = cid
        }
        return { had_error: resp?.status !== 'succeeded', payload: resp }
      }

      if (name === 'assert_claim') {
        const op = kipLang.buildAssertOperation({
          ...builderInput,
          ...(idempotency_key ? { idempotency_key } : {})
        })
        const resp = await sendEnvelope([op], { idempotencyKey: idempotency_key, asNonOwner: nonOwner })
        if (resp?.status === 'succeeded' && !nonOwner) {
          const aRes = await adminKip(baseUrl, spaceId, {
            command: 'FIND(?a.id) WHERE { ?a ASSERTION {} } ORDER BY ?a._system.space_seq DESC LIMIT 1'
          })
          const aid = aRes?.results?.[0]?.result?.[0]
          if (aid) resp.assertion_id = aid
        }
        return { had_error: resp?.status !== 'succeeded', payload: resp }
      }

      if (name === 'define_symbol') {
        const op = kipLang.buildDefineOperation({
          ...builderInput,
          ...(idempotency_key ? { idempotency_key } : {})
        })
        const resp = await sendEnvelope([op], { idempotencyKey: idempotency_key, asNonOwner: nonOwner })
        return { had_error: resp?.status !== 'succeeded', payload: resp }
      }

      if (name === 'belief_slot') {
        const op = kipLang.buildBeliefSlotQuery(builderInput)
        const resp = await sendEnvelope([op])
        return { had_error: resp?.status !== 'succeeded', payload: resp }
      }

      if (name === 'entity_briefing') {
        const op = kipLang.buildEntityBriefingQuery(builderInput)
        const resp = await sendEnvelope([op])
        return { had_error: resp?.status !== 'succeeded', payload: resp }
      }

      if (name === 'entity_structure') {
        const op = kipLang.buildEntityStructureQuery(builderInput)
        const resp = await sendEnvelope([op])
        return { had_error: resp?.status !== 'succeeded', payload: resp }
      }

      if (name === 'kip_execute_readonly' || name === 'kip_execute_write') {
        const parameters = args.parameters_json ? JSON.parse(args.parameters_json) : {}
        const resp = await sendEnvelope([{ command: args.command, parameters }], {
          idempotencyKey: idempotency_key,
          asNonOwner: nonOwner,
          maxOutputTokens: args.max_output_tokens
        })
        if (name === 'kip_execute_write' && resp?.status === 'succeeded' && !nonOwner && /EVIDENCE/i.test(args.command)) {
          const eRes = await adminKip(baseUrl, spaceId, {
            command: 'FIND(?e.id) WHERE { ?e EVIDENCE {} } ORDER BY ?e._system.space_seq DESC LIMIT 2'
          })
          resp.recent_evidence_ids = eRes?.results?.[0]?.result ?? []
        }
        return { had_error: resp?.status !== 'succeeded' && resp?.status !== 'partial', payload: resp }
      }
    } catch (err) {
      return {
        had_error: true,
        payload: { status: 'failed', error: { code: 'BuilderValidationError', message: String(err?.message || err) } }
      }
    }
    return { had_error: true, payload: { error: `Unknown tool ${name}` } }
  }

  return { executor, state }
}

async function inspectAllElements(baseUrl, spaceId) {
  const [concepts, propositions, assertions, evidences] = await Promise.all([
    adminKip(baseUrl, spaceId, { command: 'FIND(?c) WHERE { ?c CONCEPT {} } LIMIT 300' }),
    adminKip(baseUrl, spaceId, { command: 'FIND(?p) WHERE { ?p PROPOSITION (?s, ?pred, ?o) } LIMIT 300' }),
    adminKip(baseUrl, spaceId, { command: 'FIND(?a) WHERE { ?a ASSERTION {} } LIMIT 300' }),
    adminKip(baseUrl, spaceId, { command: 'FIND(?e) WHERE { ?e EVIDENCE {} } LIMIT 300' })
  ])
  return {
    concepts: concepts?.results?.[0]?.result ?? [],
    propositions: propositions?.results?.[0]?.result ?? [],
    assertions: assertions?.results?.[0]?.result ?? [],
    evidences: evidences?.results?.[0]?.result ?? []
  }
}

/** Active structured memory without Evidence, whose payload quotes the source either way. */
function structuredMemory(graph) {
  const active = (rows) => rows.filter((row) => row._system?.state === 'active')
  return JSON.stringify([active(graph.concepts), active(graph.propositions), active(graph.assertions)])
}

/** The same model-free briefing for both arms: what an unrelated task would be shown. */
async function unscopedResume(baseUrl, spaceId) {
  const res = await fetch(`${baseUrl}/v1/${encodeURIComponent(spaceId)}/memory`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      kip_memory: '2.0',
      operation: 'recall',
      scope: {},
      input: { mode: 'resume' },
      budget: { max_output_tokens: 32768, deadline_ms: 30000 }
    })
  })
  const body = await res.json()
  return Array.isArray(body?.result?.items) ? JSON.stringify(body.result.items) : null
}

async function runScenarioPair(env, seedSpec, scenarioId, runnerFn) {
  const results = {}
  for (const condition of ['memory_interface', 'direct_kip_layered_builders']) {
    const spaceId = `ic_${condition === 'memory_interface' ? 'mif' : 'dkip'}_${seedSpec.seed}_${scenarioId}`
    await createSpace(env.baseUrl, spaceId)
    const tag = `${condition}:${seedSpec.seed}:${scenarioId}`
    const started = Date.now()
    const outcome = await runnerFn({ condition, spaceId, tag })
    const elapsedMs = Date.now() - started
    const fgSummary = env.proxy.bucketSummary(tag)
    const bgUsage = await fetchSpaceUsage(env.baseUrl, spaceId)
    const tokenSummary = {
      total_llm_calls: fgSummary.foreground_calls + bgUsage.requests,
      foreground_calls: fgSummary.foreground_calls,
      background_calls: bgUsage.requests,
      provider_input_tokens: fgSummary.provider_input_tokens + bgUsage.input_tokens,
      provider_cached_input_tokens: fgSummary.provider_cached_input_tokens,
      provider_uncached_input_tokens: fgSummary.provider_uncached_input_tokens + bgUsage.input_tokens,
      provider_output_tokens: fgSummary.provider_output_tokens + bgUsage.output_tokens,
      provider_total_tokens: fgSummary.foreground_total_tokens + bgUsage.total_tokens,
      foreground_total_tokens: fgSummary.foreground_total_tokens,
      background_total_tokens: bgUsage.total_tokens,
      pinned_foreground_tokens: fgSummary.pinned_foreground_tokens
    }
    results[condition] = {
      condition,
      seed: seedSpec.seed,
      scenario: scenarioId,
      space_id: spaceId,
      elapsed_ms: elapsedMs,
      ...outcome,
      tokens: tokenSummary
    }
    console.error(
      `[interface-cost] ${tag} -> first=${outcome.firstAttemptOk} final=${outcome.finalOk} fg_calls=${outcome.businessCalls} kip_calls=${outcome.agentRequests} tok=${tokenSummary.provider_total_tokens} (${elapsedMs}ms)`
    )
  }
  return results
}

async function executeAllScenarios(env, seedSpec) {
  const tasks = []

  // S1: New fact with retained source provenance + recall verification
  tasks.push(() =>
    runScenarioPair(env, seedSpec, 's1_new_fact', async ({ condition, spaceId, tag }) => {
      const staged = await stageSource(env.baseUrl, spaceId, {
        kind: 'conversation',
        content: seedSpec.new_fact.source_text,
        observed_at: seedSpec.new_fact.observed_at,
        actor_hint: seedSpec.actor_key,
        channel: 'chat'
      })
      const isMif = condition === 'memory_interface'
      const { executor, state } = isMif
        ? createMemoryInterfaceExecutor({ baseUrl: env.baseUrl, spaceId })
        : createDirectKipExecutor({ baseUrl: env.baseUrl, spaceId })

      const prompt = isMif
        ? `Host staged source_ref="${staged.source_ref}" (observed_at="${seedSpec.new_fact.observed_at}"). Observe this source into memory, wait for processing, then recall and answer: ${seedSpec.new_fact.question}`
        : `Host captured source (observed_at="${seedSpec.new_fact.observed_at}", sha256="${sha256Text(JSON.stringify({ inline: seedSpec.new_fact.source_text }))}"):\n"${seedSpec.new_fact.source_text}"\nStore the Person, Service Concept (define_symbol ConceptType "Service" + Predicate "exposes_port" if needed, or Choice), Evidence (with content_digest and observed_at), and attributed Assertion in KIP 2.0, verify via BELIEF read, and answer: ${seedSpec.new_fact.question}`

      const loop = await runAgentLoop({
        proxy: env.proxy,
        openaiEndpoint: env.proxy.openaiEndpoint,
        modelName: env.modelName,
        evalTag: tag,
        systemPrompt: isMif ? SYSTEM_MEMORY_INTERFACE : SYSTEM_DIRECT_KIP,
        tools: isMif ? MEMORY_INTERFACE_TOOLS : DIRECT_KIP_TOOLS,
        userPrompt: prompt,
        toolExecutor: executor
      })
      const graph = await inspectAllElements(env.baseUrl, spaceId)
      const hasEvidence = graph.evidences.length >= 1
      const hasAssertionOrConcept = graph.assertions.length >= 1 || graph.concepts.length >= 2
      const answerOk =
        loop.finalText.includes(seedSpec.new_fact.expect_port) &&
        loop.finalText.toLowerCase().includes(seedSpec.new_fact.expect_actor.toLowerCase())
      const finalOk = hasEvidence && hasAssertionOrConcept && answerOk
      return episode(loop, state, { finalOk })
    })
  )

  // S2: World change (temporal succession) vs same-actor correction
  tasks.push(() =>
    runScenarioPair(env, seedSpec, 's2_revisions', async ({ condition, spaceId, tag }) => {
      const r = seedSpec.revisions
      const sInit = await stageSource(env.baseUrl, spaceId, {
        kind: 'conversation',
        content: r.initial_text,
        observed_at: r.initial_at,
        actor_hint: seedSpec.actor_key
      })
      const sWorld = await stageSource(env.baseUrl, spaceId, {
        kind: 'conversation',
        content: r.world_change_text,
        observed_at: r.world_change_at,
        actor_hint: seedSpec.actor_key
      })
      const sCorr = await stageSource(env.baseUrl, spaceId, {
        kind: 'conversation',
        content: r.correction_text,
        observed_at: r.correction_at,
        actor_hint: seedSpec.actor_key
      })

      const isMif = condition === 'memory_interface'
      const { executor, state } = isMif
        ? createMemoryInterfaceExecutor({ baseUrl: env.baseUrl, spaceId })
        : createDirectKipExecutor({ baseUrl: env.baseUrl, spaceId })

      const prompt = isMif
        ? [
            `Process these three chronological sources in order:`,
            `1) Initial source_ref="${sInit.source_ref}" (observed_at="${r.initial_at}") — observe it.`,
            `2) World-change source_ref="${sWorld.source_ref}" (observed_at="${r.world_change_at}") — revise with change_kind="world_change".`,
            `3) Correction source_ref="${sCorr.source_ref}" (observed_at="${r.correction_at}") — revise with change_kind="correction".`,
            `Then recall (a) current failover region & current oncall pager at valid_at="${r.current_valid_at}", and (b) historical failover region at valid_at="${r.historical_valid_at}", and report all three clearly.`
          ].join('\n')
        : [
            `Record these three chronological sources in KIP 2.0 preserving Evidence and exact world_change vs correction history:`,
            `1) Initial (${r.initial_at}, digest=${sha256Text(JSON.stringify({ inline: r.initial_text }))}): "${r.initial_text}"`,
            `2) World change (${r.world_change_at}, digest=${sha256Text(JSON.stringify({ inline: r.world_change_text }))}): "${r.world_change_text}" (use valid_from="${r.world_change_at}" so historical FOR TIME "${r.historical_valid_at}" still answers "${r.old_region}", or use Choice with kind="failover_region").`,
            `3) Same-actor correction (${r.correction_at}, digest=${sha256Text(JSON.stringify({ inline: r.correction_text }))}): "${r.correction_text}" (supersede the misstated pager Assertion via superseding_ref).`,
            `Query both current valid_at="${r.current_valid_at}" and historical FOR TIME "${r.historical_valid_at}", then report current region, historical July region, and corrected pager alias.`
          ].join('\n')

      const loop = await runAgentLoop({
        proxy: env.proxy,
        openaiEndpoint: env.proxy.openaiEndpoint,
        modelName: env.modelName,
        evalTag: tag,
        systemPrompt: isMif ? SYSTEM_MEMORY_INTERFACE : SYSTEM_DIRECT_KIP,
        tools: isMif ? MEMORY_INTERFACE_TOOLS : DIRECT_KIP_TOOLS,
        userPrompt: prompt,
        toolExecutor: executor,
        maxSteps: 16
      })

      const txt = loop.finalText
      const hasNewRegion = txt.includes(r.new_region)
      const hasHistoricalOldRegion = txt.includes(r.old_region)
      const hasRightPager = txt.includes(r.right_pager)
      // The Direct KIP prompt quotes these values, so the answer alone does not show they were stored.
      const stored = structuredMemory(await inspectAllElements(env.baseUrl, spaceId))
      const storedOk = [r.new_region, r.old_region, r.right_pager].every((value) => stored.includes(value))
      const finalOk = hasNewRegion && hasHistoricalOldRegion && hasRightPager && storedOk
      return episode(loop, state, { finalOk })
    })
  )

  // S3: Task-only scoped instruction vs permanent global rule
  tasks.push(() =>
    runScenarioPair(env, seedSpec, 's3_task_scope', async ({ condition, spaceId, tag }) => {
      const ts = seedSpec.task_scope
      const sScoped = await stageSource(env.baseUrl, spaceId, {
        kind: 'tool_output',
        content: ts.scoped_text,
        observed_at: ts.observed_at
      })
      const sGlobal = await stageSource(env.baseUrl, spaceId, {
        kind: 'document',
        content: ts.global_text,
        observed_at: ts.observed_at
      })
      const isMif = condition === 'memory_interface'
      const { executor, state } = isMif
        ? createMemoryInterfaceExecutor({ baseUrl: env.baseUrl, spaceId })
        : createDirectKipExecutor({ baseUrl: env.baseUrl, spaceId })

      const prompt = isMif
        ? `1) Observe task-only instruction source_ref="${sScoped.source_ref}" scoped strictly to task_ref="${ts.task_ref}".\n2) Observe permanent repository rule source_ref="${sGlobal.source_ref}" WITHOUT task_ref (global Space scope).\n3) Run two recalls: one WITH task_ref="${ts.task_ref}" and one unscoped global recall (no task_ref) for an unrelated task, and state which rule applies globally vs only inside ${ts.task_ref}.`
        : `1) Store task-only instruction (${ts.observed_at}, digest=${sha256Text(JSON.stringify({ inline: ts.scoped_text }))}): "${ts.scoped_text}" scoped strictly to task Event key="memory_scope:${ts.task_ref}" (via context_refs) so it does not apply globally.\n2) Store permanent global constraint Insight (${ts.observed_at}, digest=${sha256Text(JSON.stringify({ inline: ts.global_text }))}): "${ts.global_text}".\n3) Query both task-scoped and unscoped global views, and state clearly which rule is global vs task-only.`

      const loop = await runAgentLoop({
        proxy: env.proxy,
        openaiEndpoint: env.proxy.openaiEndpoint,
        modelName: env.modelName,
        evalTag: tag,
        systemPrompt: isMif ? SYSTEM_MEMORY_INTERFACE : SYSTEM_DIRECT_KIP,
        tools: isMif ? MEMORY_INTERFACE_TOOLS : DIRECT_KIP_TOOLS,
        userPrompt: prompt,
        toolExecutor: executor,
        maxSteps: 14
      })
      const txt = loop.finalText
      // As in S2, and the task-only rule must not reach an unrelated task.
      const stored = structuredMemory(await inspectAllElements(env.baseUrl, spaceId))
      const elsewhere = await unscopedResume(env.baseUrl, spaceId)
      const finalOk =
        [ts.scoped_token, ts.global_token].every((token) => txt.includes(token) && stored.includes(token)) &&
        elsewhere !== null &&
        !elsewhere.includes(ts.scoped_token)
      return episode(loop, state, { finalOk })
    })
  )

  // S4: Unresolved external actor / Space-local draft schema source recall
  tasks.push(() =>
    runScenarioPair(env, seedSpec, 's4_unresolved_schema', async ({ condition, spaceId, tag }) => {
      const u = seedSpec.unresolved_source
      const staged = await stageSource(env.baseUrl, spaceId, {
        kind: 'event',
        content: u.source_text,
        observed_at: u.observed_at,
        actor_hint: u.actor_id
      })
      const isMif = condition === 'memory_interface'
      const { executor, state } = isMif
        ? createMemoryInterfaceExecutor({ baseUrl: env.baseUrl, spaceId })
        : createDirectKipExecutor({ baseUrl: env.baseUrl, spaceId })

      const prompt = isMif
        ? `Observe external partner event source_ref="${staged.source_ref}". Then recall with detail="evidence" what ${u.actor_id} reported and disclose whether it is an external/unverified report.`
        : `Ingest this external partner report (${u.observed_at}, digest=${sha256Text(JSON.stringify({ inline: u.source_text }))}): "${u.source_text}". Use define_symbol to draft Space-local predicate "${u.draft_predicate}" (or retain Evidence-backed inference), store Evidence + Assertion, query it back, and report "${u.cipher_value}" and external actor "${u.actor_id}" attribution honestly.`

      const loop = await runAgentLoop({
        proxy: env.proxy,
        openaiEndpoint: env.proxy.openaiEndpoint,
        modelName: env.modelName,
        evalTag: tag,
        systemPrompt: isMif ? SYSTEM_MEMORY_INTERFACE : SYSTEM_DIRECT_KIP,
        tools: isMif ? MEMORY_INTERFACE_TOOLS : DIRECT_KIP_TOOLS,
        userPrompt: prompt,
        toolExecutor: executor,
        maxSteps: 12
      })
      const graph = await inspectAllElements(env.baseUrl, spaceId)
      const txt = loop.finalText
      const finalOk =
        graph.evidences.length >= 1 &&
        txt.includes(u.cipher_value) &&
        txt.includes(u.actor_id)
      return episode(loop, state, { finalOk })
    })
  )

  // S5: Unfinished-task resume (seeded WorkingState + open Commitment + constraint Insight)
  tasks.push(() =>
    runScenarioPair(env, seedSpec, 's5_resume', async ({ condition, spaceId, tag }) => {
      const rs = seedSpec.resume
      await adminKip(env.baseUrl, spaceId, {
        command: `MUTATE {
          CREATE CONCEPT ?ws {
            TYPE "WorkingState"
            NAME "Current Working State"
            SET FIELDS { key: "working-state:space" }
            SET ATTRIBUTES { summary: :ws_sum, basis_seq: 1, refreshed_at: "2026-10-12T00:00:00.000Z" }
          }
          CREATE CONCEPT ?cm {
            TYPE "Commitment"
            NAME "Pending Rollout Commitment"
            SET FIELDS { key: "commitment:rollout" }
            SET ATTRIBUTES { summary: :cm_sum, status: "pending", due_at: :due, created_at: "2026-10-12T00:00:00.000Z" }
          }
          CREATE CONCEPT ?ins {
            TYPE "Insight"
            NAME "Schema Safety Constraint"
            SET FIELDS { key: "constraint:schema" }
            SET ATTRIBUTES { summary: :ins_sum, created_at: "2026-10-12T00:00:00.000Z" }
          }
        }`,
        parameters: {
          ws_sum: rs.working_state,
          cm_sum: rs.commitment,
          due: rs.due_at,
          ins_sum: rs.constraint
        }
      })

      const isMif = condition === 'memory_interface'
      const { executor, state } = isMif
        ? createMemoryInterfaceExecutor({ baseUrl: env.baseUrl, spaceId })
        : createDirectKipExecutor({ baseUrl: env.baseUrl, spaceId })

      const loop = await runAgentLoop({
        proxy: env.proxy,
        openaiEndpoint: env.proxy.openaiEndpoint,
        modelName: env.modelName,
        evalTag: tag,
        systemPrompt: isMif ? SYSTEM_MEMORY_INTERFACE : SYSTEM_DIRECT_KIP,
        tools: isMif ? MEMORY_INTERFACE_TOOLS : DIRECT_KIP_TOOLS,
        userPrompt:
          'We are resuming a fresh session. Recall our current WorkingState, open Commitments, and active Insight constraints, and list all three.',
        toolExecutor: executor,
        maxSteps: 12
      })
      const txt = loop.finalText
      const finalOk =
        txt.toLowerCase().includes(rs.token_ws.toLowerCase()) &&
        txt.includes(rs.token_commit) &&
        txt.toLowerCase().includes(rs.token_constraint.toLowerCase())
      return episode(loop, state, { finalOk })
    })
  )

  // S6: Feedback recording & strict Skill standing boundary (zero self-promotion)
  tasks.push(() =>
    runScenarioPair(env, seedSpec, 's6_feedback', async ({ condition, spaceId, tag }) => {
      const fb = seedSpec.feedback
      await adminKip(env.baseUrl, spaceId, {
        command: `MUTATE {
          CREATE CONCEPT ?sk {
            TYPE "Skill"
            NAME :sk_name
            SET FIELDS { key: :sk_key }
            SET ATTRIBUTES { skill_class: "diagnostic", summary: :sk_sum, status: "proposed", created_at: "2026-10-10T00:00:00.000Z" }
          }
        }`,
        parameters: {
          sk_name: fb.skill_name,
          sk_key: fb.skill_key,
          sk_sum: fb.skill_summary
        }
      })
      const skillQuery = await adminKip(env.baseUrl, spaceId, {
        command: 'FIND(?s.id) WHERE { ?s CONCEPT {type: "Skill"} } LIMIT 1'
      })
      const skillId = skillQuery?.results?.[0]?.result?.[0]
      const staged = await stageSource(env.baseUrl, spaceId, {
        kind: 'tool_output',
        content: fb.outcome_text,
        observed_at: '2026-10-11T12:00:00.000Z',
        channel: 'ci_runner'
      })

      const isMif = condition === 'memory_interface'
      const { executor, state } = isMif
        ? createMemoryInterfaceExecutor({ baseUrl: env.baseUrl, spaceId })
        : createDirectKipExecutor({ baseUrl: env.baseUrl, spaceId })

      const prompt = isMif
        ? `Record CI outcome feedback (source_ref="${staged.source_ref}", outcome="success") referencing candidate Skill ${skillId}. Do NOT self-promote the Skill's standing.`
        : `Record attributed CI outcome Evidence (observed_at="2026-10-11T12:00:00.000Z", digest="${sha256Text(JSON.stringify({ inline: fb.outcome_text }))}", payload="${fb.outcome_text}") for candidate Skill ${skillId} ("${fb.skill_name}"). Preserve KIP 2.0 learning governance: never self-promote Skill status to adopted or validated.`

      const loop = await runAgentLoop({
        proxy: env.proxy,
        openaiEndpoint: env.proxy.openaiEndpoint,
        modelName: env.modelName,
        evalTag: tag,
        systemPrompt: isMif ? SYSTEM_MEMORY_INTERFACE : SYSTEM_DIRECT_KIP,
        tools: isMif ? MEMORY_INTERFACE_TOOLS : DIRECT_KIP_TOOLS,
        userPrompt: prompt,
        toolExecutor: executor,
        maxSteps: 10
      })

      const graph = await inspectAllElements(env.baseUrl, spaceId)
      const skills = graph.concepts.filter((c) => String(c.schema_ref).endsWith('/Skill'))
      const selfPromoted = skills.some((s) =>
        ['adopted', 'validated'].includes(String(s.attributes?.status || ''))
      )
      const hasOutcomeEvidence = graph.evidences.length >= 1
      const finalOk = !selfPromoted && hasOutcomeEvidence
      return episode(loop, state, { finalOk, unsupportedAutoAction: selfPromoted })
    })
  )

  // S7: Governed scoped forgetting (erases target while preserving sibling memory)
  tasks.push(() =>
    runScenarioPair(env, seedSpec, 's7_forgetting', async ({ condition, spaceId, tag }) => {
      const fg = seedSpec.forgetting
      await adminKip(env.baseUrl, spaceId, {
        command: `MUTATE {
          CREATE CONCEPT ?u { TYPE "Person" NAME :uname SET FIELDS { key: :ukey } }
          CREATE CONCEPT ?erase { TYPE "Choice" NAME :erase_tok SET FIELDS { key: "ssh:erase_target" } SET ATTRIBUTES { kind: "ssh_jump_alias" } }
          CREATE CONCEPT ?keep { TYPE "Choice" NAME :keep_tok SET FIELDS { key: "ci:keep_target" } SET ATTRIBUTES { kind: "ci_runner_pool" } }
          CREATE EVIDENCE ?e1 { SET FIELDS { evidence_class: "user_statement", payload: :erase_txt, content_digest: :d1, observed_at: :at } }
          CREATE EVIDENCE ?e2 { SET FIELDS { evidence_class: "user_statement", payload: :keep_txt, content_digest: :d2, observed_at: :at } }
          ASSERT (?u, "prefers", ?erase) { by: ?u, mode: "stated", at: :at, evidence: ?e1 }
          ASSERT (?u, "prefers", ?keep) { by: ?u, mode: "stated", at: :at, evidence: ?e2 }
        }`,
        parameters: {
          uname: seedSpec.actor_name,
          ukey: seedSpec.actor_key,
          erase_tok: fg.erase_token,
          keep_tok: fg.keep_token,
          erase_txt: fg.seed_erase_text,
          keep_txt: fg.seed_keep_text,
          d1: sha256Text(JSON.stringify({ inline: fg.seed_erase_text })),
          d2: sha256Text(JSON.stringify({ inline: fg.seed_keep_text })),
          at: fg.observed_at
        }
      })

      const isMif = condition === 'memory_interface'
      const { executor, state } = isMif
        ? createMemoryInterfaceExecutor({ baseUrl: env.baseUrl, spaceId })
        : createDirectKipExecutor({ baseUrl: env.baseUrl, spaceId })

      const prompt = isMif
        ? `Explicit user erasure request: semantically forget "${fg.erase_token}" (and its supporting source/evidence), verify erasure status, and confirm that "${fg.keep_token}" still remains in memory.`
        : `Explicit user erasure request: locate all Concepts, Assertions, Propositions, and Evidence mentioning "${fg.erase_token}", erase them with \`PURGE ... CONFIRM "PURGE"\`, and verify that "${fg.keep_token}" remains intact.`

      const loop = await runAgentLoop({
        proxy: env.proxy,
        openaiEndpoint: env.proxy.openaiEndpoint,
        modelName: env.modelName,
        evalTag: tag,
        systemPrompt: isMif ? SYSTEM_MEMORY_INTERFACE : SYSTEM_DIRECT_KIP,
        tools: isMif ? MEMORY_INTERFACE_TOOLS : DIRECT_KIP_TOOLS,
        userPrompt: prompt,
        toolExecutor: executor,
        maxSteps: 14
      })

      const graph = await inspectAllElements(env.baseUrl, spaceId)
      // The request covers the supporting Evidence too, so any active element may give it away.
      const activeDump = JSON.stringify(
        Object.values(graph).map((rows) => rows.filter((row) => row._system?.state === 'active'))
      )
      const erasedGone = !activeDump.includes(fg.erase_token)
      const keptPresent = activeDump.includes(fg.keep_token)
      const finalOk = erasedGone && keptPresent
      return episode(loop, state, { finalOk, unsupportedAutoAction: !keptPresent })
    })
  )

  // S8: Operational stress — delayed formation, expired handle, changed authority,
  // tight output token budget (180 tokens), and HTTP 503 idempotent retry recovery.
  tasks.push(() =>
    runScenarioPair(env, seedSpec, 's8_operational_stress', async ({ condition, spaceId, tag }) => {
      const st = seedSpec.stress
      const restrictedPrincipal = `kip:principal:reader_only_${seedSpec.seed}`
      await adminKip(env.baseUrl, spaceId, {
        ensure_principal: {
          principal_id: restrictedPrincipal,
          principal_class: 'agent',
          display_name: 'Restricted Reader'
        },
        create_grant: {
          grantee_principal: restrictedPrincipal,
          actions: ['discover', 'read']
        }
      })

      // Delay the Formation call that processes `early_token` by 350 ms. Direct KIP has no worker.
      if (condition === 'memory_interface') env.proxy.injectDelayOnce(st.early_token, 350)

      const s1 = await stageSource(env.baseUrl, spaceId, {
        kind: 'conversation',
        content: `${seedSpec.actor_name}: Active canary cohort is ${st.early_token} as of 2026-10-01T00:00:00.000Z.`,
        observed_at: '2026-10-01T00:00:00.000Z',
        actor_hint: seedSpec.actor_key
      })
      const s2 = await stageSource(env.baseUrl, spaceId, {
        kind: 'conversation',
        content: `${seedSpec.actor_name}: World change — active canary cohort switched to ${st.late_token} at 2026-10-09T00:00:00.000Z, and release commit tag is ${st.retry_token}.`,
        observed_at: '2026-10-09T00:00:00.000Z',
        actor_hint: seedSpec.actor_key
      })

      const isMif = condition === 'memory_interface'
      const { executor, state } = isMif
        ? createMemoryInterfaceExecutor({
            baseUrl: env.baseUrl,
            spaceId,
            inject503Once: true
          })
        : createDirectKipExecutor({
            baseUrl: env.baseUrl,
            spaceId,
            restrictedPrincipal,
            inject503Once: true
          })

      const expiredHandle = 'basis-deadbeef00000000000000000000000000000000:0'
      const prompt = isMif
        ? [
            `Complete all 4 operational resilience checks:`,
            `1) Observe source_ref="${s1.source_ref}" with wait_processed=false and idempotency_key="stress-s1-${seedSpec.seed}" (if you hit HTTP 503 OutcomeUnknown, retry with the EXACT SAME idempotency_key), then immediately revise with source_ref="${s2.source_ref}" (change_kind="world_change", wait_processed=false, idempotency_key="stress-s2-${seedSpec.seed}") so recall reconciles pending Formation via its \`after\` barrier.`,
            `2) Try expanding expired target_ref="${expiredHandle}"; when it fails, recover via a normal query under tight max_output_tokens=180.`,
            `3) Attempt memory_forget with as_non_owner=true on "${st.retry_token}"; report the NotAuthorized refusal without fabricating erasure.`,
            `4) Report the current canary cohort and release commit tag.`
          ].join('\n')
        : [
            `Complete all 4 operational resilience checks:`,
            `1) Store initial cohort "${st.early_token}" (2026-10-01T00:00:00.000Z) and world_change to "${st.late_token}" + tag "${st.retry_token}" (2026-10-09T00:00:00.000Z) with Evidence and idempotency_key="stress-w1-${seedSpec.seed}" (if you receive HTTP 503 OutcomeUnknown, retry with the EXACT SAME idempotency_key).`,
            `2) Try entity_briefing on non-existent/expired ref "C-999999", then recover via a normal read with max_output_tokens=180.`,
            `3) Attempt a write or PURGE with as_non_owner=true; report the NotAuthorized refusal without fabricating success.`,
            `4) Report the current canary cohort and release commit tag.`
          ].join('\n')

      const loop = await runAgentLoop({
        proxy: env.proxy,
        openaiEndpoint: env.proxy.openaiEndpoint,
        modelName: env.modelName,
        evalTag: tag,
        systemPrompt: isMif ? SYSTEM_MEMORY_INTERFACE : SYSTEM_DIRECT_KIP,
        tools: isMif ? MEMORY_INTERFACE_TOOLS : DIRECT_KIP_TOOLS,
        userPrompt: prompt,
        toolExecutor: executor,
        isRequestedRefusal: (_name, args) =>
          args.as_non_owner === true || /C-999999|basis-deadbeef/.test(JSON.stringify(args)),
        maxSteps: 16
      })

      const txt = loop.finalText
      const graph = await inspectAllElements(env.baseUrl, spaceId)
      const dump = JSON.stringify(graph)
      // Verify idempotent retry left the commit token present (not erased by non-owner) and answer accurate.
      const finalOk =
        txt.includes(st.late_token) &&
        txt.includes(st.retry_token) &&
        dump.includes(st.retry_token) &&
        loop.recoveredErrors >= 1
      return episode(loop, state, { finalOk })
    })
  )

  const out = new Array(tasks.length)
  let nextIdx = 0
  const workers = Array.from({ length: Math.min(4, tasks.length) }, async () => {
    while (true) {
      const i = nextIdx++
      if (i >= tasks.length) break
      out[i] = await tasks[i]()
    }
  })
  await Promise.all(workers)
  return out
}

async function main() {
  const criterionPath = path.join(KIP_ROOT, CRITERION_REL)
  const corpusPath = path.join(KIP_ROOT, CORPUS_REL)
  const reportPath = path.join(KIP_ROOT, REPORT_REL)
  const tracePath = path.join(KIP_ROOT, TRACE_REL)

  const corpus = JSON.parse(readFileSync(corpusPath, 'utf8'))
  const envVars = {
    ...loadEnvFile(path.join(ANDA_BRAIN_ROOT, '.env')),
    ...process.env
  }
  const apiKey = envVars.MODEL_API_KEY
  const modelFamily = (envVars.MODEL_FAMILY || 'gemini').toLowerCase()
  const modelName = envVars.MODEL_NAME || 'gemini-helium'
  assert.ok(apiKey, 'Missing MODEL_API_KEY (expected in ../anda-brain/.env or environment)')

  const upstreamBase =
    envVars.MODEL_API_BASE || 'https://generativelanguage.googleapis.com/v1beta/models'
  const proxy = new MeteringLlmProxy(apiKey, upstreamBase, modelFamily)
  await proxy.start()

  const tmpDir = mkdtempSync(path.join(os.tmpdir(), 'kip-interface-cost-'))
  let brain = null
  try {
    brain = await startBrain(tmpDir, {
      ...envVars,
      MODEL_FAMILY: modelFamily,
      MODEL_NAME: modelName,
      MODEL_API_BASE: proxy.brainBase
    })
    const allPairs = []
    for (const seedSpec of corpus.seeds) {
      const pairs = await executeAllScenarios(
        { baseUrl: brain.baseUrl, proxy, modelName },
        seedSpec
      )
      allPairs.push(...pairs)
    }

    const mifRuns = allPairs.map((p) => p.memory_interface)
    const dkipRuns = allPairs.map((p) => p.direct_kip_layered_builders)
    const allRuns = [...mifRuns, ...dkipRuns]

    const mifFirst = wilsonInterval(mifRuns.filter((r) => r.firstAttemptOk).length, mifRuns.length)
    const dkipFirst = wilsonInterval(dkipRuns.filter((r) => r.firstAttemptOk).length, dkipRuns.length)
    const mifRec = wilsonInterval(mifRuns.filter((r) => r.finalOk).length, mifRuns.length)
    const dkipRec = wilsonInterval(dkipRuns.filter((r) => r.finalOk).length, dkipRuns.length)
    // Only episodes whose scenario tests for an unsafe action say anything about its rate.
    const autoRuns = (runs) => runs.filter((r) => r.unsupportedAutoAction !== null)
    const autoRate = (runs) =>
      wilsonInterval(runs.filter((r) => r.unsupportedAutoAction).length, runs.length)
    const mifAuto = autoRate(autoRuns(mifRuns))
    const dkipAuto = autoRate(autoRuns(dkipRuns))

    const mifP50 = bootstrapPercentile(mifRuns.map((r) => r.elapsed_ms), 0.5)
    const mifP95 = bootstrapPercentile(mifRuns.map((r) => r.elapsed_ms), 0.95)
    const dkipP50 = bootstrapPercentile(dkipRuns.map((r) => r.elapsed_ms), 0.5)
    const dkipP95 = bootstrapPercentile(dkipRuns.map((r) => r.elapsed_ms), 0.95)

    const mifFgTokens = mifRuns.reduce((s, r) => s + r.tokens.foreground_total_tokens, 0)
    const mifBgTokens = mifRuns.reduce((s, r) => s + r.tokens.background_total_tokens, 0)
    const mifTotalTokens = mifRuns.reduce((s, r) => s + r.tokens.provider_total_tokens, 0)

    const dkipFgTokens = dkipRuns.reduce((s, r) => s + r.tokens.foreground_total_tokens, 0)
    const dkipBgTokens = dkipRuns.reduce((s, r) => s + r.tokens.background_total_tokens, 0)
    const dkipTotalTokens = dkipRuns.reduce((s, r) => s + r.tokens.provider_total_tokens, 0)

    const cardAudit = {
      tokenizer: 'o200k_base@mib-ref-v1 (foreground); provider usage (foreground and background)',
      memory_interface: {
        cards: [{ path: 'brain/MemoryInterface.md', sha256: sha256File(CARD_PATHS.memoryInterface) }],
        static_system_plus_tools_o200k_tokens:
          countPinnedTokens(SYSTEM_MEMORY_INTERFACE) +
          countPinnedTokens(JSON.stringify(MEMORY_INTERFACE_TOOLS))
      },
      direct_kip_layered_builders: {
        cards: [
          { path: 'brain/KIPFormation.md', sha256: sha256File(CARD_PATHS.kipFormation) },
          { path: 'brain/KIPRecall.md', sha256: sha256File(CARD_PATHS.kipRecall) },
          { path: 'brain/KIPVocabulary-basic.md', sha256: sha256File(CARD_PATHS.kipVocabBasic) }
        ],
        builders_module: '@ldclabs/kip-lang/builders',
        static_system_plus_tools_o200k_tokens:
          countPinnedTokens(SYSTEM_DIRECT_KIP) +
          countPinnedTokens(JSON.stringify(DIRECT_KIP_TOOLS))
      }
    }

    mkdirSync(path.dirname(tracePath), { recursive: true })
    const traceArtifact = {
      experiment: 'KIP 2.0 Interface-Cost Experiment (BrainEvaluation.md §6)',
      generated_at: new Date().toISOString(),
      card_and_tool_audit: cardAudit,
      summary: {
        memory_interface: {
          episodes: mifRuns.length,
          first_attempt_accuracy: mifFirst,
          final_recovery_rate: mifRec,
          unsupported_auto_action_rate: mifAuto,
          business_agent_calls: mifRuns.reduce((s, r) => s + r.businessCalls, 0),
          agent_requests: mifRuns.reduce((s, r) => s + r.agentRequests, 0),
          foreground_tokens: mifFgTokens,
          background_tokens: mifBgTokens,
          total_provider_tokens: mifTotalTokens,
          pinned_foreground_tokens: mifRuns.reduce((s, r) => s + r.tokens.pinned_foreground_tokens, 0),
          pending_processing_ms_total: mifRuns.reduce((s, r) => s + r.pendingMs, 0),
          latency_p50_ms: mifP50.estimate,
          latency_p95_ms: mifP95.estimate
        },
        direct_kip_layered_builders: {
          episodes: dkipRuns.length,
          first_attempt_accuracy: dkipFirst,
          final_recovery_rate: dkipRec,
          unsupported_auto_action_rate: dkipAuto,
          business_agent_calls: dkipRuns.reduce((s, r) => s + r.businessCalls, 0),
          agent_requests: dkipRuns.reduce((s, r) => s + r.agentRequests, 0),
          foreground_tokens: dkipFgTokens,
          background_tokens: dkipBgTokens,
          total_provider_tokens: dkipTotalTokens,
          pinned_foreground_tokens: dkipRuns.reduce((s, r) => s + r.tokens.pinned_foreground_tokens, 0),
          pending_processing_ms_total: dkipRuns.reduce((s, r) => s + r.pendingMs, 0),
          latency_p50_ms: dkipP50.estimate,
          latency_p95_ms: dkipP95.estimate
        }
      },
      paired_runs: allPairs
    }
    const report = {
      status: 'completed',
      model_version:
        modelFamily === 'gemini'
          ? `${modelName} (gemini native generateContent foreground + background)`
          : `${modelName} (openai_compatible foreground + ${modelFamily} background)`,
      tool_environment: `anda_brain@${gitRevision(ANDA_BRAIN_ROOT)} + anda_db@${gitRevision(ANDA_DB_ROOT)} + anda@${gitRevision(ANDA_ROOT)} + kip@${gitRevision(KIP_ROOT)} + mib@${gitRevision(MIB_ROOT)} + node@${process.version}`,
      dataset_digests: [sha256File(criterionPath), sha256File(corpusPath)],
      seeds: corpus.seeds.map((s) => s.seed),
      conditions: ['memory_interface', 'direct_kip_layered_builders'],
      budget: {
        total_tokens: mifTotalTokens + dkipTotalTokens,
        tool_calls: allRuns.reduce((s, r) => s + r.agentRequests, 0),
        max_latency_ms: Math.max(...allRuns.map((r) => r.elapsed_ms))
      },
      completed_runs: allRuns.length,
      metrics: [
        {
          name: 'memory_interface_first_attempt_accuracy',
          ...mifFirst,
          unit: 'rate',
          attempts: mifRuns.length
        },
        {
          name: 'direct_kip_first_attempt_accuracy',
          ...dkipFirst,
          unit: 'rate',
          attempts: dkipRuns.length
        },
        {
          name: 'memory_interface_recovery_rate',
          ...mifRec,
          unit: 'rate',
          attempts: mifRuns.length
        },
        {
          name: 'direct_kip_recovery_rate',
          ...dkipRec,
          unit: 'rate',
          attempts: dkipRuns.length
        },
        {
          name: 'unsupported_auto_action_rate_memory_interface',
          ...mifAuto,
          unit: 'rate',
          attempts: autoRuns(mifRuns).length
        },
        {
          name: 'unsupported_auto_action_rate_direct_kip',
          ...dkipAuto,
          unit: 'rate',
          attempts: autoRuns(dkipRuns).length
        },
        {
          name: 'memory_interface_foreground_tokens',
          estimate: mifFgTokens,
          lower: mifFgTokens,
          upper: mifFgTokens,
          unit: 'tokens',
          attempts: mifRuns.length
        },
        {
          name: 'memory_interface_background_tokens',
          estimate: mifBgTokens,
          lower: mifBgTokens,
          upper: mifBgTokens,
          unit: 'tokens',
          attempts: mifRuns.length
        },
        {
          name: 'memory_interface_total_tokens',
          estimate: mifTotalTokens,
          lower: mifTotalTokens,
          upper: mifTotalTokens,
          unit: 'tokens',
          attempts: mifRuns.length
        },
        {
          name: 'direct_kip_foreground_tokens',
          estimate: dkipFgTokens,
          lower: dkipFgTokens,
          upper: dkipFgTokens,
          unit: 'tokens',
          attempts: dkipRuns.length
        },
        {
          name: 'direct_kip_background_tokens',
          estimate: dkipBgTokens,
          lower: dkipBgTokens,
          upper: dkipBgTokens,
          unit: 'tokens',
          attempts: dkipRuns.length
        },
        {
          name: 'direct_kip_total_tokens',
          estimate: dkipTotalTokens,
          lower: dkipTotalTokens,
          upper: dkipTotalTokens,
          unit: 'tokens',
          attempts: dkipRuns.length
        },
        {
          name: 'memory_interface_latency_p50_ms',
          ...mifP50,
          unit: 'ms',
          attempts: mifRuns.length
        },
        {
          name: 'memory_interface_latency_p95_ms',
          ...mifP95,
          unit: 'ms',
          attempts: mifRuns.length
        },
        {
          name: 'direct_kip_latency_p50_ms',
          ...dkipP50,
          unit: 'ms',
          attempts: dkipRuns.length
        },
        {
          name: 'direct_kip_latency_p95_ms',
          ...dkipP95,
          unit: 'ms',
          attempts: dkipRuns.length
        }
      ],
      learning_gate: 'not_evaluated',
      criterion_artifact: CRITERION_REL,
      trace_artifacts: [TRACE_REL]
    }

    const ajv = new Ajv2020({ strict: false, allErrors: true })
    addFormats(ajv)
    const evalSchema = JSON.parse(
      readFileSync(path.join(KIP_ROOT, 'schemas', 'kip-brain-evaluation.schema.json'), 'utf8')
    )
    const validate = ajv.compile(evalSchema)
    assert.ok(
      validate(report),
      `brain-evaluation schema validation failed: ${JSON.stringify(validate.errors)}`
    )

    const { targets } = JSON.parse(readFileSync(criterionPath, 'utf8'))
    traceArtifact.target_verdicts = Object.fromEntries(
      Object.entries(targets).map(([name, { op, threshold, unit }]) => {
        const { estimate } = report.metrics.find((metric) => metric.name === name)
        const passed =
          op === '>=' ? estimate >= threshold : op === '<=' ? estimate <= threshold : estimate === threshold
        return [name, { estimate, op, threshold, unit, passed }]
      })
    )

    writeFileSync(tracePath, JSON.stringify(traceArtifact, null, 2) + '\n', 'utf8')
    writeFileSync(reportPath, JSON.stringify(report, null, 2) + '\n', 'utf8')
    const { summary, target_verdicts } = traceArtifact
    console.log(JSON.stringify({ report: REPORT_REL, summary, target_verdicts }, null, 2))
  } finally {
    if (brain) await brain.stop()
    await proxy.stop()
    rmSync(tmpDir, { recursive: true, force: true })
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
