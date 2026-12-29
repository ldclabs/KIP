import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  unlinkSync,
  writeFileSync
} from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
export const PLUGIN_ROOT = path.resolve(HERE, '..')

const DEFAULT_LOCAL_BRAIN_URLS = new Set([
  'http://127.0.0.1:8042',
  'http://localhost:8042'
])

const BLOCKED_SPACE_IDS = new Set([
  'agy_kip-memory',
  'agy_kip_memory',
  'agy_gemini',
  'agy_plugins',
  'agy_config'
])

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

export function getPluginDataDirPath() {
  return (
    process.env.PLUGIN_DATA?.trim() ||
    path.join(os.homedir(), '.gemini', 'antigravity', 'plugin_data', 'kip-memory')
  )
}

export function cleanupLegacySplitBrainState(dataDir) {
  for (const legacyName of ['agy_kip-memory.json', 'agy_kip_memory.json']) {
    const legacyPath = path.join(dataDir, 'sessions', legacyName)
    if (existsSync(legacyPath)) {
      try {
        unlinkSync(legacyPath)
      } catch {}
    }
  }
}

export function resolvePluginDataDir() {
  const base = getPluginDataDirPath()
  mkdirSync(path.join(base, 'sessions'), { recursive: true, mode: 0o700 })
  mkdirSync(path.join(base, 'cursors'), { recursive: true, mode: 0o700 })
  cleanupLegacySplitBrainState(base)
  return base
}

export function sanitizeFileKey(value, fallback = 'default') {
  const clean = String(value ?? '')
    .trim()
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '')
  return (clean || fallback).slice(0, 96)
}

/**
 * Normalizes a Space ID to anda_db's strict identifier grammar:
 * 1..=64 ASCII lowercase letters (`a-z`), digits (`0-9`), and underscores (`_`).
 */
export function sanitizeSpaceId(raw, fallback = 'agy_default') {
  const clean = String(raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '')
  if (!clean) return fallback
  return clean.slice(0, 48).replace(/_+$/g, '') || fallback
}

function isInsideOrEqual(targetPath, parentPath) {
  if (!targetPath || !parentPath) return false
  const rel = path.relative(parentPath, targetPath)
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))
}

function normalizeCandidatePath(rawCandidate) {
  const str = String(rawCandidate ?? '').trim()
  if (!str) return null
  try {
    if (str.startsWith('file://')) {
      return path.resolve(fileURLToPath(str))
    }
    return path.resolve(str)
  } catch {
    return null
  }
}

/**
 * Rejects PLUGIN_ROOT, ~/.gemini, PLUGIN_DATA, filesystem root, and OS tmp root
 * so global plugin processes never mistake their own install directory for a user workspace.
 */
export function isBlockedWorkspacePath(rawCandidate) {
  const resolved = normalizeCandidatePath(rawCandidate)
  if (!resolved) return true
  if (resolved === path.parse(resolved).root) return true
  if (resolved === path.resolve(os.tmpdir())) return true
  if (resolved === path.resolve(os.homedir())) return true

  const geminiDir = path.resolve(os.homedir(), '.gemini')
  const envPluginRoot = process.env.PLUGIN_ROOT?.trim()
    ? path.resolve(process.env.PLUGIN_ROOT.trim())
    : null
  const dataDir = path.resolve(getPluginDataDirPath())

  if (isInsideOrEqual(resolved, PLUGIN_ROOT)) return true
  if (envPluginRoot && isInsideOrEqual(resolved, envPluginRoot)) return true
  if (isInsideOrEqual(resolved, geminiDir)) return true
  if (isInsideOrEqual(resolved, dataDir)) return true
  return false
}

export function extractValidWorkspacePath(payload = {}) {
  const candidates = []
  if (Array.isArray(payload?.workspacePaths)) {
    for (const entry of payload.workspacePaths) {
      if (typeof entry === 'string' && entry.trim()) candidates.push(entry)
    }
  }
  if (typeof payload?.workspacePath === 'string' && payload.workspacePath.trim()) {
    candidates.push(payload.workspacePath)
  }
  if (typeof payload?.cwd === 'string' && payload.cwd.trim()) {
    candidates.push(payload.cwd)
  }
  for (const raw of candidates) {
    const norm = normalizeCandidatePath(raw)
    if (norm && !isBlockedWorkspacePath(norm)) {
      return norm
    }
  }
  return null
}

