import { portableNumber } from './canonical.js'
import type {
  Assignments,
  BoundValue,
  Command,
  KipValue,
  KmlStatement,
  KqlQuery,
  MutationClause,
  StructuralEdge,
  Term
} from './exec-ast.js'
import { parseTimePoint, parseTimestamp } from './timestamp.js'

export type AssertMode =
  | 'observed'
  | 'stated'
  | 'inferred'
  | 'predicted'
  | 'hypothetical'
  | 'imported'

export type AssertStance = 'support' | 'reject' | 'uncertain'
const EXPLANATION_LEVELS = ['none', 'summary', 'ledger'] as const
export type ExplanationLevel = (typeof EXPLANATION_LEVELS)[number]

export interface AssertTimeBound {
  earliest?: string
  latest?: string
}

export type AssertTimePoint = string | AssertTimeBound | null

export interface AssertValidTime {
  from?: AssertTimePoint
  until?: AssertTimePoint
}

export interface AssertBuilderInput {
  /** Subject Concept or Element ID (structurally bound as `:subject`). */
  subject_ref: string
  /** Predicate symbol name or exact package URI. */
  predicate: string
  /** Object Element ID (structurally bound as `:object_ref`). Mutually exclusive with `object_literal`. */
  object_ref?: string
  /** Primitive literal object value (string, number, boolean, or null). Mutually exclusive with `object_ref`. */
  object_literal?: string | number | boolean | null
  /** Semantic actor Element ID (structurally bound as `:asserted_by`). */
  asserted_by: string
  /** Epistemic origin mode of the Assertion (Spec §13.3). */
  mode: AssertMode
  /** Epistemic stance (defaults to `"support"`). */
  stance?: AssertStance
  /** Optional epistemic confidence in `[0, 1]`. */
  confidence?: number
  /** Exact UTC millisecond timestamp (`YYYY-MM-DDTHH:mm:ss.SSSZ`) of when the actor made the claim. */
  asserted_at?: string
  /** Optional world-validity interval (`{ from?, until? }`). */
  valid_time?: AssertValidTime
  /** Optional canonical task/context Concept IDs (`context_refs`). */
  context_refs?: string[]
  /** Optional supporting Evidence IDs (`("evidence", ref) {role: "support"}`). */
  evidence_refs?: string[]
  /** Optional idempotent client key for the created Assertion. */
  client_key?: string
  /** Optional Assertion ID superseded by this actor correction (same actor and scope). */
  superseding_ref?: string
  /** Optional request-local operation ID. */
  op_id?: string
  /** Optional operation-level idempotency key. */
  idempotency_key?: string
}

export interface EntityBriefingBuilderInput {
  /** Known Concept or Element ID to brief (structurally bound as `:entity`). */
  entity_ref: string
  /** Optional canonical context Concept IDs for scoped projection. */
  context_refs?: string[]
  /** Optional world-validity instant (`YYYY-MM-DDTHH:mm:ss.SSSZ`). */
  valid_at?: string
  /** Optional historical cognitive snapshot sequence (`AS OF SEQ`). */
  as_of_seq?: number
  /** Epistemic projection policy ID (defaults to `"kip:memory-default"`). */
  policy?: string
  /** Epistemic projection purpose (defaults to `"answer_user"`). */
  purpose?: string
  /** Optional projection explanation detail level. */
  explanation?: ExplanationLevel
  /** Maximum rows per page (`1..256`, defaults to `20`). */
  limit?: number
  /** Optional opaque continuation cursor. */
  cursor?: string
  /** Optional request-local operation ID. */
  op_id?: string
}

export interface BeliefSlotBuilderInput {
  /** Subject Concept or Element ID (structurally bound as `:subject`). */
  subject_ref: string
  /** Predicate symbol name or exact package URI. */
  predicate: string
  /** Optional canonical context Concept IDs for scoped projection. */
  context_refs?: string[]
  /** Optional world-validity instant (`YYYY-MM-DDTHH:mm:ss.SSSZ`). */
  valid_at?: string
  /** Optional historical cognitive snapshot sequence (`AS OF SEQ`). */
  as_of_seq?: number
  /** Epistemic projection policy ID (defaults to `"kip:memory-default"`). */
  policy?: string
  /** Epistemic projection purpose (defaults to `"answer_user"`). */
  purpose?: string
  /** Optional projection explanation detail level (defaults to `"summary"`). */
  explanation?: ExplanationLevel
  /** Optional request-local operation ID. */
  op_id?: string
}

