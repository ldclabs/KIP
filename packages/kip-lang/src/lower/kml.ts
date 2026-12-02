import type {
  AssertStatement,
  CreateActivityStatement,
  CreateAssertionStatement,
  CreateConceptStatement,
  CreateEvidenceStatement,
  EnsurePropositionStatement,
  Expression,
  MutateStatement,
  ObjectLiteral,
  WherePattern,
  MutationClause as CstMutationClause,
  PurgePayloadStatement,
  PurgeStatement,
  SetFacetClause,
  SetStructuralClause,
  TransitionStatement,
  UnsetField,
  UnsetStructuralClause,
  UpdateAction as CstUpdateAction,
  UpdateStatement as CstUpdateStatement,
  UpsertConceptStatement
} from "../ast.js"
import { portableNumber } from "../canonical.js"
import { invalidSyntax } from "../errors.js"
import type {
  Assignments,
  ConceptCreate,
  ConceptUpsert,
  EnsureProposition,
  FacetAssignment,
  KmlStatement,
  MutationClause,
  MutationValue,
  ObjectMatcher,
  RecordCreate,
  StructuralEdge,
  StructuralRemoval,
  Transition,
  UpdateAction,
  UpdateExpr,
  UpdateFunction,
  WhereClause
} from "../exec-ast.js"
import type { Range } from "../token.js"
import {
  lowerExpectVersions,
  lowerRawObjectMatcher,
  lowerRawWhere,
  requireStructuralTuple
} from "./kql.js"
import {
  describeExpression,
  guardOwnField,
  lowerBoundObject,
  lowerBoundValue,
  lowerDotPath,
  lowerElementRef,
  lowerScalar,
  lowerScalarExpression,
  lowerSymbol,
  numberValue,
  paramName,
  varName
} from "./values.js"

const UPDATE_FUNCTIONS = new Map<string, UpdateFunction>([
  ['ADD', 'Add'],
  ['MUL', 'Mul'],
  ['CLAMP', 'Clamp'],
  ['COALESCE', 'Coalesce']
])

const UPDATE_ARITY: Record<UpdateFunction, number> = {
  Add: 2,
  Mul: 2,
  Coalesce: 2,
  Clamp: 3
}

/**
 * Engine-owned state no cognitive mutation may write (Spec §6.3, §2.11).
 *
 * These are checked by name on every mutation, not just on UPDATE: author
 * content that could rewrite engine truth or its own authority is exactly
 * what "external cognition cannot self-escalate authority" forbids.
 */
const PROTECTED_FIELDS = new Set([
  '_system',
  'governance',
  'space_id',
  'space_seq',
  'merged_into'
])

/**
 * Assertion payload that is immutable after creation (Spec §13.7).
 *
 * Changing epistemic commitment means a new Assertion — superseding the old
 * one only when it was wrong (Spec §14.2); a change in the world ends the old
 * value through temporal succession (§25.4). An UPDATE naming one of these is
 * the `EpistemicRevisionRequired` mistake caught statically wherever the
 * WHERE block says the target is an Assertion.
 */
const ASSERTION_IMMUTABLE = new Set([
  'proposition_id',
  'proposition',
  'asserted_by',
  'stance',
  'mode',
  'confidence',
  'asserted_at',
  'valid_time',
  'context_refs',
  'evidence',
  'evidence_refs'
])

/** How a changed Assertion is recorded, for the immutable-payload refusals. */
const ASSERTION_REVISION_HINT =
  'record a new Assertion instead: a changed world is a new Assertion from the time of the change ' +
  '(it ends the old value, Spec §25.4); add SUPERSEDING only when the old Assertion was wrong (Spec §14.2)'

/** Evidence payload and observation identity are immutable (Spec §15.5). */
const EVIDENCE_IMMUTABLE = new Set([
  'evidence_class',
  'payload',
  'content_digest',
  'media_type',
  'observed_at'
])

/** A Proposition tuple is immutable after creation (Spec §12.5). */
const PROPOSITION_IMMUTABLE = new Set(['subject', 'predicate', 'object'])

// ---------------------------------------------------------------------------
// KML
// ---------------------------------------------------------------------------

