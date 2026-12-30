import { canonicalize } from './canonical.js'
import { sha256Hex } from './sha256.js'
import { parseTimestamp } from './timestamp.js'

/** Host-side receipt bookkeeping and Memory Interface request builders.
 * Persist snapshot() with the caller's session.
 * Handles and scope must come from the authenticated binding, not model text.
 * This helper grants no authority and never claims that processing is complete. */
export interface MemorySessionScope {
  task_ref?: string
  context_refs?: string[]
}
export interface MemorySessionSnapshot {
  space_id: string
  scope: MemorySessionScope
  outstanding: string[]
  /** The cursor of the last attention the host consumed; the host keeps it (Memory Interface §4). */
  attention_cursor?: string
  /** Unanswered inline-staging capture times keyed by intent digest, kept across restarts (Memory Interface §3). */
  open_captures?: Record<string, string>
}
export type MemoryBundle = 'memory_basic' | 'memory_experience' | 'memory_learning'
export type MemoryMutationOperation = 'observe' | 'revise' | 'feedback' | 'forget' | 'stage'
export type MemoryRevisionKind = 'correction' | 'world_change' | 'misrecorded' | 'unspecified'
export type MemoryForgetMode = 'payload_only' | 'semantic'
export type MemorySourceKind = 'message' | 'tool_trace' | 'document' | 'artifact'

export interface MemorySourceOrder {
  stream_ref: string
  event_ref: string
  ordinal: number
  predecessor_receipts: string[]
}

export interface MemoryStageInput {
  content: string | Record<string, unknown> | unknown[]
  kind?: MemorySourceKind
  media_type?: string
  observed_at?: string
  source_actor?: string
  source_order?: MemorySourceOrder
}

export interface MemoryStatusInput {
  receipt_ref: string
}

export interface MemoryBudget {
  max_output_tokens?: number
  deadline_ms?: number
  tokenizer?: string
}
export interface MemoryRequestOptions {
  request_id?: string
  budget?: MemoryBudget
  requires?: MemoryBundle[]
}
export interface MemoryMutationOptions extends MemoryRequestOptions {
  /** Explicit caller-supplied idempotency key; when omitted, derived canonically via JCS + SHA-256. */
  idempotency_key?: string
}

/** Host-captured immutable source metadata validated before intake. */
export interface SourceCapture {
  source_ref: string
  source_digest: string
}

export interface MemoryObserveInput {
  source_ref: string
}
/** The recall input of `schemas/kip-memory.schema.json`; `after` is merged with the outstanding receipts. */
export interface MemoryRecallInput {
  query?: string
  target_ref?: string
  mode?: 'answer' | 'action' | 'resume' | 'attention'
  goal?: string
  context?: string
  after?: string[]
  detail?: 'brief' | 'evidence'
  time?: { valid_at?: string; as_of_seq?: number }
  attention_cursor?: string
}
export interface MemoryReviseInput {
  source_ref: string
  target_ref?: string
  change_kind?: MemoryRevisionKind
}
export interface MemoryFeedbackInput {
  source_ref: string
  decision_ref?: string
  attempt_ref?: string
}
export interface MemoryForgetInput {
  target_ref: string
  mode: MemoryForgetMode
}

const VALID_MUTATION_OPERATIONS = new Set<string>(['observe', 'revise', 'feedback', 'forget', 'stage'])
const VALID_BUNDLES = new Set<string>(['memory_basic', 'memory_experience', 'memory_learning'])
const VALID_REVISION_KINDS = new Set<string>(['correction', 'world_change', 'misrecorded', 'unspecified'])
const VALID_FORGET_MODES = new Set<string>(['payload_only', 'semantic'])
const VALID_SOURCE_KINDS = new Set<string>(['message', 'tool_trace', 'document', 'artifact'])
const VALID_RECALL_MODES = new Set<string>(['answer', 'action', 'resume', 'attention'])
const VALID_RECALL_DETAILS = new Set<string>(['brief', 'evidence'])

// JSON Schema string lengths count Unicode code points.
const isText = (value: unknown, limit: number): value is string =>
  typeof value === 'string' && value.length > 0 &&
  (value.length <= limit || (value.length <= limit * 2 && [...value].length <= limit))
