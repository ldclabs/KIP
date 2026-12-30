#!/usr/bin/env node
import {
  conceptAdmittedInScope,
  deriveSpaceId,
  ensureSpaceAvailable,
  fetchFormationStatus,
  findDeadReceipts,
  formatBriefing,
  isChildSubagentSession,
  loadKipModules,
  loadSession,
  postMemory,
  queryReadonlyKipBatch,
  readScopeFromEnv,
  readStdinJson,
  reconcileRecallResponse,
  recordWorkspaceRoute,
  resolveEndpoints,
  resolvePluginDataDir,
  saveSessionDelta,
  sessionFilePath
} from './lib.mjs'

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

function localType(schemaRef) {
  const s = String(schemaRef ?? '')
  const idx = s.lastIndexOf('/')
  return idx >= 0 ? s.slice(idx + 1) : s
}

function conceptToBriefingItem(row) {
  const item = describeConcept(row)
  // A derivation whose premise has changed is not settled knowledge (Specification §57.6).
  if (item && row?._system?.dependency_validity?.status === 'needs_review') {
    item.epistemic_status = 'needs_review'
  }
  return item
}

function describeConcept(row) {
  const type = localType(row?.schema_ref)
  const attrs = row?.attributes && typeof row.attributes === 'object' ? row.attributes : {}
  const summary = String(attrs.summary || attrs.goal || row?.name || '').trim()
  if (!summary) return null

  if (type === 'WorkingState') {
    return {
      ref: row.id,
      category: 'working_state',
      role: 'fact',
      status: 'accepted',
      text: `Working state: ${summary}`
    }
  }
  if (type === 'Insight' && attrs.insight_class === 'constraint') {
    return {
      ref: row.id,
      category: 'constraint',
      role: 'constraint',
      status: 'accepted',
      text: `Constraint: ${summary}`
    }
  }
  if (type === 'Commitment') {
    const status = String(attrs.status || 'pending')
    if (status !== 'pending' && status !== 'blocked') return null
    return {
      ref: row.id,
      category: 'commitment',
      role: 'constraint',
      status: 'accepted',
      due_at: attrs.due_at || undefined,
      text: `Open commitment (${status}): ${summary}`
    }
  }
  if (type === 'Skill') {
    const status = String(attrs.status || 'proposed')
    if (status === 'revoked') return null
    return {
      ref: row.id,
      category: 'skill',
      role: 'procedure',
      status,
      text: `Skill (${status}): ${summary}`
    }
  }
  if (type === 'SelfModel') {
    return {
      ref: row.id,
      category: 'self_model',
      role: 'fact',
      status: 'accepted',
      text: `Self model: ${summary}`
    }
  }
  if (type === 'Insight') {
    return {
      ref: row.id,
      category: 'insight',
      role: 'fact',
      status: 'accepted',
      text: `Insight: ${summary}`
    }
  }
  return null
}

function collectScopeHandles(scope) {
  const handles = []
  if (typeof scope?.task_ref === 'string' && scope.task_ref && !/^C-\d+$/.test(scope.task_ref)) {
    handles.push(scope.task_ref)
  }
  for (const ref of Array.isArray(scope?.context_refs) ? scope.context_refs : []) {
    if (typeof ref === 'string' && ref && !/^C-\d+$/.test(ref) && !handles.includes(ref)) {
      handles.push(ref)
    }
  }
  return handles.slice(0, 8)
}

