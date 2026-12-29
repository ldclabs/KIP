import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
export const PLUGIN_ROOT = path.resolve(HERE, '..')

let cachedModules = null

/**
 * Resolves @ldclabs/kip-lang and @ldclabs/kip-mcp from either the installed
 * plugin vendor/ tree or the KIP monorepo packages/ tree.
 */
export async function loadKipModules() {
  if (cachedModules) return cachedModules
  const vendorLang = path.join(
    PLUGIN_ROOT,
    'vendor',
    'node_modules',
    '@ldclabs',
    'kip-lang',
    'dist',
    'index.js'
  )
  const vendorMcp = path.join(
    PLUGIN_ROOT,
    'vendor',
    'node_modules',
    '@ldclabs',
    'kip-mcp',
    'dist',
    'index.js'
  )
  const repoLang = path.resolve(PLUGIN_ROOT, '..', '..', 'packages', 'kip-lang', 'dist', 'index.js')
  const repoMcp = path.resolve(PLUGIN_ROOT, '..', '..', 'packages', 'kip-mcp', 'dist', 'index.js')

  const langPath = existsSync(vendorLang) ? vendorLang : repoLang
  const mcpPath = existsSync(vendorMcp) ? vendorMcp : repoMcp
  const docsRoot = pathToFileURL(path.join(path.dirname(mcpPath), 'docs') + path.sep)

  const [kipLang, kipMcp] = await Promise.all([
    import(pathToFileURL(langPath).href),
    import(pathToFileURL(mcpPath).href)
  ])
  cachedModules = { kipLang, kipMcp, docsRoot }
  return cachedModules
}

export function resolvePluginDataDir() {
  const base =
    process.env.PLUGIN_DATA?.trim() ||
    path.join(os.homedir(), '.gemini', 'antigravity', 'plugin_data', 'kip-memory')
  mkdirSync(path.join(base, 'sessions'), { recursive: true, mode: 0o700 })
  mkdirSync(path.join(base, 'cursors'), { recursive: true, mode: 0o700 })
  return base
}

export function sanitizeFileKey(value, fallback = 'default') {
  const clean = String(value ?? '')
    .trim()
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '')
  return (clean || fallback).slice(0, 96)
}

export function deriveSpaceId(payload = {}) {
  const envSpace = process.env.KIP_SPACE_ID?.trim()
  if (envSpace) return envSpace
  const candidate =
    (Array.isArray(payload?.workspacePaths) && payload.workspacePaths[0]) ||
    payload?.cwd ||
    process.cwd()
  const base = path.basename(String(candidate || ''))
  const slug = base
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '_')
    .replace(/^[_-]+|[_-]+$/g, '')
  if (!slug) return 'agy_default'
  return `agy_${slug}`.slice(0, 48)
}

export function resolveEndpoints(spaceId) {
  const apiKey = process.env.KIP_API_KEY?.trim() || undefined
  const envMem = process.env.KIP_MEMORY_URL?.trim()
  if (envMem) {
    const parsed = new URL(envMem)
    const baseUrl = parsed.origin
    const sourcesUrl = envMem.endsWith('/memory')
      ? `${envMem}/sources`
      : `${baseUrl}/v1/${encodeURIComponent(spaceId)}/memory/sources`
    return { baseUrl, memoryUrl: envMem, sourcesUrl, apiKey }
  }
  const baseUrl = (process.env.KIP_BRAIN_BASE_URL?.trim() || 'http://127.0.0.1:8042').replace(
    /\/+$/,
    ''
  )
  const enc = encodeURIComponent(spaceId)
  return {
    baseUrl,
    memoryUrl: `${baseUrl}/v1/${enc}/memory`,
    sourcesUrl: `${baseUrl}/v1/${enc}/memory/sources`,
    apiKey
  }
}

export function sessionFilePath(dataDir, spaceId) {
  return process.env.KIP_SESSION_FILE?.trim() || path.join(dataDir, 'sessions', `${sanitizeFileKey(spaceId, 'agy_default')}.json`)
}

export function cursorFilePath(dataDir, conversationId) {
  return path.join(dataDir, 'cursors', `${sanitizeFileKey(conversationId, 'default')}.json`)
}

export function readJsonSafe(filePath) {
  try {
    return JSON.parse(readFileSync(filePath, 'utf8'))
  } catch {
    return null
  }
}