export function spaceIdFromWorkspacePath(workspacePath) {
  if (!workspacePath || isBlockedWorkspacePath(workspacePath)) return null
  const base = path.basename(workspacePath)
  const slug = base
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '')
  if (!slug) return null
  const candidate = sanitizeSpaceId(`agy_${slug}`, 'agy_default')
  return BLOCKED_SPACE_IDS.has(candidate) ? null : candidate
}

export function routingFilePath(dataDir = getPluginDataDirPath()) {
  return path.join(dataDir, 'routing.json')
}

function isProcessAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false
  try {
    process.kill(pid, 0)
    return true
  } catch (err) {
    return err?.code === 'EPERM'
  }
}

function withFileLockSync(lockPath, fn, { retries = 30, waitMs = 10, staleMs = 5000 } = {}) {
  mkdirSync(path.dirname(lockPath), { recursive: true, mode: 0o700 })
  let fd = null
  for (let i = 0; i < retries; i++) {
    try {
      fd = openSync(lockPath, 'wx', 0o600)
      writeFileSync(fd, JSON.stringify({ pid: process.pid, ts: Date.now() }))
      break
    } catch (err) {
      if (err?.code !== 'EEXIST') throw err
      try {
        const meta = JSON.parse(readFileSync(lockPath, 'utf8'))
        const age = Date.now() - Number(meta?.ts ?? 0)
        if (age > staleMs || (meta?.pid && !isProcessAlive(Number(meta.pid)))) {
          rmSync(lockPath, { force: true })
          continue
        }
      } catch {
        try {
          const st = statSync(lockPath)
          if (Date.now() - st.mtimeMs > staleMs) {
            rmSync(lockPath, { force: true })
            continue
          }
        } catch {}
      }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, waitMs)
    }
  }
  try {
    return fn()
  } finally {
    if (fd !== null) {
      try {
        closeSync(fd)
      } catch {}
      try {
        rmSync(lockPath, { force: true })
      } catch {}
    }
  }
}

function trimMapObject(obj, maxEntries = 64) {
  const entries = Object.entries(obj || {}).filter(([, v]) => v && typeof v === 'object')
  if (entries.length <= maxEntries) return Object.fromEntries(entries)
  entries.sort((a, b) => String(b[1].updatedAt ?? '').localeCompare(String(a[1].updatedAt ?? '')))
  return Object.fromEntries(entries.slice(0, maxEntries))
}

/**
 * Atomically records the active workspace/conversation -> space_id route in PLUGIN_DATA
 * so long-lived `mcp-entry.mjs` dynamically routes every tool call to the active Space.
 */
export function recordWorkspaceRoute(dataDir, payload = {}) {
  const wsPath = extractValidWorkspacePath(payload)
  const explicitEnv = process.env.KIP_SPACE_ID?.trim()
  const derivedFromWs = wsPath ? spaceIdFromWorkspacePath(wsPath) : null
  const spaceId = explicitEnv ? sanitizeSpaceId(explicitEnv) : derivedFromWs
  if (!spaceId || BLOCKED_SPACE_IDS.has(spaceId)) return null
  // Only update global active workspace routing when a real workspace path was observed
  // (prevents isolated KIP_SPACE_ID-only commands without workspacePaths from clobbering active workspace).
  if (!wsPath) return spaceId

  const routePath = routingFilePath(dataDir)
  const lockPath = `${routePath}.lock`
  const convId =
    typeof payload?.conversationId === 'string' && payload.conversationId.trim()
      ? payload.conversationId.trim()
      : null
  const now = new Date().toISOString()

  withFileLockSync(lockPath, () => {
    const cur = readJsonSafe(routePath) || {}
    const workspaces = { ...(cur.workspaces && typeof cur.workspaces === 'object' ? cur.workspaces : {}) }
    const conversations = {
      ...(cur.conversations && typeof cur.conversations === 'object' ? cur.conversations : {})
    }
    // Strip any legacy blocked entries
    for (const [k, v] of Object.entries(workspaces)) {
      if (isBlockedWorkspacePath(k) || BLOCKED_SPACE_IDS.has(v?.spaceId)) delete workspaces[k]
    }
    for (const [k, v] of Object.entries(conversations)) {
      if (BLOCKED_SPACE_IDS.has(v?.spaceId)) delete conversations[k]
    }

    workspaces[wsPath] = {
      spaceId,
      ...(convId ? { conversationId: convId } : {}),
      updatedAt: now
    }
    if (convId) {
      conversations[convId] = {
        spaceId,
        workspacePath: wsPath,
        updatedAt: now
      }
    }

    writeJsonAtomic(routePath, {
      version: 1,
      activeSpaceId: spaceId,
      activeWorkspacePath: wsPath,
      ...(convId ? { activeConversationId: convId } : {}),
      updatedAt: now,
      workspaces: trimMapObject(workspaces, 64),
      conversations: trimMapObject(conversations, 64)
    })
  })
  return spaceId
}

