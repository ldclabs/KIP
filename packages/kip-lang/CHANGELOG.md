# Changelog

All notable changes to `@ldclabs/kip-lang` are documented here.

## 2.6.0

- `BELIEF SLOT` accepts a third argument that selects `functional_by`
  partitions: `?slot BELIEF SLOT (?s, "prefers", "color_scheme")`. The
  executable AST carries it as an optional `partition` on `BeliefSlot`, omitted
  for the two-argument form.
- `DEFINE PREDICATE` accepts `functional_by: "object_kind"`. Diagnostics check
  that `include_historical`, `include_hypothetical` and `include_imported` in
  `WITH EPISTEMIC` are booleans.
- Add `buildEntityStructureQuery`, `buildUpsertConceptOperation` and
  `buildDefineOperation`, with their entries in `HOT_PATH_TOOL_SCHEMAS`.
- **Changed result shape:** `buildEntityBriefingQuery` returns `(?p, ?belief)`
  with one row per Proposition, ordered by the Proposition's creation time. It
  no longer returns the Assertion column.
- `MemorySession` builds the host operations `stage` and `status`, snapshots
  retained `open_captures` timestamps for unanswered inline-staged mutations,
  and accepts `recall` with `mode: "resume"` without `query` or `target_ref`
  for deterministic, model-free session-start briefings (`KIP2-MIF-022`).

## 2.5.0

- `MemorySession` now builds `observe`, `revise`, `feedback` and `forget`
  requests alongside `recall`. Mutation requests derive a stable idempotency
  key from the operation, Space, scope and input. Hosts can also call
  `deriveIdempotencyKey`, `validateSourceCapture` and `assertValidDigest`
  directly.
- Add `buildAssertOperation`, `buildEntityBriefingQuery` and
  `buildBeliefSlotQuery` for hosts that submit executable AST operations.
  The entity briefing reads incoming and outgoing Propositions with their
  final belief status, including Propositions with no visible Assertion.
  `HOT_PATH_TOOL_SCHEMAS` describes the three builders' inputs.
- `parse` and `diagnose` now enforce the 256 KiB UTF-8 input limit and the
  nesting limit of 64 by default. On overflow, `parse` throws a
  `KipSyntaxError` with code `KIP_4002` and `diagnose` returns that code
  in a diagnostic. Both accept `{ enforceBudget: false }` for hosts that
  apply their own limits.
- Reject KQL-only search, belief projections and predicate paths when lowering
  mutation or Capsule export selections. Parsing a preceding statement no
  longer changes how a subsequent `MATCH` is parsed.
- Export `FILTER_FUNCTIONS` and `UPDATE_FUNCTIONS` for context-aware completion.

## 2.4.3

- Preserve `DISTINCT` on aggregate sort keys in the executable AST. Diagnostics
  now check grouping keys, filter argument counts, and variable scope across
  `NOT`, `OPTIONAL` and `UNION`. The explanation level in `WITH EPISTEMIC`
  accepts `none`, `summary` or `ledger`.
- Reject unresolved mutation handles, duplicate nested object keys, unpaired
  Unicode surrogates and updates to an Assertion's Evidence citations. Match
  objects preserve every field name as an own data property.
- Formatting reuses the tokens and syntax tree from diagnostics and preserves
  JSON escapes in quoted keys. Input budgets count UTF-8 bytes.
- `MemorySession` checks stored references and recall arguments against the
  Memory Interface's string, time and collection limits.

## 2.4.2

No syntax or executable-AST change.

- Fix: formatting is idempotent for a one-line block followed by a comment on
  the same line (`SET FIELDS {name: "x"} // note`). The comment was counted as
  inside the block, which expanded it on one pass and collapsed it on the next.

## 2.4.1

Tracks the draft-vocabulary clarifications of the 2.0 draft (Spec §20.16). No
syntax or executable-AST change; only `DEFINE` diagnostics are stricter.

- `DEFINE` bodies are checked against the members §20.16 allows (`KIP_2001`):
  both kinds need a string `description`; a draft Predicate declares only
  `subject`, `object`, `functional`, `functional_by`, `open_world`, `complete`,
  `boolean_completeness` and `temporal_conflict`; a draft Concept Type declares
  only `description` and `attributes: {open, fields}`, each field only `type`
  (a baseline type of §9.2: `string`, `number`, `boolean`, `null`) and
  `description`. `required` in any form, `value_schema`, `identity`, Facets and
  Structural Fields are refused, as is `functional_by` without a declared
  Concept object. Parameters are left to the engine, which binds them first.