export function writeJsonAtomic(filePath, value) {
  mkdirSync(path.dirname(filePath), { recursive: true, mode: 0o700 })
  const tmp = `${filePath}.tmp-${process.pid}-${Date.now()}`
  writeFileSync(tmp, JSON.stringify(value, null, 2) + '\n', { mode: 0o600 })
  renameSync(tmp, filePath)
}

export function readScopeFromEnv() {
  const taskRef = process.env.KIP_TASK_REF?.trim()
  const contextRefs = process.env.KIP_CONTEXT_REFS
    ? process.env.KIP_CONTEXT_REFS.split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    : []
  return {
    ...(taskRef ? { task_ref: taskRef } : {}),
    context_refs: contextRefs
  }
}

function sameScope(a, b) {
  const norm = (s) => ({
    ...(s?.task_ref ? { task_ref: s.task_ref } : {}),
    context_refs: [...new Set(Array.isArray(s?.context_refs) ? s.context_refs : [])].sort()
  })
  return JSON.stringify(norm(a)) === JSON.stringify(norm(b))
}

export function loadSession(MemorySession, filePath, spaceId, scope = readScopeFromEnv()) {
  const disk = readJsonSafe(filePath)
  if (disk && disk.space_id === spaceId && sameScope(disk.scope, scope)) {
    try {
      return new MemorySession(disk)
    } catch {
      // Fall through to clean session if disk checkpoint is corrupt.
    }
  }
  return new MemorySession({ space_id: spaceId, scope, outstanding: [] })
}

/**
 * Merges a MemorySession delta against the latest on-disk checkpoint so
 * concurrent hooks and the long-lived MCP server share receipts without
 * resurrecting already-acknowledged receipts.
 */
export function saveSessionDelta(filePath, spaceId, scope, beforeSnap, afterSnap) {
  const disk = readJsonSafe(filePath)
  const diskMatches = disk && disk.space_id === spaceId && sameScope(disk.scope, scope)
  const baseOutstanding = diskMatches && Array.isArray(disk.outstanding) ? disk.outstanding : []

  const beforeSet = new Set(beforeSnap?.outstanding ?? [])
  const afterSet = new Set(afterSnap?.outstanding ?? [])
  const added = [...afterSet].filter((r) => !beforeSet.has(r))
  const removed = new Set([...beforeSet].filter((r) => !afterSet.has(r)))

  const mergedOutstanding = []
  const seen = new Set()
  for (const r of [...baseOutstanding, ...added]) {
    if (removed.has(r) || seen.has(r)) continue
    seen.add(r)
    mergedOutstanding.push(r)
  }

  const beforeCaptures = beforeSnap?.open_captures ?? {}
  const afterCaptures = afterSnap?.open_captures ?? {}
  const mergedCaptures = {
    ...(diskMatches && disk.open_captures ? disk.open_captures : {})
  }
  for (const key of Object.keys(beforeCaptures)) {
    if (!(key in afterCaptures)) delete mergedCaptures[key]
  }
  for (const [key, ts] of Object.entries(afterCaptures)) {
    mergedCaptures[key] = ts
  }

  const attentionCursor =
    afterSnap?.attention_cursor ?? (diskMatches ? disk.attention_cursor : undefined)

  const next = {
    space_id: spaceId,
    scope: afterSnap.scope,
    outstanding: mergedOutstanding.slice(-128),
    ...(attentionCursor !== undefined ? { attention_cursor: attentionCursor } : {}),
    ...(Object.keys(mergedCaptures).length > 0 ? { open_captures: mergedCaptures } : {})
  }
  writeJsonAtomic(filePath, next)
  return next
}

