import type {
  AsOfClause,
  ExpectVersionClause,
  Expression,
  FindStatement,
  ObjectPattern,
  OrderItem,
  PredicateAtom,
  PropositionTuple,
  RawPredicateExpression,
  Term as CstTerm,
  WherePattern
} from "../ast.js"
import { invalidSyntax } from "../errors.js"
import type {
  AggregationFunction,
  AsOf,
  BeliefTarget,
  ComparisonOperator,
  ExpectVersion,
  FilterExpression,
  FilterOperand,
  FindExpression,
  KqlQuery,
  MatchValue,
  ObjectMatcher,
  OrderByItem,
  PredAtom,
  PredPathAtom,
  PredTerm,
  PropositionMatcher,
  Term,
  VersionPlane,
  WhereClause
} from "../exec-ast.js"
import { FILTER_FUNCTIONS } from "../token.js"
import {
  SEARCH_TARGETS,
  describeExpression,
  lowerBoundObject,
  lowerDotPath,
  lowerEntries,
  lowerKipValue,
  lowerScalar,
  lowerSymbol,
  paramName,
  varName
} from "./values.js"

const AGGREGATIONS = new Map<string, AggregationFunction>([
  ['COUNT', 'Count'],
  ['SUM', 'Sum'],
  ['AVG', 'Avg'],
  ['MIN', 'Min'],
  ['MAX', 'Max']
])

const COMPARISONS = new Map<string, ComparisonOperator>([
  ['==', 'Equal'],
  ['!=', 'NotEqual'],
  ['<', 'LessThan'],
  ['>', 'GreaterThan'],
  ['<=', 'LessEqual'],
  ['>=', 'GreaterEqual']
])

// ---------------------------------------------------------------------------
// KQL
// ---------------------------------------------------------------------------

export function lowerFind(stmt: FindStatement): KqlQuery {
  if (stmt.projections.length === 0) {
    throw invalidSyntax('FIND requires at least one projection', stmt.range)
  }
  const expressions = stmt.projections.map(lowerFindExpression)
  return {
    find_clause: { expressions },
    where_clauses: lowerWhere(stmt.where),
    as_of: stmt.asOf ? lowerAsOf(stmt.asOf) : null,
    for_time: stmt.forTime ? lowerScalar(stmt.forTime.value) : null,
    epistemic: stmt.epistemic ? lowerBoundObject(stmt.epistemic.options) : null,
    order_by: stmt.orderBy ? stmt.orderBy.items.map(lowerOrderItem) : null,
    limit: stmt.limit ? lowerScalar(stmt.limit.value) : null,
    cursor: stmt.cursor ? lowerScalar(stmt.cursor.value) : null
  }
}

export function lowerAsOf(clause: AsOfClause): AsOf {
  return { Seq: lowerScalar(clause.value) }
}

/**
 * `{ expect_version_clause }` → at most one guard per plane. Two guards on one
 * plane cannot both be meant, so the duplicate is rejected here rather than
 * left for the engine to pick one.
 */
export function lowerExpectVersions(clauses: ExpectVersionClause[]): ExpectVersion[] {
  const seen = new Set<string>()
  return clauses.map((clause) => {
    let plane: VersionPlane | null = null
    let key = 'element'
    if (clause.plane) {
      switch (clause.plane.kind) {
        case 'ATTRIBUTES':
          plane = 'Attributes'
          key = 'attributes'
          break
        case 'STRUCTURAL':
          plane = 'Structural'
          key = 'structural'
          break
        case 'RETENTION':
          plane = 'Retention'
          key = 'retention'
          break
        case 'FACET': {
          const facet = lowerSymbol(clause.plane.facet)
          plane = { Facet: facet }
          key = 'facet:' + ('Name' in facet ? facet.Name : ':' + facet.Param)
          break
        }
      }
    }
    if (seen.has(key)) {
      throw invalidSyntax(
        `duplicate EXPECT VERSION guard on the same ${key === 'element' ? 'element' : 'plane'}`,
        clause.range
      )
    }
    seen.add(key)
    return { version: lowerScalar(clause.value), plane }
  })
}

