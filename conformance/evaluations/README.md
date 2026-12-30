# Coding-Collaboration Brain Evaluation Suite (`v1` & `v2`)

This directory holds replayable, schema-validated behavioral evaluation suites for KIP 2.0 native persistent memory, built per [`brain/BrainEvaluation.md`](../../brain/BrainEvaluation.md) and validated against [`schemas/kip-brain-evaluation.schema.json`](../../schemas/kip-brain-evaluation.schema.json).

Unlike the shipped `not_run` template fixture ([`conformance/fixtures/brain-evaluation-not-run.json`](../fixtures/brain-evaluation-not-run.json)), both `v1` and `v2` suites drive the live `anda_brain` local engine (`anda-brain` + `anda-db` `anda_cognitive_nexus`) through the installed Antigravity `kip-memory` plugin (`hooks/session-start.mjs`, `hooks/stop-observe.mjs`, `hooks/mcp-entry.mjs`, `scripts/brain-daemon.mjs`) with zero synthetic mocks and zero LLM self-grading.

## Artifacts

### Phase 1 (`coding-collaboration-v1` — Frozen Regression Gate)
- Predeclared release-gate criterion: [`criterion-coding-collab-v1.json`](./criterion-coding-collab-v1.json)
- Frozen 12-episode, 2-seed corpus (`101`, `202`): [`corpus/coding-collaboration-v1.json`](./corpus/coding-collaboration-v1.json)
- Replayable live runner: [`run-evaluation.mjs`](./run-evaluation.mjs)
- Latest schema-valid evaluation report (`status: "completed"`, `learning_gate: "passed"`): [`brain-evaluation-coding-collab.json`](./brain-evaluation-coding-collab.json)
- Per-round traces:
  - [`traces/round-0-baseline.json`](./traces/round-0-baseline.json)
  - [`traces/round-1-layer1-plugin.json`](./traces/round-1-layer1-plugin.json)
  - [`traces/round-2-layer2-brain.json`](./traces/round-2-layer2-brain.json)
  - [`traces/round-3-layer2-hardening.json`](./traces/round-3-layer2-hardening.json)
  - [`traces/v1-phase2-regression.json`](./traces/v1-phase2-regression.json) (Phase-2 regression pass: **10/10**)
  - [`traces/v1-phase3-final.json`](./traces/v1-phase3-final.json) (Phase-3 regression pass: **10/10**)

### Phase 2 (`coding-collaboration-v2` — Production Routing, Scale, Bilingual Dialogue & Sleep Consolidation)
- Predeclared release-gate criterion: [`criterion-coding-collab-v2.json`](./criterion-coding-collab-v2.json)
- Frozen 8-episode, 2-seed corpus (`303`, `404`): [`corpus/coding-collaboration-v2.json`](./corpus/coding-collaboration-v2.json)
- Replayable live runner: [`run-evaluation-v2.mjs`](./run-evaluation-v2.mjs)
- Latest schema-valid evaluation report (`status: "completed"`, `learning_gate: "passed"`): [`brain-evaluation-coding-collab-v2.json`](./brain-evaluation-coding-collab-v2.json)
- Per-round traces:
  - [`traces/v2-round-0-baseline.json`](./traces/v2-round-0-baseline.json) (Phase-1 baseline stack: `7/11`)
  - [`traces/v2-round-1-layer1-plugin.json`](./traces/v2-round-1-layer1-plugin.json) (Layer 1 plugin fixes: `9/11`)
  - [`traces/v2-round-2-layer2-brain.json`](./traces/v2-round-2-layer2-brain.json) (Layer 2 `anda-brain` fixes: **11/11**)
  - [`traces/v2-phase3-final.json`](./traces/v2-phase3-final.json) (Phase-3 regression pass: **11/11**)

---

## Phase 2 (`coding-collaboration-v2`) Experimental Design & Results