export function lowerMutate(stmt: MutateStatement): KmlStatement {
  if (stmt.clauses.length === 0) {
    throw invalidSyntax('MUTATE requires at least one mutation', stmt.range)
  }
  const define = stmt.clauses.find((clause) => clause.kind === 'DefineStatement')
  if (define) {
    throw invalidSyntax(
      'DEFINE is a standalone operation and cannot appear inside MUTATE (Spec §20.16)',
      define.range
    )
  }
  const clauses = stmt.clauses.flatMap((clause, i) =>
    lowerMutationClause(clause, i)
  )
  assertResolvedHandles(clauses, stmt.range)
  return { explicit_transaction: true, clauses }
}

/**
 * Handles are block-local names. Two clauses claiming the same handle make
 * every forward reference to it ambiguous, so the whole plan is rejected
 * rather than resolved by position.
 */
function mutationHandles(clauses: MutationClause[], range: Range): Set<string> {
  const seen = new Set<string>()
  for (const clause of clauses) {
    const handle = handleOf(clause)
    if (handle === null) continue
    if (seen.has(handle)) {
      throw invalidSyntax(
        `duplicate local handle ?${handle} in one mutation plan`,
        range
      )
    }
    seen.add(handle)
  }
  return seen
}

function handleOf(clause: MutationClause): string | null {
  if ('CreateConcept' in clause) return clause.CreateConcept.handle
  if ('UpsertConcept' in clause) return clause.UpsertConcept.handle
  if ('CreateEvidence' in clause) return clause.CreateEvidence.handle
  if ('CreateAssertion' in clause) return clause.CreateAssertion.handle
  if ('CreateActivity' in clause) return clause.CreateActivity.handle
  if ('EnsureProposition' in clause) return clause.EnsureProposition.handle
  return null
}

/**
 * Every executable `Handle` must be created by this mutation plan or bound by
 * that clause's WHERE. Parameters remain runtime bindings and are unaffected.
 */
export function assertResolvedHandles(clauses: MutationClause[], range: Range): void {
  const planHandles = mutationHandles(clauses, range)

  for (const clause of clauses) {
    const body = Object.values(clause)[0] as { where_clauses?: WhereClause[] | null }
    const allowed = body.where_clauses ? new Set(planHandles) : planHandles
    if (body.where_clauses) collectVisibleBindings(body.where_clauses, allowed)

    const referenced = new Set<string>()
    collectTaggedHandles(body, referenced)
    if ('EnsureProposition' in clause) {
      // Tuple endpoints use Term.Variable for references to mutation outputs.
      collectWhereVariables(clause.EnsureProposition.subject, referenced)
      collectWhereVariables(clause.EnsureProposition.object, referenced)
    }
    for (const handle of referenced) {
      if (!allowed.has(handle)) {
        throw invalidSyntax(
          `?${handle} is not bound by this command's mutation outputs or WHERE clause`,
          range
        )
      }
    }
  }
}

function collectVisibleBindings(clauses: WhereClause[], out: Set<string>): void {
  for (const clause of clauses) {
    if ('Not' in clause || 'Filter' in clause) continue
    if ('Optional' in clause) collectVisibleBindings(clause.Optional, out)
    else if ('Union' in clause) collectVisibleBindings(clause.Union, out)
    else collectWhereVariables(clause, out)
  }
}

function collectWhereVariables(value: unknown, out: Set<string>): void {
  if (Array.isArray(value)) {
    for (const item of value) collectWhereVariables(item, out)
    return
  }
  if (!value || typeof value !== 'object') return
  const record = value as Record<string, unknown>
  if (typeof record.variable === 'string') out.add(record.variable)
  // Pattern terms and predicate atoms use the tagged `{ Variable: name }`
  // shape. Filter operands also use `Variable`, but carry a DotPathVar object
  // rather than a string, so they cannot accidentally introduce a binding.
  if (typeof record.Variable === 'string') out.add(record.Variable)
  for (const child of Object.values(record)) collectWhereVariables(child, out)
}

function collectTaggedHandles(value: unknown, out: Set<string>): void {
  if (Array.isArray(value)) {
    for (const item of value) collectTaggedHandles(item, out)
    return
  }
  if (!value || typeof value !== 'object') return
  const record = value as Record<string, unknown>
  if (typeof record.Handle === 'string') out.add(record.Handle)
  for (const child of Object.values(record)) collectTaggedHandles(child, out)
}