/** A wire-ready `Operation` carrying an executable AST and structurally bound parameters. */
export interface BuiltAstOperation<L extends 'KQL' | 'KML' = 'KQL' | 'KML'> {
  op_id?: string
  language: L
  ast: L extends 'KQL' ? { Kql: KqlQuery } : { Kml: KmlStatement }
  parameters: Record<string, unknown>
  idempotency_key?: string
}

const VALID_MODES = new Set<string>([
  'observed',
  'stated',
  'inferred',
  'predicted',
  'hypothetical',
  'imported'
])
const VALID_STANCES = new Set<string>(['support', 'reject', 'uncertain'])

function requireNonEmptyString(value: unknown, label: string, maxLen = 1024): string {
  if (typeof value !== 'string' || value.length === 0 || value.length > maxLen) {
    throw new RangeError(`${label} must be a non-empty string (max ${maxLen} chars)`)
  }
  return value
}

function validateContextRefs(refs: unknown): string[] | undefined {
  if (refs === undefined) return undefined
  if (!Array.isArray(refs) || refs.length > 128) {
    throw new RangeError('context_refs must be an array of at most 128 element references')
  }
  return refs.map((ref, i) => requireNonEmptyString(ref, `context_refs[${i}]`))
}

function validateValidTime(validTime: AssertValidTime): AssertValidTime {
  if (!validTime || typeof validTime !== 'object' || Array.isArray(validTime)) {
    throw new RangeError('valid_time must be an object with optional from and until')
  }
  for (const key of Object.keys(validTime)) {
    if (key !== 'from' && key !== 'until') {
      throw new RangeError(`valid_time has only from and until, got ${key}`)
    }
  }
  const start = parseTimePoint(validTime.from)
  const end = parseTimePoint(validTime.until)
  if (start && end && start.earliest >= end.latest) {
    throw new RangeError('valid_time needs a possible start before its end')
  }
  return {
    ...(validTime.from !== undefined ? { from: validTime.from } : {}),
    ...(validTime.until !== undefined ? { until: validTime.until } : {})
  }
}

function literalToKipValue(value: string | number | boolean | null): KipValue {
  if (value === null) return 'Null'
  if (typeof value === 'boolean') return { Bool: value }
  if (typeof value === 'string') return { String: value }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new RangeError('object_literal number must be finite')
    portableNumber(value, String(value))
    return { Number: Object.is(value, -0) ? 0 : value }
  }
  throw new TypeError('object_literal must be a primitive string, number, boolean, or null')
}

function buildEpistemicOptions(input: {
  policy?: string
  purpose?: string
  explanation?: ExplanationLevel
  context_refs?: string[]
}): { epistemic: Record<string, BoundValue>; parameters: Record<string, unknown> } {
  const parameters: Record<string, unknown> = {}
  const epistemic: Record<string, BoundValue> = {
    policy: { Value: { String: requireNonEmptyString(input.policy ?? 'kip:memory-default', 'policy', 256) } },
    purpose: { Value: { String: requireNonEmptyString(input.purpose ?? 'answer_user', 'purpose', 256) } }
  }
  const contexts = validateContextRefs(input.context_refs)
  if (contexts !== undefined) {
    epistemic.context_refs = { Param: 'contexts' }
    parameters.contexts = contexts
  }
  if (input.explanation !== undefined) {
    if (!EXPLANATION_LEVELS.includes(input.explanation)) {
      throw new RangeError(`invalid explanation level: ${input.explanation}`)
    }
    epistemic.explanation = { Value: { String: input.explanation } }
  }
  return { epistemic, parameters }
}

/**
 * Builds a validated, wire-ready KML `Operation` carrying an executable AST
 * equivalent to `ASSERT (:subject, "<predicate>", <object>) { ... }` (Spec §55.1).
 *
 * Designed for deterministic tool-call lowering so hosts never have to ask an
 * LLM to format KML syntax on hot-path fact writes.
 */
