import {
  MemorySession,
  deriveIdempotencyKey,
  validateSourceCapture,
  type MemoryBundle,
  type MemoryForgetMode,
  type MemoryMutationOptions,
  type MemoryRecallInput,
  type MemoryRequestOptions,
  type MemoryRevisionKind,
  type MemorySessionSnapshot,
  type MemorySourceKind
} from '@ldclabs/kip-lang'
import {
  DEFAULT_RESOURCES,
  readResourceContent,
  type McpResourceEntry
} from './resources.js'
import { MEMORY_INTERFACE_TOOLS } from './tools.js'

export type MemoryTransport = (request: Record<string, unknown>) => Promise<Record<string, unknown>>

export interface HttpMemoryTransportOptions {
  /** KIP 2.0 Memory Interface HTTP endpoint for the configured Space. */
  url: string
  /** Optional bearer token sent in Authorization header. */
  apiKey?: string
  /** Optional custom fetch implementation (defaults to global fetch). */
  fetchImpl?: typeof fetch
}

/** Creates an HTTP JSON transport targeting a KIP 2.0 Memory Interface Brain endpoint. */
export function createHttpMemoryTransport(options: HttpMemoryTransportOptions): MemoryTransport {
  const fetchFn = options.fetchImpl ?? fetch
  return async (request: Record<string, unknown>) => {
    const headers: Record<string, string> = {
      'content-type': 'application/json',
      accept: 'application/json'
    }
    if (options.apiKey) {
      headers.authorization = `Bearer ${options.apiKey}`
    }
    const response = await fetchFn(options.url, {
      method: 'POST',
      headers,
      body: JSON.stringify(request)
    })
    const text = await response.text()
    let body: unknown
    try {
      body = JSON.parse(text)
    } catch {
      throw new Error(`Memory Interface endpoint returned non-JSON HTTP ${response.status}`)
    }
    if (!response.ok) {
      throw new Error(
        `Memory Interface endpoint returned HTTP ${response.status}: ${JSON.stringify(body)}`
      )
    }
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      throw new Error('Memory Interface endpoint returned a non-object response envelope')
    }
    return body as Record<string, unknown>
  }
}

export interface KipMcpServerOptions {
  session: MemorySession | MemorySessionSnapshot
  transport: MemoryTransport
  serverName?: string
  serverVersion?: string
  docsRoot?: URL
  resources?: readonly McpResourceEntry[]
  /** Optional host hook invoked whenever session state (including pre-flight open inline captures) changes. */
  onCheckpoint?: (snapshot: MemorySessionSnapshot) => void
}

export interface JsonRpcRequest {
  jsonrpc: '2.0'
  id?: string | number | null
  method: string
  params?: Record<string, unknown>
}

export interface JsonRpcResponse {
  jsonrpc: '2.0'
  id: string | number | null
  result?: unknown
  error?: { code: number; message: string; data?: unknown }
}

const PROTOCOL_VERSION = '2025-03-26'

function extractRequestOptions(args: Record<string, unknown>): MemoryRequestOptions {
  const options: MemoryRequestOptions = {}
  if (args.request_id !== undefined) options.request_id = args.request_id as string
  const budget: { max_output_tokens?: number; deadline_ms?: number } = {}
  if (args.max_output_tokens !== undefined) budget.max_output_tokens = args.max_output_tokens as number
  if (args.deadline_ms !== undefined) budget.deadline_ms = args.deadline_ms as number
  if (Object.keys(budget).length > 0) options.budget = budget
  if (args.requires !== undefined) options.requires = args.requires as MemoryBundle[]
  return options
}

function extractMutationOptions(args: Record<string, unknown>): MemoryMutationOptions {
  const options: MemoryMutationOptions = extractRequestOptions(args)
  if (args.idempotency_key !== undefined) options.idempotency_key = args.idempotency_key as string
  return options
}

interface ToolResult {
  content: { type: 'text'; text: string }[]
  isError?: boolean
  structuredContent?: unknown
}