function buildTargetedHighValueBatch(scopeHandles) {
  const operations = [
    'FIND(?c) WHERE { ?c CONCEPT {type: "WorkingState"} } ORDER BY ?c._system.space_seq DESC LIMIT 4',
    'FIND(?c) WHERE { ?c CONCEPT {type: "Insight"} FILTER(?c.attributes.insight_class == "constraint") } ORDER BY ?c._system.space_seq DESC LIMIT 10',
    'FIND(?c) WHERE { ?c CONCEPT {type: "Commitment"} FILTER(IN(?c.attributes.status, ["pending", "blocked"])) } ORDER BY ?c._system.space_seq DESC LIMIT 10',
    'FIND(?c) WHERE { ?c CONCEPT {type: "Skill"} FILTER(?c.attributes.status != "revoked") } ORDER BY ?c._system.space_seq DESC LIMIT 6',
    'FIND(?c) WHERE { ?c CONCEPT {type: "SelfModel"} } ORDER BY ?c._system.space_seq DESC LIMIT 3',
    'FIND(?c) WHERE { ?c CONCEPT {type: "Insight"} FILTER(IS_NULL(?c.attributes.insight_class) || ?c.attributes.insight_class != "constraint") } ORDER BY ?c._system.space_seq DESC LIMIT 8',
    'FIND(?c) WHERE { ?c CONCEPT {type: "Person"} } ORDER BY ?c._system.space_seq DESC LIMIT 8',
    'LIST TYPES LIMIT 100'
  ]
  for (const handle of scopeHandles) {
    operations.push({
      command: 'FIND(?c) WHERE { ?c CONCEPT {type: "Event", key: :scope_key} } LIMIT 1',
      parameters: { scope_key: `memory_scope:${handle}` }
    })
  }
  return operations
}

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

  const probe = await ensureSpaceAvailable(baseUrl, spaceId, apiKey, 1000)
  if (!probe.reachable) {
    process.stdout.write('{}\n')
    return
  }

  const { kipLang } = await loadKipModules()
  const { MemorySession } = kipLang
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

  // Say once that these writes are missing, then stop waiting for them.
  const deadReceipts = await findDeadReceipts(receiptsUrl, beforeSnap.outstanding, apiKey)
  session.acknowledgeRecall(deadReceipts)
  const notes =
    deadReceipts.length > 0
      ? [
          `Note: ${deadReceipts.length} earlier write(s) could not be processed and may be missing from memory.`
        ]
      : []

  const scopeHandles = collectScopeHandles(scope)
  const batchOps = buildTargetedHighValueBatch(scopeHandles)

  const pollAttention = async () => {
    try {
      const attnReq = session.recall(
        { mode: 'attention', detail: 'brief' },
        { budget: { max_output_tokens: 2048, deadline_ms: 3000 } }
      )
      const res = await postMemory(memoryUrl, attnReq, apiKey, 5000)
      reconcileRecallResponse(session, attnReq.input, res)
      return res
    } catch {
      return null
    }
  }

  // If outstanding receipts exist, settle the attention `after` barrier first so
  // pending Formation writes commit before our read-only Concept batch runs;
  // otherwise run attention and indexed Concept queries concurrently for <200ms startup.
  let attentionRes = null
  let batchResults = []
  if (beforeSnap.outstanding.length > 0) {
    attentionRes = await pollAttention()
    batchResults = await queryReadonlyKipBatch(baseUrl, spaceId, batchOps, apiKey, 2500)
  } else {
    ;[attentionRes, batchResults] = await Promise.all([
      pollAttention(),
      queryReadonlyKipBatch(baseUrl, spaceId, batchOps, apiKey, 2500)
    ])
  }

  const [
    workingStates = [],
    constraints = [],
    commitments = [],
    skills = [],
    selfModels = [],
    generalInsights = [],
    persons = [],
    typeEntries = [],
    ...scopeRows
  ] = batchResults

  const scopeHandleById = new Map()
  for (const rows of scopeRows) {
    for (const row of rows) {
      if (
        typeof row?.id === 'string' &&
        typeof row?.key === 'string' &&
        row.key.startsWith('memory_scope:')
      ) {
        scopeHandleById.set(row.id, row.key.slice('memory_scope:'.length))
      }
    }
  }

  // Discover any Space-local or domain entity Concept Types (e.g. Project, Service, Organization)
  // via LIST TYPES without scanning noisy Event/Choice/ExperienceStep rows.
  const domainTypeRefs = []
  for (const entry of typeEntries) {
    const local = String(entry?.local_name ?? localType(entry?.ref))
    const ref = String(entry?.ref ?? local)
    if (local && !SKIP_ANCHOR_TYPES.has(local) && local !== 'Person' && !domainTypeRefs.includes(ref)) {
      domainTypeRefs.push(ref)
    }
  }

  const admitRows = (rows) =>
    rows.filter(
      (row) =>
        row &&
        typeof row === 'object' &&
        row?._system?.state === 'active' &&
        row?.attributes?.event_class !== 'memory_scope' &&
        conceptAdmittedInScope(row, scope, scopeHandleById)
    )

  const activePersons = admitRows(persons)
  let domainEntities = []
  if (activePersons.length < 3 && domainTypeRefs.length > 0) {
    const extraOps = domainTypeRefs.slice(0, 4).map((typeRef) => ({
      command:
        'FIND(?c) WHERE { ?c CONCEPT {type: :type_ref} } ORDER BY ?c._system.space_seq DESC LIMIT 3',
      parameters: { type_ref: typeRef }
    }))
    const extraResults = await queryReadonlyKipBatch(baseUrl, spaceId, extraOps, apiKey, 1500)
    domainEntities = admitRows(extraResults.flat()).sort(
      (a, b) => Number(b?._system?.space_seq ?? 0) - Number(a?._system?.space_seq ?? 0)
    )
  }

  // Prefer external human Persons over $self first so anchor slots cover user/project facts.
  const humanPersons = activePersons.filter((c) => c.key !== '$self' && c.name !== '$self')
  const selfPersons = activePersons.filter((c) => c.key === '$self' || c.name === '$self')
  const anchors = [...humanPersons, ...domainEntities, ...selfPersons].slice(0, 3)

  const entityItems = []
  if (anchors.length > 0) {
    const entityResults = await Promise.all(
      anchors.map(async (anchor) => {
        try {
          const req = session.recall(
            { mode: 'answer', target_ref: anchor.id, detail: 'brief' },
            { budget: { max_output_tokens: 4096, deadline_ms: 2500 } }
          )
          return await postMemory(memoryUrl, req, apiKey, 3500)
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
        entityItems.push(item)
      }
    }
  }

  // Assemble high-value items in balanced priority tiers (freshest first within each tier)
  // so no single verbose category starves WorkingState, Constraints, Commitments, Skills, or Entity BELIEF facts.
  const wsItems = admitRows(workingStates).map(conceptToBriefingItem).filter(Boolean)
  const constraintItems = admitRows(constraints).map(conceptToBriefingItem).filter(Boolean)
  const commitmentItems = admitRows(commitments).map(conceptToBriefingItem).filter(Boolean)
  const skillItems = admitRows(skills).map(conceptToBriefingItem).filter(Boolean)
  const selfModelItems = admitRows(selfModels).map(conceptToBriefingItem).filter(Boolean)
  const insightItems = admitRows(generalInsights).map(conceptToBriefingItem).filter(Boolean)

  const resumeItems = [
    ...wsItems.slice(0, 1),
    ...constraintItems.slice(0, 3),
    ...commitmentItems.slice(0, 3),
    ...skillItems.slice(0, 2),
    ...entityItems.slice(0, 4),
    ...selfModelItems.slice(0, 1),
    ...insightItems.slice(0, 3),
    ...constraintItems.slice(3),
    ...commitmentItems.slice(3),
    ...skillItems.slice(2),
    ...entityItems.slice(4),
    ...wsItems.slice(1),
    ...insightItems.slice(3)
  ]

  const resumeRes =
    resumeItems.length > 0 ? { status: 'succeeded', result: { summary: '', items: resumeItems } } : null
  const { text: briefing, attentionShown } = formatBriefing({
    spaceId,
    resumeRes,
    attentionRes,
    notes,
    maxTokens: 420
  })

  // Attention that did not fit stays unread, so a later recall or session still receives it.
  const attentionCursor = attentionRes?.result?.attention_cursor
  const attentionAnswered = ['succeeded', 'partial'].includes(attentionRes?.status)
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
