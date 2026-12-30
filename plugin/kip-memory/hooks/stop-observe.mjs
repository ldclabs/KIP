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
  withoutForgetTurns,
  writeJsonAtomic
} from './lib.mjs'

const ALLOWED_TERMINATION = new Set(['NO_TOOL_CALL', 'TERMINAL_STEP_TYPE', ''])
const BATCH_MESSAGES = 6
// The host stops this hook after 15 s; a backlog it cannot finish waits for the next Stop.
const BATCH_START_LIMIT_MS = 8000

async function main() {
  const startedAt = Date.now()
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

  const entries = extractTranscriptTurns(payload.transcriptPath, cursorState)
  if (entries.length === 0) return

  const spaceId = deriveSpaceId({ ...payload, dataDir })
  const { baseUrl, memoryUrl, sourcesUrl, apiKey } = resolveEndpoints(spaceId)
  const probe = await ensureSpaceAvailable(baseUrl, spaceId, apiKey, 1000)
  if (!probe.reachable) return

  const { kipLang } = await loadKipModules()
  const { MemorySession } = kipLang
  const scope = readScopeFromEnv()
  const sessPath = sessionFilePath(dataDir, spaceId)
  const session = loadSession(MemorySession, sessPath, spaceId, scope)

  /** Stages and observes one batch. Returns null when the Brain refuses it for good; throws when a retry may help. */
  const submit = async (batch, ordinal, predecessor, keySuffix = '') => {
    const range = `${batch[0].stepIndex}-${batch.at(-1).stepIndex}`
    const staged = await stageMemorySource(
      sourcesUrl,
      {
        messages: batch.map((entry) => {
          const actor = entry.role === 'user' ? inferStagedUserActor(entry.text) : undefined
          return {
            role: entry.role,
            ...(actor ? { name: actor } : {}),
            content: [{ type: 'Text', text: entry.text }],
            timestamp: Date.parse(entry.observedAt)
          }
        }),
        observed_at: batch.at(-1).observedAt,
        kind: 'message',
        order: {
          stream_ref: `agy:${conversationId}`,
          event_ref: `step:${range}`,
          ordinal,
          predecessor_receipts: predecessor ? [predecessor] : []
        },
        idempotency_key: `agy-stage:${conversationId}:${range}${keySuffix}`
      },
      apiKey,
      10000
    )
    if (!staged) return null
    const observeReq = session.observe(
      { source_ref: staged.source_ref },
      {
        idempotency_key: `agy-observe:${conversationId}:${range}${keySuffix}`,
        budget: { deadline_ms: 500 }
      }
    )
    const observeRes = await postMemory(memoryUrl, observeReq, apiKey, 6000)
    const receiptRef = observeRes?.receipt?.receipt_ref
    if (typeof receiptRef !== 'string') {
      throw new Error(`observe returned no receipt: ${JSON.stringify(observeRes).slice(0, 300)}`)
    }
    return observeRes.status === 'failed' ? null : { receiptRef, sourceRef: staged.source_ref }
  }

  const kept = withoutForgetTurns(entries, dataDir, spaceId)
  let { ordinal = 0, lastReceipt = null, lastSourceRef } = cursorState ?? {}
  const saveCursor = (lastStepIndex) =>
    writeJsonAtomic(curPath, {
      conversationId,
      lastStepIndex,
      ordinal,
      lastReceipt,
      lastSourceRef,
      updatedAt: new Date().toISOString()
    })

  for (let from = 0; from < kept.length; from += BATCH_MESSAGES) {
    if (from > 0 && Date.now() - startedAt > BATCH_START_LIMIT_MS) return
    const batch = kept.slice(from, from + BATCH_MESSAGES)
    let accepted = await submit(batch, ordinal + 1, lastReceipt)
    if (!accepted && lastReceipt) {
      // A predecessor the Brain failed or lost fails every turn that names it: start a new chain.
      accepted = await submit(batch, ordinal + 1, null, ':rechained')
    }
    if (accepted) {
      ordinal += 1
      lastReceipt = accepted.receiptRef
      lastSourceRef = accepted.sourceRef
      const snap = session.snapshot()
      saveSessionDelta(sessPath, spaceId, scope, snap, {
        ...snap,
        outstanding: [...snap.outstanding, lastReceipt]
      })
    }
    // A batch refused twice (too large, erased earlier) is left behind so later turns are not blocked.
    saveCursor(batch.at(-1).stepIndex)
  }
  saveCursor(entries.at(-1).stepIndex)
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