export async function readStdinJson() {
  const chunks = []
  for await (const chunk of process.stdin) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk)
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim()
  if (!raw) return {}
  try {
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

function buildHeaders(apiKey, json = true) {
  const headers = { accept: 'application/json' }
  if (json) headers['content-type'] = 'application/json'
  if (apiKey) headers.authorization = `Bearer ${apiKey}`
  return headers
}

/**
 * Probes the Brain endpoint quickly and auto-creates the Space on a local
 * `anda_brain` daemon when absent. Fails open if unreachable.
 */
export async function ensureSpaceAvailable(baseUrl, spaceId, apiKey, timeoutMs = 1000) {
  const enc = encodeURIComponent(spaceId)
  try {
    const res = await fetch(`${baseUrl}/v1/${enc}/info`, {
      method: 'GET',
      headers: buildHeaders(apiKey, false),
      signal: AbortSignal.timeout(timeoutMs)
    })
    if (res.ok) {
      const body = await res.json().catch(() => null)
      if (body && !body.error) return { reachable: true }
    }
    const createRes = await fetch(`${baseUrl}/admin/create_space`, {
      method: 'POST',
      headers: buildHeaders(apiKey, true),
      body: JSON.stringify({ user: 'aaaaa-aa', space_id: spaceId, tier: 1 }),
      signal: AbortSignal.timeout(Math.max(timeoutMs, 2000))
    })
    if (createRes.ok) {
      const body = await createRes.json().catch(() => null)
      if (!body?.error || /already exists/i.test(String(body.error?.message ?? body.error))) {
        return { reachable: true }
      }
    }
    return { reachable: false }
  } catch {
    return { reachable: false }
  }
}

export async function fetchFormationStatus(baseUrl, spaceId, apiKey, timeoutMs = 1000) {
  const enc = encodeURIComponent(spaceId)
  try {
    const res = await fetch(`${baseUrl}/v1/${enc}/formation_status`, {
      method: 'GET',
      headers: buildHeaders(apiKey, false),
      signal: AbortSignal.timeout(timeoutMs)
    })
    if (!res.ok) return null
    const body = await res.json().catch(() => null)
    return body?.result ?? null
  } catch {
    return null
  }
}

export async function queryReadonlyKip(baseUrl, spaceId, command, apiKey, timeoutMs = 2000) {
  const enc = encodeURIComponent(spaceId)
  try {
    const res = await fetch(`${baseUrl}/v1/${enc}/execute_kip_readonly`, {
      method: 'POST',
      headers: buildHeaders(apiKey, true),
      body: JSON.stringify({ command }),
      signal: AbortSignal.timeout(timeoutMs)
    })
    if (!res.ok) return []
    const body = await res.json().catch(() => null)
    if (!body || body.status === 'failed') return []
    const first = Array.isArray(body.results) ? body.results[0] : null
    if (first && first.status === 'succeeded' && Array.isArray(first.result)) {
      return first.result
    }
    return Array.isArray(body.result) ? body.result : []
  } catch {
    return []
  }
}

/**
 * Mirrors anda_brain's ResolvedScope::admits semantics for Concept rows read
 * via execute_kip_readonly so task-scoped Concepts never leak across tasks.
 */
export function conceptAdmittedInScope(row, scope = {}, scopeHandleById = new Map()) {
  const facets = row?.facets && typeof row.facets === 'object' ? row.facets : null
  const msEntry = facets
    ? Object.entries(facets).find(([k]) => k === 'MemoryScope' || k.endsWith('/MemoryScope'))
    : null
  const ms = msEntry && typeof msEntry[1] === 'object' ? msEntry[1] : null

  const storedTask = typeof ms?.task_ref === 'string' && ms.task_ref ? ms.task_ref : null
  const rawContexts = [
    ...(Array.isArray(ms?.context_refs) ? ms.context_refs : []),
    ...(Array.isArray(row?.context_refs) ? row.context_refs : [])
  ]
    .map((v) => (typeof v === 'string' ? v : typeof v?.id === 'string' ? v.id : ''))
    .filter(Boolean)

  if (!storedTask && rawContexts.length === 0) return true

  const allowedTask = new Set()
  const allowedContexts = new Set()
  if (typeof scope?.task_ref === 'string' && scope.task_ref) {
    allowedTask.add(scope.task_ref)
    allowedTask.add(`unbound:${scope.task_ref}`)
    allowedContexts.add(scope.task_ref)
    allowedContexts.add(`unbound:${scope.task_ref}`)
  }
  for (const ref of Array.isArray(scope?.context_refs) ? scope.context_refs : []) {
    if (typeof ref === 'string' && ref) {
      allowedContexts.add(ref)
      allowedContexts.add(`unbound:${ref}`)
    }
  }

  if (storedTask) {
    const resolvedTask = scopeHandleById.get(storedTask) ?? storedTask
    if (!allowedTask.has(storedTask) && !allowedTask.has(resolvedTask)) {
      return false
    }
  }
  for (const ctxRef of rawContexts) {
    const resolved = scopeHandleById.get(ctxRef) ?? ctxRef
    if (!allowedContexts.has(ctxRef) && !allowedContexts.has(resolved)) {
      return false
    }
  }
  return true
}

export async function postMemory(memoryUrl, body, apiKey, timeoutMs = 15000) {
  const res = await fetch(memoryUrl, {
    method: 'POST',
    headers: buildHeaders(apiKey, true),
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs)
  })
  const text = await res.text()
  const parsed = JSON.parse(text)
  if (!res.ok) {
    throw new Error(`Memory Interface HTTP ${res.status}: ${text.slice(0, 300)}`)
  }
  return parsed
}

