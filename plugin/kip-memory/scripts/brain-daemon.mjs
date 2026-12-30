#!/usr/bin/env node
/**
 * Safe local Anda Brain daemon manager (`start` / `stop` / `status` / `ensure`).
 *
 * - Persists cognitive state under `PLUGIN_DATA/brain-db` (overridable via `KIP_DAEMON_DB_DIR`)
 * - Enforces single-instance startup via atomic PID-checked lockfile (`PLUGIN_DATA/daemon/daemon.lock`)
 * - Loads allowlisted `MODEL_*` runtime settings from `../anda-brain/.env` in memory with ZERO secret logging/exposure
 * - Rotates `daemon.log` (`daemon.log.1`..`daemon.log.3`, mode `0o600`) before unbounded growth
 * - Verifies readiness via `GET /health` (falling back to `GET /info` only on pre-health binaries)
 */
import { spawn, spawnSync } from 'node:child_process'
import {
  chmodSync,
  closeSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  truncateSync,
  writeFileSync
} from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  PLUGIN_ROOT,
  buildHeaders,
  readJsonSafe,
  resolvePluginDataDir,
  writeJsonAtomic
} from '../hooks/lib.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const DEFAULT_BASE_URL = 'http://127.0.0.1:8042'
const DEFAULT_LOG_MAX_BYTES = 5 * 1024 * 1024
const MAX_ROTATED_LOGS = 3

const ALLOWED_ENV_KEYS = [
  'MODEL_FAMILY',
  'MODEL_API_BASE',
  'MODEL_NAME',
  'MODEL_API_KEY',
  'MODEL_CONTEXT_WINDOW',
  'MODEL_MAX_OUTPUT',
  'HTTPS_PROXY',
  'JUDGE_MODEL_FAMILY',
  'JUDGE_MODEL_API_BASE',
  'JUDGE_MODEL_NAME',
  'JUDGE_MODEL_API_KEY',
  'LLM_MAX_CONCURRENCY',
  'HTTP_MAX_CONCURRENCY',
  'DB_CACHE_MAX_BYTES',
  'BRAIN_AUTO_SLEEP_FORMATIONS',
  'BRAIN_AUTO_SLEEP_IDLE_MS',
  'BRAIN_AUTO_SLEEP_TICK_MS',
  'LOG_LEVEL'
]

const SECRET_ENV_KEYS = new Set(['MODEL_API_KEY', 'JUDGE_MODEL_API_KEY', 'KIP_API_KEY'])

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function isProcessAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false
  try {
    process.kill(pid, 0)
    return true
  } catch (err) {
    return err?.code === 'EPERM'
  }
}

function isAndaBrainProcess(pid) {
  if (!isProcessAlive(pid)) return false
  if (process.platform === 'win32') return true
  try {
    const res = spawnSync('ps', ['-p', String(pid), '-o', 'command='], {
      encoding: 'utf8',
      timeout: 1500
    })
    if (res.status !== 0) return false
    return /anda_brain/i.test(res.stdout || '')
  } catch {
    return true
  }
}

function parseDotEnvAllowlisted(filePath) {
  const out = {}
  if (!filePath || !existsSync(filePath)) return out
  const allowed = new Set(ALLOWED_ENV_KEYS)
  const raw = readFileSync(filePath, 'utf8')
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const normalized = trimmed.startsWith('export ') ? trimmed.slice(7).trim() : trimmed
    const eq = normalized.indexOf('=')
    if (eq < 1) continue
    const key = normalized.slice(0, eq).trim()
    if (!allowed.has(key)) continue
    let val = normalized.slice(eq + 1).trim()
    if ((val.startsWith("'") && val.endsWith("'")) || (val.startsWith('"') && val.endsWith('"'))) {
      val = val.slice(1, -1)
    }
    if (val) out[key] = val
  }
  return out
}

function scrubSecrets(text, envMap = {}) {
  let clean = String(text ?? '')
  for (const key of SECRET_ENV_KEYS) {
    const secret = envMap[key] || process.env[key]
    if (typeof secret === 'string' && secret.length >= 6) {
      clean = clean.split(secret).join('[REDACTED]')
    }
  }
  return clean.replace(/(Bearer\s+)[A-Za-z0-9._~+/=-]+/gi, '$1[REDACTED]')
}

