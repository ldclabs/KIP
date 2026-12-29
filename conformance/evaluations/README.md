# Coding-Collaboration Brain Evaluation Suite

This directory holds a replayable, schema-validated behavioral evaluation suite for KIP 2.0 native persistent memory, built per [`brain/BrainEvaluation.md`](../../brain/BrainEvaluation.md) and validated against [`schemas/kip-brain-evaluation.schema.json`](../../schemas/kip-brain-evaluation.schema.json).

Unlike the shipped `not_run` template fixture ([`conformance/fixtures/brain-evaluation-not-run.json`](../fixtures/brain-evaluation-not-run.json)), this suite drives the live `anda_brain` local engine (`anda-brain` + `anda-db` `anda_cognitive_nexus`) through the installed Antigravity `kip-memory` plugin (`hooks/session-start.mjs`, `hooks/stop-observe.mjs`, `hooks/mcp-entry.mjs`) with zero synthetic mocks and zero LLM self-grading.

## Artifacts

- Predeclared release-gate criterion: [`criterion-coding-collab-v1.json`](./criterion-coding-collab-v1.json)
- Frozen 12-episode, 2-seed corpus (`101`, `202`): [`corpus/coding-collaboration-v1.json`](./corpus/coding-collaboration-v1.json)
- Replayable live runner: [`run-evaluation.mjs`](./run-evaluation.mjs)
- Latest schema-valid evaluation report (`status: "completed"`): [`brain-evaluation-coding-collab.json`](./brain-evaluation-coding-collab.json)
- Full per-round traces:
  - Round 0 baseline: [`traces/round-0-baseline.json`](./traces/round-0-baseline.json)
  - Round 1 (Layer 1 plugin): [`traces/round-1-layer1-plugin.json`](./traces/round-1-layer1-plugin.json)
  - Round 2 (Layer 2 Brain): [`traces/round-2-layer2-brain.json`](./traces/round-2-layer2-brain.json)
  - Round 3 (Layer 2 hardening): [`traces/round-3-layer2-hardening.json`](./traces/round-3-layer2-hardening.json)

## Experimental Design

- **Conditions (4 paired conditions per seed)**: `no_memory`, `semantic_kip_memory`, `relevant_memory_ablated`, `irrelevant_shuffled_control`.
- **Seeds**: `[101, 202]`, each with distinct developer identities, projects, repos, values, ports, canary tokens, and task scopes across 12 episodes (`E01`–`E12`) covering:
  - `E01`–`E03`: `world_change` temporal updates (current + historical `valid_at`), same-kind `Choice` updates, and unattributed project-centric fact updates;
  - `E04`–`E06`: implicit architectural/protocol constraints captured via `Stop` incremental `transcript.jsonl` intake and recalled via `mode: "action"` without naming constraint keywords, plus task-scoped constraint recall and cross-task isolation (`KIP_TASK_REF`);
  - `E07`–`E09`: revision-history separation across `world_change`, `correction` (`superseded`/`retracted`), and `misrecorded` (`_system.recording_validity.status == "invalidated"`), verified in both recall and Nexus KQL;
  - `E10`–`E11`: prospective `Commitment` formation (`due_at`) and multi-preference `Choice` vocabulary hygiene (zero `prefers_*` / `plans_to_*` predicate fragmentation or per-kind preference Concept Types);
  - `E12`: governed `forget(mode: "semantic")` to `status: "completed"` with zero literal leakage in Nexus, post-forget `recall`, and post-forget `SessionStart`, preservation of unrelated memory, and zero Skill auto-promotion from `feedback`.
- **Statistical reporting**: Wilson 95% score intervals for binomial rates; deterministic seeded bootstrap 95% CIs (1,000 resamples) for p95 latency, p95 briefing tokens, and paired causal utility deltas.
- **Budget accounting**: engine-metered `formation_usage`, `recall_usage`, and `maintenance_usage` tokens summed across all Spaces (`GET /v1/{space_id}/info`) plus total MCP/hook tool calls and max latency.

## Bottom-Up Iterative Optimization Results (Round 0 -> Round 3)

Model: `deepseek-flash` (Anthropic-compatible API via `anda_brain`). Corpus, criterion, and programmatic scorer remained frozen across all four rounds.

| Metric / Budget | Target | Round 0 Baseline (`5b1c99c`) | Round 1 Layer 1 Plugin (`b708398`) | Round 2 Layer 2 Brain (`a886397` / `14eea97`) | Round 3 Layer 2 Hardening (`91e99b7` / `1e440ca`) |
| --- | --- | --- | --- | --- | --- |
| `fact_update_and_temporal_accuracy` | `>= 0.90` | 0.875 (FAIL) | 1.000 (PASS) | 0.750 (FAIL) | **1.000 (PASS)** |
| `implicit_constraint_recall_rate` | `>= 0.90` | 1.000 (PASS) | 1.000 (PASS) | 1.000 (PASS) | **1.000 (PASS)** |
| `cross_task_scope_leakage_rate` | `<= 0.05` | 0.000 (PASS) | 0.000 (PASS) | 0.000 (PASS) | **0.000 (PASS)** |
| `revision_separation_accuracy` | `>= 0.90` | 1.000 (PASS) | 0.667 (FAIL) | 1.000 (PASS) | **1.000 (PASS)** |
| `vocabulary_hygiene_rate` | `>= 0.90` | 1.000 (PASS) | 0.833 (FAIL) | 1.000 (PASS) | **1.000 (PASS)** |
| `governed_erasure_completeness` | `== 1.00` | 1.000 (PASS) | 1.000 (PASS) | 0.500 (FAIL) | **1.000 (PASS)** |
| `causal_utility_delta_vs_ablated` | `>= 0.50` | +0.750 (PASS) | +0.750 (PASS) | +0.700 (PASS) | **+0.800 (PASS)** |
| `session_start_briefing_tokens_p95` | `<= 600` | 415 (PASS) | 301 (PASS) | 216 (PASS) | **241 (PASS)** |
| `recall_latency_p95_ms` | `<= 25000` | 25,193 (FAIL) | 19,235 (PASS) | 17,618 (PASS) | **17,487 (PASS)** |
| `session_start_latency_p95_ms` | `<= 5000` | 25,550 (FAIL) | 253 (PASS) | 1,364 (PASS) | **191 (PASS)** |
| `budget.total_tokens` (all Spaces) | lower better | 47,575,668 | 47,240,912 | 39,137,251 | **35,363,366 (-25.7%)** |
| `budget.max_latency_ms` | lower better | 29,604 | 22,187 | 21,569 | **19,875 (-32.9%)** |
| **`learning_gate`** | **`passed`** | **`failed` (7/10)** | **`failed` (8/10)** | **`failed` (8/10)** | **`passed` (10/10)** |