const isRef = (value: unknown): value is string => isText(value, 1024)
const isPosSafeInt = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 1

function normalizeScope(scope: MemorySessionScope, errorMessage = 'invalid memory session scope'): MemorySessionScope {
  if (!scope || typeof scope !== 'object' || Array.isArray(scope) ||
      Object.keys(scope).some(key => key !== 'task_ref' && key !== 'context_refs')) {
    throw new RangeError(errorMessage)
  }
  const refs = scope.context_refs === undefined ? [] : scope.context_refs
  const contexts = Array.isArray(refs) ? [...new Set(refs)].sort() : null
  if ((scope.task_ref !== undefined && !isRef(scope.task_ref)) ||
    !contexts || contexts.length > 128 || contexts.some(ref => !isRef(ref))) {
    throw new RangeError(errorMessage)
  }
  return {
    ...(scope.task_ref !== undefined ? { task_ref: scope.task_ref } : {}),
    context_refs: contexts
  }
}

function validateOptions(options?: MemoryRequestOptions): MemoryRequestOptions {
  if (!options) return {}
  const out: MemoryRequestOptions = {}
  if (options.request_id !== undefined) {
    if (!isRef(options.request_id)) throw new RangeError('invalid request_id')
    out.request_id = options.request_id
  }
  if (options.budget !== undefined) {
    const b = options.budget
    const budget: MemoryBudget = {}
    if (b.max_output_tokens !== undefined) {
      if (!isPosSafeInt(b.max_output_tokens)) throw new RangeError('invalid budget.max_output_tokens')
      budget.max_output_tokens = b.max_output_tokens
    }
    if (b.deadline_ms !== undefined) {
      if (!isPosSafeInt(b.deadline_ms)) throw new RangeError('invalid budget.deadline_ms')
      budget.deadline_ms = b.deadline_ms
    }
    if (b.tokenizer !== undefined) {
      if (!isText(b.tokenizer, 4096)) throw new RangeError('invalid budget.tokenizer')
      budget.tokenizer = b.tokenizer
    }
    out.budget = budget
  }
  if (options.requires !== undefined) {
    if (!Array.isArray(options.requires) || options.requires.length > 5) {
      throw new RangeError('invalid requires list')
    }
    const unique = [...new Set(options.requires)]
    if (unique.length !== options.requires.length || unique.some(b => !VALID_BUNDLES.has(b))) {
      throw new RangeError('invalid bundle in requires')
    }
    out.requires = unique
  }
  return out
}

const SHA256_DIGEST_RE = /^sha256:[0-9a-f]{64}$/

/**
 * Validates a canonical KIP SHA-256 digest (`sha256:<64 lowercase hex>`).
 * Use on the host capture path before admitting source bytes (Spec §37.7).
 */
export function assertValidDigest(digest: unknown): string {
  if (typeof digest !== 'string' || !SHA256_DIGEST_RE.test(digest)) {
    throw new RangeError('invalid digest: expected sha256:<64 lowercase hex>')
  }
  return digest
}

/**
 * Validates a host-side immutable source capture handle and its content digest
 * (`^sha256:[0-9a-f]{64}$`) before passing `source_ref` into MemorySession.
 */
export function validateSourceCapture(capture: SourceCapture): SourceCapture {
  if (!capture || typeof capture !== 'object' || Array.isArray(capture)) {
    throw new RangeError('invalid source capture')
  }
  if (!isRef(capture.source_ref)) {
    throw new RangeError('invalid source_ref')
  }
  const source_digest = assertValidDigest(capture.source_digest)
  return { source_ref: capture.source_ref, source_digest }
}

/**
 * Derives a deterministic, JCS-canonicalized idempotency key for a Memory Interface
 * mutation intent (Memory Interface §3). The immutable source handle identifies the
 * intake across retries; the adapter compares the captured digest at that same key.
 */