/** Wraps one Memory Interface response envelope as an MCP tool result. */
function toolResult(response: Record<string, unknown>): ToolResult {
  return {
    ...(response.status === 'failed' ? { isError: true } : {}),
    structuredContent: response,
    content: [{ type: 'text', text: JSON.stringify(response, null, 2) }]
  }
}

/**
 * Lightweight MCP JSON-RPC 2.0 server exposing the five KIP 2.0 Memory Interface
 * intents (`observe`, `recall`, `revise`, `feedback`, `forget`) backed by
 * `@ldclabs/kip-lang`'s `MemorySession` plus on-demand reference Resources.
 */
export class KipMcpServer {
  private readonly session: MemorySession
  private readonly transport: MemoryTransport
  private readonly serverName: string
  private readonly serverVersion: string
  private readonly docsRoot?: URL
  private readonly resources: readonly McpResourceEntry[]
  private readonly onCheckpoint?: (snapshot: MemorySessionSnapshot) => void
  private toolQueue: Promise<unknown> = Promise.resolve()

  constructor(options: KipMcpServerOptions) {
    this.session =
      options.session instanceof MemorySession
        ? options.session
        : new MemorySession(options.session)
    this.transport = options.transport
    this.serverName = options.serverName ?? '@ldclabs/kip-mcp'
    this.serverVersion = options.serverVersion ?? '0.3.0'
    this.docsRoot = options.docsRoot
    this.resources = options.resources ?? DEFAULT_RESOURCES
    this.onCheckpoint = options.onCheckpoint
  }

  /** Returns a serializable session snapshot (outstanding receipts + attention cursor). */
  sessionSnapshot(): MemorySessionSnapshot {
    return this.session.snapshot()
  }

  /** Handles one MCP JSON-RPC 2.0 message; returns null for notifications without an id. */
  async handleMessage(message: JsonRpcRequest): Promise<JsonRpcResponse | null> {
    if (!message || message.jsonrpc !== '2.0' || typeof message.method !== 'string') {
      return {
        jsonrpc: '2.0',
        id: message?.id ?? null,
        error: { code: -32600, message: 'Invalid JSON-RPC 2.0 request' }
      }
    }

    const isNotification = message.id === undefined
    const id = message.id ?? null

    try {
      switch (message.method) {
        case 'initialize':
          return isNotification
            ? null
            : {
                jsonrpc: '2.0',
                id,
                result: {
                  protocolVersion: PROTOCOL_VERSION,
                  capabilities: {
                    tools: { listChanged: false },
                    resources: { subscribe: false, listChanged: false }
                  },
                  serverInfo: {
                    name: this.serverName,
                    version: this.serverVersion
                  }
                }
              }

        case 'notifications/initialized':
          return null

        case 'ping':
          return isNotification ? null : { jsonrpc: '2.0', id, result: {} }

        case 'tools/list':
          return isNotification
            ? null
            : {
                jsonrpc: '2.0',
                id,
                result: { tools: MEMORY_INTERFACE_TOOLS }
              }

        case 'tools/call': {
          if (isNotification) return null
          const params = message.params ?? {}
          const toolName = params.name
          const tool = MEMORY_INTERFACE_TOOLS.find(entry => entry.name === toolName)
          if (!tool) {
            return { jsonrpc: '2.0', id, error: { code: -32602, message: 'Unknown tool name' } }
          }
          const args = params.arguments === undefined ? {} : params.arguments
          if (!args || typeof args !== 'object' || Array.isArray(args) ||
              Object.keys(args).some(key => !Object.hasOwn(tool.inputSchema.properties as object, key))) {
            return { jsonrpc: '2.0', id, error: { code: -32602, message: 'Invalid tool arguments' } }
          }
          // A following recall must see the preceding intake receipt or attention cursor.
          const pending = this.toolQueue.then(() => this.callTool(tool.name, args as Record<string, unknown>))
          this.toolQueue = pending.catch(() => undefined)
          return { jsonrpc: '2.0', id, result: await pending }
        }

        case 'resources/list':
          return isNotification
            ? null
            : {
                jsonrpc: '2.0',
                id,
                result: {
                  resources: this.resources.map(({ uri, name, description, mimeType }) => ({
                    uri,
                    name,
                    description,
                    mimeType
                  }))
                }
              }

        case 'resources/read': {
          const uri = message.params?.uri
          if (typeof uri !== 'string') {
            return isNotification
              ? null
              : {
                  jsonrpc: '2.0',
                  id,
                  error: { code: -32602, message: 'resources/read requires a string uri' }
                }
          }
          const content = await readResourceContent(uri, this.docsRoot, this.resources)
          if (!content) {
            return isNotification
              ? null
              : {
                  jsonrpc: '2.0',
                  id,
                  error: { code: -32002, message: `Unknown resource URI: ${uri}` }
                }
          }
          return isNotification ? null : { jsonrpc: '2.0', id, result: { contents: [content] } }
        }

        default:
          return isNotification
            ? null
            : {
                jsonrpc: '2.0',
                id,
                error: { code: -32601, message: `Method not found: ${message.method}` }
              }
      }
    } catch (error) {
      if (isNotification) return null
      return {
        jsonrpc: '2.0',
        id,
        error: {
          code: -32603,
          message: error instanceof Error ? error.message : String(error)
        }
      }
    }
  }

