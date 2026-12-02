import {
  AGGREGATES,
  FILTER_FUNCTIONS,
  FUNCTIONS,
  KEYWORDS,
  UPDATE_FUNCTIONS,
  parse,
  tokenize,
  TokenType,
  type Position,
  type Range,
  type Statement
} from '@ldclabs/kip-lang'
import { STANDARD_VOCABULARY } from './vocabulary.generated.js'

export { STANDARD_VOCABULARY }
export type { GeneratedVocabularyEntry } from './vocabulary.generated.js'

export type SymbolCategory =
  | 'keyword'
  | 'function'
  | 'aggregate'
  | 'concept_type'
  | 'predicate'
  | 'facet'
  | 'structural_field'
  | 'variable'
  | 'parameter'

export type CompletionFunctionScope = 'all' | 'filter' | 'update' | 'aggregate'

export interface VocabularyEntry {
  name: string
  category: SymbolCategory
  detail: string
  documentation: string
}

export interface OutlineSymbol {
  name: string
  detail: string
  range: Range
  children: OutlineSymbol[]
}

export interface QuickFixEdit {
  title: string
  range: Range
  text: string
}

const KEYWORD_DOCS: Record<string, string> = {
  FIND: 'KQL read query projecting variables, dot paths, or aggregates from matching patterns.',
  WHERE: 'Declares graph, belief, filter, optional, union, negation, or search patterns.',
  BELIEF: 'Computes read-time Epistemic Projection (`accepted`, `rejected`, `contested`, `uncertain`, `insufficient`) over eligible Assertions.',
  MUTATE: 'Executes an explicit atomic transaction over one or more KML mutation clauses.',
  ASSERT: 'Sugar desugaring to `ENSURE PROPOSITION` + `CREATE ASSERTION` (plus `TRANSITION TO "superseded"` when `SUPERSEDING` is present).',
  SUPERSEDING: 'Marks an actor correction replacing an earlier wrong Assertion. Do not use for world changes (use temporal succession instead).',
  TRANSITION: 'Advances lifecycle status (`retracted`, `superseded`, `corrected`, `archived`, `tombstoned`, or Activity states).',
  PURGE: 'Destroys an element leaving an identity stub (`CONFIRM "PURGE"` required).',
  DEFINE: 'Standalone command adding a Concept Type or Predicate to the Space draft vocabulary (`kip://local/draft@0.0.0`).',
  PREVIEW: 'Simulates KML or Capsule import legality and effects without committing state.',
  VALIDATE: 'Checks command or artifact legality against Schema and Governance without committing.',
  VERIFY: 'Checks cryptographic/canonical digest integrity of an artifact or Capsule.',
  SEARCH: 'Retrieves candidates by relevance. A SEARCH pattern inside FIND requires LIMIT and cannot appear inside NOT or a mutation WHERE.',
  DESCRIBE: 'Introspects Primer, Protocol, Capabilities, Schema Packages, Types, Predicates, Facets, or Epistemic Policies.',
  LIST: 'Lists active Schema Packages, Types, Predicates, Facets, Policies, or reverse `DEPENDENTS`.',
  HISTORY: 'Reads retained element history under current Governance.',
  CHANGES: 'Reads committed Change Stream envelopes since a sequence cursor.',
  'EXPECT': 'Optimistic concurrency precondition (`EXPECT VERSION <n>`).'
}

const VOCAB_BY_NAME = new Map<string, VocabularyEntry>()
for (const entry of STANDARD_VOCABULARY) {
  VOCAB_BY_NAME.set(entry.name, entry)
}

