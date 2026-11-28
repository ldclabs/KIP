import type { Program, Statement } from "./ast.js"
import { invalidSyntax } from "./errors.js"
import type { Command } from "./exec-ast.js"
import { assertResolvedHandles, lowerMutate, lowerMutationClause } from "./lower/kml.js"
import { lowerFind } from "./lower/kql.js"
import { lowerMeta } from "./lower/meta.js"

/**
 * Lowers a single-statement CST Program to the closed executable AST.
 * Use {@link lowerAll} for multi-statement text such as a schema capsule.
 *
 * @throws {KipSyntaxError} on anything that is not one executable command.
 */
export function lower(program: Program): Command {
  const [first, second] = program.statements
  if (!first) {
    throw invalidSyntax("expected a KIP command, found none")
  }
  if (second) {
    throw invalidSyntax(
      "expected one KIP command, found several: wrap consecutive mutations in " +
        "MUTATE { ... } to make them one transaction, or use lowerAll for a batch",
      second.range
    )
  }
  return lowerStatement(first)
}

/** Lowers every statement in a multi-command source text. */
export function lowerAll(program: Program): Command[] {
  if (program.statements.length === 0) {
    throw invalidSyntax("expected at least one KIP command, found none")
  }
  return program.statements.map(lowerStatement)
}

export function lowerStatement(stmt: Statement): Command {
  switch (stmt.kind) {
    case "FindStatement":
      return { Kql: lowerFind(stmt) }

    case "MutateStatement":
      return { Kml: lowerMutate(stmt) }

    case "CreateConceptStatement":
    case "UpsertConceptStatement":
    case "EnsurePropositionStatement":
    case "AssertStatement":
    case "CreateEvidenceStatement":
    case "CreateAssertionStatement":
    case "CreateActivityStatement":
    case "UpdateStatement":
    case "TransitionStatement":
    case "SetRetentionStatement":
    case "PurgeStatement":
    case "PurgePayloadStatement":
    case "MergeConceptStatement":
    case "DefineStatement": {
      const clauses = lowerMutationClause(stmt, 0)
      assertResolvedHandles(clauses, stmt.range)
      return {
        Kml: {
          explicit_transaction: false,
          clauses
        }
      }
    }

    default:
      return { Meta: lowerMeta(stmt) }
  }
}