export async function stageMemorySource(sourcesUrl, body, apiKey, timeoutMs = 10000) {
  const res = await fetch(sourcesUrl, {
    method: 'POST',
    headers: buildHeaders(apiKey, true),
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs)
  })
  const text = await res.text()
  const parsed = JSON.parse(text)
  if (!res.ok || parsed?.error) {
    throw new Error(`Stage source failed (${res.status}): ${text.slice(0, 300)}`)
  }
  return parsed.result ?? parsed
}

export function reconcileRecallResponse(session, recallInput, response) {
  if (!response || response.status === 'failed') return
  if (response.status !== 'succeeded' && response.status !== 'partial') return
  const result = response.result
  const coverage = result?.coverage
  const pendingSet = new Set(
    Array.isArray(coverage?.pending_receipts)
      ? coverage.pending_receipts.filter((r) => typeof r === 'string')
      : []
  )
  const requested = Array.isArray(recallInput?.after) ? recallInput.after : []
  const available = new Set()
  if (Array.isArray(result?.after)) {
    for (const entry of result.after) {
      if (
        entry?.phase === 'available' &&
        Number.isSafeInteger(entry.available_seq) &&
        entry.available_seq >= 0 &&
        !pendingSet.has(entry.receipt_ref)
      ) {
        available.add(entry.receipt_ref)
      }
    }
  }
  const accounted = requested.filter((r) => available.has(r))
  if (
    (recallInput?.mode === 'attention' || recallInput?.mode === 'resume') &&
    typeof result?.attention_cursor === 'string' &&
    result.attention_cursor.length > 0
  ) {
    session.acknowledgeAttention(result.attention_cursor)
  }
  if (accounted.length > 0) {
    session.acknowledgeRecall(accounted)
  }
}

export function normalizeTimestamp(ts) {
  if (typeof ts === 'string' && ts.trim().length > 0) {
    const parsed = Date.parse(ts)
    if (Number.isFinite(parsed)) {
      return new Date(parsed).toISOString()
    }
  }
  return new Date().toISOString()
}

/** Deterministic UTF-8 aware token estimator (~4 ASCII chars or ~0.67 CJK chars per token). */
export function estimateTokens(text) {
  const s = String(text ?? '')
  if (!s) return 0
  let cjk = 0
  let other = 0
  for (const ch of s) {
    const code = ch.codePointAt(0) ?? 0
    if (
      (code >= 0x4e00 && code <= 0x9fff) ||
      (code >= 0x3400 && code <= 0x4dbf) ||
      (code >= 0x3000 && code <= 0x30ff) ||
      (code >= 0xac00 && code <= 0xd7af)
    ) {
      cjk += 1
    } else {
      other += 1
    }
  }
  return Math.ceil(cjk * 1.5 + other / 4)
}

function cleanUserInputText(entry) {
  let raw = ''
  if (typeof entry.content === 'string') {
    raw = entry.content
  } else if (Array.isArray(entry.user_input?.items)) {
    raw = entry.user_input.items
      .map((item) => (typeof item?.text === 'string' ? item.text : ''))
      .filter(Boolean)
      .join('\n')
  }
  if (!raw.trim()) return ''
  const reqMatch = raw.match(/<USER_REQUEST>([\s\S]*?)<\/USER_REQUEST>/)
  if (reqMatch) {
    raw = reqMatch[1]
  } else {
    raw = raw
      .replace(/<ADDITIONAL_METADATA>[\s\S]*?<\/ADDITIONAL_METADATA>/g, '')
      .replace(/<USER_SETTINGS_CHANGE>[\s\S]*?<\/USER_SETTINGS_CHANGE>/g, '')
      .replace(/<SYSTEM_MESSAGE>[\s\S]*?<\/SYSTEM_MESSAGE>/g, '')
  }
  const trimmed = raw.trim()
  if (!trimmed || trimmed.startsWith('[plan review]') || trimmed.startsWith('[plan review due]')) {
    return ''
  }
  return trimmed
}