export function lookupHoverDoc(word: string): VocabularyEntry | null {
  const exact = VOCAB_BY_NAME.get(word)
  if (exact) return exact
  const upper = word.toUpperCase()
  if (KEYWORDS.has(upper)) {
    return {
      name: upper,
      category: 'keyword',
      detail: 'KIP 2.0 keyword',
      documentation: KEYWORD_DOCS[upper] ?? `KIP 2.0 keyword \`${upper}\`.`
    }
  }
  if (AGGREGATES.has(upper)) {
    return {
      name: upper,
      category: 'aggregate',
      detail: 'KIP 2.0 KQL aggregate function',
      documentation: `KQL aggregate function \`${upper}(...)\` (supports \`DISTINCT\`).`
    }
  }
  if (FILTER_FUNCTIONS.has(upper)) {
    return {
      name: upper,
      category: 'function',
      detail: 'KIP 2.0 KQL filter function',
      documentation: `Built-in KIP 2.0 \`FILTER(...)\` function \`${upper}(...)\`.`
    }
  }
  if (UPDATE_FUNCTIONS.has(upper)) {
    return {
      name: upper,
      category: 'function',
      detail: 'KIP 2.0 KML update function',
      documentation: `Deterministic KML \`UPDATE\` expression function \`${upper}(...)\`.`
    }
  }
  if (FUNCTIONS.has(upper)) {
    return {
      name: upper,
      category: 'function',
      detail: 'KIP 2.0 built-in function',
      documentation: `Built-in KIP 2.0 expression function \`${upper}(...)\`.`
    }
  }
  return null
}

/**
 * Classifies which function family is valid at `position` in `source`:
 * - Inside `FILTER(...)` -> KQL filter functions (`IN`, `CONTAINS`, `IS_NULL`, ...)
 * - Inside `FIND(...)` projection header -> KQL aggregates (`COUNT`, `SUM`, ...)
 * - Inside `UPDATE ... SET ...` (outside `WHERE`) -> KML update functions (`ADD`, `MUL`, `CLAMP`, `COALESCE`)
 * - Otherwise -> `'all'`
 */
export function detectFunctionScope(source: string, position: Position): CompletionFunctionScope {
  const beforeTokens = tokenize(source).filter(
    (t) =>
      t.type !== TokenType.Whitespace &&
      t.type !== TokenType.Newline &&
      t.type !== TokenType.Comment &&
      (t.line < position.line || (t.line === position.line && t.column < position.column))
  )

  let parenDepth = 0
  let braceDepth = 0
  let filterParenDepth = -1
  let findHeaderParenDepth = -1
  let updateDepth = -1

  for (let i = 0; i < beforeTokens.length; i++) {
    const tok = beforeTokens[i]!
    const prev = i > 0 ? beforeTokens[i - 1] : undefined
    if (braceDepth === updateDepth && prev?.type === TokenType.RBrace &&
        tok.type !== TokenType.Set && tok.type !== TokenType.Unset) {
      updateDepth = -1
    }

    if (tok.type === TokenType.LParen) {
      parenDepth++
      if (prev?.type === TokenType.Filter && filterParenDepth === -1) {
        filterParenDepth = parenDepth
      } else if (prev?.type === TokenType.Find && findHeaderParenDepth === -1) {
        findHeaderParenDepth = parenDepth
      }
    } else if (tok.type === TokenType.RParen) {
      if (parenDepth === filterParenDepth) filterParenDepth = -1
      if (parenDepth === findHeaderParenDepth) findHeaderParenDepth = -1
      parenDepth = Math.max(0, parenDepth - 1)
    } else if (tok.type === TokenType.LBrace) {
      braceDepth++
    } else if (tok.type === TokenType.RBrace) {
      braceDepth = Math.max(0, braceDepth - 1)
      if (braceDepth < updateDepth) updateDepth = -1
    } else if (tok.type === TokenType.Update) {
      updateDepth = braceDepth
    } else if (
      tok.type === TokenType.Where || tok.type === TokenType.Retention ||
      tok.type === TokenType.Find ||
      tok.type === TokenType.Create ||
      tok.type === TokenType.Upsert ||
      tok.type === TokenType.Assert ||
      tok.type === TokenType.Ensure ||
      tok.type === TokenType.Describe ||
      tok.type === TokenType.Search
    ) {
      updateDepth = -1
    }
  }

  if (filterParenDepth !== -1) return 'filter'
  if (findHeaderParenDepth !== -1) return 'aggregate'
  if (updateDepth >= 0 && braceDepth > updateDepth) return 'update'
  return 'all'
}