/**
  * One source statement may lower to several clauses; `ASSERT` is the case.
  *
  * `seq` is the clause's position in its plan, used only to keep synthetic
  * handles distinct between two handle-less ASSERTs in the same transaction.
  */
export function lowerMutationClause(
  stmt: CstMutationClause,
  seq: number
): MutationClause[] {
  switch (stmt.kind) {
    case 'CreateConceptStatement':
      return [{ CreateConcept: lowerCreateConcept(stmt) }]
    case 'UpsertConceptStatement':
      return [{ UpsertConcept: lowerUpsertConcept(stmt) }]
    case 'EnsurePropositionStatement':
      return [{ EnsureProposition: lowerEnsureProposition(stmt) }]
    case 'AssertStatement':
      return lowerAssertSugar(stmt, seq)
    case 'CreateEvidenceStatement':
      return [{ CreateEvidence: lowerRecordCreate(stmt) }]
    case 'CreateAssertionStatement':
      return [{ CreateAssertion: lowerRecordCreate(stmt) }]
    case 'CreateActivityStatement':
      return [{ CreateActivity: lowerRecordCreate(stmt) }]
    case 'UpdateStatement':
      return [{ Update: lowerUpdate(stmt) }]
    case 'TransitionStatement':
      return [{ Transition: lowerTransition(stmt) }]
    case 'SetRetentionStatement':
      return [
        {
          SetRetention: {
            target: lowerElementRef(stmt.target),
            values: lowerAssignments(stmt.assignments, null),
            where_clauses: stmt.where ? lowerRawWhere(stmt.where) : null,
            limit: stmt.limit ? lowerScalar(stmt.limit.value) : null,
            expect_versions: lowerExpectVersions(stmt.expectVersions)
          }
        }
      ]
    case 'PurgeStatement':
      return [{ Purge: lowerPurge(stmt) }]
    case 'PurgePayloadStatement':
      return [{ PurgePayload: lowerPurgePayload(stmt) }]
    case 'MergeConceptStatement':
      return [
        {
          MergeConcept: {
            source: lowerElementRef(stmt.source),
            into: lowerElementRef(stmt.into),
            where_clauses: stmt.where ? lowerRawWhere(stmt.where) : null,
            expect_versions: lowerExpectVersions(stmt.expectVersions)
          }
        }
      ]
    case 'DefineStatement':
      return [
        {
          Define: {
            kind: stmt.defineKind === 'PREDICATE' ? 'Predicate' : 'ConceptType',
            name: lowerSymbol(stmt.name),
            definition: lowerBoundObject(stmt.definition)
          }
        }
      ]
  }
}

function lowerCreateConcept(stmt: CreateConceptStatement): ConceptCreate {
  return {
    handle: varName(stmt.handle.name, stmt.handle.range),
    type: stmt.type ? lowerSymbol(stmt.type.value) : null,
    client_key: stmt.clientKey ? lowerScalar(stmt.clientKey.value) : null,
    name: stmt.name ? lowerScalar(stmt.name.value) : null,
    set_fields: stmt.setFields
      ? lowerAssignments(stmt.setFields.assignments, null)
      : null,
    set_attributes: stmt.setAttributes
      ? lowerAssignments(stmt.setAttributes.assignments, null)
      : null,
    set_facets: stmt.setFacets.map((f) => lowerFacet(f, null)),
    set_structural: stmt.setStructural
      ? lowerStructural(stmt.setStructural, null)
      : null
  }
}

/**
 * Whether a matcher pins exactly one Concept.
 *
 * Only `id` and `key` identify, and only when they carry a value that is one
 * value: a literal, or a parameter the runtime binds to one. Anything else —
 * a variable, a nested pattern, a list — describes candidates.
 */
function hasStableIdentity(match: ObjectMatcher): boolean {
  for (const field of ['id', 'key']) {
    const value = match[field]
    if (value && ('Literal' in value || 'Param' in value)) return true
  }
  return false
}