- The conformance oracles gain `effectiveStrength` (the standard
  `kip:strength-half-life-30d` policy, Profile §6.1), `supersessionCompatible`
  (§14.2), a paging attention cursor ordered by `(raised_seq, ref)` and
  `commitmentReviewKey` (Memory Interface §4, Profile §17) and `schemaReviewKey`
  (`review_schema:<kind>:<exact symbol ref>`, Spec §20.16, Profile §5.9);
  `routeRevision` reports `asserted_at_source` (`original` for a `misrecorded`
  replacement, `revision` otherwise; Memory Interface §4, Spec §57.8).
  `MemorySession` keeps treating the attention cursor as opaque.

## 2.4.0

Tracks the memory-brain revision of the 2.0 draft. Consumers that switch
exhaustively over the syntax or executable AST gain new members (`DefineStatement`,
`SearchPattern`, the `Define` clause and the `Search` where-clause), and the removed
`SEARCH COGNITION` no longer parses.

- Add `DEFINE PREDICATE` / `DEFINE CONCEPT TYPE` (Spec §20.16): parsed as a
  standalone KML statement, lowered to a single `Define` clause, rejected inside
  `MUTATE`.
- Add the KQL Search Pattern `?x SEARCH <KIND> <term> ... LIMIT <k>` (Spec §43.8),
  lowered to a `Search` where-clause; `LIMIT` is required, and the pattern is
  rejected inside `NOT` and in mutation/export selections.
- Remove the undefined `SEARCH COGNITION` kind (breaking for text that used it).
- Export `parseTimePoint` for `valid_time` endpoints that may be time bounds
  (`{earliest, latest}`, Spec §25.5).
- Schema IDs return to the stable `urn:kip:2.0:schema:*` form; the memory package
  is `cognitive-memory@2.0.0` and draft packages are no longer retained.
- Add the `KIP_2103` info diagnostic: an `ASSERT` that cites evidence without
  `at` or a written `valid.from` takes the transaction time as its start key
  (Spec §13.2, §25.4); a claim recorded later than it was made should carry `at`.
  A literal `valid` with only `until` or with `from: null` sets no start and is
  flagged, as is `at: null`; a `valid` parameter is not. `KIP_2102` remains the
  unbound-`MUTATE`-handle error.
- Add scoped ASSERT context with deterministic context_refs lowering; a literal
  `context` must be an array of references (`KIP_2001`).
- `context_refs` is immutable Assertion payload: `UPDATE` cannot rewrite it.
- The immutable-Assertion refusals no longer point every change at
  `SUPERSEDING`: a changed world is a new Assertion (temporal succession, Spec
  §25.4), and supersession is only for an Assertion that was wrong (§14.2).
- Check time literals statically (`KIP_2001`): `ASSERT at`, Core Timestamp
  fields wherever they are written (`asserted_at`, `observed_at`, `started_at`,
  `ended_at`, `expires_at` — in `SET FIELDS`, Facets, a `TRANSITION` finalize
  and `SET RETENTION`), `FOR TIME` and `DESCRIBE SNAPSHOT AT TIME` must be
  strict UTC millisecond strings on a real calendar date; `null` is accepted
  only where the field admits it (`started_at`, `ended_at`, `expires_at`).
  `valid` / `valid_time` is an object with only `from` and `until`, each an
  instant, a `{earliest, latest}` time bound (non-empty, `earliest <= latest`)
  or null. Parameters stay unchecked.
- Check `DEFINE` against Spec §20.15–§20.16 (`KIP_2001`): no `open_world: false`
  or `complete: true`; `functional_by` is `"object_type"`, never with
  `functional: true`, and its object is Concepts (`concept_types` or
  `{kinds: ["Concept"]}`, never `literal_types` or another kind); a draft
  Concept Type declares a description, open attributes, and no required
  fields, Facets or Structural Fields.
