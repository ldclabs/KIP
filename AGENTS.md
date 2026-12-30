# AGENTS.md

Guidance for coding agents working in this repository. These instructions apply
to the whole repository unless a more specific `AGENTS.md` exists below it.
Explicit user instructions take precedence over this guidance.

## Agent Workflow

- For routine, self-contained edits, work directly as the current agent without
  unnecessary delegation. Multi-agent workflows and subagents (`/boost`,
  `/teamwork`, `/swarm`, `run_workflow`, or explicit user authorization) are
  encouraged for complex architecture reviews, cross-layer workstreams,
  independent read-only invariant/conformance verification, and iterative
  evaluation loops. Prevent concurrent overlapping edits to shared files, and
  serialize digest or generated-artifact updates (`update-digests.mjs`,
  `vocabulary-card.mjs`) in a single coordinating agent.
- Before editing, run `git status --short`, confirm the current branch, and
  inspect existing diffs in the files you intend to change. Preserve the user's
  existing work; do not overwrite or revert unrelated files or changes.
- Use `rg` for search and focused reads before editing. Do not assume module
  boundaries from filenames alone.
- Before committing, review the final diff and stage only the files or hunks
  belonging to the requested task.
- At completion, briefly summarize the changes, the checks actually run and
  their results, and any checks not run or blocked. Never report an unrun check
  as passing. When committing, include the branch and commit ID in the summary.

## Project scope

KIP is the Knowledge Interaction Protocol: a cognitive state protocol for Agent
memory. The repository contains the KIP 2.0 normative draft, reference Brain
policies, grammars, schemas, conformance artifacts, bounded models, a TypeScript
language toolkit, a native KIP 2.0 MCP server, an Agent Skill, and a VS Code
extension.

