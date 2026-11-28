import {
  AGGREGATES,
  FUNCTIONS,
  KEYWORDS,
  parse,
  tokenize,
  TokenType,
  type Diagnostic as KipDiagnostic,
  type Range,
  type Statement
} from '@ldclabs/kip-lang'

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
  code: string
  line: number
  column: number
  insertText: string
}

/** Standard KIP 2.0 vocabulary from cognitive-memory@2.0.0 and general@1.0.0. */
export const STANDARD_VOCABULARY: VocabularyEntry[] = [
  // Concept types (cognitive-memory@2.0.0)
  { name: 'Person', category: 'concept_type', detail: 'kip://profiles/cognitive-memory@2.0.0', documentation: 'Semantic person/actor used in cognitive content; never an authenticated Principal or ActorBinding.' },
  { name: 'Event', category: 'concept_type', detail: 'kip://profiles/cognitive-memory@2.0.0', documentation: 'Compact episodic anchor describing what happened in a bounded situation.' },
  { name: 'Experience', category: 'concept_type', detail: 'kip://profiles/cognitive-memory@2.0.0', documentation: 'Bounded goal-directed trajectory through state, action, observation, feedback, and outcome.' },
  { name: 'ExperienceStep', category: 'concept_type', detail: 'kip://profiles/cognitive-memory@2.0.0', documentation: 'One ordered externally representable step of an Experience trajectory.' },
  { name: 'Insight', category: 'concept_type', detail: 'kip://profiles/cognitive-memory@2.0.0', documentation: 'Declarative lesson derived from Evidence or Experience.' },
  { name: 'Commitment', category: 'concept_type', detail: 'kip://profiles/cognitive-memory@2.0.0', documentation: 'Prospective memory artifact for an obligation, promise, reminder, follow-up, or intended future action.' },
  { name: 'Skill', category: 'concept_type', detail: 'kip://profiles/cognitive-memory@2.0.0', documentation: 'Stable Skill identity, display state and current lifecycle cache (`proposed` -> `trialed` -> `adopted` -> `revoked`).' },
  { name: 'SkillRevision', category: 'concept_type', detail: 'kip://profiles/cognitive-memory@2.0.0', documentation: 'Immutable behavior of a stable Skill bound by `behavior_digest` and `task_family`.' },
  { name: 'SleepTask', category: 'concept_type', detail: 'kip://profiles/cognitive-memory@2.0.0', documentation: 'Durable maintenance work item for a Brain maintenance process.' },
  { name: 'Watch', category: 'concept_type', detail: 'kip://profiles/cognitive-memory@2.0.0', documentation: 'Durable attention state evaluated against committed changes (delta) or silence before `due_at`. Firing grants nothing.' },
  { name: 'SelfModel', category: 'concept_type', detail: 'kip://profiles/cognitive-memory@2.0.0', documentation: 'Derived cognition describing the Brain/agent model of its identity, capabilities, limitations, and goals.' },
  { name: 'WorkingState', category: 'concept_type', detail: 'kip://profiles/cognitive-memory@2.0.0', documentation: 'Derived, versioned digest of what matters now stamped with `basis_seq`.' },
  // Concept types (general@1.0.0)
  { name: 'Place', category: 'concept_type', detail: 'kip://domains/general@1.0.0', documentation: 'A named geographic location: a city, a region, a country, a venue.' },
  { name: 'Organization', category: 'concept_type', detail: 'kip://domains/general@1.0.0', documentation: 'A company, institution, team or community.' },
  { name: 'Topic', category: 'concept_type', detail: 'kip://domains/general@1.0.0', documentation: 'A subject of interest or expertise.' },
  // Predicates
  { name: 'prefers', category: 'predicate', detail: 'Person -> Concept (functional_by object_type)', documentation: 'Subject prefers the object over other options of the same Concept Type lineage. Newer preference succeeds older within one kind.' },
  { name: 'caused_by', category: 'predicate', detail: 'ExperienceStep -> ExperienceStep', documentation: 'Effect-to-cause semantic claim between ExperienceSteps (truth-sensitive Proposition + Assertion).' },
  { name: 'same_as', category: 'predicate', detail: 'Concept -> Concept', documentation: 'Unverified identity claim feeding identity review; never auto-merges Concepts.' },
  { name: 'lives_in', category: 'predicate', detail: 'Person -> Place (functional)', documentation: 'Primary place of residence. A move is one new Assertion; temporal succession ends the older residence.' },
  { name: 'located_in', category: 'predicate', detail: 'Place -> Place (functional)', documentation: 'The smaller place lies within the larger one.' },
  { name: 'works_for', category: 'predicate', detail: 'Person -> Organization', documentation: 'Subject works for the organization (multi-valued).' },
  { name: 'member_of', category: 'predicate', detail: 'Person -> Organization', documentation: 'Subject belongs to the organization, team, or community.' },
  { name: 'knows', category: 'predicate', detail: 'Person -> Person', documentation: 'Subject is acquainted with the other person (directed).' },
  { name: 'timezone', category: 'predicate', detail: 'Person -> string (functional)', documentation: 'Current timezone as an IANA name or UTC offset string.' },
  { name: 'speaks', category: 'predicate', detail: 'Person -> string', documentation: 'Language the subject speaks as a BCP 47 tag.' },
  { name: 'interested_in', category: 'predicate', detail: 'Person -> Topic', documentation: 'Subject has an interest in the topic.' },
  // Facets (cognitive-memory@2.0.0)
  { name: 'MnemonicState', category: 'facet', detail: 'Facet on Concept', documentation: 'Mutable mnemonic state (`memory_strength`, `salience`, `utility`, `last_metabolized_at`, `strength_policy`; computed `effective_strength`).' },
  { name: 'GradingState', category: 'facet', detail: 'Computed read-only Facet on Skill', documentation: 'Computed view of the Skill EvaluationRecord: independent attempt counts, never raw observations.' },
  { name: 'OutcomeRecord', category: 'facet', detail: 'Facet on Evidence', documentation: 'Instrumented consequence record linked to an attempt and `action_gate` decision.' },
  { name: 'DecisionRecord', category: 'facet', detail: 'Facet on Activity', documentation: 'Immutable record distinguishing retrieved items from what actually influenced a decision.' },
  { name: 'DependencyBasis', category: 'facet', detail: 'Facet on Activity', documentation: 'Provenance and projection basis pins used to compute `_system.dependency_validity`.' },
  { name: 'AttemptRecord', category: 'facet', detail: 'Facet on Activity', documentation: 'Immutable record of an independent Skill execution attempt (Validated Learning §2).' },
  { name: 'TrialRecord', category: 'facet', detail: 'Facet on Activity', documentation: 'Immutable record defining a comparable Skill trial (Validated Learning §4).' },
  { name: 'EvaluationRecord', category: 'facet', detail: 'Facet on Activity', documentation: 'Replayable Skill evaluation record backing `GradingState` and lifecycle standing (Validated Learning §4).' },
  { name: 'WatchState', category: 'facet', detail: 'Facet on Watch', documentation: 'Durable Watch evaluation and firing state (Brain Runtime §2).' },
  { name: 'LeaseState', category: 'facet', detail: 'Facet on SleepTask', documentation: 'Durable worker lease and fencing state (Brain Runtime §3).' },
  { name: 'CompressionRecord', category: 'facet', detail: 'Facet on Activity', documentation: 'Audit record of bounded memory compression or summarization (Profile §10.1).' },
  { name: 'RecallCoverage', category: 'facet', detail: 'Facet on Activity', documentation: 'Declared per-channel recall coverage and completeness record (Profile §20.2).' },
  { name: 'MemoryScope', category: 'facet', detail: 'Facet on Concept | Assertion | Evidence | Activity', documentation: 'Task/context scope metadata without replacing Governance ownership.' },
  { name: 'RecordingRepair', category: 'facet', detail: 'Facet on Activity', documentation: 'Audited repair of a misrecorded extraction without forging actor withdrawal.' },
  { name: 'ProcedureAssessment', category: 'facet', detail: 'Facet on Activity', documentation: 'Applicability assessment of a Skill; never promotes or authorizes a procedure (Validated Learning §5).' },
  { name: 'RestoreReport', category: 'facet', detail: 'Facet on Activity', documentation: 'Audit report recording Capsule import mapping and outcomes (Capsule Specification §41.7).' },
  // Structural fields (Core + cognitive-memory@2.0.0)
  { name: 'evidence', category: 'structural_field', detail: 'Core structural field', documentation: 'Links an Assertion to supporting or challenging Evidence (`{role: "support" | "challenge"}`).' },
  { name: 'experienced_by', category: 'structural_field', detail: 'Experience -> Person', documentation: 'Primary semantic actor who experienced the trajectory.' },
  { name: 'has_step', category: 'structural_field', detail: 'Experience -> ExperienceStep (ordered)', documentation: 'Ordered Experience trajectory membership.' },
  { name: 'involves', category: 'structural_field', detail: 'Event | Experience -> Concept', documentation: 'Contextual participation without claiming stronger domain semantics.' },
  { name: 'mentions', category: 'structural_field', detail: 'Event | Experience | Insight -> Concept', documentation: 'Retrieval/context mention without a stronger semantic claim.' },
  { name: 'derived_from', category: 'structural_field', detail: 'memory product -> any element (computed, read-only)', documentation: 'Computed: inputs of every terminal Activity whose outputs include this artifact.' },
  { name: 'compiled_from', category: 'structural_field', detail: 'Skill | SkillRevision -> Experience (computed, read-only)', documentation: 'Computed: Experience inputs of the compilation Activity that produced this Skill or SkillRevision.' },
  { name: 'compiled_by', category: 'structural_field', detail: 'Skill | SkillRevision -> Activity (computed, read-only)', documentation: 'Computed: compilation Activity that produced this Skill or SkillRevision.' },
  { name: 'consolidated_to', category: 'structural_field', detail: 'Event | Experience -> Concept (computed, read-only)', documentation: 'Computed: outputs of consolidation Activities that took this Event or Experience as input.' },
  { name: 'committed_to', category: 'structural_field', detail: 'Commitment -> Person', documentation: 'Semantic maker/owner of a Commitment.' },
  { name: 'owed_to', category: 'structural_field', detail: 'Commitment -> Person', documentation: 'Beneficiary/counterparty of a Commitment.' },
  { name: 'assigned_to', category: 'structural_field', detail: 'SleepTask | Watch -> Concept', documentation: 'Semantic SleepTask/Watch assignment; never Governance permission.' },
  { name: 'watches', category: 'structural_field', detail: 'Watch -> any element', documentation: 'The cognition a Watch observes. Topology only; claims nothing about it.' },
  { name: 'about', category: 'structural_field', detail: 'memory product -> Concept', documentation: 'Generic topical Profile relation; prefer domain predicates when semantic relation matters epistemically.' },
  { name: 'current_revision', category: 'structural_field', detail: 'Skill -> SkillRevision', documentation: 'Stable identity to immutable behavior revision link.' },
  { name: 'revision_of', category: 'structural_field', detail: 'SkillRevision -> Skill', documentation: 'Immutable behavior revision back-link to its stable Skill identity.' },
  { name: 'current_trial', category: 'structural_field', detail: 'Skill -> Activity', documentation: 'Selects the `trial_open` Activity carrying the Skill TrialRecord.' },
  { name: 'current_evaluation', category: 'structural_field', detail: 'Skill -> Activity', documentation: 'Selects the `lifecycle_verdict` Activity carrying the Skill EvaluationRecord.' }
]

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
  SEARCH: 'Associative retrieval grounding primitive (`LIMIT` required; score != confidence; forbidden inside `NOT` or mutation `WHERE`).',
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
  if (KEYWORD_DOCS[upper]) {
    return {
      name: upper,
      category: 'keyword',
      detail: 'KIP 2.0 keyword',
      documentation: KEYWORD_DOCS[upper]!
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
  if (AGGREGATES.has(upper)) {
    return {
      name: upper,
      category: 'aggregate',
      detail: 'KIP 2.0 aggregate function',
      documentation: `KQL aggregate function \`${upper}(...)\` (supports \`DISTINCT\`).`
    }
  }
  return null
}

export function completionContext(linePrefix: string): {
  inString: boolean
  prefix: string
} {
  const quoteCount = (linePrefix.match(/(?<!\\)"/g) ?? []).length
  const inString = quoteCount % 2 === 1
  const match = inString
    ? linePrefix.match(/"([^"]*)$/)
    : linePrefix.match(/([?:][A-Za-z0-9_]*|[A-Za-z_][A-Za-z0-9_]*)$/)
  return { inString, prefix: match ? match[1]! : '' }
}

export function collectCompletions(
  source: string,
  prefix: string,
  inString: boolean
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

  for (const kw of KEYWORDS.keys()) {
    if (!lowerPrefix || kw.toLowerCase().startsWith(lowerPrefix)) {
      results.push({
        name: kw,
        category: 'keyword',
        detail: 'KIP 2.0 keyword',
        documentation: KEYWORD_DOCS[kw] ?? `KIP 2.0 keyword \`${kw}\`.`
      })
    }
  }
  for (const fn of FUNCTIONS) {
    if (!lowerPrefix || fn.toLowerCase().startsWith(lowerPrefix)) {
      results.push({
        name: fn,
        category: 'function',
        detail: 'KIP 2.0 function',
        documentation: `Built-in function \`${fn}(...)\`.`
      })
    }
  }
  for (const agg of AGGREGATES) {
    if (!lowerPrefix || agg.toLowerCase().startsWith(lowerPrefix)) {
      results.push({
        name: agg,
        category: 'aggregate',
        detail: 'KIP 2.0 aggregate',
        documentation: `Aggregate function \`${agg}(...)\`.`
      })
    }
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

export function computeQuickFixes(
  source: string,
  diagnostics: KipDiagnostic[],
  nowIso = new Date().toISOString()
): QuickFixEdit[] {
  const targets = diagnostics.filter((d) => d.code === 'KIP_2103')
  if (targets.length === 0) return []

  const lines = source.split('\n')
  const tokens = tokenize(source)
  const fixes: QuickFixEdit[] = []

  for (const diag of targets) {
    let closeIdx = -1
    for (let i = 0; i < tokens.length; i++) {
      const tok = tokens[i]!
      if (
        tok.type === TokenType.RBrace &&
        tok.line === diag.range.end.line &&
        tok.column <= diag.range.end.column
      ) {
        closeIdx = i
      }
    }
    if (closeIdx === -1) continue

    const closeTok = tokens[closeIdx]!
    let prevTok = null
    for (let i = closeIdx - 1; i >= 0; i--) {
      const tok = tokens[i]!
      if (
        tok.type === TokenType.Whitespace ||
        tok.type === TokenType.Newline ||
        tok.type === TokenType.Comment
      ) {
        continue
      }
      prevTok = tok
      break
    }
    if (!prevTok) continue

    const needsComma =
      prevTok.type !== TokenType.LBrace && prevTok.type !== TokenType.Comma
    const multiline = prevTok.line < closeTok.line
    const insertLine = prevTok.line
    const insertCol = prevTok.column + prevTok.value.length

    let insertText: string
    if (multiline) {
      const indent = (lines[prevTok.line] ?? '').match(/^[ \t]*/)?.[0] ?? '  '
      insertText = `${needsComma ? ',' : ''}\n${indent}at: "${nowIso}"`
    } else {
      const sep = prevTok.type === TokenType.LBrace ? '' : needsComma ? ', ' : ' '
      insertText = `${sep}at: "${nowIso}"`
    }

    fixes.push({
      title: 'Add explicit `at` timestamp to ASSERT',
      code: 'KIP_2103',
      line: insertLine,
      column: insertCol,
      insertText
    })
  }
  return fixes
}