export function readActiveWorkspaceRoute(dataDir = getPluginDataDirPath(), conversationId = null) {
  const cur = readJsonSafe(routingFilePath(dataDir))
  if (!cur || typeof cur !== 'object') return null
  if (conversationId && cur.conversations?.[conversationId]?.spaceId) {
    const sid = sanitizeSpaceId(cur.conversations[conversationId].spaceId, '')
    if (sid && !BLOCKED_SPACE_IDS.has(sid)) return sid
  }
  if (typeof cur.activeSpaceId === 'string' && cur.activeSpaceId.trim()) {
    if (cur.activeWorkspacePath && isBlockedWorkspacePath(cur.activeWorkspacePath)) {
      return null
    }
    const sid = sanitizeSpaceId(cur.activeSpaceId, '')
    if (sid && !BLOCKED_SPACE_IDS.has(sid)) return sid
  }
  return null
}

/**
 * Resolves the target KIP Space ID with strict priority:
 *   1. Explicit `KIP_SPACE_ID` environment variable
 *   2. Valid non-blocked `payload.workspacePaths[0]` / `payload.workspacePath`
 *   3. Hook-maintained `PLUGIN_DATA/routing.json` active workspace/conversation route
 *   4. Valid non-blocked `payload.cwd` or `process.cwd()` (never PLUGIN_ROOT or ~/.gemini)
 *   5. `'agy_default'`
 */