function cleanAssistantText(entry) {
  if (Array.isArray(entry.tool_calls) && entry.tool_calls.length > 0) return ''
  const raw =
    typeof entry.content === 'string'
      ? entry.content
      : typeof entry.planner_response?.content === 'string'
        ? entry.planner_response.content
        : ''
  return raw
    .replace(/<!--\s*GOAL_(?:COMPLETE|CANCELLED)\s*-->/g, '')
    .trim()
}

/**
 * Incrementally extracts completed USER_INPUT and final text PLANNER_RESPONSE
 * turns from an Antigravity `transcript.jsonl` file.
 */
export function extractTranscriptTurns(transcriptPath, cursorState = null, maxMessages = 6) {
  if (!transcriptPath || !existsSync(transcriptPath)) {
    return { entries: [], maxStepIndex: cursorState?.lastStepIndex ?? -1 }
  }
  const raw = readFileSync(transcriptPath, 'utf8')
  const parsed = []
  let maxStepIndex = cursorState?.lastStepIndex ?? -1

  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed) continue
    try {
      const entry = JSON.parse(trimmed)
      if (!entry || typeof entry !== 'object') continue
      const idx = Number.isInteger(entry.step_index) ? entry.step_index : parsed.length
      if (idx > maxStepIndex) maxStepIndex = idx
      parsed.push({ ...entry, step_index: idx })
    } catch {
      // Ignore partial or malformed lines.
    }
  }

  let minStepExclusive = cursorState ? cursorState.lastStepIndex : -1
  if (!cursorState && maxStepIndex > 20) {
    // Mid-conversation install guard: capture only the latest turn instead of backfilling hundreds of steps.
    let latestUserStep = -1
    for (const entry of parsed) {
      if (entry.type === 'USER_INPUT' && entry.status === 'DONE') {
        latestUserStep = entry.step_index
      }
    }
    if (latestUserStep >= 0) minStepExclusive = latestUserStep - 1
  }

  const candidates = parsed.filter(
    (entry) =>
      entry.step_index > minStepExclusive &&
      entry.status === 'DONE' &&
      (entry.type === 'USER_INPUT' || entry.type === 'PLANNER_RESPONSE')
  )

  // Lazy lookup in sibling transcript_full.jsonl if any candidate had truncated content.
  let fullByStep = null
  const needsFull = candidates.some(
    (entry) => Array.isArray(entry.truncated_fields) && entry.truncated_fields.includes('content')
  )
  if (needsFull) {
    const fullPath = path.join(path.dirname(transcriptPath), 'transcript_full.jsonl')
    if (existsSync(fullPath)) {
      fullByStep = new Map()
      for (const line of readFileSync(fullPath, 'utf8').split(/\r?\n/)) {
        const trimmed = line.trim()
        if (!trimmed) continue
        try {
          const obj = JSON.parse(trimmed)
          if (Number.isInteger(obj?.step_index)) fullByStep.set(obj.step_index, obj)
        } catch {}
      }
    }
  }

  const entries = []
  for (const rawEntry of candidates) {
    const entry =
      fullByStep && Array.isArray(rawEntry.truncated_fields) && rawEntry.truncated_fields.includes('content')
        ? fullByStep.get(rawEntry.step_index) ?? rawEntry
        : rawEntry
    if (entry.type === 'USER_INPUT') {
      const text = cleanUserInputText(entry)
      if (!text) continue
      entries.push({
        stepIndex: entry.step_index,
        role: 'user',
        text,
        observedAt: normalizeTimestamp(entry.created_at)
      })
    } else if (entry.type === 'PLANNER_RESPONSE') {
      const text = cleanAssistantText(entry)
      if (!text) continue
      entries.push({
        stepIndex: entry.step_index,
        role: 'assistant',
        text,
        observedAt: normalizeTimestamp(entry.created_at)
      })
    }
  }

  const capped = entries.length > maxMessages ? entries.slice(-maxMessages) : entries
  return { entries: capped, maxStepIndex }
}