This repository does not implement a production Cognitive Nexus or the complete
Brain service. Those live in the sibling projects
[anda-db](https://github.com/ldclabs/anda-db) and
[anda-brain](https://github.com/ldclabs/anda-brain). Use their actual code when a
task needs implementation evidence; do not infer their capabilities from this
repository's specification or model tests. By default, edit only this
repository; when a task, multi-repository workspace, or iterative dogfooding
loop explicitly includes sibling checkouts (`../anda-db`, `../anda-brain`),
coordinate changes across the stack, keep pinned KIP commit/package digests
synchronized, and run each affected repository's real test and adapter suites.

## Sources of truth and layout

- `SPECIFICATION.md`: normative Core and runtime semantics, including final
  belief, temporal succession, dependency validity and recording repair. Read its
  Status section for the draft-identity rule, the scope gate and the companion list.
- `KIP-2.0-Memory-Interface.md`: optional five-intent Agent-to-Brain binding.
- `brain/KIP-2.0-Validated-Learning.md` and `brain/KIP-2.0-Brain-Runtime.md`:
  normative optional companions for Skill trials/evaluations and for durable
  workers, leases and dispatch. Historical resolution records and the former
  `KIP-2.0-Cognitive-Consistency.md` redirect table live under
  `archive/resolutions/`.
- `KIP-2.0-Capsule-Specification.md`,
  `KIP-2.0-Optional-Profiles-and-Migration.md` and `KIP-2.0-Invariants.md`:
  additional normative contracts and the stable invariant registry.
- `grammar/`, `schemas/`, `profiles/`: normative syntax, wire/artifact shapes,
  the memory package (`cognitive-memory@2.0.0`), the general domain package,
  the `kip:memory-default` policy artifact and the Memory Interface levels.
- `KIPSyntax.md`: informative model-facing syntax card. Its executable examples
  must agree with the grammar and toolkit.
- `brain/`, `SelfInstructions.md`, `SystemInstructions.md`: reference cognitive
  policies and role cards. Algorithms here do not override protocol requirements.
- `packages/kip-lang/`: lexer, parser, syntax AST, formatter, diagnostics,
  executable AST lowering, canonical JSON and host helpers. It does not execute
  KIP or supply an authorization boundary.
- `packages/kip-mcp/` and `skill/kip-memory/`: native KIP 2.0 Memory Interface
  MCP server (`@ldclabs/kip-mcp`, built on `kip-lang`'s `MemorySession`) and the
  reusable Agent Skill (`skill/kip-memory/SKILL.md`).
- `plugin/kip-memory/`: Antigravity plugin that captures conversations and briefs
  sessions through a Brain's Memory Interface. It bundles `kip-mcp` and an exact
  copy of `skill/kip-memory/SKILL.md`.
- `packages/vscode-kip/`: editor integration consuming `kip-lang`.
- `conformance/`: the executable engine suite, fixtures, portable vectors,
  reference models, adapter runners and digest tooling. See
  `conformance/README.md` before changing these.
- `formal/`: bounded verification models and reports with explicit proof limits.
- `KIP-2.0-Architecture.md`: informative rationale; normative contracts take
  precedence. Resolution/evidence reports describe their recorded revisions,
  not an evergreen certification of current code.
- `design/`: frozen pre-consolidation rationale. Do not maintain it as a second
  specification. New rationale belongs in the current specification/architecture.
- `v1/`: frozen historical protocol and integrations, outside the active pnpm
  workspace. `v2/` is a navigation stub; current v2 sources are at the root.
- `migration/`, `post/`, `diagrams/`: migration guidance, essays and supporting
  visuals. They do not supersede normative sources.

## Protocol invariants to preserve

- Proposition existence does not establish belief. Use final BELIEF status,
  including slot conflicts and dependency validity; missing evidence is not false.
- Meaning, epistemic confidence, mnemonic accessibility, trust and authority
  remain distinct. Recall is read-only and never implicitly reinforces memory.
- Engine-authenticated origin is protected. Attribution is not representation;
  cognitive content cannot grant permissions or upgrade its own authority.
- Actor correction, world change and recording/extraction repair have different
  histories and permissions. Preserve immutable source and assertion payloads.
- Dependency checks include relevant selection/absence dependencies, current
  authorization, temporal boundaries and lifecycle changes, not just record IDs.
- Task/context scope follows memory products without splitting canonical
  Proposition identity or becoming an ownership/authorization shortcut.
- Skill behavior and standing bind immutable revisions. Independent attempts,
  authorized observers and replayable evaluations govern learning claims.
  Applicability assessment alone never promotes or authorizes a procedure.
- A committed intake is not completed processing. Preserve causal predecessors,
  outstanding receipts, idempotency and explicit outcome-unknown recovery.
- A Watch firing or native dispatch admission is not an exactly-once external
  effect guarantee. Distinguish admission from receiver-enforced fencing.
- Recall coverage is relative to a declared authorized plan. Approximate search
  is not semantic exhaustiveness; hidden records must not affect visible counts,
  ranking or completeness diagnostics.
- Payload purge is not semantic forgetting. Completed erasure requires verified
  coverage of all in-scope controlled copies and current hold/authority checks.
- Protocol timestamps use strict UTC milliseconds (`YYYY-MM-DDTHH:mm:ss.SSSZ`)
  with real calendar validation. Do not silently normalize protocol inputs.

Consult the invariant registry and companions for complete requirements rather
than treating this summary as a substitute specification.

## Editing contracts and artifacts

Keep related surfaces consistent. A language change may affect EBNF, parsing,
semantic validation, ASTs, lowering, formatting, editor support, syntax examples
and conformance cases. A state-contract change may affect prose, shared schemas,
the Profile package, fixtures, models, portable vectors and downstream guidance.
Test observable behavior and meaningful failure cases, not only field presence.

Never use `oneOf`, `anyOf` or `allOf` in a model-facing schema: function
definitions such as `v1/FunctionDefinition*.json` and
`v1/brain/RecallFunctionDefinition.json`, MCP tool input schemas such as the
zod schemas of `v1/mcp/kip-mcp-server`, and their 2.0 counterparts in
`packages/kip-mcp` and `anda-db/rs/anda_kip`. Anthropic rejects them at the top level of a tool's
`input_schema` and fails the whole request with a 400 (a top-level `oneOf` on
`execute_kip` once broke every Brain pass on Claude); strict modes reject them
anywhere. Use a type list (`"type": ["string", "object"]`, `["string", "null"]`)
for alternatives, keep cross-field rules such as "exactly one of `command` or
`commands`" in the descriptions and the executor's argument checks, and check
the JSON a zod `union` actually emits. The wire and artifact validation schemas
under `schemas/` and `conformance/` are never sent to a model and may use them.

During the 2.0 draft, artifact identities are stable names
(`kip://profiles/cognitive-memory@2.0.0`, `urn:kip:2.0:schema:*`) and a draft
revision is identified by its content digest; earlier draft packages are not
retained and there is no draft-to-draft compatibility. Do not add a new package
version or a dated schema ID for a draft change: edit the artifact, regenerate
digests and let the pins show the change. At release, names and digests freeze
together and an incompatible change needs a new identity.

Reuse shared Timestamp, ProjectionBasis and ArtifactPin definitions rather than
copying them. Schema locks must cover the complete transitive reference closure,
using actual schema IDs and verified digests; cached or network-fetched resources
must not silently fill missing pins.

After intentional current package/schema edits, build the toolkit, regenerate
digests, then run the read-only check:

```sh
pnpm --filter @ldclabs/kip-lang build
node conformance/update-digests.mjs --write
node conformance/update-digests.mjs
node conformance/vocabulary-card.mjs --write
```

`brain/KIPVocabulary.md`, `brain/KIPVocabulary-basic.md` and
`packages/vscode-kip/src/vocabulary.generated.ts` are generated from the two
Schema packages and `profiles/memory-bundles.json` (English only); regenerate
them rather than editing them by hand.

Do not regenerate digests merely to hide an unexplained integrity failure. Do not
hand-edit `dist/`, packaged VSIX files or other build output.

## Scope gate

The 2.0 scope is frozen. A new contract (a new statement, field, capability or
normative behavior) enters the draft only together with engine evidence: an
executable case in `conformance/engine-suite/`, or a measured result under
`brain/BrainEvaluation.md`. During the draft the case may enter with the fixture
marked `"status": "pending_engine"` and listed in the suite manifest, so that a
correction is not blocked until an engine has implemented the uncorrected
behavior; the release requires every fixture verified by a real engine.
Corrections, simplifications, clarifications and new evidence do not need that
gate. When in doubt, prefer removing or merging a contract over adding one.

## Iterative optimization and dogfooding loops

When running autonomous or multi-round loops (`/goal`, `Orchestrator`, `/boost`,
`/teamwork`) to improve KIP as live Agent memory:

- **No self-grading (`Outcome Evidence` over `agent_statement`).** Never declare
  an iteration or completion criterion satisfied by prose inspection or
  synthetic mocks alone. Anchor every claim to replayable external evidence:
  conformance suites (`engine`, `memory`, `interface`, `reliability`), real
  `BrainEvaluation.md` measurements (recall precision, `correction` /
  `world_change` / `misrecorded` separation, vocabulary hygiene, token budget
  and p50/p95 latency), or end-to-end host-memory traces against a live engine
  and Brain.
- **Attribute bottom-up before touching the protocol.** Diagnose and fix
  failures at the lowest responsible layer first:
  1. Host integration, lifecycle hooks, session barriers, `@ldclabs/kip-mcp`
     tool ergonomics and `skill/kip-memory/`;
  2. Brain policies, prompts, role cards (`brain/*.md`) and Brain query/intake
     planning (`anda-brain`);
  3. Engine indexing, query execution and storage (`anda-db`);
  4. Normative KIP 2.0 protocol/schema contracts **last** — preferring
     simplification, clarification, or merging over new surface area, and
     strictly obeying the **Scope gate**.
- **Keep iterations atomic and observable.** Record a clear failure hypothesis,
  minimal targeted fix, and before/after verification per round so an observer
  can audit progress cleanly without untangling mixed speculative edits.

## Documentation and translations

English normative sources define the protocol; Chinese `*_CN.md` mirrors should
track maintained documentation when the task includes bilingual changes. Preserve
section numbering, links, identifiers and executable example semantics across
languages. Never use a translation to introduce different protocol behavior.

An explicit English-only request overrides mirror synchronization for that task;
report that scope and use `KIP_DOC_LANG=en` for tests. Do not perpetuate a previous
task's temporary mirror exclusion as a permanent repository rule. Frozen design
notes and v1 are not targets for routine translation or semantic updates.

## Validation commands

Use the pnpm workspace and existing lockfile. Install dependencies with
`pnpm install --frozen-lockfile` when needed. Run checks appropriate to the change:

```sh
# Language, examples, schemas and executable contract tests; pretest builds TS.
pnpm --filter @ldclabs/kip-lang test

# Only for an explicitly English-only task; skips mirror comparison.
KIP_DOC_LANG=en pnpm --filter @ldclabs/kip-lang test

# MCP server tests (pretest builds kip-lang and kip-mcp).
pnpm --filter @ldclabs/kip-mcp test

# Plugin hooks, MCP entry, daemon manager and installer against a mock Brain;
# needs the packages built by the line above.
node --test plugin/kip-memory/test/hooks.test.mjs

# Current schema lock, generated vocabulary cards and documentation integrity.
node conformance/update-digests.mjs
node conformance/vocabulary-card.mjs
node conformance/check-docs.mjs

# Bounded formal models and contract checks.
bash formal/run.sh

# Editor consumer checks after toolkit/API or extension changes.
pnpm --filter @ldclabs/kip-lang build
pnpm --filter vscode-kip lint
pnpm --filter vscode-kip test
pnpm --filter vscode-kip build

# Patch formatting, including staged new files before committing.
git diff --check
git diff --cached --check
```

Do not run both language variants unnecessarily. Documentation-only guidance
changes normally need content/link review and whitespace checks, not the full
runtime suite. Behavioral changes require focused regression coverage and the
affected existing checks.

The formal runner exits **0** only when all suites ran and passed, **1** on
failure, and **3** when available checks passed but prerequisites were missing.
Alloy/TLC need configured JARs and a working JVM; see `formal/README.md`. Report
skips explicitly and never describe exit 3 as a complete formal-verification pass.

Portable adapter suites are selected independently:

```sh
node conformance/run.mjs --suite engine --list
node conformance/run.mjs --suite engine --adapter /absolute/path/to/adapter.mjs
node conformance/run.mjs --suite memory --list
node conformance/run.mjs --suite interface --list
node conformance/run.mjs --suite reliability --list
node conformance/run.mjs --suite reliability --adapter /absolute/path/to/adapter.mjs
```

A real engine adapter must drive actual engine paths, retain raw responses and
inspect durable postconditions. It must not call the reference oracles while
claiming engine evidence. Partial suites cannot certify a whole Profile. Syntax
tests, bounded models, engine reliability and measured behavioral learning are
separate claims; preserve `not_run` reports until real measurements exist. Reuse
the Brain/MIB workflow described in `brain/BrainEvaluation.md` for learning.
