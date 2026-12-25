#!/usr/bin/env node
import { createInterface } from 'node:readline'
import { readFile } from 'node:fs/promises'
import { renameSync, writeFileSync } from 'node:fs'
import { MemorySession } from '@ldclabs/kip-lang'
import { createHttpMemoryTransport, KipMcpServer, type JsonRpcRequest } from './server.js'

const apiKey = process.env.KIP_API_KEY
const spaceId = process.env.KIP_SPACE_ID ?? 'personal://default'
const url = process.env.KIP_MEMORY_URL ?? `http://127.0.0.1:8042/v1/${encodeURIComponent(spaceId)}/memory`
const taskRef = process.env.KIP_TASK_REF
const contextRefs = process.env.KIP_CONTEXT_REFS
  ? process.env.KIP_CONTEXT_REFS.split(',')
      .map((s) => s.trim())
      .filter(Boolean)
  : []

const sessionFile = process.env.KIP_SESSION_FILE
let session = new MemorySession({
  space_id: spaceId,
  scope: { ...(taskRef ? { task_ref: taskRef } : {}), context_refs: contextRefs },
  outstanding: []
})
if (sessionFile) {
  try {
    const saved = new MemorySession(JSON.parse(await readFile(sessionFile, 'utf8')))
    const snapshot = saved.snapshot()
    if (snapshot.space_id !== spaceId || JSON.stringify(snapshot.scope) !== JSON.stringify(session.snapshot().scope)) {
      throw new Error('KIP_SESSION_FILE belongs to a different Space or scope')
    }
    session = saved
  } catch (error) {
    if ((error as { code?: string }).code !== 'ENOENT') throw error
  }
}
let checkpoint = JSON.stringify(session.snapshot())
let checkpointFailed = false

function persistCheckpoint(snapshot = session.snapshot()): boolean {
  if (!sessionFile) return true
  const next = JSON.stringify(snapshot)
  if (next === checkpoint) return true
  const temporary = sessionFile + '.tmp-' + process.pid
  try {
    writeFileSync(temporary, next + '\n', { mode: 0o600 })
    renameSync(temporary, sessionFile)
    checkpoint = next
    return true
  } catch {
    checkpointFailed = true
    return false
  }
}

const server = new KipMcpServer({
  session,
  transport: createHttpMemoryTransport({ url, apiKey }),
  ...(sessionFile ? { onCheckpoint: (snap) => { persistCheckpoint(snap) } } : {})
})

const rl = createInterface({ input: process.stdin, crlfDelay: Infinity })

rl.on('line', (rawLine: string) => { void handleLine(rawLine) })

async function handleLine(rawLine: string): Promise<void> {
  const line = rawLine.trim()
  if (!line) return
  let parsed: JsonRpcRequest
  try {
    parsed = JSON.parse(line) as JsonRpcRequest
  } catch {
    process.stdout.write(JSON.stringify({
      jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error: invalid JSON' }
    }) + '\n')
    return
  }
  checkpointFailed = false
  const reply = await server.handleMessage(parsed)
  if (reply === null) return
  if (sessionFile && parsed?.method === 'tools/call') {
    if (!persistCheckpoint() || checkpointFailed) {
      const result = reply.result as { isError?: boolean; content: { type: string; text: string }[] } | undefined
      if (result) {
        result.isError = true
        result.content.push({ type: 'text', text: 'Session checkpoint failed. Keep the returned receipts and cursor for restart.' })
      }
    }
  }
  process.stdout.write(JSON.stringify(reply) + '\n')
}