function lowerUpsertConcept(stmt: UpsertConceptStatement): ConceptUpsert {
  const match = stmt.match ? lowerRawObjectMatcher(stmt.match.pattern) : null

  // Identity for an upsert is `id` or `key`, spelled as a literal or a
  // parameter. Three things are refused here, and they are the same mistake at
  // different depths:
  //
  //   - no MATCH at all, which would make UPSERT mean "create, always";
  //   - a name-only match, because names are mutable grounding state with
  //     duplicates allowed, so "the Concept named X" can silently address a
  //     different node over time;
  //   - an identity whose value is a variable, which is a *set* of candidates
  //     rather than one element — an upsert resolving it would pick a winner.
  //
  // A match may carry other fields beside the identity; they narrow, they do
  // not identify.
  if (!match || !hasStableIdentity(match)) {
    throw invalidSyntax(
      'UPSERT CONCEPT requires a MATCH on a stable identity: {id: <literal-or-parameter>} ' +
        'or {key: <literal-or-parameter>} — name is mutable grounding state and never ' +
        'identifies a Concept, and a variable names a set rather than an element',
      stmt.match ? stmt.match.range : stmt.range
    )
  }

  return {
    handle: varName(stmt.handle.name, stmt.handle.range),
    match,
    expect_versions: lowerExpectVersions(stmt.expectVersions),
    set_fields: stmt.setFields
      ? lowerAssignments(stmt.setFields.assignments, null)
      : null,
    set_attributes: stmt.setAttributes
      ? lowerAssignments(stmt.setAttributes.assignments, null)
      : null,
    set_facets: stmt.setFacets.map((f) => lowerFacet(f, null)),
    unset_attributes: stmt.unsetAttributes
      ? lowerUnsetFields(stmt.unsetAttributes.fields)
      : null,
    unset_facets: stmt.unsetFacets.map((f) => ({
      facet: lowerSymbol(f.facet),
      fields: lowerUnsetFields(f.fields)
    })),
    set_structural: stmt.setStructural
      ? lowerStructural(stmt.setStructural, null)
      : null,
    unset_structural: stmt.unsetStructural
      ? lowerStructuralRemovals(stmt.unsetStructural, null)
      : null
  }
}

function lowerEnsureProposition(
  stmt: EnsurePropositionStatement
): EnsureProposition {
  const triple = requireStructuralTuple(stmt.tuple, 'ENSURE PROPOSITION')
  return {
    handle: stmt.handle ? varName(stmt.handle.name, stmt.handle.range) : null,
    ...triple,
    expect_versions: lowerExpectVersions(stmt.expectVersions)
  }
}

function lowerRecordCreate(
  stmt:
    | CreateEvidenceStatement
    | CreateAssertionStatement
    | CreateActivityStatement
): RecordCreate {
  const fields = stmt.setFields
    ? lowerAssignments(stmt.setFields.assignments, null)
    : null
  return {
    handle: varName(stmt.handle.name, stmt.handle.range),
    client_key: stmt.clientKey ? lowerScalar(stmt.clientKey.value) : null,
    set_fields: fields,
    set_facets: stmt.setFacets.map((f) => lowerFacet(f, null)),
    set_structural: stmt.setStructural
      ? lowerStructural(stmt.setStructural, null)
      : null
  }
}

/**
 * Desugars `ASSERT` into exactly what the Spec defines it as (§55.1):
 * `ENSURE PROPOSITION` + `CREATE ASSERTION`, plus `TRANSITION ... TO "superseded"` when `SUPERSEDING` is written.
 *
 * Nothing else is fabricated. The sugar exists because recording an
 * attributed claim is the hot path, not because it means anything new.
 */
