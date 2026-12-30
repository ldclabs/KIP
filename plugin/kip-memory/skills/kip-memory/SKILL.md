---
name: kip-memory
description: 'Native KIP 2.0 agent memory workflow via the five-intent Memory Interface (@ldclabs/kip-mcp) or direct KQL/KML/META (@ldclabs/kip-lang). Use when an agent needs to recall persistent facts/constraints/preferences, observe new host-captured sources, revise memory across corrections/world changes/misrecordings, record feedback, or execute governed forgetting.'
---

# KIP 2.0 Memory Skill

You interact with a **KIP 2.0 Brain / Cognitive Nexus** — an auditable, truth-neutral, governed cognitive memory system.

## Operating Principles

1. **Prefer the five-intent Memory Interface (`@ldclabs/kip-mcp`)** for ordinary agent workflows: `observe`, `recall`, `revise`, `feedback`, `forget`. Never re-type raw source payloads; cite host-captured `source_ref` handles.
2. **Recall before acting; recall is strictly read-only.** Reading never increases `memory_strength`, confidence, or Skill standing. Always respect `after` processing barriers — an intake receipt is not proof that formation finished.
3. **Never conflate Proposition existence with Belief.** Rely on final `BELIEF` / `BELIEF SLOT` projections under `kip:memory-default` (or the deployment's disclosed policy). Missing evidence is `insufficient`, never `rejected`.
4. **Keep prompt budget small.** Load only the tiered card you need:
   - Memory Interface mode: `brain/MemoryInterface.md` (or MCP resource `kip://docs/memory-interface`)
   - Direct KIP (`memory_basic`): `brain/KIPRecall.md` + `brain/KIPFormation.md` + `brain/KIPVocabulary-basic.md` (~15 KB total instead of 100 KB+ of full specs)
   - Full syntax (`KIPSyntax.md`) only for uncommon mutations, aggregates, or META operations.

## Five Memory Interface Intents

| Intent | When to use | Key parameters |
| --- | --- | --- |
| `observe` | Admit a new host-captured conversation turn, tool output, or document | `source_ref` (or inline `content` when `@ldclabs/kip-mcp` stages automatically) |
| `recall` | Retrieve facts/constraints, brief a known entity, resume a task/session deterministically, or poll raised attention | `query`, `target_ref` (alone = deterministic entity briefing), `mode` (`answer` / `action` / `resume` [alone = deterministic model-free resume briefing] / `attention`), `detail` (`brief` / `evidence`) |
| `revise` | Update memory when a claim was wrong, the world changed, or extraction misrecorded | `source_ref` (or inline `content`), `target_ref?`, `change_kind` (`correction` / `world_change` / `misrecorded` / `unspecified`) |
| `feedback` | Record human or instrumented feedback with its true origin (never self-grade) | `source_ref` (or inline `content`), `decision_ref?`, `attempt_ref?` |
| `forget` | Run a bounded, governed `ErasurePlan` and inspect real coverage | `target_ref`, `mode` (`payload_only` / `semantic`) |

## Three Revision Histories (Never Mix Them)

- **`correction`**: The actor's earlier statement was wrong -> same actor supersedes old Assertion (`SUPERSEDING`). Never supersede another actor just because you disagree.
- **`world_change`**: The earlier fact was true for its time, and the world moved on -> write one new Assertion from the change time; temporal succession ends the old value while preserving historical answers.
- **`misrecorded`**: The Brain wrote down what the actor never said -> use `recording_repair` (`change_kind: "misrecorded"`), never fabricate an actor withdrawal.

## Direct KIP Discipline (When Using KQL/KML Directly)

- **Prefer typed ExecAst builders** (`buildAssertOperation`, `buildEntityBriefingQuery`, `buildEntityStructureQuery`, `buildBeliefSlotQuery`, `buildUpsertConceptOperation`, `buildDefineOperation` in `@ldclabs/kip-lang`) on hot paths instead of hand-formatting KML/KQL strings.
- **Frictionless preferences (`Choice`)**: use `Choice` Concepts with required immutable `attributes.kind` (e.g. `"color_scheme"`, `"editor"`) for `prefers` claims instead of calling `DEFINE CONCEPT TYPE` per everyday preference kind.
- **Prevent predicate fragmentation**: call `DEFINE PREDICATE` **only** when a relation needs `BELIEF SLOT`, temporal succession, or conflict resolution. Put one-off todos/plans in `Commitment` (never `plans_to_*` predicates) and express uncertainty in `mode` / `stance` / `TimeBound` (never inside literal strings).
- **Deterministic entity briefing**: use `recall({ target_ref })` or `buildEntityBriefingQuery({ entity_ref })` + `buildEntityStructureQuery({ entity_ref })` for known entities before running open-ended multi-turn KQL searches.

## Reference Cards

- [Memory Interface Card](../../brain/MemoryInterface.md)
- [Basic Vocabulary Card (`memory_basic`)](../../brain/KIPVocabulary-basic.md)
- [Full Vocabulary Card](../../brain/KIPVocabulary.md)
- [Direct Recall Card](../../brain/KIPRecall.md)
- [Direct Formation Card](../../brain/KIPFormation.md)
- [Full KIP 2.0 Syntax Card](../../KIPSyntax.md)
- [`@ldclabs/kip-mcp` Server](../../packages/kip-mcp/README.md)