  /**
   * Returns the capture time the adapter adds to inline content. A retry whose
   * predecessor was never answered reuses that capture, so the derived key and
   * the staged input stay the same (Memory Interface §3); once a write is
   * answered, the same words are a new statement with a new time.
   */
  private captureTime(captureKey: string): string {
    const existing = this.session.snapshot().open_captures?.[captureKey]
    if (existing !== undefined) return existing
    const retained = this.session.retainOpenCapture(captureKey, new Date().toISOString())
    this.onCheckpoint?.(this.session.snapshot())
    return retained
  }

  private clearCapture(captureKey: string | undefined): void {
    if (captureKey === undefined) return
    this.session.clearOpenCapture(captureKey)
    this.onCheckpoint?.(this.session.snapshot())
  }

  private async resolveSourceRef(
    toolName: 'observe' | 'revise' | 'feedback',
    args: Record<string, unknown>,
    intentFields: Record<string, unknown>
  ): Promise<{ sourceRef: string; captureKey?: string } | { failedResponse: Record<string, unknown> }> {
    const hasRef = args.source_ref !== undefined
    const hasContent = args.content !== undefined
    if (hasRef === hasContent) {
      throw new RangeError('provide exactly one of source_ref or content')
    }
    for (const [k, v] of Object.entries(intentFields)) {
      if (v !== undefined && (typeof v !== 'string' || v.length === 0)) {
        throw new RangeError(`invalid ${toolName} ${k}`)
      }
    }
    if (hasRef) {
      if (
        args.source_kind !== undefined ||
        args.media_type !== undefined ||
        args.observed_at !== undefined ||
        args.source_actor !== undefined
      ) {
        throw new RangeError(
          'source_kind, media_type, observed_at, and source_actor apply only when staging inline content'
        )
      }
      return { sourceRef: args.source_ref as string }
    }
    if (typeof args.content !== 'string' || args.content.length === 0) {
      throw new RangeError('content must be a non-empty string')
    }
    if (args.media_type !== undefined && (typeof args.media_type !== 'string' || args.media_type.length === 0)) {
      throw new RangeError('invalid stage media_type')
    }
    if (args.source_actor !== undefined && (typeof args.source_actor !== 'string' || args.source_actor.length === 0)) {
      throw new RangeError('invalid stage source_actor')
    }
    const source = {
      content: args.content,
      kind: (args.source_kind as MemorySourceKind | undefined) ?? 'message',
      media_type: (args.media_type as string | undefined) ?? 'text/plain',
      ...(args.source_actor !== undefined ? { source_actor: args.source_actor as string } : {})
    }
    const mutationOptions = extractMutationOptions(args)
    // A caller-supplied key already identifies the retry. Adding a clock reading
    // would change the input under that key, so the Brain's captured_at stands.
    let observedAt = args.observed_at as string | undefined
    let captureKey: string | undefined
    if (observedAt === undefined && args.idempotency_key === undefined) {
      const { space_id, scope } = this.session.snapshot()
      captureKey = deriveIdempotencyKey(toolName, space_id, scope, { source, ...intentFields })
      observedAt = this.captureTime(captureKey)
    }
    const stageRequest = this.session.stage(
      { ...source, ...(observedAt !== undefined ? { observed_at: observedAt } : {}) },
      mutationOptions
    )
    // The key's scope includes the intent, so stage and the write that follows share a caller-supplied key.
    const stageRes = await this.transport(stageRequest)
    if (
      stageRes.kip_memory !== '2.0' ||
      stageRes.operation !== 'stage' ||
      !['succeeded', 'failed'].includes(stageRes.status as string) ||
      (stageRes.status === 'failed' ? !stageRes.error : !stageRes.result)
    ) {
      throw new Error('Invalid Memory Interface response for stage')
    }
    if (stageRes.status === 'failed') {
      this.clearCapture(captureKey)
      return { failedResponse: stageRes }
    }
    const capture = validateSourceCapture(stageRes.result as { source_ref: string; source_digest: string })
    return { sourceRef: capture.source_ref, ...(captureKey !== undefined ? { captureKey } : {}) }
  }