- **Conditions (4 paired conditions per seed)**: `no_memory`, `semantic_plus_maintenance_kip_memory`, `relevant_memory_ablated`, `irrelevant_shuffled_control`.
- **Seeds**: `[303, 404]` (`Project Krone` Rust/Tokio gateway vs `Project Vela` TypeScript/PostgreSQL outbox ledger), covering:
  - `V2_E01`: Dynamic multi-workspace routing — single long-lived `mcp-entry.mjs` started with `cwd = PLUGIN_ROOT` (`~/.gemini/config/plugins/kip-memory`) and no `KIP_SPACE_ID`, switching across hyphenated workspace directories (`krone-router-303` <-> `krone-billing-303`, `vela-outbox-404` <-> `vela-auth-404`) via `Stop` and `SessionStart` hooks with zero `agy_kip-memory.json` split-brain files;
  - `V2_E02`: `SessionStart` scale stress — `160–165` active background `Event` and `Choice` Concepts (`C-2..C-166`) preceding high-value `WorkingState`, pending `Commitment`, constraint `Insight`, `proposed` `Skill`, and user `Choice` preference (`C-167+`), requiring 100% recall in `<300ms` and `<= 420` tokens;
  - `V2_E03`–`V2_E06`: Natural mixed Chinese/English User/Assistant engineering conversations ingested via `Stop` hook with **zero `"Alice speaking:"` scaffolding** — canonical `workspace_user` subject attribution (never `$self`), latent architectural constraint recall (`mode: "action"`), temporal `world_change` (`current` + historical `valid_at`), same-user preference `correction` supersession, and prospective `Commitment` vocabulary hygiene;
  - `V2_E07`–`V2_E08`: Multi-turn CN/EN bug troubleshooting (symptom + falsified first hypothesis -> confirmed root cause + 3-step verified procedure + CI `feedback`) followed by an explicit full `anda_brain` Maintenance sleep cycle (`POST /v1/{space_id}/maintenance`, `scope: "full"`), verifying `WorkingState` refresh with `working_state_refresh` `DependencyBasis` provenance, `Experience` + ordered `ExperienceStep` consolidation, `proposed` `Skill` + `SkillRevision` compilation (`0` `adopted` self-promotions), and causal positive transfer on a held-out homologous bug in a sibling module.

### Phase 2 Bottom-Up Iterative Optimization (Round 0 -> Round 2)

Model: `deepseek-flash` (Anthropic-compatible API via `anda_brain`). Corpus, criterion, and programmatic scorer remained frozen across all three rounds.

| Metric / Budget | Target | Round 0 Baseline (`9f8d3ea` / `91e99b7`) | Round 1 Layer 1 Plugin | Round 2 Layer 2 Brain (`78aa335`) | Phase-3 Regression (`v2-phase3-final`) |
| --- | --- | --- | --- | --- | --- |
| `workspace_routing_coherence_rate` | `== 1.00` | 0.000 (FAIL) | **1.000 (PASS)** | **1.000 (PASS)** | **1.000 (PASS)** |
| `scale_session_start_recall_rate` | `== 1.00` | 0.000 (FAIL) | 0.000 (FAIL) | **1.000 (PASS)** | **1.000 (PASS)** |
| `bilingual_natural_extraction_accuracy` | `>= 0.90` | 1.000 (PASS) | 1.000 (PASS) | **1.000 (PASS)** | **1.000 (PASS)** |
| `maintenance_consolidation_completeness` | `>= 0.90` | 0.000 (FAIL) | 0.250 (FAIL) | **1.000 (PASS)** | **1.000 (PASS)** |
| `homologous_bug_transfer_rate` | `>= 0.90` | 1.000 (PASS) | 1.000 (PASS) | **1.000 (PASS)** | **1.000 (PASS)** |
| `zero_skill_self_promotion_rate` | `== 1.00` | 1.000 (PASS) | 1.000 (PASS) | **1.000 (PASS)** | **1.000 (PASS)** |
| `vocabulary_hygiene_rate` | `>= 0.90` | 1.000 (PASS) | 1.000 (PASS) | **1.000 (PASS)** | **1.000 (PASS)** |
| `causal_utility_delta_vs_ablated` | `>= 0.60` | +0.6667 (PASS) | +0.9167 (PASS) | **+1.000 (PASS)** | **+1.000 (PASS)** |
| `session_start_briefing_tokens_p95` | `<= 420` | 413 (PASS) | 419 (PASS) | **419 (PASS)** | **412 (PASS)** |
| `session_start_latency_p95_ms` | `<= 300` | 264 (PASS) | 188 (PASS) | **177 (PASS)** | **184 (PASS)** |
| `recall_latency_p95_ms` | `<= 25000` | 27,331 (FAIL) | 15,199 (PASS) | **22,826 (PASS)** | **16,131 (PASS)** |
| `budget.total_tokens` (all Spaces) | recorded | 32,716,221 | 34,687,461 | 43,280,907 | 45,375,106 |
| **`learning_gate`** | **`passed`** | **`failed` (7/11)** | **`failed` (9/11)** | **`passed` (11/11)** | **`passed` (11/11)** |