export function buildAssertOperation(input: AssertBuilderInput): BuiltAstOperation<'KML'> {
  const subjectRef = requireNonEmptyString(input.subject_ref, 'subject_ref')
  const predicate = requireNonEmptyString(input.predicate, 'predicate')
  const assertedBy = requireNonEmptyString(input.asserted_by, 'asserted_by')

  const hasObjectRef = input.object_ref !== undefined
  const hasObjectLiteral = input.object_literal !== undefined
  if (hasObjectRef === hasObjectLiteral) {
    throw new RangeError('provide exactly one of object_ref or object_literal')
  }

  if (!VALID_MODES.has(input.mode)) {
    throw new RangeError(`invalid assertion mode: ${input.mode}`)
  }
  const stance = input.stance ?? 'support'
  if (!VALID_STANCES.has(stance)) {
    throw new RangeError(`invalid assertion stance: ${stance}`)
  }

  if (input.confidence !== undefined) {
    if (typeof input.confidence !== 'number' || !Number.isFinite(input.confidence) || input.confidence < 0 || input.confidence > 1) {
      throw new RangeError('confidence must be a finite number within [0, 1]')
    }
    portableNumber(input.confidence, String(input.confidence))
  }

  const parameters: Record<string, unknown> = {
    subject: { id: subjectRef },
    asserted_by: assertedBy
  }

  let objectTerm: Term
  if (hasObjectRef) {
    parameters.object_ref = { id: requireNonEmptyString(input.object_ref, 'object_ref') }
    objectTerm = { Param: 'object_ref' }
  } else {
    objectTerm = { Literal: literalToKipValue(input.object_literal!) }
  }

  const assertionHandle = '#assert0'
  const propositionHandle = '#assert0#proposition'

  const fields: Assignments = [
    ['proposition', { Handle: propositionHandle }],
    ['asserted_by', { Param: 'asserted_by' }],
    ['mode', { Value: { String: input.mode } }],
    ['stance', { Value: { String: stance } }]
  ]

  if (input.confidence !== undefined) {
    fields.push(['confidence', { Value: { Number: Object.is(input.confidence, -0) ? 0 : input.confidence } }])
  }
  if (input.asserted_at !== undefined) {
    parseTimestamp(input.asserted_at)
    fields.push(['asserted_at', { Value: { String: input.asserted_at } }])
  }
  if (input.valid_time !== undefined) {
    const cleanValidTime = validateValidTime(input.valid_time)
    parameters.valid_time = cleanValidTime
    fields.push(['valid_time', { Param: 'valid_time' }])
  }
  const contexts = validateContextRefs(input.context_refs)
  if (contexts !== undefined) {
    parameters.context_refs = contexts
    fields.push(['context_refs', { Param: 'context_refs' }])
  }

  let evidenceEdges: StructuralEdge[] | null = null
  if (input.evidence_refs !== undefined) {
    if (!Array.isArray(input.evidence_refs) || input.evidence_refs.length > 128) {
      throw new RangeError('evidence_refs must be an array of at most 128 element references')
    }
    if (input.evidence_refs.length > 0) {
      evidenceEdges = input.evidence_refs.map((ref, idx) => {
        const param = `evidence_${idx}`
        parameters[param] = requireNonEmptyString(ref, `evidence_refs[${idx}]`)
        return {
          field: { Name: 'evidence' },
          value: { Param: param },
          options: { role: { Value: { String: 'support' } } }
        }
      })
    }
  }

  let clientKey: { Param: string } | null = null
  if (input.client_key !== undefined) {
    parameters.client_key = requireNonEmptyString(input.client_key, 'client_key')
    clientKey = { Param: 'client_key' }
  }

  const clauses: MutationClause[] = [
    {
      EnsureProposition: {
        handle: propositionHandle,
        subject: { Param: 'subject' },
        predicate: { Literal: predicate },
        object: objectTerm,
        expect_versions: []
      }
    },
    {
      CreateAssertion: {
        handle: assertionHandle,
        client_key: clientKey,
        set_fields: fields,
        set_facets: [],
        set_structural: evidenceEdges
      }
    }
  ]

  if (input.superseding_ref !== undefined) {
    parameters.superseding = requireNonEmptyString(input.superseding_ref, 'superseding_ref')
    clauses.push({
      Transition: {
        target: { Param: 'superseding' },
        to: { Literal: { String: 'superseded' } },
        by: { Handle: assertionHandle },
        set_fields: null,
        set_structural: null,
        where_clauses: null,
        limit: null,
        expect_versions: []
      }
    })
  }

  const op: BuiltAstOperation<'KML'> = {
    language: 'KML',
    ast: { Kml: { explicit_transaction: false, clauses } },
    parameters
  }
  if (input.op_id !== undefined) op.op_id = requireNonEmptyString(input.op_id, 'op_id', 256)
  if (input.idempotency_key !== undefined) {
    op.idempotency_key = requireNonEmptyString(input.idempotency_key, 'idempotency_key')
  }
  return op
}

