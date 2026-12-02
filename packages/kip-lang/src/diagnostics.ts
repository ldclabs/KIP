import type { Range } from './token.js'
import { tokenize } from './lexer.js'
import { checkBudget } from './budget.js'
import { parseTokens } from './parser.js'
import type { ParseOptions } from './parser.js'
import { analyzeSemantics } from './semantics.js'
import { lowerStatement } from './lower.js'
import { KipSyntaxError } from './errors.js'
import type { Program } from './ast.js'
import { TokenType } from './token.js'

export interface Diagnostic {
  range: Range
  severity: 'error' | 'warning' | 'info'
  message: string
  code: string
}

/**
 * Runs diagnostics on KIP source code.
 * Enforces protocol input budgets by default (`KIP_4002`), then combines lexer
 * and parser errors with schema-independent semantic and executable-AST checks.
 */
export function diagnose(source: string, options?: ParseOptions): Diagnostic[] {
  return analyzeSource(source, options).diagnostics
}

/** Keep the tokens and tree so the formatter can use the exact input we checked. */
export function analyzeSource(source: string, options?: ParseOptions) {
  const diagnostics: Diagnostic[] = []

  if (options?.enforceBudget ?? true) {
    try {
      checkBudget(source)
    } catch (error) {
      if (!(error instanceof KipSyntaxError)) throw error
      const zero = { line: 0, column: 0 }
      const range = error.range ?? { start: zero, end: zero }
      diagnostics.push({
        range,
        severity: 'error',
        message: error.message,
        code: error.code
      })
      return {
        tokens: [],
        ast: { kind: 'Program' as const, statements: [], range: { start: zero, end: zero } },
        diagnostics
      }
    }
  }

  // Phase 1: Lexer-level diagnostics
  const tokens = tokenize(source)
  for (const tok of tokens) {
    if (tok.type === TokenType.Unknown) {
      diagnostics.push({
        range: {
          start: { line: tok.line, column: tok.column },
          end: { line: tok.line, column: tok.column + tok.value.length }
        },
        severity: 'error',
        message: `Unexpected character '${tok.value}'`,
        code: 'KIP_LEX_UNKNOWN'
      })
    }

    // Check for unterminated strings
    if (tok.type === TokenType.String) {
      if (!tok.value.endsWith('"') || tok.value.length < 2) {
        diagnostics.push({
          range: {
            start: { line: tok.line, column: tok.column },
            end: { line: tok.line, column: tok.column + tok.value.length }
          },
          severity: 'error',
          message: 'Unterminated string literal',
          code: 'KIP_LEX_UNTERMINATED_STRING'
        })
      } else {
        try {
          JSON.parse(tok.value)
        } catch {
          diagnostics.push({
            range: {
              start: { line: tok.line, column: tok.column },
              end: { line: tok.line, column: tok.column + tok.value.length }
            },
            severity: 'error',
            message: 'Invalid JSON string literal escape sequence',
            code: 'KIP_LEX_INVALID_STRING'
          })
        }
      }
    }

    if (tok.type === TokenType.Number && !isJsonNumberLiteral(tok.value)) {
      diagnostics.push({
        range: {
          start: { line: tok.line, column: tok.column },
          end: { line: tok.line, column: tok.column + tok.value.length }
        },
        severity: 'error',
        message: 'Invalid JSON number literal',
        code: 'KIP_LEX_INVALID_NUMBER'
      })
    }
  }

  // Phase 2: Bracket/paren matching
  const bracketStack: { type: string; line: number; column: number }[] = []
  const openers: Record<string, string> = { '{': '}', '(': ')', '[': ']' }
  const closers: Record<string, string> = { '}': '{', ')': '(', ']': '[' }

  for (const tok of tokens) {
    if (
      tok.type === TokenType.LBrace ||
      tok.type === TokenType.LParen ||
      tok.type === TokenType.LBracket
    ) {
      bracketStack.push({ type: tok.value, line: tok.line, column: tok.column })
    } else if (
      tok.type === TokenType.RBrace ||
      tok.type === TokenType.RParen ||
      tok.type === TokenType.RBracket
    ) {
      const expected = closers[tok.value]
      if (bracketStack.length === 0) {
        diagnostics.push({
          range: {
            start: { line: tok.line, column: tok.column },
            end: { line: tok.line, column: tok.column + 1 }
          },
          severity: 'error',
          message: `Unmatched closing '${tok.value}'`,
          code: 'KIP_LEX_UNMATCHED_BRACKET'
        })
      } else {
        const top = bracketStack[bracketStack.length - 1]!
        if (top.type !== expected) {
          diagnostics.push({
            range: {
              start: { line: tok.line, column: tok.column },
              end: { line: tok.line, column: tok.column + 1 }
            },
            severity: 'error',
            message: `Mismatched bracket: expected '${openers[top.type]}' but got '${tok.value}'`,
            code: 'KIP_LEX_MISMATCHED_BRACKET'
          })
        }
        bracketStack.pop()
      }
    }
  }

  // Report unclosed brackets
  for (const unclosed of bracketStack) {
    diagnostics.push({
      range: {
        start: { line: unclosed.line, column: unclosed.column },
        end: { line: unclosed.line, column: unclosed.column + 1 }
      },
      severity: 'error',
      message: `Unclosed '${unclosed.type}'`,
      code: 'KIP_LEX_UNCLOSED_BRACKET'
    })
  }

  // Phase 3: Parser diagnostics
  const { ast, diagnostics: parseDiags } = parseTokens(source, tokens)
  diagnostics.push(...parseDiags)

  // Phase 4: Semantic checks (only when the AST parsed cleanly, to avoid
  // cascading false positives from error-recovery placeholders).
  if (!parseDiags.some((d) => d.severity === 'error')) {
    const semanticDiags = analyzeSemantics(ast)
    diagnostics.push(...semanticDiags)
    if (!semanticDiags.some((d) => d.severity === 'error')) {
      diagnostics.push(...validateExecutable(ast))
    }
  }

  return { tokens, ast, diagnostics }
}

/**
 * Runs the schema-independent checks needed for every parsed statement to
 * lower into the closed executable AST used by a KIP engine.
 */
export function validateExecutable(program: Program): Diagnostic[] {
  const diagnostics: Diagnostic[] = []
  for (const statement of program.statements) {
    try {
      lowerStatement(statement)
    } catch (error) {
      if (!(error instanceof KipSyntaxError)) throw error
      diagnostics.push({
        range: error.range ?? statement.range,
        severity: 'error',
        message: error.message,
        code: error.code
      })
    }
  }
  return diagnostics
}

function isJsonNumberLiteral(value: string): boolean {
  return /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(value)
}