function lowerFindExpression(expr: Expression): FindExpression {
  if (expr.kind === 'AggregateExpr') {
    const func = AGGREGATIONS.get(expr.name.toUpperCase())
    if (!func) {
      throw invalidSyntax(`unknown aggregate ${expr.name}`, expr.range)
    }
    return {
      Aggregation: {
        func,
        var: lowerDotPath(expr.argument),
        distinct: expr.distinct
      }
    }
  }
  return { Variable: lowerDotPath(expr) }
}

function lowerOrderItem(item: OrderItem): OrderByItem {
  const direction = item.direction === 'DESC' ? 'Desc' : 'Asc'
  const expr = lowerFindExpression(item.expression)
  if ('Variable' in expr) return { variable: expr.Variable, direction, aggregation: null }
  const { func, var: variable, distinct } = expr.Aggregation
  return { variable, direction, aggregation: func, ...(distinct ? { distinct } : {}) }
}

type WhereDialect = 'kql' | 'raw'

export function lowerWhere(clause: { patterns: WherePattern[] }): WhereClause[] {
  return clause.patterns.map((pattern) => lowerWherePattern(pattern, 'kql'))
}

/**
 * Lowers a raw selection WHERE block (KML mutations and EXPORT CAPSULE).
 * Rejects KQL-only forms: SearchPattern (approximate retrieval), virtual
 * BELIEF / BELIEF SLOT projections, and predicate path/alternation traversals
 * (Spec §43.8, §52.7, Invariant 48).
 */
export function lowerRawWhere(clause: { patterns: WherePattern[] }): WhereClause[] {
  return clause.patterns.map((pattern) => lowerWherePattern(pattern, 'raw'))
}