export function deriveIdempotencyKey(
  operation: MemoryMutationOperation,
  spaceId: string,
  scope: MemorySessionScope,
  input: object
): string {
  if (!VALID_MUTATION_OPERATIONS.has(operation)) throw new RangeError('invalid mutation operation')
  if (!isText(spaceId, 512)) throw new RangeError('invalid space_id')
  const canonical = canonicalize({
    operation,
    space_id: spaceId,
    scope: normalizeScope(scope),
    input
  })
  return `${operation}:sha256:${sha256Hex(canonical)}`
}

export class MemorySession {
  private readonly state: MemorySessionSnapshot
  private readonly openCaptures = new Map<string, string>()
  constructor(snapshot: MemorySessionSnapshot) {
    const scope = normalizeScope(snapshot.scope, 'invalid memory session snapshot')
    if (!isText(snapshot.space_id, 512) ||
      !Array.isArray(snapshot.outstanding) || snapshot.outstanding.length > 128 || snapshot.outstanding.some(ref => !isRef(ref)) ||
      (snapshot.attention_cursor !== undefined && !isRef(snapshot.attention_cursor))) {
      throw new RangeError('invalid memory session snapshot')
    }
    if (snapshot.open_captures !== undefined) {
      const oc = snapshot.open_captures
      const proto = oc !== null && typeof oc === 'object' ? Object.getPrototypeOf(oc) : undefined
      if (!oc || typeof oc !== 'object' || Array.isArray(oc) || (proto !== Object.prototype && proto !== null)) {
        throw new RangeError('invalid memory session snapshot')
      }
      const entries = Object.entries(oc)
      if (entries.length > 128) throw new RangeError('invalid memory session snapshot')
      for (const [key, ts] of entries) {
        if (!isRef(key) || typeof ts !== 'string') throw new RangeError('invalid memory session snapshot')
        parseTimestamp(ts)
        this.openCaptures.set(key, ts)
      }
    }
    this.state = {
      space_id: snapshot.space_id,
      scope,
      outstanding: [...new Set(snapshot.outstanding)],
      ...(snapshot.attention_cursor !== undefined ? { attention_cursor: snapshot.attention_cursor } : {})
    }
  }

  /** Retains or reuses the capture timestamp for an unanswered inline-content mutation (bounded to 128 open entries). */
  retainOpenCapture(captureKey: string, capturedAt: string): string {
    if (!isRef(captureKey)) throw new RangeError('invalid capture key')
    parseTimestamp(capturedAt)
    const existing = this.openCaptures.get(captureKey)
    if (existing !== undefined) return existing
    if (this.openCaptures.size >= 128) {
      this.openCaptures.delete(this.openCaptures.keys().next().value as string)
    }
    this.openCaptures.set(captureKey, capturedAt)
    return capturedAt
  }

  /** Clears a retained inline-content capture timestamp once the mutation outcome is answered. */
  clearOpenCapture(captureKey: string): void {
    this.openCaptures.delete(captureKey)
  }
  recordReceipt(spaceId: string, receiptRef: string): void {
    if (spaceId !== this.state.space_id) throw new RangeError('receipt scope mismatch')
    if (!isRef(receiptRef)) throw new RangeError('invalid receipt reference')
    if (this.state.outstanding.includes(receiptRef)) return
    if (this.state.outstanding.length >= 128) throw new RangeError('processing barrier limit exceeded; retain receipt externally')
    this.state.outstanding.push(receiptRef)
  }

  private buildMutation<Op extends MemoryMutationOperation, T extends object>(
    operation: Op,
    input: T,
    options?: MemoryMutationOptions
  ) {
    const extra = validateOptions(options)
    if (options?.idempotency_key !== undefined && !isRef(options.idempotency_key)) {
      throw new RangeError('invalid idempotency_key')
    }
    const idempotency_key = options?.idempotency_key ??
      deriveIdempotencyKey(operation, this.state.space_id, this.state.scope, input)
    return {
      kip_memory: '2.0' as const,
      operation,
      space: { id: this.state.space_id },
      scope: structuredClone(this.state.scope),
      idempotency_key,
      ...extra,
      input
    }
  }

