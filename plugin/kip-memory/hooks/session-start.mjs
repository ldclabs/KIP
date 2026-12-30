#!/usr/bin/env node
import {
  deriveSpaceId,
  ensureSpaceAvailable,
  findDeadReceipts,
  formatBriefing,
  isChildSubagentSession,
  loadMemorySession,
  loadSession,
  postMemory,
  readScopeFromEnv,
  readStdinJson,
  reconcileRecallResponse,
  recordWorkspaceRoute,
  resolveEndpoints,
  resolvePluginDataDir,
  saveSessionDelta,
  sessionFilePath
} from './lib.mjs'

async function main() {
  if (process.env.KIP_HOOK_DISABLED === '1') {
    process.stdout.write('{}\n')
    return
  }
  const payload = await readStdinJson()
  if (await isChildSubagentSession(payload)) {
    process.stdout.write('{}\n')
    return
  }
  const dataDir = resolvePluginDataDir()
  recordWorkspaceRoute(dataDir, payload)

  const spaceId = deriveSpaceId({ ...payload, dataDir })
  const { baseUrl, memoryUrl, receiptsUrl, apiKey } = resolveEndpoints(spaceId)

  const MemorySession = await loadMemorySession()
  const scope = readScopeFromEnv()
  const sessPath = sessionFilePath(dataDir, spaceId)
  const session = loadSession(MemorySession, sessPath, spaceId, scope)
  const beforeSnap = session.snapshot()

  let deadReceipts = []
  if (beforeSnap.outstanding.length > 0) {
    const probe = await ensureSpaceAvailable(baseUrl, spaceId, apiKey, 1000)
    if (!probe.reachable) {
      process.stdout.write('{}\n')
      return
    }
    // Say once that these writes are missing, then stop waiting for them.
    deadReceipts = await findDeadReceipts(receiptsUrl, beforeSnap.outstanding, apiKey)
    if (deadReceipts.length > 0) {
      session.acknowledgeRecall(deadReceipts)
    }
  }
  const notes =
    deadReceipts.length > 0
      ? [
          `Note: ${deadReceipts.length} earlier write(s) could not be processed and may be missing from memory.`
        ]
      : []

  // Portable, deterministic, zero-model KIP 2.0 Memory Interface resume briefing (MI §4).
  // Fast path sends one direct POST; falls back to Space creation / daemon autostart only on error.
  // The Brain never drops constraints or commitments to fit a budget: it refuses the whole recall
  // (MI §6). So ask for plenty and let formatBriefing keep what fits in the prompt. It may also use
  // all of `deadline_ms` waiting for receipts, so the HTTP timeout has to be longer.
  let resumeRes = null
  const resumeReq = session.recall(
    { mode: 'resume', detail: 'brief' },
    { budget: { max_output_tokens: 32768, deadline_ms: 2500 } }
  )
  try {
    resumeRes = await postMemory(memoryUrl, resumeReq, apiKey, 5000)
  } catch {
    const probe = await ensureSpaceAvailable(baseUrl, spaceId, apiKey, 1000)
    if (!probe.reachable) {
      process.stdout.write('{}\n')
      return
    }
    try {
      resumeRes = await postMemory(memoryUrl, resumeReq, apiKey, 5000)
    } catch {
      resumeRes = null
    }
  }
  if (resumeRes) {
    reconcileRecallResponse(session, resumeReq.input, resumeRes)
  }
  if (resumeRes?.status === 'failed' && process.env.KIP_HOOK_DEBUG === '1') {
    process.stderr.write(
      `[kip-memory:session-start] recall refused: ${JSON.stringify(resumeRes.error ?? null)}\n`
    )
  }

  const { text: briefing, attentionShown } = formatBriefing({
    spaceId,
    resumeRes,
    attentionRes: null,
    notes,
    maxTokens: 420
  })

  // Attention that did not fit stays unread, so a later recall or session still receives it.
  const attentionCursor = resumeRes?.result?.attention_cursor
  const attentionAnswered = ['succeeded', 'partial'].includes(resumeRes?.status)
  if (attentionShown && attentionAnswered && typeof attentionCursor === 'string' && attentionCursor) {
    session.acknowledgeAttention(attentionCursor)
  }
  saveSessionDelta(sessPath, spaceId, scope, beforeSnap, session.snapshot())
  if (!briefing) {
    process.stdout.write('{}\n')
    return
  }

  process.stdout.write(
    JSON.stringify({
      injectSteps: [
        {
          systemMessage: {
            systemMessage: briefing
          }
        }
      ]
    }) + '\n'
  )
}

main().catch((err) => {
  if (process.env.KIP_HOOK_DEBUG === '1') {
    process.stderr.write(`[kip-memory:session-start] ${err?.stack || err}\n`)
  }
  process.stdout.write('{}\n')
})