function lowerWherePattern(pattern: WherePattern, dialect: WhereDialect): WhereClause {
  switch (pattern.kind) {
    case 'ConceptPattern':
      return {
        Concept: {
          variable: varName(pattern.variable.name, pattern.variable.range),
          matcher: lowerObjectMatcher(pattern.matcher, dialect)
        }
      }

    case 'PropositionPattern':
      return {
        Proposition: {
          variable: pattern.variable
            ? varName(pattern.variable.name, pattern.variable.range)
            : null,
          matcher: lowerPropositionMatcher(pattern.tuple, dialect)
        }
      }

    case 'AssertionPattern':
      return {
        Assertion: {
          variable: varName(pattern.variable.name, pattern.variable.range),
          matcher: lowerObjectMatcher(pattern.matcher, dialect)
        }
      }

    case 'EvidencePattern':
      return {
        Evidence: {
          variable: varName(pattern.variable.name, pattern.variable.range),
          matcher: lowerObjectMatcher(pattern.matcher, dialect)
        }
      }

    case 'ActivityPattern':
      return {
        Activity: {
          variable: varName(pattern.variable.name, pattern.variable.range),
          matcher: lowerObjectMatcher(pattern.matcher, dialect)
        }
      }

    case 'StructuralPattern':
      return {
        Structural: {
          variable: pattern.variable
            ? varName(pattern.variable.name, pattern.variable.range)
            : null,
          subject: lowerTerm(pattern.subject, dialect),
          field: lowerSymbol(pattern.field),
          object: lowerTerm(pattern.object, dialect)
        }
      }

    case 'BeliefPattern': {
      if (dialect === 'raw') {
        throw invalidSyntax(
          'BELIEF is a read-only Epistemic Projection and cannot appear in a mutation or export selection',
          pattern.range
        )
      }
      let target: BeliefTarget
      if (pattern.proposition) {
        target = {
          Proposition: varName(
            pattern.proposition.name,
            pattern.proposition.range
          )
        }
      } else if (pattern.propositionId) {
        // Same slot, same reference form as `?p PROPOSITION (id: ...)`.
        target = { Id: lowerScalar(pattern.propositionId) }
      } else {
        if (!pattern.subject || !pattern.predicate || !pattern.object) {
          throw invalidSyntax(
            'BELIEF requires one bound Proposition, an (id: ...) reference, or a full (subject, predicate, object) tuple',
            pattern.range
          )
        }
        target = {
          Tuple: {
            subject: lowerPropositionSubject(pattern.subject, dialect),
            predicate: { Atom: lowerPredAtom(pattern.predicate) },
            object: lowerTerm(pattern.object, dialect)
          }
        }
      }
      return {
        Belief: {
          variable: varName(pattern.variable.name, pattern.variable.range),
          target
        }
      }
    }

    case 'BeliefSlotPattern':
      if (dialect === 'raw') {
        throw invalidSyntax(
          'BELIEF SLOT is a read-only Epistemic Projection and cannot appear in a mutation or export selection',
          pattern.range
        )
      }
      return {
        BeliefSlot: {
          variable: varName(pattern.variable.name, pattern.variable.range),
          subject: lowerPropositionSubject(pattern.subject, dialect),
          predicate: lowerPredAtom(pattern.predicate),
          ...(pattern.partition ? { partition: lowerSymbol(pattern.partition) } : {})
        }
      }

    case 'SearchPattern':
      if (dialect === 'raw') {
        throw invalidSyntax(
          'a Search Pattern is approximate and cannot select mutation or export targets (Spec §43.8, §52.7)',
          pattern.range
        )
      }
      if (!pattern.limit) {
        throw invalidSyntax(
          'a Search Pattern requires LIMIT: it bounds the candidate set (Spec §43.8)',
          pattern.range
        )
      }
      return {
        Search: {
          variable: varName(pattern.variable.name, pattern.variable.range),
          target: SEARCH_TARGETS[pattern.searchKind],
          term: lowerScalar(pattern.term),
          with_type: pattern.withType ? lowerScalar(pattern.withType) : null,
          with_predicate: pattern.withPredicate ? lowerScalar(pattern.withPredicate) : null,
          mode: pattern.mode ? lowerScalar(pattern.mode) : null,
          threshold: pattern.threshold ? lowerScalar(pattern.threshold) : null,
          limit: lowerScalar(pattern.limit.value)
        }
      }

    case 'FilterClause':
      return { Filter: { expression: lowerFilter(pattern.expression) } }

    case 'NotClause':
      if (containsSearch(pattern.patterns)) {
        throw invalidSyntax(
          'a Search Pattern cannot appear inside NOT: a search miss never proves absence (Spec §66.6)',
          pattern.range
        )
      }
      return { Not: pattern.patterns.map((p) => lowerWherePattern(p, dialect)) }

    case 'OptionalClause':
      return { Optional: pattern.patterns.map((p) => lowerWherePattern(p, dialect)) }

    case 'UnionClause':
      return { Union: pattern.patterns.map((p) => lowerWherePattern(p, dialect)) }
  }
}

export function containsSearch(patterns: WherePattern[]): boolean {
  return patterns.some(
    (pattern) =>
      pattern.kind === 'SearchPattern' ||
      ((pattern.kind === 'OptionalClause' || pattern.kind === 'UnionClause' || pattern.kind === 'NotClause') &&
        containsSearch(pattern.patterns))
  )
}

export function lowerPropositionMatcher(
  tuple: PropositionTuple,
  dialect: WhereDialect = 'kql'
): PropositionMatcher {
  if (tuple.id) return { Id: lowerScalar(tuple.id) }
  if (!tuple.subject || !tuple.predicate || !tuple.object) {
    throw invalidSyntax(
      'a Proposition expression is either (subject, predicate, object) or (id: ...)',
      tuple.range
    )
  }
  const predicate = lowerPredicate(tuple.predicate)
  if (dialect === 'raw' && 'Path' in predicate) {
    throw invalidSyntax(
      'predicate alternation and hop quantifiers are KQL traversal forms and are not allowed in mutation or export selections',
      tuple.predicate.range
    )
  }
  return {
    Tuple: {
      subject: lowerPropositionSubject(tuple.subject, dialect),
      predicate,
      object: lowerTerm(tuple.object, dialect)
    }
  }
}

