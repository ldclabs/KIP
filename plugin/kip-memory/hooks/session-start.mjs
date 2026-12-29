#!/usr/bin/env node
import {
  deriveSpaceId,
  ensureSpaceAvailable,
  fetchFormationStatus,
  formatBriefing,
  loadKipModules,
  loadSession,
  postMemory,
  readScopeFromEnv,
  readStdinJson,
  reconcileRecallResponse,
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
  const spaceId = deriveSpaceId(payload)
  const { baseUrl, memoryUrl, apiKey } = resolveEndpoints(spaceId)

  const probe = await ensureSpaceAvailable(baseUrl, spaceId, apiKey, 1000)
  if (!probe.reachable) {
    process.stdout.write('{}\n')
    return
  }

  const { kipLang } = await loadKipModules()
  const { MemorySession } = kipLang
  const dataDir = resolvePluginDataDir()
  const scope = readScopeFromEnv()
  const sessPath = sessionFilePath(dataDir, spaceId)
  const session = loadSession(MemorySession, sessPath, spaceId, scope)
  const beforeSnap = session.snapshot()

  // Fast-path empty Spaces (<20ms) without invoking an open-query LLM pass.
  if (beforeSnap.outstanding.length === 0) {
    const fStatus = await fetchFormationStatus(baseUrl, spaceId, apiKey, 1000)
    if (
      fStatus &&
      fStatus.concepts === 0 &&
      fStatus.propositions === 0 &&
      fStatus.conversations === 0
    ) {
      process.stdout.write('{}\n')
      return
    }
  }

  const workspaceName = Array.isArray(payload?.workspacePaths) && payload.workspacePaths[0]
    ? payload.workspacePaths[0].split('/').filter(Boolean).pop()
    : spaceId
  const resumeQuery = `Active user preferences, project coding constraints, architectural decisions, and unfinished commitments for ${workspaceName}`

  let resumeRes = null
  try {
    const resumeReq = session.recall(
      { mode: 'resume', query: resumeQuery, detail: 'brief' },
      { budget: { max_output_tokens: 4096, deadline_ms: 25000 } }
    )
    resumeRes = await postMemory(memoryUrl, resumeReq, apiKey, 28000)
    reconcileRecallResponse(session, resumeReq.input, resumeRes)
  } catch {
    resumeRes = null
  }

  let attentionRes = null
  try {
    const attnReq = session.recall(
      { mode: 'attention', detail: 'brief' },
      { budget: { max_output_tokens: 2048, deadline_ms: 3000 } }
    )
    attentionRes = await postMemory(memoryUrl, attnReq, apiKey, 5000)
    reconcileRecallResponse(session, attnReq.input, attentionRes)
  } catch {
    attentionRes = null
  }

  saveSessionDelta(sessPath, spaceId, scope, beforeSnap, session.snapshot())

  const briefing = formatBriefing({ spaceId, resumeRes, attentionRes, maxTokens: 420 })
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