### Round-by-Round Attribution & Minimal Fixes

1. **Round 1 — Layer 1 (`KIP` `plugin/kip-memory/`, commit `b708398`)**:
   - *Diagnosis*: `SessionStart` called open-query LLM `recall(mode: "resume")` on every startup (`p95 = 25,550 ms`) and failed to suppress empty fallback summaries or raw JSON `Source:` items.
   - *Fix*: Switched `session-start.mjs` to a deterministic, model-free pipeline (`recall(mode: "attention")` + `execute_kip_readonly` Concept scan with `ResolvedScope::admits`-compatible `conceptAdmittedInScope` filtering + parallel `recall(target_ref)` entity briefings) and hardened `formatBriefing` deduplication/filtering in `lib.mjs`.
   - *Result*: `session_start_latency_p95_ms` dropped **101x** (`25,550 ms -> 253 ms`), briefing tokens dropped `415 -> 301`, with `0.00` cross-task leakage.

2. **Round 2 — Layer 2 (`anda-brain`, commit `a886397`; `KIP` trace `14eea97`)**:
   - *Diagnosis*: `RecallAgent` exposed `wiki_search`/`wiki_read` even on Spaces with 0 wiki documents (burning 2–5 turns per recall and risking the 7-turn cap); `memory_interface/recall.rs` did not extract `proposition_id` citations from `BELIEF`/`BELIEF SLOT` projections and formatted `Proposition` items as raw `{"id":"C-x"}` JSON; Formation occasionally minted draft `Project` types solely for optional `about` links on `Commitment`s.
   - *Fix*: Added `WikiService::has_docs()` and gated wiki tools out of per-pass `CompletionRequest.tools` when empty; added `collect_projected_propositions` and `endpoint_text` resolution (excluding `Insufficient` propositions) in `memory_interface/recall.rs`; tightened draft-type hygiene in `anda_brain/assets/BrainFormation.md` (`## A.3`).
   - *Result*: Total token consumption fell **-17.2%** vs Round 1 (**-17.7%** vs Round 0; `47.24M -> 39.14M`), `recall_latency_p95_ms` improved to `17,618 ms`, and both `revision_separation_accuracy` (`0.667 -> 1.000`) and `vocabulary_hygiene_rate` (`0.833 -> 1.000`) reached `1.000`.

3. **Round 3 — Layer 2 hardening (`anda-brain`, commit `91e99b7`; `KIP` report `1e440ca`)**:
   - *Diagnosis*: Round 2 exposed two remaining Layer 2 issues: (a) `FormationAgent` Title-Cased hyphenated identifier `"solarized-dark"` to `"Solarized Dark"` on seed `101` `E12` (erasure itself completed with 0 leaks); (b) `BrainRecall.md` `## A.10` still nudged `RecallAgent` to run raw `FIND(?a)` audit batches after `BELIEF SLOT` succeeded, triggering invalid `(id: ?var)` retries, partial-batch `is_error = true` drops, and 7-turn `TurnLimit` exits where `memory_interface/recall.rs` discarded already-verified reads.
   - *Fix*: Instructed `BrainFormation.md` (`## A.1`) to preserve technical identifiers/slugs verbatim in `Concept.name`; updated `BrainRecall.md` (`## A.10`) so `RecallAgent` answers directly from `BELIEF`/`BELIEF SLOT` and avoids `(id: ?var)`; updated `memory_interface/recall.rs` to harvest `"status": "succeeded"` entries inside KIP `"status": "partial"` batches and recover host-verified in-scope items on `TurnLimit` (while preserving `Status::Partial`, `coverage.complete == false`, and `action_eligible == false`).
   - *Result*: All **10/10** predeclared release gates passed (`learning_gate: "passed"`), `session_start_latency_p95_ms` reached **191 ms** (**133.8x** faster than Round 0), `recall_latency_p95_ms` reached **17,487 ms** (**-30.6%**), `causal_utility_delta_vs_ablated` reached **+0.800**, and total tokens dropped **-25.7%** (`47.58M -> 35.36M`).

## Reproducing

Prerequisites: a built `anda_brain` binary (`--features mcp,wiki,autonomous`), `../anda-brain/.env` (or `MODEL_*` environment variables), and the installed local `kip-memory` plugin (`node plugin/kip-memory/scripts/install-local.mjs`).

```sh
node conformance/evaluations/run-evaluation.mjs --round local-repro --concurrency 5
```
