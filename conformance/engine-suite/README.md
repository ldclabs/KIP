# KIP 2.0 engine suite

The executable conformance cases for KIP 2.0 engines: plain data, one KIP command
per case — or, for a request-level contract, one batch of operations — each with
one expected result or one expected error code. A claim of a
conformance level (Specification §89) rests on running this suite against the
engine itself, together with the applicable vectors; a model or oracle run is
reported as a model.

```sh
node conformance/run.mjs --suite engine --list
node conformance/run.mjs --suite engine --adapter /absolute/path/to/adapter.mjs
```

## Provenance

The cases were written for, and verified by, both reference engines —
`anda_cognitive_nexus` (Rust) and `kip-do` (Cloudflare Durable Objects) — in
[anda-db](https://github.com/ldclabs/anda-db/tree/main/fixtures/kip-conformance-2.0).
They moved here so that the protocol repository owns its executable suite.
`manifest.json` records the source commit and every change made on import: the
package refs follow the single draft package `cognitive-memory@2.0.0`, one facet
listing follows the Profile's removal of `TrialState` and `DerivationState`, the
fixtures' preference options are typed `Option` through an inline package since
the Profile has no Preference type, and one boundary case expects `insufficient`
where an expired value used to be reported `rejected` (§14.3, §21.5). Both engines
then ran the suite of KIP `3251912` at anda-db `6a67d60`: 384 of its 388 cases
passed, and the four `DEFINE` cases were skipped because neither engine advertises
`draft_vocabulary`. At anda-db `e70e275` both engines ran the suite of KIP
`597db44` — 423 cases in 25 fixtures, including the draft vocabulary, supersession
scope and computed strength fixtures added since — and passed every case with none
skipped (kip-do under a Node shim; see `manifest.json`). At anda-db `985451b` both
ran the suite of KIP `11a82ec` — 431 cases in 26 fixtures, including
`ingest-batch.json` and its multi-operation cases — and again passed every case with
none skipped, kip-do in its workerd pool. `manifest.json` lists the revisions made
along the way. The `kip-lang` 2.4.3 integration ran the then-current 434 cases on
both the Rust Nexus and kip-do in workerd. Each passed 434 with zero skips.
The portable runner subsequently passed all 449 cases on both engines at
anda-db `e9c4959`, including the original 15 cases in `preview-and-search.json`. The 467-case run at that engine revision passed 465 on Rust and 462 on kip-do in workerd. Both engines missed the two literal-object search cases. kip-do also failed draft-symbol Capsule export and skipped two cases requiring Capsule import. `slot-and-control.json` then added 24 cases covering `Choice` / `object_kind` preference partitioning, 3-argument `BELIEF SLOT` partition selection, `WITH EPISTEMIC { include_imported: true }`, undominated frontier precedence, `basis.include`, the status of a slot whose candidates are all rejected, `Operation.ast`, and `language: "CONTROL"` operations (491 cases in 30 fixtures total).
At anda-db `9e5a067` both engines ran the suite of KIP `2c6f42d` (491 cases in 30
fixtures) in their own harnesses: the Rust Nexus passed all 491 cases, and kip-do
in workerd passed 489 and skipped the two cases requiring Capsule import.
`merged-value-precedence.json` adds 4 cases for §21.13 value-grouped
`kip:memory-default` precedence across merged Concepts, §47.3 canonical
deduplicated `BELIEF SLOT` `accepted_values`, and deciding-rule `prevailed_over`
attribution (495 cases in 31 fixtures total, all verified by both engines at
anda-db `01c8e47`: the Rust Nexus passes all 495, and kip-do in workerd passes
493 and skips the two cases requiring Capsule import).
`host-boundaries.json` adds 10 cases closing the remaining host-authenticated
engine boundaries (`EXPORT CAPSULE` `space_seq` invariance, cross-Principal
exposure-log erasure on `PURGE`, and a Principal holding only `propose_schema`
authorized for `DEFINE` while denied `promote_draft` and cognitive writes), and
`kip-do` implements `capsule_import` and `PREVIEW IMPORT CAPSULE` — bringing the
suite to 505 cases in 32 fixtures. At anda-db `9a43237` all 505 pass with zero
skips on both the Rust Nexus and `kip-do` in workerd.

## Case shape

```jsonc
{
  "name": "core-truth-neutrality",
  "description": "why these cases exist",
  "packages": [ /* extra Schema Package artifacts, installed and activated */ ],
  "principals": [ /* optional host Principals and Grants seeded before setup */ ],
  "setup":    [ "MUTATE { ... }" ],
  "cases": [
    {
      "name": "...",
      "principal": "kip:principal:...", // optional authenticated host Principal
      "command": "FIND(?x) WHERE { ... }",
      "params":  {"p": "..."},          // optional request parameters
      "envelope": {},                   // optional extra request members
      // or, in place of "command", one structured payload (Specification §73.2):
      // "language": "KQL", "ast": {...}              an executable AST
      // "language": "CONTROL", "control": {...}      a control-plane action
      // or a batch sent as one request, each entry in any of these forms:
      // "operations": [{"command": "...", "params": {...}}, ...]
      // with "envelope": {"execution": {"mode": "sequence"}, ...}
      "expect":  {"result": [...]},     // or {"error": "SchemaSymbolNotFound"}
      "ordered": false,                 // top-level array order is contractual
      "vectors": ["CORE-001"]           // parent-suite vectors this case pins
    }
  ]
}
```

The Cognitive Memory Profile is installed and activated for every fixture;
installing a fixture's own packages is a host decision, never a command. Cases
in one fixture share one Space and run in order.

A setup entry may also be `{command, params?, capture?}`. `capture` maps parameter
names to JSON Pointers in that command's raw flattened result, for example
`{"inference_basis": "/0/8", "inference_seq": "/0/8/snapshot_seq"}`. Captures are
local to the fixture and supplied to later setup commands and cases; explicit
`params` override them. A missing path fails setup before any dependent write.
This lets `world-time.json` pin actual Evidence IDs/versions and an actual
ProjectionBasis instead of inventing authorization or snapshot coordinates.
`mnemonic-strength.json` passes its strength-policy pin as a setup parameter, and
`conformance/update-digests.mjs` keeps that pin equal to the shipped artifact's
digest.

## Adapter

```js
export default {
  async describe() { /* {kind: 'engine'|'model', name, version, capabilities, control_actions?} */ },
  async resetSpace({ name, packages, principals }) { /* fresh isolated Space, Profile + packages + Grants active */ },
  async execute(request, options) { /* send the KIP request (under options?.principal when set); return the raw response envelope */ },
  async recordExposures({ entries, principal }) { /* host exposure recording; required of an engine that advertises exposure_log */ },
  elementIdTag(value) { /* optional: 'C' for a Concept id, ..., or null when not an id */ }
}
```

The runner sends each command as a single-operation request and a case's
`operations` as one multi-operation request, and flattens the answer: a
top-level error, else the first operation error in order, else the first
result (a missing command payload becomes `null`). A batch case
therefore passes only when every operation succeeded or the error it expects
came first; the durable effect of a batch is pinned by the one-command cases
after it. A success requires one result per submitted operation, each marked
`succeeded` or `no_effect`. A lost response, `outcome_unknown`, or incomplete
batch stops the run. The report counts a case as executed once its request
is sent. A write case can set `expect.operation_statuses` to an ordered array
of `succeeded` or `no_effect`, one per operation. This checks the effect even
when bindings use different KML summaries (§81.1). An explicit
`expect.result: null` still checks the payload for exact equality.
When a case expects `UnsupportedCapability`, that error satisfies its
assertion. Otherwise the runner reports a skip only when a capability required by
the case is absent from the list returned by `describe()` (or, for a `CONTROL`
operation when the adapter serves only a subset of actions under §67.4 / §73.2,
when `control.action` is absent from `describe().control_actions`). An unsupported
operation with no declared missing prerequisite fails the case.
For an envelope test with `expect.check_requires: true`, the prerequisite
itself is under test. The adapter must list its supported capabilities.
The case expects its usual result when all the requested boolean capabilities
are advertised, and exactly `UnsupportedCapability` when one is missing.
Either matching outcome passes.
A case that depends on an optional capability (§67.4) names it in
`envelope.requires`, including a case that only reads what an earlier optional
case created: an engine without the capability then skips the whole chain
instead of failing its later links.

## Normalization

Element ids are engine-assigned, so they are rewritten to `C:<1>`, `P:<2>`, …
in the order a **sorted-key** walk of the answer first reaches them — one
counter across every kind, so inside a change entry the element's own `id` is
numbered before anything under `refs`. Wall-clock timestamps, transaction ids,
content digests, authorization views and search scores are dropped. Everything
else is compared exactly; when `ordered` is false a top-level array is compared
as a multiset.

For an exact expectation with multiple rows containing ID placeholders, supply
a deterministic row order and set `ordered: true`. For a FIND, use `ORDER BY`
with enough stable, fixture-controlled values to break ties. The encounter
order then assigns the same placeholder to every reference to a given element
on both engines. Rows without placeholders can still be compared as a multiset.

Deployment-extensible answers may instead use `expect.result_contains`:
object members are matched recursively, an expected array requires a matching
actual row for each expected row, and scalar values must match exactly. Extra
members and rows are allowed. The policy introspection cases use this to require
`kip:memory-default` without fixing an engine's additional policy registry or
private thresholds, the draft-vocabulary cases use it for `DEFINE`'s result and the
listing of the draft package, whose environment version and extra rows are
engine-specific, and ordinary `expect.result` remains an exact comparison.

When documented bindings expose the same effect at different result paths,
`expect.result_contains_any` lists partial results. At least one must match.
The KML preview case checks for a predicted Concept creation in either binding's
change list. A case with `expect.error` can list equivalent codes in
`alternative_errors`. For a name-only UPSERT, a text parser can reject the
selector as `InvalidSyntax` before native identity validation sees it.

## Coverage

`vectors` names the parent-suite vectors a case pins, and only where someone has
read both and decided they test the same thing. Parent vectors with no case here
are specified in prose (`KIP-2.0-Conformance-Tests.md`) and remain obligations;
a runner reports them as not executed rather than passed.

## Pending fixtures

New contracts enter the draft together with a case here (Specification Status).
During the draft a fixture may carry `"status": "pending_engine"` and be listed
under `pending_engine` in `manifest.json`: it was written from the Specification
and the oracle cases, and no engine has verified it yet. The runner executes it
like any other fixture and names it in the report's `kip.org/evidence.pending_engine`,
so an engine's pass is new evidence rather than a re-run. The release requires
every fixture verified. The manifest lists pending fixtures and records the
engine revision that verified each addition.
A fixture whose every case depends on an optional capability names it in each
case's `envelope.requires`, so an engine without the capability skips it.