/**
 * Builds the deterministic, model-free entity briefing KQL `Operation`
 * (`brain/KIPRecall.md` & `KIP-2.0-Memory-Interface.md` §4):
 * reads claims in both directions about `:entity`, newest first, with each
 * Proposition's final `BELIEF` status and any visible Assertion.
 */
export function buildEntityBriefingQuery(
  input: EntityBriefingBuilderInput
): BuiltAstOperation<'KQL'> {
  const entityRef = requireNonEmptyString(input.entity_ref, 'entity_ref')
  const limit = input.limit ?? 20
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 256) {
    throw new RangeError('limit must be an integer between 1 and 256')
  }

  const { epistemic, parameters } = buildEpistemicOptions(input)
  parameters.entity = { id: entityRef }

  let as_of: KqlQuery['as_of'] = null
  if (input.as_of_seq !== undefined) {
    if (!Number.isSafeInteger(input.as_of_seq) || input.as_of_seq < 0) {
      throw new RangeError('as_of_seq must be a non-negative safe integer')
    }
    parameters.as_of_seq = input.as_of_seq
    as_of = { Seq: { Param: 'as_of_seq' } }
  }

  let for_time: KqlQuery['for_time'] = null
  if (input.valid_at !== undefined) {
    parseTimestamp(input.valid_at)
    parameters.valid_at = input.valid_at
    for_time = { Param: 'valid_at' }
  }

  let cursor: KqlQuery['cursor'] = null
  if (input.cursor !== undefined) {
    parameters.cursor = requireNonEmptyString(input.cursor, 'cursor', 8192)
    cursor = { Param: 'cursor' }
  }

  const query: KqlQuery = {
    find_clause: {
      expressions: [
        { Variable: { var: 'p', path: [] } },
        { Variable: { var: 'belief', path: [{ Field: 'status' }] } },
        { Variable: { var: 'a', path: [] } }
      ]
    },
    where_clauses: [
      {
        Proposition: {
          variable: 'p',
          matcher: {
            Tuple: {
              subject: { Param: 'entity' },
              predicate: { Atom: { Variable: 'predicate' } },
              object: { Variable: 'object' }
            }
          }
        }
      },
      {
        Union: [
          {
            Proposition: {
              variable: 'p',
              matcher: {
                Tuple: {
                  subject: { Variable: 'subject' },
                  predicate: { Atom: { Variable: 'predicate' } },
                  object: { Param: 'entity' }
                }
              }
            }
          }
        ]
      },
      {
        Optional: [{
          Assertion: {
            variable: 'a',
            matcher: { proposition: { Variable: 'p' } }
          }
        }]
      },
      {
        Belief: {
          variable: 'belief',
          target: { Proposition: 'p' }
        }
      }
    ],
    as_of,
    for_time,
    epistemic,
    order_by: [
      {
        variable: { var: 'a', path: [{ Field: 'asserted_at' }] },
        direction: 'Desc',
        aggregation: null
      }
    ],
    limit: { Literal: { Number: limit } },
    cursor
  }

  const op: BuiltAstOperation<'KQL'> = {
    language: 'KQL',
    ast: { Kql: query },
    parameters
  }
  if (input.op_id !== undefined) op.op_id = requireNonEmptyString(input.op_id, 'op_id', 256)
  return op
}