  /** Builds a scoped `stage` request to capture immutable source material and receive a `source_ref`. */
  stage(input: MemoryStageInput, options?: MemoryMutationOptions) {
    const content = input.content
    const validContent =
      (typeof content === 'string' && content.length > 0) ||
      (typeof content === 'object' && content !== null)
    if (!validContent) throw new RangeError('invalid stage content')
    if (input.kind !== undefined && !VALID_SOURCE_KINDS.has(input.kind)) {
      throw new RangeError('invalid stage source kind')
    }
    if (input.media_type !== undefined && !isText(input.media_type, 256)) {
      throw new RangeError('invalid stage media_type')
    }
    if (input.observed_at !== undefined) parseTimestamp(input.observed_at)
    if (input.source_actor !== undefined && !isRef(input.source_actor)) {
      throw new RangeError('invalid stage source_actor')
    }
    if (input.source_order !== undefined) {
      const ord = input.source_order
      if (!isRef(ord.stream_ref) || !isRef(ord.event_ref) ||
          !Number.isSafeInteger(ord.ordinal) || ord.ordinal < 0 ||
          !Array.isArray(ord.predecessor_receipts) ||
          ord.predecessor_receipts.some(r => !isRef(r))) {
        throw new RangeError('invalid stage source_order')
      }
    }
    const clean: MemoryStageInput = {
      content: structuredClone(content),
      ...(input.kind !== undefined ? { kind: input.kind } : {}),
      ...(input.media_type !== undefined ? { media_type: input.media_type } : {}),
      ...(input.observed_at !== undefined ? { observed_at: input.observed_at } : {}),
      ...(input.source_actor !== undefined ? { source_actor: input.source_actor } : {}),
      ...(input.source_order !== undefined
        ? {
            source_order: {
              stream_ref: input.source_order.stream_ref,
              event_ref: input.source_order.event_ref,
              ordinal: input.source_order.ordinal,
              predecessor_receipts: [...new Set(input.source_order.predecessor_receipts)]
            }
          }
        : {})
    }
    return this.buildMutation('stage', clean, options)
  }

  /** Builds a read-only `status` request to inspect one processing receipt without running recall. */
  status(input: MemoryStatusInput, options?: MemoryRequestOptions) {
    const extra = validateOptions(options)
    if (!isRef(input.receipt_ref)) throw new RangeError('invalid status receipt_ref')
    return {
      kip_memory: '2.0' as const,
      operation: 'status' as const,
      space: { id: this.state.space_id },
      scope: structuredClone(this.state.scope),
      ...extra,
      input: { receipt_ref: input.receipt_ref }
    }
  }

  /** Builds a scoped `observe` mutation request with a canonical idempotency key. */
  observe(input: MemoryObserveInput, options?: MemoryMutationOptions) {
    if (!isRef(input.source_ref)) throw new RangeError('invalid observe source_ref')
    return this.buildMutation('observe', { source_ref: input.source_ref }, options)
  }

  /** Builds a scoped `revise` mutation request preserving correction / world_change / misrecorded history. */
  revise(input: MemoryReviseInput, options?: MemoryMutationOptions) {
    if (!isRef(input.source_ref)) throw new RangeError('invalid revise source_ref')
    if (input.target_ref !== undefined && !isRef(input.target_ref)) throw new RangeError('invalid revise target_ref')
    if (input.change_kind !== undefined && !VALID_REVISION_KINDS.has(input.change_kind)) {
      throw new RangeError('invalid revise change_kind')
    }
    const clean: MemoryReviseInput = {
      source_ref: input.source_ref,
      ...(input.target_ref !== undefined ? { target_ref: input.target_ref } : {}),
      ...(input.change_kind !== undefined ? { change_kind: input.change_kind } : {})
    }
    return this.buildMutation('revise', clean, options)
  }

  /** Builds a scoped `feedback` mutation request. */
  feedback(input: MemoryFeedbackInput, options?: MemoryMutationOptions) {
    if (!isRef(input.source_ref)) throw new RangeError('invalid feedback source_ref')
    if (input.decision_ref !== undefined && !isRef(input.decision_ref)) throw new RangeError('invalid feedback decision_ref')
    if (input.attempt_ref !== undefined && !isRef(input.attempt_ref)) throw new RangeError('invalid feedback attempt_ref')
    const clean: MemoryFeedbackInput = {
      source_ref: input.source_ref,
      ...(input.decision_ref !== undefined ? { decision_ref: input.decision_ref } : {}),
      ...(input.attempt_ref !== undefined ? { attempt_ref: input.attempt_ref } : {})
    }
    return this.buildMutation('feedback', clean, options)
  }

