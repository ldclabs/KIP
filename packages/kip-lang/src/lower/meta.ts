import type {
  DescribeStatement,
  ExportCapsuleStatement,
  HistoryStatement,
  ListStatement,
  SearchStatement,
  Statement,
  ValidateStatement,
  VerifyStatement
} from "../ast.js"
import { invalidSyntax } from "../errors.js"
import type {
  DescribeTarget,
  HistoryCommand,
  ListTarget,
  MetaCommand,
  ValidateTarget,
  VerifyTarget
} from "../exec-ast.js"
import { lowerAsOf, lowerRawWhere } from "./kql.js"
import {
  SEARCH_TARGETS,
  lowerBoundObject,
  lowerElementRef,
  lowerScalar
} from "./values.js"

// ---------------------------------------------------------------------------
// META
// ---------------------------------------------------------------------------

export function lowerMeta(stmt: Statement): MetaCommand {
  switch (stmt.kind) {
    case 'DescribeStatement':
      return { Describe: lowerDescribe(stmt) }
    case 'ListStatement':
      return { List: lowerList(stmt) }
    case 'SearchStatement':
      return { Search: lowerSearch(stmt) }
    case 'VerifyStatement':
      return {
        Verify: {
          target: VERIFY_TARGETS[stmt.target],
          value: lowerScalar(stmt.value)
        }
      }
    case 'ValidateStatement':
      return {
        Validate: {
          target: VALIDATE_TARGETS[stmt.target],
          value: lowerScalar(stmt.value),
          options: stmt.options ? lowerBoundObject(stmt.options) : null
        }
      }
    case 'PreviewStatement':
      return {
        Preview:
          stmt.target === 'KML'
            ? { Kml: lowerScalar(stmt.value) }
            : {
                ImportCapsule: {
                  capsule: lowerScalar(stmt.value),
                  into: lowerScalar(stmt.into!)
                }
              }
      }
    case 'HistoryStatement':
      return { History: lowerHistory(stmt) }
    case 'ChangesStatement':
      return {
        Changes:
          stmt.mode === 'SINCE'
            ? {
                Since: {
                  cursor: lowerScalar(stmt.value),
                  limit: stmt.limit ? lowerScalar(stmt.limit.value) : null
                }
              }
            : {
                AfterSeq: {
                  seq: lowerScalar(stmt.value),
                  limit: stmt.limit ? lowerScalar(stmt.limit.value) : null
                }
              }
      }
    case 'ExportCapsuleStatement':
      return { ExportCapsule: lowerExport(stmt) }
    default:
      throw invalidSyntax(
        `${stmt.kind} is not an executable KIP command`,
        stmt.range
      )
  }
}

const VERIFY_TARGETS: Record<VerifyStatement['target'], VerifyTarget> = {
  CAPSULE: 'Capsule',
  SCHEMA_PACKAGE: 'SchemaPackage',
  RECEIPT: 'Receipt'
}

const VALIDATE_TARGETS: Record<ValidateStatement['target'], ValidateTarget> = {
  KQL: 'Kql',
  KML: 'Kml',
  CAPSULE: 'Capsule',
  SCHEMA_PACKAGE: 'SchemaPackage',
  IMPORT_PLAN: 'ImportPlan'
}

const LIST_TARGETS: Record<ListStatement['target'], ListTarget> = {
  SPACES: 'Spaces',
  SCHEMA_PACKAGES: 'SchemaPackages',
  TYPES: 'Types',
  PREDICATES: 'Predicates',
  FACETS: 'Facets',
  STRUCTURAL_FIELDS: 'StructuralFields',
  EPISTEMIC_POLICIES: 'EpistemicPolicies',
  DEPENDENTS: 'Dependents'
}