/**
 * Builds a deterministic `BELIEF SLOT (:subject, "<predicate>")` KQL `Operation`
 * to resolve the active slot value(s) and conflicts for a subject-predicate pair.
 */
export function buildBeliefSlotQuery(
  input: BeliefSlotBuilderInput
): BuiltAstOperation<'KQL'> {
  const subjectRef = requireNonEmptyString(input.subject_ref, 'subject_ref')
  const predicate = requireNonEmptyString(input.predicate, 'predicate')

  const { epistemic, parameters } = buildEpistemicOptions({
    ...input,
    explanation: input.explanation ?? 'summary'
  })
  parameters.subject = { id: subjectRef }

  let as_of: KqlQuery['as_of'] = null
  if (input.as_of_seq !== undefined) {
    if (!Number.isSafeInteger(input.as_of_seq) || input.as_of_seq < 0) {
      throw new RangeError('as_of_seq must be a non-negative safe integer')
    }
    parameters.as_of_seq = input.as_of_seq
    as_of = { Seq: { Param: 'as_of_seq' } }
  }

  let for_time: KqlQuery['for_time'] = null
  if (input.valid_at !== undefined) {
    parseTimestamp(input.valid_at)
    parameters.valid_at = input.valid_at
    for_time = { Param: 'valid_at' }
  }

  const query: KqlQuery = {
    find_clause: {
      expressions: [{ Variable: { var: 'slot', path: [] } }]
    },
    where_clauses: [
      {
        BeliefSlot: {
          variable: 'slot',
          subject: { Param: 'subject' },
          predicate: { Literal: predicate }
        }
      }
    ],
    as_of,
    for_time,
    epistemic,
    order_by: null,
    limit: null,
    cursor: null
  }

  const op: BuiltAstOperation<'KQL'> = {
    language: 'KQL',
    ast: { Kql: query },
    parameters
  }
  if (input.op_id !== undefined) op.op_id = requireNonEmptyString(input.op_id, 'op_id', 256)
  return op
}

/**
 * Flat, model-facing JSON Schemas for the hot-path AST builders.
 *
 * Deliberately free of `oneOf`, `anyOf`, and `allOf` combinators so they are
 * usable by providers that disallow schema combinators. The builders enforce
 * cross-field rules such as providing exactly one of `object_ref` or `object_literal`.
 */