- Export strict `parseTimestamp` and host-side `MemorySession` receipt
  bookkeeping. `MemorySession.recall` takes the full recall input, including
  `mode: "attention"`, `attention_cursor`, `time` and `detail`, requires a
  query, a target or attention mode, and rejects a malformed `valid_at`,
  `as_of_seq` or `attention_cursor` before it leaves the host. The session keeps the host's attention
  cursor (`acknowledgeAttention`) across restarts and supplies it to attention
  and resume recalls (Memory Interface §4).
- Test selection dependencies, source causality, recording repair, prospective
  enrollment, receiver fencing, scoped recall and rebuildable memory views.
- These changes do not implement or certify a production Nexus/Brain.

## 2.3.1

Tracks the cognitive-consistency revision of the 2.0 draft: executable values
and signed/hashed JSON artifacts now share one portable numeric domain, and
JSON binding fails before ambiguous input can acquire meaning.

### Added

- `parseCanonicalJson(text)` rejects duplicate decoded keys, invalid Unicode,
  trailing content, numeric loss, overflow and nonzero underflow before an
  artifact is bound or hashed.
- `canonicalize(value)` emits RFC 8785/JCS serialization under the same
  `kip-jcs-safe-v1` numeric restriction and rejects values JSON would silently
  erase or replace.

### Fixed

- Lowering rejects integer-valued numbers outside the portable exact range
  (including exponent and fraction spellings), non-finite numbers and nonzero
  underflow instead of silently changing their value. This tightens the prior
  draft's i64/u64 acceptance; larger exact values must use a Schema-defined
  string/value object.
- JSON object lowering preserves `__proto__` as an ordinary own data property.
- Cognitive mutations cannot write the engine-maintained `merged_into` identity
  repair pointer.


## 2.3.0

Tracks the 2.0-draft simplification: `VERIFY` takes `CAPSULE`, `SCHEMA
PACKAGE` or `RECEIPT` (Spec §69.1). `BLOB` and `CHECKPOINT` were never defined
beyond the grammar line that named them.

### Changed (breaking)

- `VERIFY BLOB` and `VERIFY CHECKPOINT` no longer parse; `VerifyTargetKind`
  loses both members and the exec AST's `Verify.target` no longer takes
  `Blob` / `Checkpoint`.

## 2.2.0

Tracks the 2.0-draft syntax convergence (Spec §35, §48.1, §51.2, §52.8,
§57, §63.3, §68): one lifecycle statement, one trailing guard position, one
history axis. Source text written for 2.x lifecycle statements no longer
parses; the exec AST changes shape for every consumer of `expect_version`.

### Changed (breaking)

- **`TRANSITION <target> TO "<state>" [BY <ref>] [SET FIELDS] [SET STRUCTURAL]
  [WHERE] [LIMIT] {EXPECT VERSION}` replaces `RETRACT ASSERTION`,
  `SUPERSEDE ASSERTION`, `CORRECT EVIDENCE`, `TRANSITION ACTIVITY`, `ARCHIVE`
  and `TOMBSTONE`.** The quoted state names the move; semantics check that the
  state exists (KIP_2001), that `BY` is present exactly for `superseded` /
  `corrected`, and that `SET FIELDS` / `SET STRUCTURAL` appear only on
  Activity states. `ASSERT ... SUPERSEDING :old` now desugars to
  `TRANSITION :old TO "superseded" BY <new assertion>`.
- **`EXPECT STATE` is gone.** The engine validates the current lifecycle state
  itself (`InvalidLifecycleTransition`), so the guard carried no information.
- **`EXPECT VERSION` is always the trailing clause** — after `WHERE` and
  `LIMIT`, after `UPSERT`'s closing brace, after `ENSURE PROPOSITION`'s tuple —
  and gains version planes: `EXPECT VERSION :v [OF ATTRIBUTES | STRUCTURAL |
  RETENTION | FACET "X"]`, repeatable one guard per plane. `UPDATE ?x EXPECT
  VERSION :v SET ...` and `UPSERT CONCEPT ?x { ... EXPECT VERSION :v ... }`
  no longer parse. Exec AST: every `expect_version: ExpectVersion | null`
  field became `expect_versions: ExpectVersion[]`, and `ExpectVersion` gained
  `plane` (`'Attributes' | 'Structural' | 'Retention' | { Facet } | null`).
  Lowering rejects a repeated plane.
