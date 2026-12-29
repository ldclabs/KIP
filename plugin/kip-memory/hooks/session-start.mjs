#!/usr/bin/env node
import {
  conceptAdmittedInScope,
  deriveSpaceId,
  ensureSpaceAvailable,
  fetchFormationStatus,
  formatBriefing,
  loadKipModules,
  loadSession,
  postMemory,
  queryReadonlyKip,
  readScopeFromEnv,
  readStdinJson,
  reconcileRecallResponse,
  resolveEndpoints,
  resolvePluginDataDir,
  saveSessionDelta,
  sessionFilePath
} from './lib.mjs'

function localType(schemaRef) {
  const s = String(schemaRef ?? '')
  const idx = s.lastIndexOf('/')
  return idx >= 0 ? s.slice(idx + 1) : s
}

function conceptToBriefingItem(row) {
  const type = localType(row?.schema_ref)
  const attrs = row?.attributes && typeof row.attributes === 'object' ? row.attributes : {}
  const summary = String(attrs.summary || attrs.goal || row?.name || '').trim()
  if (!summary) return null

  if (type === 'Insight' && attrs.insight_class === 'constraint') {
    return { ref: row.id, role: 'constraint', status: 'accepted', text: `Constraint: ${summary}` }
  }
  if (type === 'Commitment') {
    const status = String(attrs.status || 'pending')
    if (status !== 'pending' && status !== 'blocked') return null
    return {
      ref: row.id,
      role: 'constraint',
      status: 'accepted',
      due_at: attrs.due_at || undefined,
      text: `Open commitment (${status}): ${summary}`
    }
  }
  if (type === 'WorkingState') {
    return { ref: row.id, role: 'fact', status: 'accepted', text: `Working state: ${summary}` }
  }
  if (type === 'Insight') {
    return { ref: row.id, role: 'fact', status: 'accepted', text: `Insight: ${summary}` }
  }
  return null
}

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

  // Fast-path empty Spaces (<20ms) without querying memory or graph.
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

  // 1. Deterministic, model-free attention poll via MemorySession (handles after barrier & cursor).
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

  // 2. Deterministic read-only Concept scan + model-free entity briefings via Memory Interface.
  // Avoids invoking an open-query LLM pass on SessionStart (cuts startup p95 from ~25s to <500ms).
  const resumeItems = []
  const rawConcepts = await queryReadonlyKip(
    baseUrl,
    spaceId,
    'FIND(?c) WHERE { ?c CONCEPT {} } LIMIT 100',
    apiKey,
    2500
  )

  const scopeHandleById = new Map()
  for (const row of rawConcepts) {
    if (
      row?.attributes?.event_class === 'memory_scope' &&
      typeof row?.id === 'string' &&
      typeof row?.key === 'string' &&
      row.key.startsWith('memory_scope:')
    ) {
      scopeHandleById.set(row.id, row.key.slice('memory_scope:'.length))
    }
  }

  const activeConcepts = rawConcepts.filter((row) => {
    if (!row || typeof row !== 'object') return false
    if (row?._system?.state !== 'active') return false
    if (row?.attributes?.event_class === 'memory_scope') return false
    const type = localType(row?.schema_ref)
    if (type === 'SleepTask') return false
    return conceptAdmittedInScope(row, scope, scopeHandleById)
  })

  // Direct high-signal workspace items: constraints, pending commitments, working state, insights.
  const directItems = activeConcepts
    .map(conceptToBriefingItem)
    .filter(Boolean)
    .sort((a, b) => (a.role === 'constraint' ? 0 : 1) - (b.role === 'constraint' ? 0 : 1))
  resumeItems.push(...directItems)

  // Pick up to 3 primary subject anchor Concepts (Person first, then domain entities) for
  // deterministic model-free entity briefings (full BELIEF slot projection + scope + erasure filtering).
  const SKIP_ANCHOR_TYPES = new Set([
    'Choice',
    'Event',
    'Experience',
    'ExperienceStep',
    'Insight',
    'Commitment',
    'WorkingState',
    'SleepTask',
    'Watch',
    'Skill',
    'SkillRevision',
    'SelfModel'
  ])
  const anchors = [
    ...activeConcepts.filter((c) => localType(c.schema_ref) === 'Person'),
    ...activeConcepts.filter((c) => {
      const t = localType(c.schema_ref)
      return t !== 'Person' && !SKIP_ANCHOR_TYPES.has(t)
    })
  ].slice(0, 3)

  if (anchors.length > 0) {
    const entityResults = await Promise.all(
      anchors.map(async (anchor) => {
        try {
          const req = session.recall(
            { mode: 'answer', target_ref: anchor.id, detail: 'brief' },
            { budget: { max_output_tokens: 4096, deadline_ms: 3000 } }
          )
          return await postMemory(memoryUrl, req, apiKey, 5000)
        } catch {
          return null
        }
      })
    )
    for (const res of entityResults) {
      if (!res || res.status === 'failed') continue
      const items = Array.isArray(res.result?.items) ? res.result.items : []
      for (const item of items) {
        if (!item || item.role === 'source') continue
        const st = item.epistemic_status || item.status || ''
        if (st === 'insufficient' || st === 'superseded' || st === 'retracted') continue
        resumeItems.push(item)
      }
    }
  }

  saveSessionDelta(sessPath, spaceId, scope, beforeSnap, session.snapshot())

  const resumeRes =
    resumeItems.length > 0 ? { status: 'succeeded', result: { summary: '', items: resumeItems } } : null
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