/**
 * Resolves the tuple a resolve-or-create statement needs.
 *
 * `(id: ...)` is match-only: it names a Proposition that must already exist,
 * so it cannot drive ENSURE PROPOSITION — or the ASSERT sugar that desugars
 * through it — whose job is to create the tuple when it is absent.
 */
export function requireStructuralTuple(
  tuple: PropositionTuple,
  statement: string
): { subject: Term; predicate: PredAtom; object: Term } {
  if (tuple.id) {
    throw invalidSyntax(
      `${statement} needs a (subject, predicate, object) tuple: (id: ...) only matches an ` +
        'existing Proposition, and no structure can be created from an id',
      tuple.range
    )
  }
  const predicateExpression = tuple.predicate!
  const predicate = lowerPredicate(predicateExpression)
  if (!('Atom' in predicate)) {
    throw invalidSyntax(
      `${statement} needs one exact predicate; alternation and hop quantifiers are KQL traversal forms`,
      tuple.predicate!.range
    )
  }
  if ('Variable' in predicate.Atom) {
    throw invalidSyntax(
      `${statement} needs an exact quoted predicate or :parameter; ?variables are KQL read-pattern syntax`,
      predicateExpression.range
    )
  }
  return {
    subject: lowerPropositionSubject(tuple.subject!, 'raw'),
    predicate: predicate.Atom,
    object: lowerTerm(tuple.object!, 'raw')
  }
}

function lowerPredicate(expr: RawPredicateExpression): PredTerm {
  const [only] = expr.atoms
  if (expr.atoms.length === 1 && only && !only.quantifier) {
    return { Atom: lowerPredAtom(only.atom) }
  }
  const path: PredPathAtom[] = expr.atoms.map((atom) => ({
    predicate: lowerPredAtom(atom.atom),
    hops: atom.quantifier
      ? { min: atom.quantifier.min, max: atom.quantifier.max ?? null }
      : null
  }))
  return { Path: path }
}

function lowerPredAtom(atom: PredicateAtom): PredAtom {
  switch (atom.kind) {
    case 'StringLiteral':
      return { Literal: atom.parsed }
    case 'ParameterRef':
      return { Param: paramName(atom.name) }
    case 'VariableRef':
      return { Variable: varName(atom.name, atom.range) }
  }
}

export function lowerTerm(term: CstTerm, dialect: WhereDialect = 'kql'): Term {
  switch (term.kind) {
    case 'VariableRef':
      return { Variable: varName(term.name, term.range) }
    case 'ParameterRef':
      return { Param: paramName(term.name) }
    case 'ObjectPattern':
      return { Match: lowerObjectMatcher(term, dialect) }
    case 'PropositionTuple':
      return { Proposition: lowerPropositionMatcher(term, dialect) }
    default:
      return { Literal: lowerKipValue(term) }
  }
}

/** A Proposition subject is always an Element reference, never a Literal. */
function lowerPropositionSubject(term: CstTerm, dialect: WhereDialect = 'kql'): Term {
  switch (term.kind) {
    case 'StringLiteral':
    case 'NumberLiteral':
    case 'BooleanLiteral':
    case 'NullLiteral':
      throw invalidSyntax(
        'a Proposition subject must be a local Element reference, never a Literal',
        term.range
      )
    default:
      return lowerTerm(term, dialect)
  }
}

export function lowerObjectMatcher(
  pattern: ObjectPattern,
  dialect: WhereDialect = 'kql'
): ObjectMatcher {
  return Object.fromEntries(lowerEntries(pattern.members, (expr) => lowerMatchValue(expr, dialect)))
}

export function lowerRawObjectMatcher(pattern: ObjectPattern): ObjectMatcher {
  return lowerObjectMatcher(pattern, 'raw')
}