- **`AS OF SEQ` is the only history axis.** `AS OF TX` and `AS OF TIME` are
  removed from KQL, META and EXPORT; resolve a transaction id through
  `DESCRIBE TRANSACTION`, an instant through `DESCRIBE SNAPSHOT AT TIME :t`.
  Exec AST `AsOf` is now `{ Seq }` only.
- **META:** `SNAPSHOT` (the token statement), `DESCRIBE EXECUTION CONTEXT` and
  `DESCRIBE PROJECTION CAPABILITY` are removed — `DESCRIBE PRIMER` /
  `DESCRIBE CAPABILITIES` carry that information. `DESCRIBE SNAPSHOT` takes
  `[AS OF SEQ :s | AT TIME :t]`; `DescribeStatement` gains `atTime`.
- Tokens removed: `TX`, `RETRACT`, `SUPERSEDE`, `CORRECT`, `ARCHIVE`,
  `TOMBSTONE`, `STATE`, `EXECUTION`, `CONTEXT`, `CAPABILITY`, `PROJECTION`.
  Token added: `AT`. Those words are ordinary identifiers again.
- Exported types: `TransitionStatement`, `VersionPlane`, `ExpectVersion`,
  `ExecVersionPlane`, `Transition` replace the removed per-statement types.
- `lower()` now throws on a `TRANSITION` that omits `BY` for `superseded` /
  `corrected`, adds `BY` to any other state, or finalizes fields / topology
  on a non-Activity state — Spec §52.5 calls these syntax errors, so they are
  part of the executability contract, not only editor diagnostics.

### Added

- The syntax-docs test's KML coverage map now keys `transition_statement` to
  the `TRANSITION ` marker and drops `snapshot_statement`; the EBNF header
  notes (KML 5 / 5a / 6a) describe the same decisions.

## 2.1.0

### Added

- **`PURGE PAYLOAD` (Spec §60.6).** Erases Evidence payload bytes while the
  element survives, so the statement takes no `REFERENCE POLICY` clause and
  demands the same exact `CONFIRM "PURGE"` literal as element purge. Parsed,
  formatted, lowered (`PurgePayload` exec command), and covered by the same
  unbounded-`WHERE` LIMIT warning as the rest of the removal ladder.
- **`LIST DEPENDENTS :id [DEPTH :n] [LIMIT :n] [CURSOR :c]` (Spec §63.5).**
  Bounded reverse provenance closure: the cognition derived from one element,
  reached through Activity `inputs → outputs`. The operand is required; the
  parser rejects a bare `LIST DEPENDENTS`.
- Exec AST: `ListCommand` gains `element` / `depth` (null for every other
  target) and `ListTarget` gains `Dependents`; wire consumers deserializing
  `ListCommand` must accept the two new fields.

## 2.0.2

### Fixed

- **The formatter no longer changes what a filter means.** `parsePrimary`
  unwraps `( ... )` and returns the inner node, so grouping is not in the AST;
  printing operators flat turned `A && (B || C)` into `A && B || C`, which
  reparses as `(A && B) || C`. `!(A && B)` became `!A && B`. The output still
  parsed and still lowered, so nothing downstream could notice — and
  `vscode-kip` formats on save. The formatter now restores minimal parentheses
  from the parser's own precedence chain, and adds none that default
  precedence already gives.
- **`checkBudget` no longer stops guarding after an unterminated string.** The
  lexer closes a string at a raw newline; the budget scan did not, so it stayed
  in string mode for the rest of the input and every later bracket went
  uncounted — `"` + newline + 200 `[` passed a guard that rejects 200 `[`. An
  escaped newline still continues the string, in both.
- **`EXPECT STATE` on `ARCHIVE` / `TOMBSTONE` was checked against the Assertion
  lifecycle registry**, so guarding an idempotent sweep with
  `EXPECT STATE "archived"` was reported as an error on a command the
  Specification admits. Those statements take any element, and Core registers
  no element-lifecycle vocabulary. The registry check moved to the statements
  whose target is an Assertion by construction — `RETRACT ASSERTION`, and now
  `SUPERSEDE ASSERTION`, which was unchecked.

### Added