export function completionContext(line: string, column: number) {
  const token = tokenize(line).find(t => t.column < column && column <= t.column + t.value.length)
  if (token) {
    const end = token.column + token.value.length
    if (token.type === TokenType.Comment) return null
    if (token.type === TokenType.String) {
      const closed = token.value.length > 1 && /(?:^|[^\\])(?:\\\\)*"$/.test(token.value)
      const contentEnd = closed ? end - 1 : end
      if (column <= contentEnd) {
        const start = token.column + 1
        return { inString: true, prefix: line.slice(start, column), start, end: contentEnd }
      }
    } else if (/^[?:]?[A-Za-z_][A-Za-z0-9_]*$|^[?:]$/.test(token.value)) {
      // Keep the colon separating an object key from its value.
      if (token.value === ':' && token.column > 0 && /[\w"]/.test(line[token.column - 1]!)) return null
      return { inString: false, prefix: line.slice(token.column, column), start: token.column, end }
    }
  }
  return { inString: false, prefix: '', start: column, end: column }
}

export function collectCompletions(
  source: string,
  prefix: string,
  inString: boolean,
  functionScope: CompletionFunctionScope = 'all'
): VocabularyEntry[] {
  const lowerPrefix = prefix.toLowerCase()
  const results: VocabularyEntry[] = []

  if (inString) {
    for (const entry of STANDARD_VOCABULARY) {
      if (!lowerPrefix || entry.name.toLowerCase().startsWith(lowerPrefix)) {
        results.push(entry)
      }
    }
    return results
  }

  // Extract document-local ?variables and :parameters
  const seenVars = new Set<string>()
  const seenParams = new Set<string>()
  for (const tok of tokenize(source)) {
    if (tok.type === TokenType.Variable && !seenVars.has(tok.value)) {
      seenVars.add(tok.value)
      if (!lowerPrefix || tok.value.toLowerCase().startsWith(lowerPrefix)) {
        results.push({
          name: tok.value,
          category: 'variable',
          detail: 'Document variable / handle',
          documentation: `Variable \`${tok.value}\` referenced in this document.`
        })
      }
    } else if (tok.type === TokenType.Parameter && !seenParams.has(tok.value)) {
      seenParams.add(tok.value)
      if (!lowerPrefix || tok.value.toLowerCase().startsWith(lowerPrefix)) {
        results.push({
          name: tok.value,
          category: 'parameter',
          detail: 'Bound request parameter',
          documentation: `Request parameter \`${tok.value}\` referenced in this document.`
        })
      }
    }
  }

  const allowedFunctions: Iterable<string> =
    functionScope === 'filter'
      ? FILTER_FUNCTIONS.keys()
      : functionScope === 'update'
        ? UPDATE_FUNCTIONS
        : functionScope === 'aggregate'
          ? AGGREGATES
          : FUNCTIONS

  for (const name of [...KEYWORDS.keys(), ...allowedFunctions]) {
    if (name.toLowerCase().startsWith(lowerPrefix)) results.push(lookupHoverDoc(name)!)
  }
  return results
}

function summarizeStatement(stmt: Statement): OutlineSymbol {
  switch (stmt.kind) {
    case 'FindStatement':
      return { name: 'FIND', detail: `${stmt.projections.length} projection(s)`, range: stmt.range, children: [] }
    case 'MutateStatement':
      return {
        name: 'MUTATE',
        detail: `${stmt.clauses.length} clause(s)`,
        range: stmt.range,
        children: stmt.clauses.map((c) => summarizeStatement(c))
      }
    case 'CreateConceptStatement':
      return { name: `CREATE CONCEPT ${stmt.handle.name}`, detail: 'KML', range: stmt.range, children: [] }
    case 'UpsertConceptStatement':
      return { name: `UPSERT CONCEPT ${stmt.handle.name}`, detail: 'KML', range: stmt.range, children: [] }
    case 'EnsurePropositionStatement':
      return { name: `ENSURE PROPOSITION${stmt.handle ? ' ' + stmt.handle.name : ''}`, detail: 'KML', range: stmt.range, children: [] }
    case 'AssertStatement':
      return { name: `ASSERT${stmt.handle ? ' ' + stmt.handle.name : ''}`, detail: stmt.superseding ? 'SUPERSEDING' : 'KML', range: stmt.range, children: [] }
    case 'CreateEvidenceStatement':
      return { name: `CREATE EVIDENCE ${stmt.handle.name}`, detail: 'KML', range: stmt.range, children: [] }
    case 'CreateAssertionStatement':
      return { name: `CREATE ASSERTION ${stmt.handle.name}`, detail: 'KML', range: stmt.range, children: [] }
    case 'CreateActivityStatement':
      return { name: `CREATE ACTIVITY ${stmt.handle.name}`, detail: 'KML', range: stmt.range, children: [] }
    case 'UpdateStatement':
      return { name: 'UPDATE', detail: `${stmt.actions.length} action(s)`, range: stmt.range, children: [] }
    case 'TransitionStatement':
      return { name: 'TRANSITION', detail: 'lifecycle', range: stmt.range, children: [] }
    case 'SetRetentionStatement':
      return { name: 'SET RETENTION', detail: 'retention', range: stmt.range, children: [] }
    case 'PurgeStatement':
      return { name: 'PURGE', detail: 'erasure', range: stmt.range, children: [] }
    case 'PurgePayloadStatement':
      return { name: 'PURGE PAYLOAD', detail: 'payload minimization', range: stmt.range, children: [] }
    case 'MergeConceptStatement':
      return { name: 'MERGE CONCEPT', detail: 'identity', range: stmt.range, children: [] }
    case 'DefineStatement':
      return {
        name: `DEFINE ${stmt.defineKind === 'CONCEPT_TYPE' ? 'CONCEPT TYPE' : 'PREDICATE'}`,
        detail: 'draft vocabulary',
        range: stmt.range,
        children: []
      }
    case 'DescribeStatement':
      return { name: `DESCRIBE ${stmt.target}`, detail: 'META', range: stmt.range, children: [] }
    case 'ListStatement':
      return { name: `LIST ${stmt.target}`, detail: 'META', range: stmt.range, children: [] }
    case 'SearchStatement':
      return { name: `SEARCH ${stmt.searchKind}`, detail: 'META', range: stmt.range, children: [] }
    case 'VerifyStatement':
      return { name: `VERIFY ${stmt.target}`, detail: 'META', range: stmt.range, children: [] }
    case 'ValidateStatement':
      return { name: `VALIDATE ${stmt.target}`, detail: 'META', range: stmt.range, children: [] }
    case 'PreviewStatement':
      return { name: 'PREVIEW', detail: 'META', range: stmt.range, children: [] }
    case 'HistoryStatement':
      return { name: 'HISTORY', detail: 'META', range: stmt.range, children: [] }
    case 'ChangesStatement':
      return { name: 'CHANGES', detail: 'META', range: stmt.range, children: [] }
    case 'ExportCapsuleStatement':
      return { name: 'EXPORT CAPSULE', detail: 'META', range: stmt.range, children: [] }
  }
}

export function extractOutlineSymbols(source: string): OutlineSymbol[] {
  const { ast } = parse(source)
  return ast.statements.map((stmt) => summarizeStatement(stmt))
}

export function computeQuickFixes(source: string, targetStarts: Position[]): QuickFixEdit[] {
  if (!targetStarts.length) return []
  const targets = new Set(targetStarts.map(p => `${p.line}:${p.column}`))
  const { ast } = parse(source)
  const statements = ast.statements.flatMap(stmt => stmt.kind === 'MutateStatement' ? stmt.clauses : [stmt])
  const lines = source.split('\n')
  const eol = source.includes('\r\n') ? '\r\n' : '\n'
  const title = 'Bind the source timestamp with :observed_at'
  const fixes: QuickFixEdit[] = []
  for (const stmt of statements) {
    if (stmt.kind !== 'AssertStatement') continue
    const { start } = stmt.assignments.range
    if (!targets.has(`${start.line}:${start.column}`)) continue

    const evidence = stmt.assignments.entries.find(entry => entry.key === 'evidence')
    if (!evidence) continue
    const at = stmt.assignments.entries.find(entry => entry.key === 'at')
    if (at) {
      if (at.value.kind === 'NullLiteral') fixes.push({ title, range: at.value.range, text: ':observed_at' })
      continue
    }
    const pos = evidence.range.start
    const before = lines[pos.line]!.slice(0, pos.column)
    const separator = before.trim() === '' ? eol + before : ' '
    fixes.push({ title, range: { start: pos, end: pos }, text: 'at: :observed_at,' + separator })
  }
  return fixes
}