function lowerDescribe(stmt: DescribeStatement): DescribeTarget {
  const value = () => {
    if (!stmt.value) {
      throw invalidSyntax(
        `DESCRIBE ${stmt.target} requires an operand`,
        stmt.range
      )
    }
    return lowerScalar(stmt.value)
  }

  switch (stmt.target) {
    case 'PRIMER':
      return { Primer: { mode: stmt.mode ? lowerScalar(stmt.mode) : null } }
    case 'PROTOCOL':
      return 'Protocol'
    case 'CAPABILITIES':
      return 'Capabilities'
    case 'SPACE':
      return { Space: { value: stmt.value ? lowerScalar(stmt.value) : null } }
    case 'SCHEMA_ENVIRONMENT':
      return {
        SchemaEnvironment: { as_of: stmt.asOf ? lowerAsOf(stmt.asOf) : null }
      }
    case 'PACKAGE':
      return { Package: value() }
    case 'TYPE':
      return { Type: value() }
    case 'PREDICATE':
      return { Predicate: value() }
    case 'FACET':
      return { Facet: value() }
    case 'STRUCTURAL_FIELD':
      return { StructuralField: value() }
    case 'COMPATIBILITY':
      if (!stmt.from || !stmt.to) {
        throw invalidSyntax(
          'DESCRIBE COMPATIBILITY requires FROM and TO',
          stmt.range
        )
      }
      return {
        Compatibility: { from: lowerScalar(stmt.from), to: lowerScalar(stmt.to) }
      }
    case 'ERROR':
      return { Error: value() }
    case 'TRANSACTION':
      return { Transaction: value() }
    case 'TRANSACTION_BY_IDEMPOTENCY_KEY':
      return { TransactionByIdempotencyKey: value() }
    case 'SNAPSHOT':
      return {
        Snapshot: {
          as_of: stmt.asOf ? lowerAsOf(stmt.asOf) : null,
          at_time: stmt.atTime ? lowerScalar(stmt.atTime) : null
        }
      }
    case 'CAPSULE':
      return { Capsule: value() }
    case 'EPISTEMIC_POLICY':
      return {
        EpistemicPolicy: { value: stmt.value ? lowerScalar(stmt.value) : null }
      }
    case 'TRUST':
      return { Trust: { value: stmt.value ? lowerScalar(stmt.value) : null } }
    case 'ACCESS':
      return {
        Access: { with: stmt.with ? lowerBoundObject(stmt.with) : null }
      }
  }
}

function lowerList(stmt: ListStatement) {
  if (stmt.target === 'DEPENDENTS' && !stmt.element) {
    throw invalidSyntax('LIST DEPENDENTS requires an element operand', stmt.range)
  }
  return {
    target: LIST_TARGETS[stmt.target],
    status: stmt.status ? lowerScalar(stmt.status) : null,
    element: stmt.element ? lowerScalar(stmt.element) : null,
    depth: stmt.depth ? lowerScalar(stmt.depth) : null,
    limit: stmt.limit ? lowerScalar(stmt.limit.value) : null,
    cursor: stmt.cursor ? lowerScalar(stmt.cursor.value) : null
  }
}

function lowerSearch(stmt: SearchStatement) {
  return {
    target: SEARCH_TARGETS[stmt.searchKind],
    term: lowerScalar(stmt.term),
    with_type: stmt.withType ? lowerScalar(stmt.withType) : null,
    with_predicate: stmt.withPredicate ? lowerScalar(stmt.withPredicate) : null,
    mode: stmt.mode ? lowerScalar(stmt.mode) : null,
    threshold: stmt.threshold ? lowerScalar(stmt.threshold) : null,
    as_of_seq: stmt.asOfSeq ? lowerScalar(stmt.asOfSeq) : null,
    limit: stmt.limit ? lowerScalar(stmt.limit.value) : null,
    cursor: stmt.cursor ? lowerScalar(stmt.cursor.value) : null
  }
}

function lowerHistory(stmt: HistoryStatement): HistoryCommand {
  const paging = {
    from_seq: stmt.fromSeq ? lowerScalar(stmt.fromSeq) : null,
    to_seq: stmt.toSeq ? lowerScalar(stmt.toSeq) : null,
    limit: stmt.limit ? lowerScalar(stmt.limit.value) : null,
    cursor: stmt.cursor ? lowerScalar(stmt.cursor.value) : null
  }
  if (stmt.target === 'SPACE') {
    return { Space: paging }
  }
  if (!stmt.value) {
    throw invalidSyntax('HISTORY ELEMENT requires an element id', stmt.range)
  }
  return { Element: { value: lowerScalar(stmt.value), ...paging } }
}

function lowerExport(stmt: ExportCapsuleStatement) {
  const where_clauses = lowerRawWhere(stmt.where)
  // A Capsule is a bounded, self-contained excerpt. `WHERE { }` selects the
  // whole Space, which is not a smaller thing to hand somebody — it is the
  // Brain, exported by accident.
  if (where_clauses.length === 0) {
    throw invalidSyntax(
      'expected at least one selection pattern: an unbounded EXPORT is not a Capsule',
      stmt.where.range
    )
  }
  return {
    target: lowerElementRef(stmt.target),
    where_clauses,
    options: stmt.options ? lowerBoundObject(stmt.options) : null,
    as_of: stmt.asOf ? lowerAsOf(stmt.asOf) : null
  }
}
