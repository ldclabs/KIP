#!/usr/bin/env node
import {
  cursorFilePath,
  deriveSpaceId,
  ensureSpaceAvailable,
  extractTranscriptTurns,
  inferStagedUserActor,
  isChildSubagentSession,
  loadKipModules,
  loadSession,
  postMemory,
  readJsonSafe,
  readScopeFromEnv,
  readStdinJson,
  recordWorkspaceRoute,
  resolveEndpoints,
  resolvePluginDataDir,
  saveSessionDelta,
  sessionFilePath,
  stageMemorySource,
  writeJsonAtomic
} from './lib.mjs'

const ALLOWED_TERMINATION = new Set(['NO_TOOL_CALL', 'TERMINAL_STEP_TYPE', ''])

async function main() {
  if (process.env.KIP_HOOK_DISABLED === '1') return
  const payload = await readStdinJson()
  if (await isChildSubagentSession(payload)) return

  const dataDir = resolvePluginDataDir()
  recordWorkspaceRoute(dataDir, payload)

  // Defer capture while background tasks/subagents are still in flight so
  // mid-turn "still running..." progress blurbs never burn Formation passes
  // or advance the transcript cursor prematurely.
  if (payload.fullyIdle === false) return
  if (payload.continuationActive === true) return
  if (
    typeof payload.terminationReason === 'string' &&
    !ALLOWED_TERMINATION.has(payload.terminationReason)
  ) {
    return
  }
  if (!payload.transcriptPath) return

  const conversationId = String(payload.conversationId || 'default')
  const curPath = cursorFilePath(dataDir, conversationId)
  const cursorState = readJsonSafe(curPath)

  const { entries, maxStepIndex } = extractTranscriptTurns(payload.transcriptPath, cursorState, 6)
  if (entries.length === 0) {
    if (maxStepIndex > (cursorState?.lastStepIndex ?? -1)) {
      writeJsonAtomic(curPath, {
        conversationId,
        lastStepIndex: maxStepIndex,
        ordinal: cursorState?.ordinal ?? 0,
        lastReceipt: cursorState?.lastReceipt ?? null,
        updatedAt: new Date().toISOString()
      })
    }
    return
  }

  const spaceId = deriveSpaceId({ ...payload, dataDir })
  const { baseUrl, memoryUrl, sourcesUrl, apiKey } = resolveEndpoints(spaceId)
  const probe = await ensureSpaceAvailable(baseUrl, spaceId, apiKey, 1000)
  if (!probe.reachable) return

  const { kipLang } = await loadKipModules()
  const { MemorySession } = kipLang
  const scope = readScopeFromEnv()
  const sessPath = sessionFilePath(dataDir, spaceId)
  const session = loadSession(MemorySession, sessPath, spaceId, scope)
  const beforeSnap = session.snapshot()

  const firstStep = entries[0].stepIndex
  const lastStep = entries[entries.length - 1].stepIndex
  const nextOrdinal = (cursorState?.ordinal ?? 0) + 1
  const lastReceipt = cursorState?.lastReceipt ?? null

  const staged = await stageMemorySource(
    sourcesUrl,
    {
      messages: entries.map((entry) => {
        const actor = entry.role === 'user' ? inferStagedUserActor(entry.text) : undefined
        return {
          role: entry.role,
          ...(actor ? { name: actor } : {}),
          content: [{ type: 'Text', text: entry.text }],
          timestamp: Date.parse(entry.observedAt)
        }
      }),
      observed_at: entries[entries.length - 1].observedAt,
      kind: 'message',
      order: {
        stream_ref: `agy:${conversationId}`,
        event_ref: `step:${firstStep}-${lastStep}`,
        ordinal: nextOrdinal,
        predecessor_receipts: lastReceipt ? [lastReceipt] : []
      },
      idempotency_key: `agy-stage:${conversationId}:${firstStep}-${lastStep}`
    },
    apiKey,
    10000
  )

  const observeReq = session.observe(
    { source_ref: staged.source_ref },
    {
      idempotency_key: `agy-observe:${conversationId}:${firstStep}-${lastStep}`,
      budget: { deadline_ms: 500 }
    }
  )
  const observeRes = await postMemory(memoryUrl, observeReq, apiKey, 6000)
  const receiptRef = observeRes?.receipt?.receipt_ref
  if (observeRes?.status !== 'failed' && typeof receiptRef === 'string') {
    session.recordReceipt(spaceId, receiptRef)
    saveSessionDelta(sessPath, spaceId, scope, beforeSnap, session.snapshot())
    writeJsonAtomic(curPath, {
      conversationId,
      lastStepIndex: maxStepIndex,
      ordinal: nextOrdinal,
      lastReceipt: receiptRef,
      lastSourceRef: staged.source_ref,
      updatedAt: new Date().toISOString()
    })
  }
}

main()
  .catch((err) => {
    if (process.env.KIP_HOOK_DEBUG === '1') {
      process.stderr.write(`[kip-memory:stop] ${err?.stack || err}\n`)
    }
  })
  .finally(() => {
    process.stdout.write('{"decision":"allow"}\n')
  })
