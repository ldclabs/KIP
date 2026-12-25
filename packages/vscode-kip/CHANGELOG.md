# Changelog

All notable changes to the **KIP Language** extension are documented here.

## 2.6.0

Bundles `@ldclabs/kip-lang` 2.6.0.

- Recognize the partition argument of `BELIEF SLOT` and
  `functional_by: "object_kind"`, and add `Choice` to the standard vocabulary.

## 2.5.0

Bundles `@ldclabs/kip-lang` 2.5.0.

- Add completions and hover documentation for the standard memory and
  general-domain vocabulary. Completions also include variables and parameters
  from the current document.
- Suggest filter functions inside `FILTER`, aggregates in the `FIND`
  projection and update functions in `UPDATE` assignments, including a
  second `SET` block.
- Show statements and nested mutation clauses in the document outline.
- Add a quick fix for `KIP_2103` that inserts `at: :observed_at` into the
  diagnosed `ASSERT`. The host supplies the source timestamp when executing it.

## 2.4.3

- Formatting and folding apply the same input budget as diagnostics.
- Query diagnostics flag out-of-scope variables, invalid aggregate sort keys
  and filter calls with missing or extra arguments.

## 2.4.2

Bundles `@ldclabs/kip-lang` 2.4.2. The version follows the bundled toolkit;
there is no 2.4.1 of the extension.

### Fixed

- **Format on save no longer flips a one-line block that has a comment after
  it.** `SET FIELDS {name: "x"} // note` was expanded on one save and collapsed
  on the next, because the trailing comment was counted as inside the block.

### Changed

- `DEFINE` diagnostics are stricter (toolkit 2.4.1, Spec §20.16): a draft
  Predicate or Concept Type that declares a member the draft vocabulary does
  not allow — `required` fields, `value_schema`, `identity`, Facets, Structural
  Fields, or `functional_by` without a declared Concept object — is reported
  with `KIP_2001`.

## 2.4.0

Bundles `@ldclabs/kip-lang` 2.4.0.

- Highlight `DEFINE` (draft vocabulary, Spec §20.16) and the KQL Search Pattern;
  stop highlighting the removed `COGNITION` search kind; fold `DEFINE` blocks.
- Diagnostics from the bundled toolkit: `DEFINE` and Search Pattern errors, the
  `KIP_2103` start-key hint, and static checks of time literals, ASSERT
  `context` and draft-vocabulary declarations.

## 2.3.1

Bundles `@ldclabs/kip-lang` 2.3.1, including the 2.3.0 `VERIFY` target
simplification and the cognitive-consistency revision's portable numeric
contract.

### Changed

- `VERIFY` accepts `CAPSULE`, `SCHEMA PACKAGE` or `RECEIPT`; the undefined
  `BLOB` and `CHECKPOINT` targets now report diagnostics.

### Fixed

- Diagnostics reject integer-valued numbers outside ±9007199254740991 in every
  spelling, non-finite values and nonzero underflow before they can be rounded
  or collapsed by the executable AST.
- Diagnostics reject writes to the engine-maintained `merged_into` identity
  repair pointer.

## 2.2.0

Bundles `@ldclabs/kip-lang` 2.2.0, the 2.0-draft syntax convergence: the
single `TRANSITION` lifecycle statement, `EXPECT VERSION` as the trailing
guard with version planes, `AS OF SEQ` as the only history axis, and the
removal of `SNAPSHOT`, `DESCRIBE EXECUTION CONTEXT` and `DESCRIBE PROJECTION
CAPABILITY`. Files written in the 2.x lifecycle syntax now report diagnostics
instead of formatting.

### Changed

- Highlighting drops `RETRACT`, `SUPERSEDE`, `CORRECT`, `ARCHIVE`,
  `TOMBSTONE`, `TX`, `STATE`, `EXECUTION`, `CONTEXT`, `CAPABILITY`,
  `PROJECTION` and the `EXPECT STATE` guard; adds `AT` (`DESCRIBE SNAPSHOT AT
  TIME :t`). `SNAPSHOT` stays as a secondary keyword for `DESCRIBE SNAPSHOT`.

## 2.1.0

Bundles `@ldclabs/kip-lang` 2.1.0, which adds the two new statements from the
current 2.0-draft revision — `PURGE PAYLOAD` (Spec §60.6) and
`LIST DEPENDENTS` (Spec §63.5) — so they parse, format, and diagnose instead
of erroring in the editor.

### Added

- Highlighting for the new keywords `PAYLOAD`, `DEPENDENTS`, and `DEPTH`.

## 2.0.1

Bundles `@ldclabs/kip-lang` 2.0.2, whose formatter no longer rewrites what a
filter means — this extension formats on save, so that fix only reaches an
editor through a new build.

### Fixed

- **An unterminated string no longer colors the rest of the file.** The
  TextMate rule ended only at a closing quote, and a `begin`/`end` rule spans
  lines, so one stray `"` turned everything below it into string scope. A KIP
  string never crosses a newline — the lexer closes it there, and an escaped
  newline is invalid JSON either way — so the rule now ends at end-of-line too,
  matching the lexer the diagnostics in the same window already use.
- **Folding no longer counts braces inside strings and comments.** The fallback
  used when a document does not parse scanned raw characters, so
  `{name: "a { b"}` or `// close the } later` shifted every marker after it.
  It reads the lexer's tokens now — and that fallback runs exactly while a
  command is half-typed, which is when a stray brace is most likely.
- **Brackets no longer auto-close inside strings and comments**, where a
  closing character is text rather than structure.

### Added

- Diagnostics apply the protocol's parser budgets (`KIP_4002`). Without them
  the editor reported a clean file that every KIP engine refuses on size or
  nesting.

## 2.0.0

Targets KIP specification revision `2.0-draft`, tracking `@ldclabs/kip-lang`
2.0.0. KIP 2.0 command text is not backward compatible with the 1.0 grammar the
0.x line highlighted, so `.kip` files written for 0.x will report diagnostics.

Marked **preview** while the specification revision is a draft.

### Added

- Full KIP 2.0 syntax highlighting: every KQL, KML and META keyword, the
  multi-word clause heads (`SET FIELDS`, `UNSET STRUCTURAL`, `AS OF`,
  `WITH EPISTEMIC`, `BY IDEMPOTENCY KEY`, …), `?variable` and `:parameter`
  operands, and the registered filter/update functions.
- Diagnostics now reject any command that parses but cannot lower to the
  executable AST, reported with its KIP error code.
- `kip.format.sortAttributes` — alphabetize keys inside `SET ATTRIBUTES` when
  formatting. Blocks holding a comment keep author order.
- Declares `capabilities.untrustedWorkspaces` and `virtualWorkspaces`, so the
  extension stays active in Restricted Mode and on virtual file systems.

### Changed

- `@ldclabs/kip-lang` is bundled by esbuild rather than resolved at runtime;
  the extension ships with no runtime dependencies.
- Production builds are minified and ship without source maps.
- Indentation and folding rules handle block headers that contain strings
  (`SET FACET "MnemonicState" {`), and spaced object keys stay uncolored.

## 0.2.2 and earlier

Highlighted the KIP 1.0 command-text surface. See the git history.
