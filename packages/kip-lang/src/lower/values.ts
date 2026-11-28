import type {
  Expression,
  NumberLiteral,
  ObjectEntry,
  ObjectLiteral,
  ScalarValue,
  SchemaSymbol,
  SearchStatement,
  TargetRef
} from '../ast.js'
import { portableNumber } from '../canonical.js'
import { invalidSyntax } from '../errors.js'
import type {
  BoundValue,
  DotPathVar,
  ElementRef,
  KipValue,
  PathStep,
  Scalar,
  SearchTarget,
  SymbolRef
} from '../exec-ast.js'
import type { Range } from '../token.js'

export const SEARCH_TARGETS: Record<SearchStatement['searchKind'], SearchTarget> = {
  CONCEPT: 'Concept',
  PROPOSITION: 'Proposition',
  ASSERTION: 'Assertion',
  EVIDENCE: 'Evidence',
  ACTIVITY: 'Activity'
}

// ---------------------------------------------------------------------------
// Leaf conversions
// ---------------------------------------------------------------------------

export function lowerScalar(value: ScalarValue): Scalar {
  if (value.kind === 'ParameterRef') {
    return { Param: paramName(value.name) }
  }
  return { Literal: lowerKipValue(value) }
}

/** An ASSERT member used where the grammar needs a scalar, e.g. `key:`. */
export function lowerScalarExpression(expr: Expression): Scalar {
  if (expr.kind === 'ParameterRef') {
    return { Param: paramName(expr.name) }
  }
  if (
    expr.kind === 'StringLiteral' ||
    expr.kind === 'NumberLiteral' ||
    expr.kind === 'BooleanLiteral' ||
    expr.kind === 'NullLiteral'
  ) {
    return { Literal: lowerKipValue(expr) }
  }
  throw invalidSyntax(
    `expected a literal or :parameter, found ${describeExpression(expr)}`,
    expr.range
  )
}

export function lowerSymbol(symbol: SchemaSymbol): SymbolRef {
  return symbol.kind === 'ParameterRef'
    ? { Param: paramName(symbol.name) }
    : { Name: symbol.parsed }
}

export function lowerElementRef(ref: TargetRef): ElementRef {
  switch (ref.kind) {
    case 'VariableRef':
      return { Handle: varName(ref.name, ref.range) }
    case 'ParameterRef':
      return { Param: paramName(ref.name) }
    case 'StringLiteral':
      return { Id: ref.parsed }
  }
}

// ---------------------------------------------------------------------------
// Numeric literals
// ---------------------------------------------------------------------------

/** Never discard exact integer digits or silently turn a nonzero value into zero. */
export function numberValue(node: NumberLiteral): number {
  try {
    return portableNumber(node.value, node.raw)
  } catch (error) {
    throw invalidSyntax(`${(error as Error).message}: ${node.raw}`, node.range)
  }
}

export function lowerKipValue(expr: Expression): KipValue {
  switch (expr.kind) {
    case 'StringLiteral':
      return { String: expr.parsed }
    case 'NumberLiteral':
      return { Number: numberValue(expr) }
    case 'BooleanLiteral':
      return { Bool: expr.value }
    case 'NullLiteral':
      return 'Null'
    case 'ArrayLiteral':
      return { Array: expr.elements.map(lowerKipValue) }
    case 'ObjectLiteral':
    case 'ObjectPattern': {
      const entries =
        expr.kind === 'ObjectLiteral' ? expr.entries : expr.members
      // Create data properties even for names such as __proto__.
      return { Object: Object.fromEntries(lowerEntries(entries, lowerKipValue)) }
    }
    case 'UnaryExpression':
      if (expr.operator === '-' && expr.operand.kind === 'NumberLiteral') {
        return { Number: -numberValue(expr.operand) }
      }
      throw invalidSyntax(
        `expected a value, found ${describeExpression(expr)}`,
        expr.range
      )
    default:
      throw invalidSyntax(
        `expected a value, found ${describeExpression(expr)}`,
        expr.range
      )
  }
}

