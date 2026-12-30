#!/usr/bin/env node
import { createInterface } from 'node:readline'
import {
  deriveSpaceId,
  ensureSpaceAvailable,
  extractValidWorkspacePath,
  loadKipModules,
  loadSession,
  readScopeFromEnv,
  recordForget,
  resolveEndpoints,
  resolvePluginDataDir,
  saveSessionDelta,
  sessionFilePath
} from './lib.mjs'

const { kipLang, kipMcp, docsRoot } = await loadKipModules()
const { MemorySession } = kipLang
const { KipMcpServer, createHttpMemoryTransport } = kipMcp

const scope = readScopeFromEnv()
const dataDir = resolvePluginDataDir()
const ensuredSpaces = new Set()
let clientWorkspacePath = null
let queue = Promise.resolve()

function captureClientWorkspaceFromInit(params) {
  if (!params || typeof params !== 'object') return
  const candidates = []
  if (Array.isArray(params.workspaceFolders)) {
    for (const folder of params.workspaceFolders) {
      if (typeof folder?.uri === 'string') candidates.push(folder.uri)
      else if (typeof folder?.path === 'string') candidates.push(folder.path)
    }
  }
  if (typeof params.rootUri === 'string') candidates.push(params.rootUri)
  if (typeof params.rootPath === 'string') candidates.push(params.rootPath)
  const valid = extractValidWorkspacePath({ workspacePaths: candidates })
  if (valid) clientWorkspacePath = valid
}

async function handleRequest(parsed) {
  if (parsed?.method === 'initialize') {
    captureClientWorkspaceFromInit(parsed.params)
  }

  // Dynamically resolve active workspace Space on every request so global MCP
  // processes launched with cwd=PLUGIN_ROOT follow workspace/window switches seamlessly.
  const convId =
    typeof parsed?.params?._meta?.conversationId === 'string'
      ? parsed.params._meta.conversationId
      : null
  const spaceId = deriveSpaceId({
    dataDir,
    conversationId: convId,
    cwd: clientWorkspacePath || process.cwd()
  })
  const { baseUrl, memoryUrl, apiKey } = resolveEndpoints(spaceId)
  const sessPath = sessionFilePath(dataDir, spaceId)
  const ensureKey = `${baseUrl}|${spaceId}`

  if (parsed?.method === 'tools/call' && !ensuredSpaces.has(ensureKey)) {
    const probe = await ensureSpaceAvailable(baseUrl, spaceId, apiKey, 1500)
    if (probe.reachable) ensuredSpaces.add(ensureKey)
  }

  if (parsed?.method === 'tools/call' && parsed.params?.name === 'forget') {
    try {
      recordForget(dataDir, spaceId)
    } catch {
      // The erasure itself matters more than this note for the Stop hook.
    }
  }

  const transport = createHttpMemoryTransport({ url: memoryUrl, apiKey })
  const session = loadSession(MemorySession, sessPath, spaceId, scope)
  let baseline = session.snapshot()

  const persistDelta = (nextSnap = session.snapshot()) => {
    try {
      saveSessionDelta(sessPath, spaceId, scope, baseline, nextSnap)
      baseline = nextSnap
      return true
    } catch {
      return false
    }
  }

  const server = new KipMcpServer({
    session: baseline,
    transport: async (req) => {
      try {
        return await transport(req)
      } catch (err) {
        // Re-probe / auto-start on next call if daemon restarted mid-session
        ensuredSpaces.delete(ensureKey)
        throw err
      }
    },
    docsRoot,
    serverName: 'kip-memory',
    onCheckpoint: (snap) => {
      persistDelta(snap)
    }
  })

  const reply = await server.handleMessage(parsed)
  if (reply === null) return null

  if (parsed?.method === 'tools/call') {
    const saved = persistDelta(server.sessionSnapshot())
    if (!saved && reply.result && typeof reply.result === 'object') {
      reply.result.isError = true
      if (Array.isArray(reply.result.content)) {
        reply.result.content.push({
          type: 'text',
          text: 'Session checkpoint failed. Keep the returned receipts and cursor for restart.'
        })
      }
    }
  }
  return reply
}

function send(message) {
  process.stdout.write(JSON.stringify(message) + '\n')
}

async function respond(parsed) {
  try {
    const reply = await handleRequest(parsed)
    if (reply !== null) send(reply)
  } catch (err) {
    if (parsed?.id === undefined) return
    send({
      jsonrpc: '2.0',
      id: parsed.id,
      error: { code: -32603, message: `kip-memory: ${err?.message ?? err}` }
    })
  }
}

const rl = createInterface({ input: process.stdin, crlfDelay: Infinity })
rl.on('line', (rawLine) => {
  const line = rawLine.trim()
  if (!line) return
  let parsed
  try {
    parsed = JSON.parse(line)
  } catch {
    send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error: invalid JSON' } })
    return
  }
  // Tool calls share the session's receipts and run in order; a ping must not wait behind them.
  if (parsed?.method === 'tools/call') queue = queue.then(() => respond(parsed))
  else void respond(parsed)
})