export function resolveDaemonConfig(options = {}) {
  const dataDir = options.dataDir || resolvePluginDataDir()
  const daemonDir = path.join(dataDir, 'daemon')
  mkdirSync(daemonDir, { recursive: true, mode: 0o700 })

  const dbDir =
    options.dbDir ||
    process.env.KIP_DAEMON_DB_DIR?.trim() ||
    path.join(dataDir, 'brain-db')
  mkdirSync(dbDir, { recursive: true, mode: 0o700 })

  const baseUrl = (
    options.baseUrl ||
    process.env.KIP_BRAIN_BASE_URL?.trim() ||
    DEFAULT_BASE_URL
  ).replace(/\/+$/, '')
  const parsedUrl = new URL(baseUrl)
  // anda_brain parses LISTEN_ADDR as an IP socket address, not a host name.
  const listenHost = parsedUrl.hostname === 'localhost' ? '127.0.0.1' : parsedUrl.hostname
  const listenAddr = `${listenHost}:${parsedUrl.port || '8042'}`

  const hostMeta = readJsonSafe(path.join(PLUGIN_ROOT, 'daemon-host.json')) || {}
  const repoSiblingRoot = path.resolve(HERE, '..', '..', '..', '..', 'anda-brain')

  const binCandidates = [
    options.binPath,
    process.env.ANDA_BRAIN_BIN?.trim(),
    path.join(repoSiblingRoot, 'target', 'release', 'anda_brain'),
    hostMeta.andaBrainBin
  ].filter(Boolean)
  const binPath = binCandidates.find((p) => existsSync(p)) || binCandidates[0] || 'anda_brain'

  const envCandidates = [
    options.envFilePath,
    process.env.ANDA_BRAIN_ENV_FILE?.trim(),
    path.join(repoSiblingRoot, '.env'),
    hostMeta.andaBrainEnvPath
  ].filter(Boolean)
  const envFilePath = envCandidates.find((p) => existsSync(p)) || null

  const maxLogBytes = Math.max(
    512,
    Number(options.maxLogBytes || process.env.KIP_DAEMON_LOG_MAX_BYTES || DEFAULT_LOG_MAX_BYTES)
  )

  return {
    dataDir,
    daemonDir,
    dbDir,
    baseUrl,
    listenAddr,
    binPath,
    envFilePath,
    pidPath: path.join(daemonDir, 'daemon.pid.json'),
    lockPath: path.join(daemonDir, 'daemon.lock'),
    logPath: path.join(daemonDir, 'daemon.log'),
    maxLogBytes
  }
}

export function rotateLogsIfNeeded(logPath, maxBytes = DEFAULT_LOG_MAX_BYTES) {
  if (!existsSync(logPath)) return false
  let st
  try {
    st = statSync(logPath)
  } catch {
    return false
  }
  if (st.size < maxBytes) return false

  try {
    for (let idx = MAX_ROTATED_LOGS; idx > 1; idx--) {
      const src = `${logPath}.${idx - 1}`
      if (existsSync(src)) renameSync(src, `${logPath}.${idx}`)
    }
    // A running daemon keeps this file open for appending, so copy it out and empty it in
    // place: after a rename it would go on writing to the rotated file.
    copyFileSync(logPath, `${logPath}.1`)
    chmodSync(`${logPath}.1`, 0o600)
    truncateSync(logPath, 0)
  } catch {
    return false
  }
  return true
}

export async function checkBrainHealth(baseUrl, apiKey = process.env.KIP_API_KEY?.trim(), timeoutMs = 1000) {
  const cleanUrl = String(baseUrl || DEFAULT_BASE_URL).replace(/\/+$/, '')
  try {
    const healthRes = await fetch(`${cleanUrl}/health`, {
      method: 'GET',
      headers: buildHeaders(apiKey, false),
      signal: AbortSignal.timeout(timeoutMs)
    })
    if (healthRes.ok) {
      const body = await healthRes.json().catch(() => ({}))
      if (!body?.error) {
        return {
          healthy: true,
          healthEndpoint: '/health',
          name: body?.name || 'anda_brain',
          version: body?.version || null
        }
      }
    }
    if (healthRes.status !== 404) {
      return { healthy: false, healthEndpoint: null, name: null, version: null }
    }
  } catch {
    return { healthy: false, healthEndpoint: null, name: null, version: null }
  }

  // Fallback for binaries built prior to /health route addition
  try {
    const infoRes = await fetch(`${cleanUrl}/info`, {
      method: 'GET',
      headers: buildHeaders(apiKey, false),
      signal: AbortSignal.timeout(timeoutMs)
    })
    if (infoRes.ok) {
      const body = await infoRes.json().catch(() => ({}))
      if (body?.name && !body?.error) {
        return {
          healthy: true,
          healthEndpoint: '/info',
          name: body.name,
          version: body.version || null
        }
      }
    }
  } catch {}
  return { healthy: false, healthEndpoint: null, name: null, version: null }
}

