#!/usr/bin/env node
import http from 'node:http'
import https from 'node:https'
import {
  deriveSpaceId,
  ensureSpaceAvailable,
  findDeadReceipts,
  formatBriefing,
  isChildSubagentSession,
  loadMemorySession,
  loadSession,
  readScopeFromEnv,
  readStdinJson,
  reconcileRecallResponse,
  recordWorkspaceRoute,
  resolveEndpoints,
  resolvePluginDataDir,
  saveSessionDelta,
  sessionFilePath
} from './lib.mjs'

const HTTP_AGENT = new http.Agent({ keepAlive: true })
const HTTPS_AGENT = new https.Agent({ keepAlive: true })

function fastJsonRequest(urlStr, { method = 'GET', body, apiKey, timeoutMs = 5000 } = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(urlStr)
    const isHttps = u.protocol === 'https:'
    const payload = body !== undefined ? Buffer.from(JSON.stringify(body), 'utf8') : null
    const headers = { accept: 'application/json' }
    if (apiKey) headers.authorization = `Bearer ${apiKey}`
    if (payload) {
      headers['content-type'] = 'application/json'
      headers['content-length'] = String(payload.length)
    }
    const req = (isHttps ? https : http).request(
      u,
      { method, headers, agent: isHttps ? HTTPS_AGENT : HTTP_AGENT, timeout: timeoutMs },
      (res) => {
        const chunks = []
        res.on('data', (c) => chunks.push(c))
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8')
          try {
            resolve({ status: res.statusCode ?? 0, ok: (res.statusCode ?? 0) >= 200 && (res.statusCode ?? 0) < 300, json: JSON.parse(text), text })
          } catch (err) {
            reject(err)
          }
        })
      }
    )
    req.on('timeout', () => req.destroy(new Error(`HTTP timeout after ${timeoutMs}ms`)))
    req.on('error', reject)
    if (payload) req.write(payload)
    req.end()
  })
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

  const MemorySession = await loadMemorySession()
  const scope = readScopeFromEnv()
  const sessPath = sessionFilePath(dataDir, spaceId)
  const session = loadSession(MemorySession, sessPath, spaceId, scope)
  const beforeSnap = session.snapshot()

  let deadReceipts = []
  let probedReachable = false
  if (beforeSnap.outstanding.length > 0) {
    // Fast path: check receipt statuses over keep-alive node:http without booting undici or GET /info;
    // fall back to ensureSpaceAvailable only when the Brain endpoint is not reachable yet.
    const checked = await Promise.all(
      beforeSnap.outstanding.map(async (ref) => {
        try {
          const res = await fastJsonRequest(`${receiptsUrl}/${encodeURIComponent(ref)}`, {
            apiKey,
            timeoutMs: 1000
          })
          const body = res.json
          if (body?.error?.data?.code === 'NotFoundOrNotVisible') return 'dead'
          if (!res.ok) return 'unreachable'
          return body?.result?.progress?.phase === 'failed' ? 'dead' : 'alive'
        } catch {
          return 'unreachable'
        }
      })
    )
    if (checked.every((s) => s === 'unreachable')) {
      const probe = await ensureSpaceAvailable(baseUrl, spaceId, apiKey, 1000)
      if (!probe.reachable) {
        process.stdout.write('{}\n')
        return
      }
      probedReachable = true
      deadReceipts = await findDeadReceipts(receiptsUrl, beforeSnap.outstanding, apiKey)
    } else {
      deadReceipts = beforeSnap.outstanding.filter((_, idx) => checked[idx] === 'dead')
    }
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
  const postResume = async () => {
    const res = await fastJsonRequest(memoryUrl, {
      method: 'POST',
      body: resumeReq,
      apiKey,
      timeoutMs: 5000
    })
    if (!res.ok) throw new Error(`Memory Interface HTTP ${res.status}: ${res.text.slice(0, 300)}`)
    return res.json
  }
  try {
    resumeRes = await postResume()
  } catch {
    if (!probedReachable) {
      const probe = await ensureSpaceAvailable(baseUrl, spaceId, apiKey, 1000)
      if (!probe.reachable) {
        process.stdout.write('{}\n')
        return
      }
    }
    try {
      resumeRes = await postResume()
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