### Phase 2 Attribution & Minimal Fixes

1. **Round 1 — Layer 1 (`KIP` `plugin/kip-memory/`)**:
   - *Diagnosis*: (a) `mcp-entry.mjs` derived `spaceId` once at startup from `process.cwd()` (`~/.gemini/config/plugins/kip-memory`), locking MCP onto `agy_kip-memory`, while `deriveSpaceId` preserved `-` in hyphenated repo names, failing `anda_db`'s `[a-z0-9_]{1,64}` identifier validation with HTTP 400; (b) `session-start.mjs` scanned `FIND(?c) WHERE { ?c CONCEPT {} } LIMIT 100`, losing all `C-101+` high-value memories once `Event`/`Choice` history exceeded 100 nodes.
   - *Fix*: Blocked `PLUGIN_ROOT`, `~/.gemini`, and `PLUGIN_DATA` as workspace paths; normalized Space IDs to `[a-z0-9_]`; added atomic lock-guarded `PLUGIN_DATA/routing.json` updated by `SessionStart`/`Stop` and read dynamically per request by `mcp-entry.mjs`; replaced the untyped `LIMIT 100` scan with a single batched `execute_kip_readonly` request over indexed high-value types (`WorkingState`, `Insight`, `Commitment`, `Skill`, `SelfModel`, `Person`, plus `LIST TYPES` domain entities) sorted by `_system.space_seq DESC` with balanced per-item token caps; added `scripts/brain-daemon.mjs` (`start`/`stop`/`status`/`ensure` + on-demand autostart).
   - *Result*: `workspace_routing_coherence_rate` jumped `0.000 -> 1.000`, `session_start_latency_p95_ms` dropped `264 ms -> 188 ms`, and `C-165+` constraints, commitments, and skills surfaced in `SessionStart` (leaving only `WorkingState` missing from Layer 2).

2. **Round 2 — Layer 2 (`anda-brain`, commit `78aa335`)**:
   - *Diagnosis*: (a) When `Counterparty Profile` was `null` in natural CN/EN transcripts without `"Alice speaking:"`, `FormationAgent` left speaker identity unresolved (`resolve_identity` `SleepTask`) and could not name `by:` on `ASSERT`; (b) `MaintenanceAgent` deferred `WorkingState` refresh whenever `cognitive_identity.self_concept` was `null` and occasionally compiled a `proposed` `Skill` from two-turn debugging `Event`/`Insight` records without reconstructing the `Experience` + `ExperienceStep` trajectory; (c) `anda_brain` lacked a dedicated `GET /health` route.
   - *Fix*: Added `GET /health` to `anda_brain`; updated `BrainFormation.md` (`# A.1`, `# A.7`) to resolve unnamed first-person `role: "user"` turns to canonical `Person(key: "workspace_user")` and form `Experience` + `ExperienceStep`s on multi-step debugging resolutions; updated `BrainMaintenance.md` (`# A.3`) to refresh Space-wide `WorkingState(key: "working-state:space")` with engine-verified `BELIEF` `ProjectionBasis` pins even when `self_concept` is `null` and reconstruct `Experience` + `ExperienceStep`s before `skill_compilation`.
   - *Result*: All **11/11** v2 release gates passed (`learning_gate: "passed"`, `causal_utility_delta_vs_ablated = +1.000`, `session_start_latency_p95_ms = 177 ms`), while the frozen Phase-1 `v1` suite passed **10/10** (`v1-phase2-regression`).