- The unbounded-sweep warning (`KIP_4002`) now covers all six statements
  Spec §52.7 names, not just `FIND` and `UPDATE`: `RETRACT ASSERTION`,
  `SET RETENTION`, `ARCHIVE`, `TOMBSTONE` and `PURGE` were silent, which had it
  backwards — an over-broad `PURGE` is the one that cannot be undone.
- `role` on an `("evidence", ...)` citation is checked against the Core
  registry (`support` / `challenge` / `context`, Spec §20.13, §56.2), like
  `stance` and `mode` already were.
- `UPDATE ... SET FIELDS` values get the `[0, 1]` and Core-registry checks that
  `CREATE ASSERTION ... SET FIELDS` already got.

## 2.0.1

### Fixed

- Four commands this toolkit lowered and the reference grammar refuses, found
  by a differential oracle against `anda_kip`: an out-of-range integer literal
  was rounded to a double rather than refused, `EXPORT CAPSULE` accepted an
  empty selection, and `UPSERT CONCEPT` accepted both a missing `MATCH` and a
  `?variable` identity.

## 2.0.0

Targets KIP specification revision `2.0-draft`. This is a rewrite of the
language surface, not an increment: KIP 2.0 command text is not backward
compatible with the 1.0 grammar the 0.x line implemented.

### Added

- **Executable AST.** `lower` / `lowerAll` / `lowerStatement` turn a syntax
  tree into the closed `Command` AST an engine runs, rejecting what the
  grammar admits but the language does not with a KIP error code.
- **KQL 2.0**: the five Core element patterns (`CONCEPT`, `PROPOSITION`,
  `ASSERTION`, `EVIDENCE`, `ACTIVITY`), `STRUCTURAL` topology patterns,
  `BELIEF` / `BELIEF SLOT` projection patterns, the independent `AS OF`
  (`SEQ` / `TX`) and `FOR TIME` axes, `WITH EPISTEMIC`, multi-key `ORDER BY`,
  and `CURSOR` paging.
- **KML 2.0**: `MUTATE` transactions, `CREATE`/`UPSERT CONCEPT`,
  `ENSURE PROPOSITION`, the `ASSERT` sugar with `SUPERSEDING`,
  `CREATE EVIDENCE | ASSERTION | ACTIVITY`, generic `UPDATE`, the
  `RETRACT` / `SUPERSEDE` / `CORRECT` / `TRANSITION` lifecycle,
  `SET RETENTION`, `ARCHIVE`, `TOMBSTONE`, `PURGE ... CONFIRM "PURGE"`, and
  `MERGE CONCEPT`, with `EXPECT VERSION` / `EXPECT STATE` preconditions.
- **`UNSET STRUCTURAL`**, so every `SET` clause has its removal counterpart.
- **META 2.0**: every `DESCRIBE`, `LIST`, `SEARCH`, `VERIFY`, `VALIDATE`,
  `PREVIEW`, `HISTORY`, `CHANGES`, `SNAPSHOT` and `EXPORT CAPSULE` target.
- **`validateExecutable(program)`**, chained into `diagnose`, so the editor
  reports any statement that parses but cannot lower.
- **`checkBudget` / `checkBatchBudget`** (`KIP_4002`) matching `anda_kip`'s
  ceilings, so a command one engine refuses on size is refused by all.
- `KipSyntaxError` carrying KIP error codes; `PARSER_VERSION` and
  `KIP_SPEC_REVISION` exports.
- `src/` ships alongside `dist/`, so published source maps resolve.

### Changed

- Keywords are ASCII case-insensitive and **contextual, not reserved** — `by`,
  `mode`, `type`, `status` remain usable as object keys and dot-path steps.
- The parser enforces the canonical KQL trailing-clause order (`AS OF`,
  `FOR TIME`, `WITH EPISTEMIC`, `ORDER BY`, `LIMIT`, `CURSOR`) while still
  recovering from a mistake.
- Proposition subjects lower as Element references only; KML predicates and
  structural edges take an exact quoted name or a `:parameter`, never a
  `?variable`.
- Unbound `MUTATE` references (`KIP_2102`) are errors, not warnings.
- The formatter keeps a comment attached to the body clause it annotates.

## 0.4.0 and earlier

Implemented the KIP 1.0 command-text surface. See the git history.