/** A projection, sort key, or own-field reference must resolve to one variable plus a path. */
export function lowerDotPath(expr: Expression): DotPathVar {
  if (expr.kind === 'VariableRef') {
    return { var: varName(expr.name, expr.range), path: [] }
  }
  if (expr.kind === 'FieldAccess') {
    const path: PathStep[] = expr.steps.map((step) =>
      step.kind === 'DotStep'
        ? { Field: step.name }
        : { Key: step.key.parsed }
    )
    return { var: varName(expr.base.name, expr.base.range), path }
  }
  throw invalidSyntax(
    `expected a variable or a dot path, found ${describeExpression(expr)}`,
    expr.range
  )
}

/**
 * An update expression may read only the element being updated.
 *
 * Reading another variable would make the result depend on a join the
 * statement never declared, so each matched element must be computable from
 * its own row.
 */
export function guardOwnField(
  path: DotPathVar,
  targetVar: string | null,
  range: Range
): void {
  if (targetVar !== null && path.var !== targetVar) {
    throw invalidSyntax(
      `an update expression may read only the target ?${targetVar}, found ?${path.var}`,
      range
    )
  }
}

/**
 * Lowers a `data_value`, keeping structure only where something still needs
 * binding. A wholly literal subtree collapses to one `Value`, so an engine
 * that has nothing to substitute never walks a binding tree.
 */
export function lowerBoundValue(
  expr: Expression,
  targetVar: string | null
): BoundValue {
  switch (expr.kind) {
    case 'ParameterRef':
      return { Param: paramName(expr.name) }

    case 'VariableRef':
      return { Handle: varName(expr.name, expr.range) }

    case 'FieldAccess': {
      const path = lowerDotPath(expr)
      guardOwnField(path, targetVar, expr.range)
      return { Variable: path }
    }

    case 'ArrayLiteral':
      return isFullyLiteral(expr)
        ? { Value: lowerKipValue(expr) }
        : { Array: expr.elements.map((e) => lowerBoundValue(e, targetVar)) }

    case 'ObjectLiteral':
      return isFullyLiteral(expr)
        ? { Value: lowerKipValue(expr) }
        : {
            Object: lowerEntries(expr.entries, value => lowerBoundValue(value, targetVar))
          }

    default:
      return { Value: lowerKipValue(expr) }
  }
}

/** True when nothing in the subtree needs binding at execution time. */
function isFullyLiteral(expr: Expression): boolean {
  switch (expr.kind) {
    case 'StringLiteral':
    case 'NumberLiteral':
    case 'BooleanLiteral':
    case 'NullLiteral':
      return true
    case 'ArrayLiteral':
      return expr.elements.every(isFullyLiteral)
    case 'ObjectLiteral':
      return expr.entries.every((e) => isFullyLiteral(e.value))
    case 'UnaryExpression':
      return expr.operator === '-' && isFullyLiteral(expr.operand)
    default:
      return false
  }
}

/**
 * Option and epistemic blocks are `data_value`s, not plain JSON: the grammar
 * lets a parameter stand anywhere inside them.
 */
export function lowerBoundObject(object: ObjectLiteral): Record<string, BoundValue> {
  return Object.fromEntries(lowerEntries(object.entries, value => lowerBoundValue(value, null)))
}

/** Check decoded names before a keyed block becomes a list or a JSON object. */
export function lowerEntries<T>(entries: ObjectEntry[], lowerValue: (value: Expression) => T): [string, T][] {
  const seen = new Set<string>()
  return entries.map(entry => {
    if (seen.has(entry.key)) throw invalidSyntax(`duplicate object key ${entry.key}`, entry.range)
    seen.add(entry.key)
    return [entry.key, lowerValue(entry.value)]
  })
}

/** Strips the `?` sigil; the executable form carries bare names. */
export function varName(name: string, range: Range): string {
  if (!name.startsWith('?')) {
    throw invalidSyntax(`expected a variable, found ${name}`, range)
  }
  return name.slice(1)
}

/** Strips the `:` sigil; the executable form carries bare names. */
export function paramName(name: string): string {
  return name.startsWith(':') ? name.slice(1) : name
}

export function describeExpression(expr: Expression): string {
  switch (expr.kind) {
    case 'ParameterRef':
      return `the parameter ${expr.name}`
    case 'VariableRef':
      return `the variable ${expr.name}`
    case 'FunctionCallExpr':
      return `a call to ${expr.name}`
    case 'AggregateExpr':
      return `the aggregate ${expr.name}`
    case 'BinaryExpression':
      return `the operator ${expr.operator}`
    default:
      return expr.kind
  }
}