  /** Builds a scoped `forget` mutation request (`payload_only` or `semantic`). */
  forget(input: MemoryForgetInput, options?: MemoryMutationOptions) {
    if (!isRef(input.target_ref)) throw new RangeError('invalid forget target_ref')
    if (!VALID_FORGET_MODES.has(input.mode)) throw new RangeError('invalid forget mode')
    return this.buildMutation('forget', { target_ref: input.target_ref, mode: input.mode }, options)
  }

  /** Builds a scoped recall. `attention` and `resume` carry the kept attention cursor unless the
   * caller names one, so a restart neither replays consumed attention nor skips raised items. */
  recall(input: MemoryRecallInput, options?: MemoryRequestOptions) {
    const extra = validateOptions(options)
    if (input.mode !== undefined && !VALID_RECALL_MODES.has(input.mode)) {
      throw new RangeError('invalid recall mode')
    }
    if (input.detail !== undefined && !VALID_RECALL_DETAILS.has(input.detail)) {
      throw new RangeError('invalid recall detail')
    }
    if (!input.query && !input.target_ref && input.mode !== 'attention' && input.mode !== 'resume') {
      throw new RangeError('recall needs a query, a target_ref, or mode "attention" or "resume"')
    }
    for (const field of ['query', 'goal', 'context'] as const) {
      if (input[field] !== undefined && !isText(input[field], 4096)) throw new RangeError(`invalid recall ${field}`)
    }
    if (input.target_ref !== undefined && !isRef(input.target_ref)) throw new RangeError('invalid target reference')
    if (input.time !== undefined && input.time.valid_at === undefined && input.time.as_of_seq === undefined) {
      throw new RangeError('recall time needs valid_at or as_of_seq')
    }
    if (input.time?.valid_at !== undefined) parseTimestamp(input.time.valid_at)
    if (input.time?.as_of_seq !== undefined &&
      (!Number.isSafeInteger(input.time.as_of_seq) || input.time.as_of_seq < 0)) {
      throw new RangeError('as_of_seq must be a non-negative integer sequence')
    }
    if (input.attention_cursor !== undefined && !isRef(input.attention_cursor)) {
      throw new RangeError('invalid attention cursor')
    }
    if (input.after?.some(ref => !isRef(ref))) throw new RangeError('invalid receipt reference')
    const after = [...new Set([...this.state.outstanding, ...(input.after ?? [])])]
    if (after.length > 128) throw new RangeError('processing barrier limit exceeded')
    const cursor = input.attention_cursor ??
      (input.mode === 'attention' || input.mode === 'resume' ? this.state.attention_cursor : undefined)
    return {
      kip_memory: '2.0' as const, operation: 'recall' as const,
      space: { id: this.state.space_id }, scope: structuredClone(this.state.scope),
      ...extra,
      input: { ...input, after, ...(cursor !== undefined ? { attention_cursor: cursor } : {}) }
    }
  }
  /** Call only after a trusted successful recall accounts for these receipts.
   * A maximum sequence, index watermark or intake ACK is not sufficient. */
  acknowledgeRecall(accountedReceiptRefs: string[]): void {
    const accounted = new Set(accountedReceiptRefs)
    this.state.outstanding = this.state.outstanding.filter(ref => !accounted.has(ref))
  }
  /** Keep the cursor a trusted successful `attention` or `resume` recall returned, once the host has
   * taken its items. Consuming attention changes nothing in memory; it only moves this cursor. */
  acknowledgeAttention(attentionCursor: string): void {
    if (!isRef(attentionCursor)) throw new RangeError('invalid attention cursor')
    this.state.attention_cursor = attentionCursor
  }
  snapshot(): MemorySessionSnapshot {
    const base = structuredClone(this.state)
    if (this.openCaptures.size > 0) {
      base.open_captures = Object.fromEntries(this.openCaptures)
    }
    return base
  }
}