export const HOT_PATH_TOOL_SCHEMAS = {
  assert_claim: {
    type: 'object',
    additionalProperties: false,
    required: ['subject_ref', 'predicate', 'asserted_by', 'mode'],
    properties: {
      subject_ref: {
        type: 'string',
        minLength: 1,
        description: 'Exact local Element ID of the Proposition subject.'
      },
      predicate: {
        type: 'string',
        minLength: 1,
        description: 'Predicate symbol name or exact package URI from the Space vocabulary.'
      },
      object_ref: {
        type: 'string',
        minLength: 1,
        description: 'Exact local Element ID of the object. Provide exactly one of object_ref or object_literal.'
      },
      object_literal: {
        type: ['string', 'number', 'boolean', 'null'],
        description: 'Primitive literal object value. Provide exactly one of object_ref or object_literal.'
      },
      asserted_by: {
        type: 'string',
        minLength: 1,
        description: 'Exact Element ID of the semantic actor making this claim.'
      },
      mode: {
        type: 'string',
        enum: ['observed', 'stated', 'inferred', 'predicted', 'hypothetical', 'imported'],
        description: 'Epistemic origin mode of the Assertion.'
      },
      stance: {
        type: 'string',
        enum: ['support', 'reject', 'uncertain'],
        description: 'Epistemic stance; defaults to "support".'
      },
      confidence: {
        type: 'number',
        minimum: 0,
        maximum: 1,
        description: 'Optional epistemic confidence in [0, 1]. Omit when not explicitly known.'
      },
      asserted_at: {
        type: 'string',
        description: 'Exact UTC millisecond timestamp (YYYY-MM-DDTHH:mm:ss.SSSZ) of when the actor made the claim.'
      },
      valid_time: {
        type: 'object',
        additionalProperties: false,
        description: 'Optional world-validity interval {from?, until?}. Each endpoint is a UTC timestamp string, a time bound {earliest?, latest?}, or null.',
        properties: {
          from: {
            type: ['string', 'object', 'null'],
            description: 'Start instant (YYYY-MM-DDTHH:mm:ss.SSSZ), time bound {earliest?, latest?}, or null.'
          },
          until: {
            type: ['string', 'object', 'null'],
            description: 'Exclusive end instant (YYYY-MM-DDTHH:mm:ss.SSSZ), time bound {earliest?, latest?}, or null.'
          }
        }
      },
      context_refs: {
        type: 'array',
        items: { type: 'string', minLength: 1 },
        description: 'Optional canonical task/context Concept IDs scoping this Assertion.'
      },
      evidence_refs: {
        type: 'array',
        items: { type: 'string', minLength: 1 },
        description: 'Optional supporting Evidence Element IDs.'
      },
      client_key: {
        type: 'string',
        minLength: 1,
        description: 'Optional idempotent client key for the created Assertion.'
      },
      superseding_ref: {
        type: 'string',
        minLength: 1,
        description: 'Optional Assertion ID superseded by this actor correction (never use for a world change).'
      }
    }
  },
  entity_briefing: {
    type: 'object',
    additionalProperties: false,
    required: ['entity_ref'],
    properties: {
      entity_ref: {
        type: 'string',
        minLength: 1,
        description: 'Exact Element ID of the known entity to brief.'
      },
      context_refs: {
        type: 'array',
        items: { type: 'string', minLength: 1 },
        description: 'Optional canonical task/context Concept IDs for scoped projection.'
      },
      valid_at: {
        type: 'string',
        description: 'Optional world-validity UTC timestamp (YYYY-MM-DDTHH:mm:ss.SSSZ).'
      },
      as_of_seq: {
        type: 'integer',
        minimum: 0,
        description: 'Optional cognitive history sequence coordinate.'
      },
      policy: {
        type: 'string',
        minLength: 1,
        description: 'Projection policy ID; defaults to "kip:memory-default".'
      },
      purpose: {
        type: 'string',
        minLength: 1,
        description: 'Projection purpose; defaults to "answer_user".'
      },
      explanation: {
        type: 'string',
        enum: EXPLANATION_LEVELS,
        description: 'Optional explanation detail level.'
      },
      limit: {
        type: 'integer',
        minimum: 1,
        maximum: 256,
        description: 'Maximum rows per page (defaults to 20).'
      },
      cursor: {
        type: 'string',
        minLength: 1,
        description: 'Optional opaque pagination cursor.'
      }
    }
  },
  belief_slot: {
    type: 'object',
    additionalProperties: false,
    required: ['subject_ref', 'predicate'],
    properties: {
      subject_ref: {
        type: 'string',
        minLength: 1,
        description: 'Exact Element ID of the slot subject.'
      },
      predicate: {
        type: 'string',
        minLength: 1,
        description: 'Predicate symbol name or exact package URI.'
      },
      context_refs: {
        type: 'array',
        items: { type: 'string', minLength: 1 },
        description: 'Optional canonical task/context Concept IDs.'
      },
      valid_at: {
        type: 'string',
        description: 'Optional world-validity UTC timestamp (YYYY-MM-DDTHH:mm:ss.SSSZ).'
      },
      as_of_seq: {
        type: 'integer',
        minimum: 0,
        description: 'Optional cognitive history sequence coordinate.'
      },
      policy: {
        type: 'string',
        minLength: 1,
        description: 'Projection policy ID; defaults to "kip:memory-default".'
      },
      purpose: {
        type: 'string',
        minLength: 1,
        description: 'Projection purpose; defaults to "answer_user".'
      },
      explanation: {
        type: 'string',
        enum: EXPLANATION_LEVELS,
        description: 'Optional explanation detail level; defaults to "summary".'
      }
    }
  }
} as const

export type HotPathCommand = Command
