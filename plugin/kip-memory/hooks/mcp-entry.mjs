#!/usr/bin/env node
import { createInterface } from 'node:readline'
import {
  deriveSpaceId,
  ensureSpaceAvailable,
  loadKipModules,
  loadSession,
  readScopeFromEnv,
  resolveEndpoints,
  resolvePluginDataDir,
  saveSessionDelta,
  sessionFilePath
} from './lib.mjs'

const { kipLang, kipMcp, docsRoot } = await loadKipModules()
const { MemorySession } = kipLang
const { KipMcpServer, createHttpMemoryTransport } = kipMcp

const spaceId = deriveSpaceId({ cwd: process.cwd() })
const scope = readScopeFromEnv()
const { baseUrl, memoryUrl, apiKey } = resolveEndpoints(spaceId)
const dataDir = resolvePluginDataDir()
const sessPath = sessionFilePath(dataDir, spaceId)
const transport = createHttpMemoryTransport({ url: memoryUrl, apiKey })

let ensured = false
let queue = Promise.resolve()

async function handleRequest(parsed) {
  if (parsed?.method === 'tools/call' && !ensured) {
    const probe = await ensureSpaceAvailable(baseUrl, spaceId, apiKey, 1500)
    if (probe.reachable) ensured = true
  }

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
    transport,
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

const rl = createInterface({ input: process.stdin, crlfDelay: Infinity })
rl.on('line', (rawLine) => {
  queue = queue.then(async () => {
    const line = rawLine.trim()
    if (!line) return
    let parsed
    try {
      parsed = JSON.parse(line)
    } catch {
      process.stdout.write(
        JSON.stringify({
          jsonrpc: '2.0',
          id: null,
          error: { code: -32700, message: 'Parse error: invalid JSON' }
        }) + '\n'
      )
      return
    }
    const reply = await handleRequest(parsed)
    if (reply !== null) {
      process.stdout.write(JSON.stringify(reply) + '\n')
    }
  })
})