  private async callTool(
    toolName: string,
    args: Record<string, unknown>
  ): Promise<ToolResult> {
    try {
      let request: Record<string, unknown>
      let recallInput: MemoryRecallInput | undefined
      let captureKey: string | undefined

      // The wire barrier holds up to 128 receipts. Leave room before staging or sending a write.
      if (toolName !== 'recall' && this.session.snapshot().outstanding.length >= 128) {
        throw new Error('Processing barrier is full. Recall outstanding receipts before another mutation.')
      }

      switch (toolName) {
        case 'observe': {
          const resolved = await this.resolveSourceRef('observe', args, {})
          if ('failedResponse' in resolved) return toolResult(resolved.failedResponse)
          captureKey = resolved.captureKey
          request = this.session.observe(
            { source_ref: resolved.sourceRef },
            extractMutationOptions(args)
          )
          break
        }

        case 'revise': {
          const intentFields = {
            ...(args.target_ref !== undefined ? { target_ref: args.target_ref as string } : {}),
            ...(args.change_kind !== undefined
              ? { change_kind: args.change_kind as MemoryRevisionKind }
              : {})
          }
          const resolved = await this.resolveSourceRef('revise', args, intentFields)
          if ('failedResponse' in resolved) return toolResult(resolved.failedResponse)
          captureKey = resolved.captureKey
          request = this.session.revise(
            {
              source_ref: resolved.sourceRef,
              ...intentFields
            },
            extractMutationOptions(args)
          )
          break
        }

        case 'feedback': {
          const intentFields = {
            ...(args.decision_ref !== undefined
              ? { decision_ref: args.decision_ref as string }
              : {}),
            ...(args.attempt_ref !== undefined ? { attempt_ref: args.attempt_ref as string } : {})
          }
          const resolved = await this.resolveSourceRef('feedback', args, intentFields)
          if ('failedResponse' in resolved) return toolResult(resolved.failedResponse)
          captureKey = resolved.captureKey
          request = this.session.feedback(
            {
              source_ref: resolved.sourceRef,
              ...intentFields
            },
            extractMutationOptions(args)
          )
          break
        }

        case 'forget':
          request = this.session.forget(
            {
              target_ref: args.target_ref as string,
              mode: args.mode as MemoryForgetMode
            },
            extractMutationOptions(args)
          )
          break

        case 'recall': {
          const input: MemoryRecallInput = {}
          if (args.query !== undefined) input.query = args.query as string
          if (args.target_ref !== undefined) input.target_ref = args.target_ref as string
          if (args.mode !== undefined) {
            input.mode = args.mode as MemoryRecallInput['mode']
          }
          if (args.goal !== undefined) input.goal = args.goal as string
          if (args.context !== undefined) input.context = args.context as string
          if (args.after !== undefined) input.after = args.after as string[]
          if (args.detail !== undefined) input.detail = args.detail as MemoryRecallInput['detail']
          if (args.attention_cursor !== undefined) {
            input.attention_cursor = args.attention_cursor as string
          }
          if (args.valid_at !== undefined || args.as_of_seq !== undefined) {
            input.time = {
              ...(args.valid_at !== undefined ? { valid_at: args.valid_at as string } : {}),
              ...(args.as_of_seq !== undefined ? { as_of_seq: args.as_of_seq as number } : {})
            }
          }
          const recall = this.session.recall(input, extractRequestOptions(args))
          request = recall
          recallInput = recall.input
          break
        }

        default:
          return {
            isError: true,
            content: [{ type: 'text', text: `Unknown tool: ${toolName}` }]
          }
      }

      const response = await this.transport(request)
      if (response.kip_memory !== '2.0' || response.operation !== toolName ||
          !['succeeded', 'pending', 'partial', 'failed'].includes(response.status as string) ||
          (response.status === 'failed' ? !response.error : !response.result)) {
        throw new Error('Invalid Memory Interface response for ' + toolName)
      }
      this.reconcileSessionState(toolName, recallInput, response)
      this.clearCapture(captureKey)
      return toolResult(response)
    } catch (error) {
      return {
        isError: true,
        content: [
          {
            type: 'text',
            text: error instanceof Error ? error.message : String(error)
          }
        ]
      }
    }
  }