function lowerAssertSugar(
  stmt: AssertStatement,
  seq: number
): MutationClause[] {
  const members = new Map<string, Expression>()
  for (const entry of stmt.assignments.entries) {
    if (members.has(entry.key)) {
      throw invalidSyntax(`duplicate ASSERT member ${entry.key}`, entry.range)
    }
    members.set(entry.key, entry.value)
  }

  const known = new Set([
    'by',
    'mode',
    'stance',
    'confidence',
    'at',
    'valid',
    'context',
    'evidence',
    'key'
  ])
  for (const [key, value] of members) {
    if (!known.has(key)) {
      throw invalidSyntax(
        `${key} is not an ASSERT member; expected one of ${[...known].join(', ')}`,
        value.range
      )
    }
  }

  // `by` names whose stance this is, and `mode` says how it was arrived at.
  // Neither has a safe default: guessing the actor would forge attribution,
  // and guessing the mode would turn hearsay into observation.
  const by = members.get('by')
  if (!by) {
    throw invalidSyntax(
      'ASSERT requires by: <semantic actor> — an Assertion without an assertor has no epistemic owner',
      stmt.assignments.range
    )
  }
  const mode = members.get('mode')
  if (!mode) {
    throw invalidSyntax(
      'ASSERT requires mode: one of observed, stated, inferred, predicted, hypothetical, imported',
      stmt.assignments.range
    )
  }

  // The Proposition handle is synthesized, so it must collide with neither a
  // user handle nor another ASSERT in the same plan. `#` cannot occur in a KIP
  // identifier, which rules out the first; `seq` is the clause position, which
  // rules out the second — two handle-less ASSERTs in one MUTATE are ordinary
  // input, not a name clash.
  const assertionHandle = stmt.handle
    ? varName(stmt.handle.name, stmt.handle.range)
    : `#assert${seq}`
  const propositionHandle = `${assertionHandle}#proposition`

  const triple = requireStructuralTuple(stmt.tuple, 'ASSERT')

  const clauses: MutationClause[] = [
    {
      EnsureProposition: {
        handle: propositionHandle,
        ...triple,
        expect_versions: []
      }
    }
  ]

  const fields: Assignments = [
    ['proposition', { Handle: propositionHandle }],
    ['asserted_by', lowerMutationValue(by, null)],
    ['mode', lowerMutationValue(mode, null)],
    // The normative expansion carries a stance even when the source omitted
    // one, so the default is materialized here rather than left for the
    // engine to re-derive.
    [
      'stance',
      members.has('stance')
        ? lowerMutationValue(members.get('stance')!, null)
        : { Value: { String: 'support' } }
    ]
  ]
  const optional: [string, string][] = [
    ['confidence', 'confidence'],
    ['at', 'asserted_at'],
    ['valid', 'valid_time'],
    ['context', 'context_refs']
  ]
  for (const [member, field] of optional) {
    const value = members.get(member)
    if (value) fields.push([field, lowerMutationValue(value, null)])
  }

  // `evidence` is a reserved Core *structural* field, not a plain one: the
  // normative desugaring emits `("evidence", ref) {role: "support"}`. An array
  // cites several artifacts, so it becomes one role-qualified edge each.
  const evidenceExpr = members.get('evidence')
  const evidenceEdges: StructuralEdge[] =
    evidenceExpr === undefined
      ? []
      : (evidenceExpr.kind === 'ArrayLiteral'
          ? evidenceExpr.elements
          : [evidenceExpr]
        ).map((ref) => ({
          field: { Name: 'evidence' },
          value: lowerMutationValue(ref, null),
          options: { role: { Value: { String: 'support' } } }
        }))

  const clientKeyExpr = members.get('key')
  clauses.push({
    CreateAssertion: {
      handle: assertionHandle,
      client_key: clientKeyExpr ? lowerScalarExpression(clientKeyExpr) : null,
      set_fields: fields,
      set_facets: [],
      set_structural: evidenceEdges.length > 0 ? evidenceEdges : null
    }
  })

  if (stmt.superseding) {
    clauses.push({
      Transition: {
        target: lowerElementRef(stmt.superseding),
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

  return clauses
}

/** Moves that name the replacing element with `BY` (Spec §52.5). */
const TRANSITION_WITH_BY = new Set(['superseded', 'corrected'])
/** Activity status moves: the only ones that may finalize fields or topology. */
const TRANSITION_ACTIVITY_STATES = new Set(['running', 'completed', 'failed', 'cancelled'])

function lowerTransition(stmt: TransitionStatement): Transition {
  // Spec §52.5: BY exactly for superseded / corrected, SET clauses only on
  // Activity states. These are syntax errors, so they belong to the
  // executability contract, not only to the editor diagnostics.
  if (stmt.to.kind === 'StringLiteral') {
    const to = stmt.to.parsed
    if (TRANSITION_WITH_BY.has(to) && !stmt.by) {
      throw invalidSyntax(
        `TRANSITION TO "${to}" names the replacing element with BY`,
        stmt.to.range
      )
    }
    if (!TRANSITION_WITH_BY.has(to) && stmt.by) {
      throw invalidSyntax(`TRANSITION TO "${to}" takes no BY`, stmt.by.range)
    }
    if (stmt.finalize.length > 0 && !TRANSITION_ACTIVITY_STATES.has(to)) {
      throw invalidSyntax(
        `TRANSITION TO "${to}" cannot finalize fields or topology; only a pending Activity does`,
        stmt.finalize[0].range
      )
    }
  }
  let setFields: Assignments | null = null
  let setStructural: StructuralEdge[] | null = null
  for (const clause of stmt.finalize) {
    if (clause.kind === 'SetFieldsClause') {
      if (setFields) {
        throw invalidSyntax('duplicate SET FIELDS clause', clause.range)
      }
      setFields = lowerAssignments(clause.assignments, null)
    } else {
      if (setStructural) {
        throw invalidSyntax('duplicate SET STRUCTURAL clause', clause.range)
      }
      setStructural = lowerStructural(clause, null)
    }
  }
  return {
    target: lowerElementRef(stmt.target),
    to: lowerScalar(stmt.to),
    by: stmt.by ? lowerElementRef(stmt.by) : null,
    set_fields: setFields,
    set_structural: setStructural,
    where_clauses: stmt.where ? lowerRawWhere(stmt.where) : null,
    limit: stmt.limit ? lowerScalar(stmt.limit.value) : null,
    expect_versions: lowerExpectVersions(stmt.expectVersions)
  }
}

function lowerPurge(stmt: PurgeStatement) {
  if (stmt.confirm.parsed !== 'PURGE') {
    throw invalidSyntax(
      'PURGE must be confirmed with the exact literal "PURGE"',
      stmt.confirm.range
    )
  }
  return {
    target: lowerElementRef(stmt.target),
    where_clauses: stmt.where ? lowerRawWhere(stmt.where) : null,
    limit: stmt.limit ? lowerScalar(stmt.limit.value) : null,
    expect_versions: lowerExpectVersions(stmt.expectVersions),
    reference_policy: stmt.referencePolicy
      ? lowerScalar(stmt.referencePolicy)
      : null,
    confirm: 'PURGE'
  }
}

function lowerPurgePayload(stmt: PurgePayloadStatement) {
  if (stmt.confirm.parsed !== 'PURGE') {
    throw invalidSyntax(
      'PURGE PAYLOAD must be confirmed with the exact literal "PURGE"',
      stmt.confirm.range
    )
  }
  return {
    target: lowerElementRef(stmt.target),
    where_clauses: stmt.where ? lowerRawWhere(stmt.where) : null,
    limit: stmt.limit ? lowerScalar(stmt.limit.value) : null,
    expect_versions: lowerExpectVersions(stmt.expectVersions),
    confirm: 'PURGE'
  }
}

// ---------------------------------------------------------------------------
// UPDATE
// ---------------------------------------------------------------------------

function lowerUpdate(stmt: CstUpdateStatement) {
  if (stmt.actions.length === 0) {
    throw invalidSyntax(
      'UPDATE requires at least one SET or UNSET action',
      stmt.range
    )
  }

  const target = lowerElementRef(stmt.target)
  const targetVar = 'Handle' in target ? target.Handle : null
  const kind =
    targetVar && stmt.where ? boundKindOf(targetVar, stmt.where.patterns) : null

  const actions = stmt.actions.map((action) =>
    lowerUpdateAction(action, targetVar, kind)
  )

  return {
    target,
    actions,
    where_clauses: stmt.where ? lowerRawWhere(stmt.where) : null,
    limit: stmt.limit ? lowerScalar(stmt.limit.value) : null,
    expect_versions: lowerExpectVersions(stmt.expectVersions)
  }
}

/** Which Core kind the UPDATE target is bound to, when the WHERE block says. */
type BoundKind = 'assertion' | 'evidence' | 'proposition' | 'concept' | 'activity'

function boundKindOf(
  variable: string,
  patterns: WherePattern[]
): BoundKind | null {
  for (const pattern of patterns) {
    switch (pattern.kind) {
      case 'AssertionPattern':
        if (varName(pattern.variable.name, pattern.variable.range) === variable) {
          return 'assertion'
        }
        break
      case 'EvidencePattern':
        if (varName(pattern.variable.name, pattern.variable.range) === variable) {
          return 'evidence'
        }
        break
      case 'ActivityPattern':
        if (varName(pattern.variable.name, pattern.variable.range) === variable) {
          return 'activity'
        }
        break
      case 'ConceptPattern':
        if (varName(pattern.variable.name, pattern.variable.range) === variable) {
          return 'concept'
        }
        break
      case 'PropositionPattern':
        if (
          pattern.variable &&
          varName(pattern.variable.name, pattern.variable.range) === variable
        ) {
          return 'proposition'
        }
        break
      case 'OptionalClause':
      case 'UnionClause': {
        const nested = boundKindOf(variable, pattern.patterns)
        if (nested) return nested
        break
      }
    }
  }
  return null
}

function lowerUpdateAction(
  action: CstUpdateAction,
  targetVar: string | null,
  kind: BoundKind | null
): UpdateAction {
  switch (action.kind) {
    case 'SetFieldsClause': {
      const assignments = lowerAssignments(action.assignments, targetVar)
      for (const entry of action.assignments.entries) {
        guardImmutableField(entry.key, kind, entry.range)
      }
      return { SetFields: assignments }
    }
    case 'SetAttributesClause': {
      const assignments = lowerAssignments(action.assignments, targetVar)
      for (const entry of action.assignments.entries) {
        guardProtectedField(entry.key, entry.range)
      }
      return { SetAttributes: assignments }
    }
    case 'SetFacetClause':
      return { SetFacet: lowerFacet(action, targetVar) }
    case 'UnsetAttributesClause':
      return { UnsetAttributes: lowerUnsetFields(action.fields) }
    case 'UnsetFacetClause':
      return {
        UnsetFacet: {
          facet: lowerSymbol(action.facet),
          fields: lowerUnsetFields(action.fields)
        }
      }
    case 'SetStructuralClause':
      guardStructuralMutation('SET STRUCTURAL', kind, action.range)
      return { SetStructural: lowerStructural(action, targetVar) }
    case 'UnsetStructuralClause':
      guardStructuralMutation('UNSET STRUCTURAL', kind, action.range)
      return { UnsetStructural: lowerStructuralRemovals(action, targetVar) }
  }
}

/**
 * Structural mutation reaches mutable Concept topology only (Spec §17.5).
 * Record kinds keep their topology: an Assertion's citations and an
 * Evidence's lineage are immutable payload, a Proposition has no structural
 * fields, and a pending Activity finalizes through TRANSITION.
 */
function guardStructuralMutation(
  verb: string,
  kind: BoundKind | null,
  range: Range
): void {
  switch (kind) {
    case 'assertion':
      throw invalidSyntax(
        `${verb} cannot change an Assertion's citations: they are immutable payload — ${ASSERTION_REVISION_HINT}`,
        range
      )
    case 'evidence':
      throw invalidSyntax(
        `${verb} cannot change Evidence topology: correct it with TRANSITION :old TO "corrected" BY :new`,
        range
      )
    case 'proposition':
      throw invalidSyntax(
        `${verb} has no target on a Proposition: a Proposition is its tuple and carries no structural fields`,
        range
      )
    case 'activity':
      throw invalidSyntax(
        `${verb} cannot change Activity topology: finalize a pending Activity with TRANSITION ... TO "completed" SET STRUCTURAL; a terminal Activity is immutable`,
        range
      )
    default:
      return
  }
}

/** Engine-owned state is never author-writable, whatever the element kind. */
function guardProtectedField(field: string, range: Range): void {
  if (PROTECTED_FIELDS.has(field)) {
    throw invalidSyntax(
      `${field} is engine-maintained state and cannot be written by a mutation`,
      range
    )
  }
}

function guardImmutableField(
  field: string,
  kind: BoundKind | null,
  range: Range
): void {
  guardProtectedField(field, range)

  if (kind === 'assertion' && ASSERTION_IMMUTABLE.has(field)) {
    throw invalidSyntax(
      `${field} is immutable Assertion payload and is never rewritten: ${ASSERTION_REVISION_HINT}`,
      range
    )
  }
  if (kind === 'evidence' && EVIDENCE_IMMUTABLE.has(field)) {
    throw invalidSyntax(
      `${field} is immutable Evidence payload: correct it with TRANSITION :old TO "corrected" BY :new`,
      range
    )
  }
  if (kind === 'proposition' && PROPOSITION_IMMUTABLE.has(field)) {
    throw invalidSyntax(
      `${field} is part of the immutable Proposition tuple: a different tuple is a different Proposition`,
      range
    )
  }
}

// ---------------------------------------------------------------------------
// Assignments, facets, structural edges
// ---------------------------------------------------------------------------

function lowerAssignments(
  object: ObjectLiteral,
  targetVar: string | null
): Assignments {
  const seen = new Set<string>()
  const out: Assignments = []
  for (const entry of object.entries) {
    guardProtectedField(entry.key, entry.range)
    if (seen.has(entry.key)) {
      throw invalidSyntax(`duplicate assignment for ${entry.key}`, entry.range)
    }
    seen.add(entry.key)
    out.push([entry.key, lowerMutationValue(entry.value, targetVar)])
  }
  return out
}

function lowerFacet(
  clause: SetFacetClause,
  targetVar: string | null
): FacetAssignment {
  return {
    facet: lowerSymbol(clause.facet),
    values: lowerAssignments(clause.assignments, targetVar)
  }
}

function lowerStructural(
  clause: SetStructuralClause,
  targetVar: string | null
): StructuralEdge[] {
  return clause.assignments.map((assignment) => ({
    field: lowerSymbol(assignment.field),
    value: lowerMutationValue(assignment.value, targetVar),
    options: assignment.options ? lowerBoundObject(assignment.options) : null
  }))
}

function lowerStructuralRemovals(
  clause: UnsetStructuralClause,
  targetVar: string | null
): StructuralRemoval[] {
  if (clause.removals.length === 0) {
    throw invalidSyntax(
      'UNSET STRUCTURAL removes named references; list at least one (field, target)',
      clause.range
    )
  }
  return clause.removals.map((removal) => ({
    field: lowerSymbol(removal.field),
    value: lowerMutationValue(removal.value, targetVar)
  }))
}

function lowerUnsetFields(fields: UnsetField[]): string[] {
  const seen = new Set<string>()
  for (const field of fields) {
    if (seen.has(field.name)) {
      throw invalidSyntax(`duplicate field ${field.name}`, field.range)
    }
    guardProtectedField(field.name, field.range)
    seen.add(field.name)
  }
  return [...seen]
}

function lowerMutationValue(
  expr: Expression,
  targetVar: string | null
): MutationValue {
  if (expr.kind === 'FunctionCallExpr') {
    return { Expr: lowerUpdateExpr(expr, targetVar) }
  }
  if (expr.kind === 'AggregateExpr') {
    throw invalidSyntax(
      `${expr.name} is an aggregate and cannot appear in an assignment`,
      expr.range
    )
  }
  return lowerBoundValue(expr, targetVar)
}

function lowerUpdateExpr(
  expr: Expression,
  targetVar: string | null
): UpdateExpr {
  switch (expr.kind) {
    case 'FunctionCallExpr': {
      const func = UPDATE_FUNCTIONS.get(expr.name.toUpperCase())
      if (!func) {
        throw invalidSyntax(
          `${expr.name} is not a KIP update function; expected ADD, MUL, CLAMP or COALESCE`,
          expr.range
        )
      }
      const arity = UPDATE_ARITY[func]
      if (expr.args.length !== arity) {
        throw invalidSyntax(
          `${expr.name} takes ${arity} arguments, found ${expr.args.length}`,
          expr.range
        )
      }
      return {
        Function: {
          func,
          args: expr.args.map((arg) => lowerUpdateExpr(arg, targetVar))
        }
      }
    }

    case 'ParameterRef':
      return { Param: paramName(expr.name) }

    case 'NumberLiteral':
      return { Number: numberValue(expr) }

    case 'UnaryExpression':
      if (expr.operator === '-' && expr.operand.kind === 'NumberLiteral') {
        return { Number: portableNumber(-numberValue(expr.operand)) }
      }
      throw invalidSyntax(
        `expected a number, a parameter, the target's own field or a registered function, found ${describeExpression(expr)}`,
        expr.range
      )

    case 'VariableRef':
    case 'FieldAccess': {
      const path = lowerDotPath(expr)
      guardOwnField(path, targetVar, expr.range)
      return { Variable: path }
    }

    default:
      throw invalidSyntax(
        `expected a number, a parameter, the target's own field or a registered function, found ${describeExpression(expr)}`,
        expr.range
      )
  }
}