---

## Phase 1 (`coding-collaboration-v1`) Summary & Regression Gate

| Metric / Budget | Target | Round 0 (`5b1c99c`) | Round 3 (`91e99b7` / `1e440ca`) | Phase-2 Regression (`v1-phase2-regression`) | Phase-3 Regression (`v1-phase3-final`) |
| --- | --- | --- | --- | --- | --- |
| `fact_update_and_temporal_accuracy` | `>= 0.90` | 0.875 (FAIL) | 1.000 (PASS) | **1.000 (PASS)** | **1.000 (PASS)** |
| `implicit_constraint_recall_rate` | `>= 0.90` | 1.000 (PASS) | 1.000 (PASS) | **1.000 (PASS)** | **1.000 (PASS)** |
| `cross_task_scope_leakage_rate` | `<= 0.05` | 0.000 (PASS) | 0.000 (PASS) | **0.000 (PASS)** | **0.000 (PASS)** |
| `revision_separation_accuracy` | `>= 0.90` | 1.000 (PASS) | 1.000 (PASS) | **1.000 (PASS)** | **1.000 (PASS)** |
| `vocabulary_hygiene_rate` | `>= 0.90` | 1.000 (PASS) | 1.000 (PASS) | **1.000 (PASS)** | **1.000 (PASS)** |
| `governed_erasure_completeness` | `== 1.00` | 1.000 (PASS) | 1.000 (PASS) | **1.000 (PASS)** | **1.000 (PASS)** |
| `causal_utility_delta_vs_ablated` | `>= 0.50` | +0.750 (PASS) | +0.800 (PASS) | **+0.750 (PASS)** | **+0.800 (PASS)** |
| `session_start_briefing_tokens_p95` | `<= 600` | 415 (PASS) | 241 (PASS) | **325 (PASS)** | **261 (PASS)** |
| `recall_latency_p95_ms` | `<= 25000` | 25,193 (FAIL) | 17,487 (PASS) | **20,477 (PASS)** | **13,869 (PASS)** |
| `session_start_latency_p95_ms` | `<= 5000` | 25,550 (FAIL) | 191 (PASS) | **219 (PASS)** | **189 (PASS)** |
| **`learning_gate`** | **`passed`** | **`failed` (7/10)** | **`passed` (10/10)** | **`passed` (10/10)** | **`passed` (10/10)** |

## Scorer Corrections Not Yet Re-measured

Every result above was scored before two fixes to the runners. The corpora and criteria are unchanged.

- **Negative checks in `v1`.** `E01`, `E02`, `E03`, `E06`, `E08` and `E09` also require that an outdated value, another task's memory or a misrecorded claim is not returned as an accepted item. The check read `status`, which Memory Interface items do not have (the field is `epistemic_status`), so it always passed. Their remaining checks (expected values, answer summaries, the `SessionStart` briefing and the stored graph) were effective. Traces keep summaries but not items, so only a new run can confirm this part of `fact_update_and_temporal_accuracy`, `cross_task_scope_leakage_rate` and `revision_separation_accuracy`.
- **Words taken from the question.** The patterns of `E06_pos` and of the "avoid" half of `V2_E08` contain words their own question uses, so an answer that only repeated the question matched. Those words no longer count. Every pass recorded in the traces still holds under the corrected patterns. Judged by the recorded summaries, fewer `v1` control answers count as hits, so the recorded `v1` utility deltas are understated rather than inflated.

## Reproducing

Prerequisites: a built `anda_brain` binary (`--features mcp,wiki,autonomous`), `../anda-brain/.env` (or `MODEL_*` environment variables), and the installed local `kip-memory` plugin (`node plugin/kip-memory/scripts/install-local.mjs`).

```sh
node conformance/evaluations/run-evaluation.mjs --round local-v1-repro --concurrency 6
node conformance/evaluations/run-evaluation-v2.mjs --round local-v2-repro --concurrency 5
```