const EMPTY_SUMMARY_RE =
  /^(?:no (?:relevant |recorded )?(?:memories|memory|information|records|facts|items|results|prior context|active)|nothing (?:found|to report|recalled)|0 attention item\(s\) raised|empty|none\.?)/i

function renderItemLine(item) {
  if (!item || typeof item !== 'object') return ''
  if (item.role === 'source') return ''
  const epistemic = item.epistemic_status || item.status || ''
  if (epistemic === 'insufficient' || epistemic === 'superseded' || epistemic === 'retracted') {
    return ''
  }
  const text =
    item.summary ||
    item.statement ||
    item.text ||
    item.content ||
    item.title ||
    item.name ||
    ''
  const clean = String(text).replace(/\s+/g, ' ').trim()
  if (!clean || /^Source:\s*\{/i.test(clean)) return ''
  const tags = []
  if (item.role) tags.push(item.role)
  if (item.status && item.status !== 'accepted' && item.status !== 'not_applicable') {
    tags.push(item.status)
  }
  if (
    item.belief_status &&
    item.belief_status !== 'accepted' &&
    item.belief_status !== 'not_applicable'
  ) {
    tags.push(item.belief_status)
  }
  if (
    item.epistemic_status &&
    item.epistemic_status !== 'accepted' &&
    item.epistemic_status !== 'not_applicable' &&
    item.epistemic_status !== item.status
  ) {
    tags.push(item.epistemic_status)
  }
  if (item.due_at) tags.push(`due:${item.due_at}`)
  const prefix = tags.length > 0 ? `[${tags.join('|')}] ` : ''
  const ref = item.ref ? ` (${item.ref})` : ''
  return `- ${prefix}${clean}${ref}`
}

/**
 * Formats a concise, token-bounded SessionStart memory briefing combining
 * `resume` and `attention` recall responses. Returns null when nothing useful
 * exists so empty Spaces inject zero noise.
 */
export function formatBriefing({ spaceId, resumeRes, attentionRes, maxTokens = 420 }) {
  const resumeResult = resumeRes?.status !== 'failed' ? resumeRes?.result : null
  const attentionResult = attentionRes?.status !== 'failed' ? attentionRes?.result : null

  const resumeItems = Array.isArray(resumeResult?.items) ? resumeResult.items : []
  const attentionItems = [
    ...(Array.isArray(attentionResult?.attention) ? attentionResult.attention : []),
    ...(Array.isArray(attentionResult?.items) ? attentionResult.items : []),
    ...(Array.isArray(resumeResult?.attention) ? resumeResult.attention : [])
  ]
  const rawSummary = typeof resumeResult?.summary === 'string' ? resumeResult.summary.trim() : ''
  const usefulSummary =
    rawSummary.length > 0 && (resumeItems.length > 0 || !EMPTY_SUMMARY_RE.test(rawSummary))
      ? rawSummary.replace(/\s+/g, ' ')
      : ''

  if (!usefulSummary && resumeItems.length === 0 && attentionItems.length === 0) {
    return null
  }

  const lines = [`[KIP 2.0 Memory Briefing — space: ${spaceId}]`]
  const seen = new Set()

  if (usefulSummary) {
    lines.push(`Summary: ${usefulSummary.slice(0, 600)}`)
  }

  const appendItems = (heading, items) => {
    const rendered = []
    for (const item of items) {
      const line = renderItemLine(item)
      if (!line) continue
      const dedupKey = line.replace(/\s+\([^)]+\)$/, '').toLowerCase()
      if (seen.has(dedupKey)) continue
      seen.add(dedupKey)
      rendered.push(line)
    }
    if (rendered.length > 0) {
      lines.push(heading)
      lines.push(...rendered)
    }
  }

  appendItems('Active context:', resumeItems)
  appendItems('Attention:', attentionItems)

  if (lines.length === 1) return null

  // Enforce strict token ceiling while keeping whole lines whenever possible.
  const kept = []
  for (const line of lines) {
    const candidate = [...kept, line].join('\n')
    if (estimateTokens(candidate) <= maxTokens) {
      kept.push(line)
    } else if (kept.length === 1 && line.startsWith('Summary:')) {
      const budgetChars = Math.max(80, (maxTokens - estimateTokens(kept[0]) - 12) * 3)
      kept.push(line.slice(0, budgetChars) + '...')
      break
    } else {
      break
    }
  }

  return kept.length > 1 ? kept.join('\n') : null
}
