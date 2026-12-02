import {
  MemorySession,
  type MemoryBundle,
  type MemoryForgetMode,
  type MemoryMutationOptions,
  type MemoryRecallInput,
  type MemoryRequestOptions,
  type MemoryRevisionKind,
  type MemorySessionSnapshot
} from '@ldclabs/kip-lang'
import {
  DEFAULT_RESOURCES,
  readResourceContent,
  type McpResourceEntry
} from './resources.js'
import { MEMORY_INTERFACE_TOOLS } from './tools.js'

export type MemoryTransport = (request: Record<string, unknown>) => Promise<Record<string, unknown>>

export interface HttpMemoryTransportOptions {
  /** KIP 2.0 Memory Interface HTTP endpoint (e.g. http://127.0.0.1:8080/kip/memory). */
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
      body = text ? JSON.parse(text) : {}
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
  if (typeof args.request_id === 'string') options.request_id = args.request_id
  const budget: { max_output_tokens?: number; deadline_ms?: number } = {}
  if (typeof args.max_output_tokens === 'number') budget.max_output_tokens = args.max_output_tokens
  if (typeof args.deadline_ms === 'number') budget.deadline_ms = args.deadline_ms
  if (Object.keys(budget).length > 0) options.budget = budget
  if (Array.isArray(args.requires)) options.requires = args.requires as MemoryBundle[]
  return options
}

function extractMutationOptions(args: Record<string, unknown>): MemoryMutationOptions {
  const options: MemoryMutationOptions = extractRequestOptions(args)
  if (typeof args.idempotency_key === 'string') options.idempotency_key = args.idempotency_key
  return options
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
  private readonly docsRoot: URL
  private readonly resources: readonly McpResourceEntry[]

  constructor(options: KipMcpServerOptions) {
    this.session =
      options.session instanceof MemorySession
        ? options.session
        : new MemorySession(options.session)
    this.transport = options.transport
    this.serverName = options.serverName ?? '@ldclabs/kip-mcp'
    this.serverVersion = options.serverVersion ?? '0.1.0'
    this.docsRoot = options.docsRoot ?? new URL('../../../', import.meta.url)
    this.resources = options.resources ?? DEFAULT_RESOURCES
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
          const params = message.params ?? {}
          const toolName = params.name
          const args =
            params.arguments && typeof params.arguments === 'object' && !Array.isArray(params.arguments)
              ? (params.arguments as Record<string, unknown>)
              : {}
          if (typeof toolName !== 'string') {
            return isNotification
              ? null
              : {
                  jsonrpc: '2.0',
                  id,
                  error: { code: -32602, message: 'tools/call requires a string tool name' }
                }
          }
          const result = await this.callTool(toolName, args)
          return isNotification ? null : { jsonrpc: '2.0', id, result }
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

  private async callTool(
    toolName: string,
    args: Record<string, unknown>
  ): Promise<{ content: { type: 'text'; text: string }[]; isError?: boolean; structuredContent?: unknown }> {
    try {
      let request: Record<string, unknown>
      let recallMode: MemoryRecallInput['mode'] | undefined

      switch (toolName) {
        case 'observe':
          request = this.session.observe(
            { source_ref: args.source_ref as string },
            extractMutationOptions(args)
          )
          break

        case 'revise':
          request = this.session.revise(
            {
              source_ref: args.source_ref as string,
              ...(args.target_ref !== undefined ? { target_ref: args.target_ref as string } : {}),
              ...(args.change_kind !== undefined
                ? { change_kind: args.change_kind as MemoryRevisionKind }
                : {})
            },
            extractMutationOptions(args)
          )
          break

        case 'feedback':
          request = this.session.feedback(
            {
              source_ref: args.source_ref as string,
              ...(args.decision_ref !== undefined
                ? { decision_ref: args.decision_ref as string }
                : {}),
              ...(args.attempt_ref !== undefined ? { attempt_ref: args.attempt_ref as string } : {})
            },
            extractMutationOptions(args)
          )
          break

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
            recallMode = input.mode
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
          request = this.session.recall(input, extractRequestOptions(args))
          break
        }

        default:
          return {
            isError: true,
            content: [{ type: 'text', text: `Unknown tool: ${toolName}` }]
          }
      }

      const response = await this.transport(request)
      this.reconcileSessionState(toolName, recallMode, response)

      const isError = response.status === 'failed'
      return {
        ...(isError ? { isError: true } : {}),
        structuredContent: response,
        content: [{ type: 'text', text: JSON.stringify(response, null, 2) }]
      }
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
    recallMode: MemoryRecallInput['mode'] | undefined,
    response: Record<string, unknown>
  ): void {
    if (toolName === 'recall') {
      if (response.status === 'succeeded' || response.status === 'partial') {
        const result = response.result as Record<string, unknown> | undefined
        const coverage = result?.coverage as Record<string, unknown> | undefined
        const pendingSet = new Set(
          Array.isArray(coverage?.pending_receipts)
            ? coverage.pending_receipts.filter((ref): ref is string => typeof ref === 'string')
            : []
        )
        const after = Array.isArray(result?.after) ? result.after : []
        const availableRefs = after
          .filter(
            (entry): entry is { receipt_ref: string; phase: string } =>
              !!entry &&
              typeof entry === 'object' &&
              typeof (entry as Record<string, unknown>).receipt_ref === 'string' &&
              (entry as Record<string, unknown>).phase === 'available' &&
              !pendingSet.has((entry as Record<string, unknown>).receipt_ref as string)
          )
          .map((entry) => entry.receipt_ref)
        if (availableRefs.length > 0) {
          this.session.acknowledgeRecall(availableRefs)
        }
        if (
          (recallMode === 'attention' || recallMode === 'resume') &&
          typeof result?.attention_cursor === 'string'
        ) {
          this.session.acknowledgeAttention(result.attention_cursor)
        }
      }
      return
    }

    // Mutation intent: retain any non-terminal receipt whose processing has not yet reached `available`.
    const receipt = response.receipt as Record<string, unknown> | undefined
    const progress = response.progress as Record<string, unknown> | undefined
    if (
      response.status !== 'failed' &&
      receipt &&
      typeof receipt.receipt_ref === 'string' &&
      typeof receipt.space_id === 'string' &&
      progress?.phase !== 'available' &&
      progress?.phase !== 'failed'
    ) {
      this.session.recordReceipt(receipt.space_id, receipt.receipt_ref)
    }
  }
}