  private reconcileSessionState(
    toolName: string,
    recallInput: MemoryRecallInput | undefined,
    response: Record<string, unknown>
  ): void {
    if (response.status === 'failed') return
    if (recallInput) {
      if (response.status === 'succeeded' || response.status === 'partial') {
        const result = response.result as Record<string, unknown> | undefined
        const coverage = result?.coverage as Record<string, unknown> | undefined
        const pendingSet = new Set(
          Array.isArray(coverage?.pending_receipts)
            ? coverage.pending_receipts.filter((ref): ref is string => typeof ref === 'string')
            : []
        )
        if (!Array.isArray(result?.after)) throw new Error('Missing recall barrier accounting')
        const requested = recallInput.after ?? []
        const available = new Set<string>()
        for (const entry of result.after) {
          if (entry?.phase === 'available' && Number.isSafeInteger(entry.available_seq) &&
              entry.available_seq >= 0 && !pendingSet.has(entry.receipt_ref)) {
            available.add(entry.receipt_ref)
          }
        }
        const accounted = requested.filter(ref => available.has(ref))
        if (response.status === 'succeeded' &&
            (coverage?.complete !== true || accounted.length !== requested.length)) {
          throw new Error('Successful recall requires complete coverage and every requested receipt')
        }
        if (
          (recallInput.mode === 'attention' || recallInput.mode === 'resume') &&
          typeof result?.attention_cursor === 'string'
        ) {
          this.session.acknowledgeAttention(result.attention_cursor)
        }
        this.session.acknowledgeRecall(accounted)
      }
      return
    }

    const receipt = response.receipt as Record<string, unknown> | undefined
    const progress = response.progress as Record<string, unknown> | undefined
    if (receipt?.operation !== toolName || typeof receipt.receipt_ref !== 'string' ||
        typeof receipt.space_id !== 'string' || progress?.receipt_ref !== receipt.receipt_ref ||
        !['recorded', 'processed', 'available'].includes(progress.phase as string) ||
        (response.status === 'succeeded' && progress.phase !== 'available')) {
      throw new Error('Invalid Memory Interface processing receipt for ' + toolName)
    }
    // A partial synchronous `forget` reports incomplete erasure coverage (not
    // queued intake awaiting Formation) and never transitions to `available`
    // without an explicit retry, so it must not stall future `recall` barriers.
    if (toolName === 'forget' && response.status === 'partial') {
      return
    }
    // Even an immediately available write sets a lower bound on the next recall snapshot.
    this.session.recordReceipt(receipt.space_id, receipt.receipt_ref)
  }
}