async function withDaemonLock(lockPath, fn, { timeoutMs = 15000, staleMs = 30000 } = {}) {
  mkdirSync(path.dirname(lockPath), { recursive: true, mode: 0o700 })
  const deadline = Date.now() + timeoutMs
  let fd = null
  while (Date.now() < deadline) {
    try {
      fd = openSync(lockPath, 'wx', 0o600)
      writeFileSync(fd, JSON.stringify({ pid: process.pid, startedAt: Date.now() }) + '\n')
      break
    } catch (err) {
      if (err?.code !== 'EEXIST') throw err
      try {
        const holder = JSON.parse(readFileSync(lockPath, 'utf8'))
        const age = Date.now() - Number(holder?.startedAt ?? 0)
        if (age > staleMs || (holder?.pid && !isProcessAlive(Number(holder.pid)))) {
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
      await sleep(50)
    }
  }
  if (fd === null) {
    throw new Error('Timed out acquiring brain-daemon single-instance lock')
  }
  try {
    return await fn()
  } finally {
    try {
      closeSync(fd)
    } catch {}
    try {
      rmSync(lockPath, { force: true })
    } catch {}
  }
}

export async function getBrainDaemonStatus(options = {}) {
  const cfg = resolveDaemonConfig(options)
  const pidMeta = readJsonSafe(cfg.pidPath)
  const pid = Number.isInteger(pidMeta?.pid) ? pidMeta.pid : null
  const pidAlive = pid ? isAndaBrainProcess(pid) : false
  const health = await checkBrainHealth(cfg.baseUrl, undefined, 1000)

  let status = 'stopped'
  if (health.healthy && pidAlive) status = 'running'
  else if (health.healthy) status = 'external'

  return {
    status,
    healthy: health.healthy,
    healthEndpoint: health.healthEndpoint,
    pid: pidAlive ? pid : null,
    baseUrl: cfg.baseUrl,
    listenAddr: cfg.listenAddr,
    dbDir: cfg.dbDir,
    logPath: cfg.logPath,
    version: health.version,
    modelFamily: pidMeta?.modelFamily || null,
    modelName: pidMeta?.modelName || null,
    startedAt: pidAlive ? pidMeta?.startedAt || null : null
  }
}

async function spawnDetachedLocked(cfg) {
  const existing = await getBrainDaemonStatus(cfg)
  if (existing.healthy) return existing

  if (!existsSync(cfg.binPath)) {
    throw new Error(`anda_brain binary not found at ${cfg.binPath}`)
  }

  const fileEnv = parseDotEnvAllowlisted(cfg.envFilePath)
  const mergedModelEnv = { ...fileEnv }
  for (const key of ALLOWED_ENV_KEYS) {
    if (process.env[key]?.trim()) {
      mergedModelEnv[key] = process.env[key].trim()
    }
  }
  if (!mergedModelEnv.MODEL_API_KEY) {
    throw new Error('MODEL_API_KEY is missing in environment and anda-brain .env')
  }

  rotateLogsIfNeeded(cfg.logPath, cfg.maxLogBytes)
  const logFd = openSync(cfg.logPath, 'a', 0o600)
  try {
    chmodSync(cfg.logPath, 0o600)
  } catch {}

  let child
  let spawnError = null
  try {
    child = spawn(cfg.binPath, ['local', '--db', cfg.dbDir], {
      cwd: cfg.daemonDir,
      detached: true,
      stdio: ['ignore', logFd, logFd],
      env: {
        PATH: process.env.PATH || '/usr/local/bin:/usr/bin:/bin',
        HOME: process.env.HOME || '',
        LOG_LEVEL: mergedModelEnv.LOG_LEVEL || 'warn',
        LISTEN_ADDR: cfg.listenAddr,
        ED25519_PUBKEYS: '',
        MCP_HTTP_ENABLED: 'false',
        LLM_MAX_CONCURRENCY: mergedModelEnv.LLM_MAX_CONCURRENCY || '16',
        ...mergedModelEnv
      }
    })
    // Without a listener a failed exec (EACCES, ENOEXEC) would crash the calling hook.
    child.once('error', (err) => {
      spawnError = err
    })
  } finally {
    try {
      closeSync(logFd)
    } catch {}
  }

  child.unref()
  const pid = child.pid
  if (pid === undefined) {
    await sleep(0)
    throw new Error(`cannot run ${cfg.binPath}: ${spawnError?.message ?? 'spawn failed'}`)
  }

  // Write non-secret PID metadata immediately under lock
  writeJsonAtomic(cfg.pidPath, {
    pid,
    baseUrl: cfg.baseUrl,
    listenAddr: cfg.listenAddr,
    dbDir: cfg.dbDir,
    binPath: cfg.binPath,
    modelFamily: mergedModelEnv.MODEL_FAMILY || 'anthropic',
    modelName: mergedModelEnv.MODEL_NAME || null,
    startedAt: new Date().toISOString()
  })

  for (let i = 0; i < 200; i++) {
    if (!isProcessAlive(pid)) {
      rmSync(cfg.pidPath, { force: true })
      const tail = existsSync(cfg.logPath)
        ? scrubSecrets(readFileSync(cfg.logPath, 'utf8').slice(-600), mergedModelEnv)
        : 'process exited immediately'
      throw new Error(`anda_brain daemon exited during startup: ${tail}`)
    }
    const health = await checkBrainHealth(cfg.baseUrl, undefined, 800)
    if (health.healthy) {
      return await getBrainDaemonStatus(cfg)
    }
    await sleep(40)
  }

  throw new Error(`Timed out waiting for anda_brain daemon health at ${cfg.baseUrl}`)
}

export async function startBrainDaemon(options = {}) {
  const cfg = resolveDaemonConfig(options)
  return await withDaemonLock(cfg.lockPath, () => spawnDetachedLocked(cfg))
}

export async function ensureBrainDaemon(options = {}) {
  const cfg = resolveDaemonConfig(options)
  const fast = await checkBrainHealth(cfg.baseUrl, undefined, 800)
  if (fast.healthy) {
    rotateLogsIfNeeded(cfg.logPath, cfg.maxLogBytes)
    return await getBrainDaemonStatus(cfg)
  }
  return await withDaemonLock(cfg.lockPath, () => spawnDetachedLocked(cfg))
}

export async function stopBrainDaemon(options = {}) {
  const cfg = resolveDaemonConfig(options)
  return await withDaemonLock(cfg.lockPath, async () => {
    const pidMeta = readJsonSafe(cfg.pidPath)
    const pid = Number.isInteger(pidMeta?.pid) ? pidMeta.pid : null
    if (pid && isAndaBrainProcess(pid)) {
      try {
        process.kill(pid, 'SIGTERM')
      } catch {}
      for (let i = 0; i < 120; i++) {
        if (!isProcessAlive(pid)) break
        await sleep(50)
      }
      if (isProcessAlive(pid)) {
        try {
          process.kill(pid, 'SIGKILL')
        } catch {}
        await sleep(100)
      }
    }
    rmSync(cfg.pidPath, { force: true })
    return await getBrainDaemonStatus(cfg)
  })
}

async function cliMain() {
  const action = (process.argv[2] || 'status').trim().toLowerCase()
  let result
  if (action === 'start') {
    result = await startBrainDaemon()
  } else if (action === 'ensure') {
    result = await ensureBrainDaemon()
  } else if (action === 'stop') {
    result = await stopBrainDaemon()
  } else if (action === 'status') {
    result = await getBrainDaemonStatus()
  } else {
    process.stderr.write(`Usage: brain-daemon.mjs <start|stop|status|ensure>\n`)
    process.exit(2)
  }
  process.stdout.write(JSON.stringify(result, null, 2) + '\n')
  if ((action === 'start' || action === 'ensure') && !result.healthy) {
    process.exit(1)
  }
}

function isMainModule() {
  try {
    // Node reports this module by its real path, also when it was started through a symlink.
    return realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)
  } catch {
    return false
  }
}

if (isMainModule()) {
  cliMain().catch((err) => {
    process.stderr.write(`[kip-memory:brain-daemon] ${scrubSecrets(err?.message || err)}\n`)
    process.exit(1)
  })
}
