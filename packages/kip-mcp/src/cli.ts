#!/usr/bin/env node
import { createInterface } from 'node:readline'
import { createHttpMemoryTransport, KipMcpServer, type JsonRpcRequest } from './server.js'

const url = process.env.KIP_MEMORY_URL ?? 'http://127.0.0.1:8080/kip/memory'
const apiKey = process.env.KIP_API_KEY
const spaceId = process.env.KIP_SPACE_ID ?? 'personal://default'
const taskRef = process.env.KIP_TASK_REF
const contextRefs = process.env.KIP_CONTEXT_REFS
  ? process.env.KIP_CONTEXT_REFS.split(',')
      .map((s) => s.trim())
      .filter(Boolean)
  : []

const server = new KipMcpServer({
  session: {
    space_id: spaceId,
    scope: {
      ...(taskRef ? { task_ref: taskRef } : {}),
      context_refs: contextRefs
    },
    outstanding: []
  },
  transport: createHttpMemoryTransport({ url, apiKey })
})

const rl = createInterface({ input: process.stdin, crlfDelay: Infinity })

rl.on('line', (rawLine: string) => {
  const line = rawLine.trim()
  if (!line) return
  void (async () => {
    let parsed: JsonRpcRequest
    try {
      parsed = JSON.parse(line) as JsonRpcRequest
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
    const reply = await server.handleMessage(parsed)
    if (reply !== null) {
      process.stdout.write(JSON.stringify(reply) + '\n')
    }
  })()
})