export function deriveSpaceId(payload = {}) {
  const envSpace = process.env.KIP_SPACE_ID?.trim()
  if (envSpace) return sanitizeSpaceId(envSpace, 'agy_default')

  if (Array.isArray(payload?.workspacePaths) || payload?.workspacePath) {
    const directWs = extractValidWorkspacePath({
      workspacePaths: payload.workspacePaths,
      workspacePath: payload.workspacePath
    })
    const fromDirect = spaceIdFromWorkspacePath(directWs)
    if (fromDirect) return fromDirect
  }

  const dataDir = payload?.dataDir || getPluginDataDirPath()
  const convId =
    typeof payload?.conversationId === 'string' && payload.conversationId.trim()
      ? payload.conversationId.trim()
      : null
  const routed = readActiveWorkspaceRoute(dataDir, convId)
  if (routed) return routed

  const fallbackWs = extractValidWorkspacePath({ cwd: payload?.cwd || process.cwd() })
  const fromCwd = spaceIdFromWorkspacePath(fallbackWs)
  if (fromCwd) return fromCwd

  return 'agy_default'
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
  return (
    process.env.KIP_SESSION_FILE?.trim() ||
    path.join(dataDir, 'sessions', `${sanitizeFileKey(spaceId, 'agy_default')}.json`)
  )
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

export function buildHeaders(apiKey, json = true) {
  const headers = { accept: 'application/json' }
  if (json) headers['content-type'] = 'application/json'
  if (apiKey) headers.authorization = `Bearer ${apiKey}`
  return headers
}

export function shouldAutoStartDaemon(baseUrl) {
  if (process.env.KIP_NO_AUTOSTART === '1') return false
  if (process.env.KIP_MEMORY_URL?.trim()) return false
  const clean = String(baseUrl ?? '').replace(/\/+$/, '')
  if (process.env.KIP_AUTOSTART_FORCE === '1') return /^http:\/\/127\.0\.0\.1:\d+$/.test(clean)
  return DEFAULT_LOCAL_BRAIN_URLS.has(clean)
}

async function probeAndCreateSpaceOnce(baseUrl, spaceId, apiKey, timeoutMs = 1000) {
  const enc = encodeURIComponent(spaceId)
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
}

/**
 * Probes the Brain endpoint quickly, safely auto-starting the local `anda_brain`
 * daemon on default `127.0.0.1:8042` when offline (unless `KIP_NO_AUTOSTART=1`),
 * and auto-creates the target Space if absent. Fails open if unreachable.
 */
export async function ensureSpaceAvailable(baseUrl, spaceId, apiKey, timeoutMs = 1000) {
  try {
    return await probeAndCreateSpaceOnce(baseUrl, spaceId, apiKey, timeoutMs)
  } catch {
    if (!shouldAutoStartDaemon(baseUrl)) {
      return { reachable: false }
    }
    try {
      const daemonScript = path.join(PLUGIN_ROOT, 'scripts', 'brain-daemon.mjs')
      if (!existsSync(daemonScript)) return { reachable: false }
      const { ensureBrainDaemon } = await import(pathToFileURL(daemonScript).href)
      const status = await ensureBrainDaemon({ baseUrl })
      if (!status?.healthy) return { reachable: false }
      return await probeAndCreateSpaceOnce(baseUrl, spaceId, apiKey, Math.max(timeoutMs, 2000))
    } catch {
      return { reachable: false }
    }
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
 * Executes multiple read-only KIP operations in one HTTP round-trip (`execution.mode = "independent"`).
 * Returns an array of per-operation result arrays (empty array for any failed operation).
 */
export async function queryReadonlyKipBatch(
  baseUrl,
  spaceId,
  operations,
  apiKey,
  timeoutMs = 2500
) {
  if (!Array.isArray(operations) || operations.length === 0) return []
  const enc = encodeURIComponent(spaceId)
  try {
    const res = await fetch(`${baseUrl}/v1/${enc}/execute_kip_readonly`, {
      method: 'POST',
      headers: buildHeaders(apiKey, true),
      body: JSON.stringify({
        operations,
        execution: { mode: 'independent' }
      }),
      signal: AbortSignal.timeout(timeoutMs)
    })
    if (!res.ok) return operations.map(() => [])
    const body = await res.json().catch(() => null)
    const results = Array.isArray(body?.results) ? body.results : []
    return operations.map((_, idx) => {
      const entry = results[idx]
      return entry?.status === 'succeeded' && Array.isArray(entry.result) ? entry.result : []
    })
  } catch {
    return operations.map(() => [])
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

function isCjkCodePoint(code) {
  return (
    (code >= 0x4e00 && code <= 0x9fff) ||
    (code >= 0x3400 && code <= 0x4dbf) ||
    (code >= 0x3000 && code <= 0x30ff) ||
    (code >= 0xac00 && code <= 0xd7af)
  )
}

/** Deterministic UTF-8 aware token estimator (~4 ASCII chars or ~0.67 CJK chars per token). */
export function estimateTokens(text) {
  const s = String(text ?? '')
  if (!s) return 0
  let cjk = 0
  let other = 0
  for (const ch of s) {
    if (isCjkCodePoint(ch.codePointAt(0) ?? 0)) {
      cjk += 1
    } else {
      other += 1
    }
  }
  return Math.ceil(cjk * 1.5 + other / 4)
}

/** Truncates text at a Unicode code-point boundary so it stays within `maxTokens`. */
export function truncateToTokens(text, maxTokens = 76) {
  const s = String(text ?? '').replace(/\s+/g, ' ').trim()
  if (!s || estimateTokens(s) <= maxTokens) return s
  let cost = 0
  let out = ''
  const limit = Math.max(8, maxTokens - 2)
  for (const ch of s) {
    const delta = isCjkCodePoint(ch.codePointAt(0) ?? 0) ? 1.5 : 0.25
    if (cost + delta > limit) break
    cost += delta
    out += ch
  }
  return out.trimEnd() + '...'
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

const EXPLICIT_PERSONA_SPEAKER_RE =
  /(?:^|\n)\s*(?:(?:I am|I'm|My name is)\s+[A-Z][A-Za-z0-9_-]{1,31}\b|[A-Z][A-Za-z0-9_-]{1,31}\s+speaking\s*:)/m

const INTER_AGENT_SYSTEM_MSG_RE = /\[Message\]\s+timestamp=[^\s]+\s+sender=[A-Za-z0-9_-]+/

/**
 * Resolves the default semantic actor handle for a host-captured `role: "user"` turn.
 * Leaves `undefined` when the message text explicitly introduces a named persona
 * (e.g. `"I am Alice"` / `"Alice speaking:"`) so Formation resolves that person
 * without minting a second `workspace_user` Person; otherwise binds `"workspace_user"`.
 */
export function inferStagedUserActor(text, env = process.env) {
  const override = env?.KIP_USER_HANDLE?.trim()
  if (override) return override
  const sample = String(text ?? '').trim()
  if (!sample) return 'workspace_user'
  if (EXPLICIT_PERSONA_SPEAKER_RE.test(sample)) return undefined
  return 'workspace_user'
}

function resolveConversationBrainDir(payload = {}, convId = '', env = process.env) {
  if (typeof payload?.transcriptPath === 'string' && payload.transcriptPath.trim()) {
    const logsDir = path.dirname(path.resolve(payload.transcriptPath.trim()))
    const sysDir = path.dirname(logsDir)
    if (path.basename(logsDir) === 'logs' && path.basename(sysDir) === '.system_generated') {
      return path.dirname(sysDir)
    }
  }
  if (convId && /^[A-Za-z0-9._-]+$/.test(convId)) {
    const appDataDir =
      env?.ANTIGRAVITY_APP_DATA_DIR?.trim() ||
      path.join(os.homedir(), '.gemini', 'antigravity')
    return path.join(appDataDir, 'brain', convId)
  }
  return null
}

function hasParentAgentMessageArtifact(brainDir, convId = '') {
  if (!brainDir) return false
  const msgDir = path.join(brainDir, '.system_generated', 'messages')
  if (!existsSync(msgDir)) return false
  try {
    for (const entry of readdirSync(msgDir)) {
      if (!entry.endsWith('.json') || entry === 'read.json') continue
      const parsed = readJsonSafe(path.join(msgDir, entry))
      if (!parsed || typeof parsed !== 'object') continue
      if (convId && typeof parsed.recipient === 'string' && parsed.recipient !== convId) {
        continue
      }
      const title = String(parsed?.renderDetails?.messageTitle ?? '')
      if (/^Message from Parent Agent$/i.test(title)) {
        return true
      }
    }
  } catch {}
  return false
}

function hasSubagentOnlyTranscript(transcriptPath) {
  if (!transcriptPath || !existsSync(transcriptPath)) return false
  try {
    const raw = readFileSync(transcriptPath, 'utf8')
    let sawInterAgentPrompt = false
    let sawStep = false
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim()
      if (!trimmed) continue
      let entry
      try {
        entry = JSON.parse(trimmed)
      } catch {
        continue
      }
      if (!entry || typeof entry !== 'object') continue
      sawStep = true
      if (entry.type === 'USER_INPUT') {
        return false
      }
      if (
        entry.type === 'SYSTEM_MESSAGE' &&
        typeof entry.content === 'string' &&
        INTER_AGENT_SYSTEM_MSG_RE.test(entry.content)
      ) {
        sawInterAgentPrompt = true
      }
    }
    return sawStep && sawInterAgentPrompt
  } catch {
    return false
  }
}

/**
 * Detects derived child subagent conversations so SessionStart and Stop hooks
 * neither overwrite `PLUGIN_DATA/routing.json` nor ingest internal subagent
 * audit outputs into the user's persistent workspace memory.
 *
 * Checks explicit payload/env lineage first, queries Antigravity's local
 * `ConversationService/GetConversation` when `ANTIGRAVITY_LS_ADDRESS` is set,
 * and degrades safely to `.system_generated/messages` / transcript inspection
 * when offline.
 */
export async function isChildSubagentSession(
  payload = {},
  { env = process.env, timeoutMs = 400 } = {}
) {
  if (payload?.isSubagent === true) return true
  const convId =
    typeof payload?.conversationId === 'string' ? payload.conversationId.trim() : ''
  if (typeof payload?.parentConversationId === 'string' && payload.parentConversationId.trim()) {
    return true
  }
  if (
    typeof payload?.rootConversationId === 'string' &&
    payload.rootConversationId.trim() &&
    convId &&
    payload.rootConversationId.trim() !== convId
  ) {
    return true
  }

  const envConvId = String(env?.ANTIGRAVITY_CONVERSATION_ID ?? '').trim()
  const envParentId = String(env?.ANTIGRAVITY_PARENT_CONVERSATION_ID ?? '').trim()
  const envRootId = String(env?.ANTIGRAVITY_ROOT_CONVERSATION_ID ?? '').trim()
  if (!convId || !envConvId || convId === envConvId) {
    if (envParentId) return true
    if (envConvId && envRootId && envConvId !== envRootId) return true
  }

  const lsAddr = String(env?.ANTIGRAVITY_LS_ADDRESS ?? '').trim()
  if (convId && lsAddr) {
    const origin = /^https?:\/\//i.test(lsAddr) ? lsAddr.replace(/\/+$/, '') : `http://${lsAddr}`
    const headers = {
      'Content-Type': 'application/json',
      'Connect-Protocol-Version': '1'
    }
    const csrf = String(env?.ANTIGRAVITY_CSRF_TOKEN ?? '').trim()
    if (csrf) headers['x-antigravity-csrf-token'] = csrf
    try {
      const res = await fetch(`${origin}/product.v1.ConversationService/GetConversation`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ conversationId: convId }),
        signal: AbortSignal.timeout(timeoutMs)
      })
      if (res.ok) {
        const body = await res.json().catch(() => null)
        const meta = body?.metadata ?? body?.conversation?.metadata
        if (meta && typeof meta === 'object') {
          if (typeof meta.parentConversationId === 'string' && meta.parentConversationId.trim()) {
            return true
          }
          if (
            typeof meta.rootConversationId === 'string' &&
            meta.rootConversationId.trim() &&
            meta.rootConversationId.trim() !== convId
          ) {
            return true
          }
          return false
        }
      }
    } catch {
      // Safe degradation when language_server is unreachable or timed out.
    }
  }

  const brainDir = resolveConversationBrainDir(payload, convId, env)
  if (hasParentAgentMessageArtifact(brainDir, convId)) return true
  if (hasSubagentOnlyTranscript(payload?.transcriptPath)) return true
  return false
}

/**
 * Incrementally extracts completed USER_INPUT and final text PLANNER_RESPONSE
 * turns from an Antigravity `transcript.jsonl` file.
 *
 * Consecutive `assistant` text responses without an intervening `USER_INPUT`
 * (e.g. mid-turn progress updates emitted while waiting on background tasks)
 * collapse to the final completed `assistant` response of that turn.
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
      fullByStep &&
      Array.isArray(rawEntry.truncated_fields) &&
      rawEntry.truncated_fields.includes('content')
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
      const next = {
        stepIndex: entry.step_index,
        role: 'assistant',
        text,
        observedAt: normalizeTimestamp(entry.created_at)
      }
      if (entries.length > 0 && entries[entries.length - 1].role === 'assistant') {
        entries[entries.length - 1] = next
      } else {
        entries.push(next)
      }
    }
  }

  const capped = entries.length > maxMessages ? entries.slice(-maxMessages) : entries
  return { entries: capped, maxStepIndex }
}

const EMPTY_SUMMARY_RE =
  /^(?:no (?:relevant |recorded )?(?:memories|memory|information|records|facts|items|results|prior context|active)|nothing (?:found|to report|recalled)|0 attention item\(s\) raised|empty|none\.?)/i

function renderItemLine(item, maxItemTokens = 76) {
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
  const rawClean = String(text).replace(/\s+/g, ' ').trim()
  if (!rawClean || /^Source:\s*\{/i.test(rawClean)) return ''
  const clean = truncateToTokens(rawClean, maxItemTokens)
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
    lines.push(`Summary: ${truncateToTokens(usefulSummary, 110)}`)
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

  // Enforce strict token ceiling while allowing later shorter lines to fit if one line was skipped.
  const kept = [lines[0]]
  let pendingHeading = null
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i]
    if (line === 'Active context:' || line === 'Attention:') {
      pendingHeading = line
      continue
    }
    const extra = pendingHeading ? [pendingHeading, line] : [line]
    const candidate = [...kept, ...extra].join('\n')
    if (estimateTokens(candidate) <= maxTokens) {
      kept.push(...extra)
      pendingHeading = null
    }
  }

  return kept.length > 1 ? kept.join('\n') : null
}