export function lowerMatchValue(expr: Expression, dialect: WhereDialect = 'kql'): MatchValue {
  switch (expr.kind) {
    case 'VariableRef':
      return { Variable: varName(expr.name, expr.range) }
    case 'ParameterRef':
      return { Param: paramName(expr.name) }
    case 'ArrayLiteral':
      return { Array: expr.elements.map((el) => lowerMatchValue(el, dialect)) }
    case 'ObjectPattern':
      return { Match: lowerObjectMatcher(expr, dialect) }
    case 'PropositionTuple':
      return { Proposition: lowerPropositionMatcher(expr, dialect) }
    default:
      return { Literal: lowerKipValue(expr) }
  }
}

// ---------------------------------------------------------------------------
// Filters
// ---------------------------------------------------------------------------

function lowerFilter(expr: Expression): FilterExpression {
  switch (expr.kind) {
    case 'BinaryExpression': {
      if (expr.operator === '&&' || expr.operator === '||') {
        return {
          Logical: {
            left: lowerFilter(expr.left),
            operator: expr.operator === '&&' ? 'And' : 'Or',
            right: lowerFilter(expr.right)
          }
        }
      }
      const operator = COMPARISONS.get(expr.operator)
      if (!operator) {
        throw invalidSyntax(
          `unknown comparison operator ${expr.operator}`,
          expr.range
        )
      }
      return {
        Comparison: {
          left: lowerFilterOperand(expr.left),
          operator,
          right: lowerFilterOperand(expr.right)
        }
      }
    }

    case 'UnaryExpression':
      if (expr.operator === '!') {
        return { Not: lowerFilter(expr.operand) }
      }
      throw invalidSyntax(
        'a filter must be a comparison, a logical combination, a negation or a function call',
        expr.range
      )

    case 'FunctionCallExpr': {
      const signature = FILTER_FUNCTIONS.get(expr.name.toUpperCase())
      if (!signature) {
        throw invalidSyntax(
          `${expr.name} is not a KIP filter function`,
          expr.range
        )
      }
      return {
        Function: { func: signature[0], args: expr.args.map(lowerFilterOperand) }
      }
    }

    case 'AggregateExpr':
      // An aggregate summarizes a solution set; a filter runs per candidate
      // row, so there is no set for it to summarize yet.
      throw invalidSyntax(
        `${expr.name} is an aggregate and cannot appear inside FILTER`,
        expr.range
      )

    default:
      throw invalidSyntax(
        `a filter must be a comparison, a logical combination, a negation or a function call, found ${describeExpression(expr)}`,
        expr.range
      )
  }
}

function lowerFilterOperand(expr: Expression): FilterOperand {
  switch (expr.kind) {
    case 'VariableRef':
    case 'FieldAccess':
      return { Variable: lowerDotPath(expr) }
    case 'ParameterRef':
      return { Param: paramName(expr.name) }
    case 'ArrayLiteral':
      if (expr.trailingComma) {
        throw invalidSyntax(
          'a filter list does not allow a trailing comma',
          expr.range
        )
      }
      return { List: expr.elements.map(lowerFilterOperand) }
    case 'UnaryExpression':
      if (expr.operator === '-') {
        return { Negate: lowerFilterOperand(expr.operand) }
      }
      throw invalidSyntax(
        `expected a filter operand, found ${describeExpression(expr)}`,
        expr.range
      )
    case 'AggregateExpr':
      // An aggregate summarizes a solution set; a filter runs per candidate
      // row, so there is no set for it to summarize yet.
      throw invalidSyntax(
        `${expr.name} is an aggregate and cannot appear inside FILTER`,
        expr.range
      )
    case 'FunctionCallExpr':
    case 'BinaryExpression':
      throw invalidSyntax(
        `expected a filter operand, found ${describeExpression(expr)}`,
        expr.range
      )
    default:
      return { Literal: lowerKipValue(expr) }
  }
}
