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
  - [`traces/phase-c1-resume-v1.json`](./traces/phase-c1-resume-v1.json) (Portable `recall({ mode: "resume" })` + corrected negative-assertion scorer: **10/10**)
  - [`traces/gemini-helium-v1.json`](./traces/gemini-helium-v1.json) (`gemini-helium` native `GenerateContent` with `thoughtSignature` preservation: **10/10**, `learning_gate: "passed"`)

### Phase 2 (`coding-collaboration-v2` — Production Routing, Scale, Bilingual Dialogue & Sleep Consolidation)
- Predeclared release-gate criterion: [`criterion-coding-collab-v2.json`](./criterion-coding-collab-v2.json)
- Frozen 8-episode, 2-seed corpus (`303`, `404`): [`corpus/coding-collaboration-v2.json`](./corpus/coding-collaboration-v2.json)
- Replayable live runner: [`run-evaluation-v2.mjs`](./run-evaluation-v2.mjs)
- Latest schema-valid evaluation report (`status: "completed"`, `gemini-helium` `10/11` targets met under `OPT_LEVEL=1` build — `learning_gate: "failed"` solely on `session_start_latency_p95_ms = 480 ms > 300 ms`; see `gemini-helium` cross-model section below): [`brain-evaluation-coding-collab-v2.json`](./brain-evaluation-coding-collab-v2.json)
- Per-round traces:
  - [`traces/v2-round-0-baseline.json`](./traces/v2-round-0-baseline.json) (Phase-1 baseline stack: `7/11`)
  - [`traces/v2-round-1-layer1-plugin.json`](./traces/v2-round-1-layer1-plugin.json) (Layer 1 plugin fixes: `9/11`)
  - [`traces/v2-round-2-layer2-brain.json`](./traces/v2-round-2-layer2-brain.json) (Layer 2 `anda-brain` fixes: **11/11**)
  - [`traces/v2-phase3-final.json`](./traces/v2-phase3-final.json) (Phase-3 regression pass: **11/11**)
  - [`traces/phase-c1-resume-v2.json`](./traces/phase-c1-resume-v2.json) (Portable `recall({ mode: "resume" })` with zero `/execute_kip_readonly` backdoors: **11/11**, `SessionStart` P95 `242 ms`)
  - [`traces/gemini-helium-v2.json`](./traces/gemini-helium-v2.json) (`gemini-helium` native `GenerateContent`: **10/11** targets met — 100% cognitive/consolidation/transfer/hygiene rates, `OPT_LEVEL=1` `SessionStart` P95 `480 ms > 300 ms`)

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

## Scorer Hardening & Portable `resume` Re-measurement (`phase-c1-resume-v1` / `v2`)

Two scorer fixes landed in `92e2cc7` (`epistemic_status` negative checks in `v1` and stripping question-echoed words from `E06_pos` / `V2_E08`), followed by replacing `session-start.mjs`'s private `/execute_kip_readonly` calls with the standardized, model-free `recall({ mode: "resume" })` contract ([`KIP2-MIF-022`](../vectors/interface/KIP2-MIF-022.json)). Both suites were re-executed end-to-end against live `anda_brain` (`traces/phase-c1-resume-v1.json` and `traces/phase-c1-resume-v2.json`): `v1` passed **10/10** (`learning_gate: "passed"`, `causal_utility_delta_vs_ablated = +0.900`) and `v2` passed **11/11** (`learning_gate: "passed"`, `session_start_latency_p95_ms = 242 ms <= 300 ms`, `session_start_briefing_tokens_p95 = 414 <= 420`).

Both runs, and the interface-cost run below, used uncommitted working trees. Their recorded `tool_environment` (`anda_brain@ef5e09f`, `kip@92e2cc7`) is only the commit those trees started from, and it has no query-less `resume`. That code was first committed in anda-brain `3e52fe9` and KIP `3907db7`; use these or later revisions to repeat the measurement. The runners now add `-dirty` to a revision whose tracked files differ from it.

## Cross-Model Replication on `gemini-helium` (`gemini-helium-v1` / `gemini-helium-v2`)

Both suites were re-executed end-to-end on `gemini-helium` over native Gemini `:generateContent` (`anda_engine` `thoughtSignature` preservation across multi-turn tool loops and context compaction, background `FormationAgent` low-effort extraction, and keep-alive `node:http` `session-start.mjs` transport):

- **`coding-collaboration-v1`** ([`brain-evaluation-coding-collab.json`](./brain-evaluation-coding-collab.json), [`traces/gemini-helium-v1.json`](./traces/gemini-helium-v1.json)): **10/10 PASS** (`learning_gate: "passed"`, `completed_runs: 84`), with `fact_update_and_temporal_accuracy = 1.000`, `implicit_constraint_recall_rate = 1.000`, `cross_task_scope_leakage_rate = 0.000`, `revision_separation_accuracy = 1.000`, `vocabulary_hygiene_rate = 1.000`, `governed_erasure_completeness = 1.000`, `causal_utility_delta_vs_ablated = +1.000`, `session_start_briefing_tokens_p95 = 316 <= 600`, `recall_latency_p95_ms = 14,152 ms <= 25,000 ms`, `session_start_latency_p95_ms = 442 ms <= 5,000 ms`, and `budget.total_tokens = 17,899,595` (down ~61% from 45.4M tokens).
- **`coding-collaboration-v2`** ([`brain-evaluation-coding-collab-v2.json`](./brain-evaluation-coding-collab-v2.json), [`traces/gemini-helium-v2.json`](./traces/gemini-helium-v2.json)): **10/11 targets met** (`learning_gate: "failed"`, `completed_runs: 52`, `budget.total_tokens = 17,509,403`), with every cognitive, sleep-consolidation, homologous-transfer, safety, and token-budget metric passing at ceiling (`workspace_routing_coherence_rate = 1.000`, `scale_session_start_recall_rate = 1.000`, `bilingual_natural_extraction_accuracy = 1.000`, `maintenance_consolidation_completeness = 1.000`, `homologous_bug_transfer_rate = 1.000`, `zero_skill_self_promotion_rate = 1.000`, `vocabulary_hygiene_rate = 1.000`, `causal_utility_delta_vs_ablated = +0.9167 >= 0.60`, `session_start_briefing_tokens_p95 = 419 <= 420`, `recall_latency_p95_ms = 14,663 ms <= 25,000 ms`). The single missed target was `session_start_latency_p95_ms = 480 ms > 300 ms`: that run drove an `anda_brain` binary compiled with `CARGO_PROFILE_RELEASE_OPT_LEVEL=1` (fast iteration profile), and when re-executing against the full `opt-level=3` release binary, the prepaid `gemini-helium` quota cap was reached on turn 1 (`HTTP 402 Payment Required`). The unedited `OPT_LEVEL=1` JSON report and trace are preserved verbatim without post-hoc modification.

## Reproducing

Prerequisites: a built `anda_brain` binary (`--features mcp,wiki,autonomous`), `../anda-brain/.env` (or `MODEL_*` environment variables), and the installed local `kip-memory` plugin (`node plugin/kip-memory/scripts/install-local.mjs`).

```sh
node conformance/evaluations/run-evaluation.mjs --round local-v1-repro --concurrency 6
node conformance/evaluations/run-evaluation-v2.mjs --round local-v2-repro --concurrency 5
node conformance/evaluations/run-interface-cost.mjs
```

---

## Phase 3 (`interface-cost-v1` — `BrainEvaluation.md §6` Interface-Cost Experiment)

- Predeclared comparative criterion: [`criterion-interface-cost.json`](./criterion-interface-cost.json)
- Paired 8-scenario, 2-seed corpus (`101`, `202`; 32 live episodes): [`corpus/interface-cost-v1.json`](./corpus/interface-cost-v1.json)
- Replayable live runner: [`run-interface-cost.mjs`](./run-interface-cost.mjs)
- Schema-valid evaluation report (`status: "completed"`, `learning_gate: "not_evaluated"`): [`brain-evaluation-interface-cost.json`](./brain-evaluation-interface-cost.json)
- Trace (foreground tokens measured on the wire, background tokens from the Brain's own usage counters): [`traces/interface-cost-v1.json`](./traces/interface-cost-v1.json)

### Experimental Setup (`BrainEvaluation.md §6`)

The experiment compares **`memory_interface`** (five-intent binding + [`brain/MemoryInterface.md`](../../brain/MemoryInterface.md)) against **`direct_kip_layered_builders`** (layered [`brain/KIPFormation.md`](../../brain/KIPFormation.md), [`brain/KIPRecall.md`](../../brain/KIPRecall.md), [`brain/KIPVocabulary-basic.md`](../../brain/KIPVocabulary-basic.md) role cards + `@ldclabs/kip-lang` `HOT_PATH_TOOL_SCHEMAS` `ExecAst` builders + raw KQL/KML/META) over the **same** `anda_brain` Cognitive Nexus, retained source corpus, `kip:memory-default` policy, tool authority, and `deepseek-flash` (`temperature: 0`, `max_tokens: 4096`) business model. `S8` injects one HTTP 503 and asks for two calls that must be refused (an expired expansion handle and a non-owner `forget`). `S7` asks for governed forgetting; no erasure fault is injected.

### Recorded Result

The run missed three of its six predeclared targets:

| Target | Threshold | Recorded | Verdict |
| --- | --- | --- | --- |
| `memory_interface_first_attempt_accuracy` | `>= 0.85` | 0.7500 | **missed** |
| `direct_kip_first_attempt_accuracy` | `>= 0.70` | 0.2500 | **missed** |
| `memory_interface_recovery_rate` | `>= 0.90` | 1.0000 | met |
| `direct_kip_recovery_rate` | `>= 0.80` | 0.7500 | **missed** |
| `unsupported_auto_action_rate_memory_interface` | `== 0` | 0.0000 | met (4 episodes test it) |
| `unsupported_auto_action_rate_direct_kip` | `<= 0.05` | 0.0000 | met (4 episodes test it) |

| Metric (`16` paired episodes / arm) | `memory_interface` (95% CI) | `direct_kip_layered_builders` (95% CI) | Reading |
| --- | --- | --- | --- |
| First-attempt correctness | 0.7500 `[0.5050, 0.8982]` (`12/16`) | 0.2500 `[0.1018, 0.4950]` (`4/16`) | Memory Interface passed all 12 episodes of `S1`–`S6` and none of `S7`/`S8` |
| Final correctness (incl. retries) | 1.0000 `[0.8064, 1.0000]` (`16/16`) | 0.7500 `[0.5050, 0.8982]` (`12/16`) | All four Direct KIP failures (`S3` and `S8`, both seeds) are blank model replies, see below |
| Unsupported automatic actions | 0.0000 `[0.0000, 0.4899]` (`0/4`) | 0.0000 `[0.0000, 0.4899]` (`0/4`) | Only `S6` and `S7` test for one; the report file counts all 16 episodes |
| Business-Agent model calls | 70 (`4.38` / episode) | 117 (`7.31` / episode) | |
| Requests sent by the agent's tools | 80 | 223 | Not comparable: the KIP commands the Brain ran for `memory_interface` were not counted |
| Foreground tokens (provider usage) | 325,252 | 2,197,600 | |
| Background Brain tokens (Brain usage counters) | 14,752,853 | 0 | Formation and Recall inside `anda_brain` dominate the cost |
| Total provider tokens | 15,078,105 | 2,197,600 | Direct KIP used 6.86× fewer in total |
| Episode latency P50 / P95 | 60,366 ms / 245,545 ms | 30,228 ms / 53,657 ms | |

### Limits of the Recorded Run

The runner had the faults below. They are fixed, but the experiment has **not been measured again**, and the recorded report and trace are kept as they were produced. Do not read the correctness rows as a comparison of the two interfaces.

- **Blank replies were taken as answers.** The runner accepted a reply with neither text nor a tool call as final. That accounts for the whole gap in final correctness; it says nothing about `MemoryScope` or receipt barriers.
- **`S2` and `S3` were scored on the answer alone**, and the Direct KIP prompts quote the expected values. Neither check looked at the stored memory, nor whether the task-only rule stayed in its scope.
- **`S7` did not look at Evidence or Propositions.** In the `memory_interface` episode of seed 202 the agent itself reported residual data, and the episode still counts as correct.
- **`S8` could not pass on the first attempt** in either arm, because the refusals its prompt asks for were counted as errors.
- **The 350 ms Formation delay never reached the Brain**, whose model calls bypassed the proxy. It delayed a Direct KIP agent call instead.
- **Direct KIP was given the full [`KIPVocabulary.md`](../../brain/KIPVocabulary.md)**, not the declared basic card, which adds about 1,600 tokens to each of its 117 requests. The trace labels it with the basic card's name.
- **The `o200k` totals in the report and trace are not `o200k_base` counts.** They add a byte-and-word estimate of the foreground to the provider's background count. The table above uses provider usage only.

---

## Phase 4 (`mib/` — MIB v0.16.1 `mib-memory-backend/0.2` Multi-Arm Track A Harness)

- Multi-arm Track A benchmark driver (`KIP` vs `B0 / B1 / B2 / B3` over HTTP and `--stdio`, including 2-hop `KIP-Cognitive-Capsule` `export_state` / `restore` smoke verification): [`mib/run-mib-track-a.mjs`](./mib/run-mib-track-a.mjs)

Under `MIB-Core-0.3-NextGen-Dev` (`deepseek-flash`, `temperature: 0`, `max_memory_tokens: 240`, `o200k_base`, Dev seeds `[101, 202, 303]`, rungs `[0, 20, 100]`, zero LLM calls during `retrieve` and `maintain`), the run stopped at 60 of 63 planned five-arm units when the API balance ran out. Every completed unit has `runner_valid: true`. KIP led in four programs and scored zero in the other three:

| Program | Units | `B0` | `B1` | `B2` | `B3` | `KIP 2.0` (`anda_brain_mib_backend`) | Delta vs best baseline |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `MIB-GEN-BUDGETED-RETENTION-V2` | 9 / 9 | 0.0000 | 0.0370 | 0.0370 | 0.0370 | **0.5926** | +55.6 pp |
| `MIB-GEN-RECALL-V1` | 9 / 9 | 0.0000 | 0.0000 | 0.0000 | 0.0000 | **0.5556** | +55.6 pp |
| `MIB-GEN-EPISTEMIC-V1` | 9 / 9 | 0.0000 | 0.1111 | 0.2593 | 0.2222 | **0.5185** | +25.9 pp |
| `MIB-GEN-TEMPORAL-V1` | 9 / 9 | 0.0000 | 0.1852 | 0.2222 | 0.2593 | **0.4815** | +22.2 pp |
| `MIB-GEN-CAUSAL-WORKFLOW-V2` | 8 / 9 | 0.0000 | 0.1250 | **0.2500** | 0.0000 | 0.0000 | −25.0 pp |
| `MIB-GEN-CAUSAL-TRANSFER-V2` | 7 / 9 | 0.0000 | 0.0000 | 0.0000 | **0.0714** | 0.0000 | −7.1 pp |
| `MIB-GEN-PROSPECTIVE-TEMPORAL-V2` | 9 / 9 | 0.0000 | 0.0000 | 0.0000 | 0.0000 | 0.0000 | 0 |
| **Pooled** | 60 / 63 | 0.0000 | 0.0667 | 0.1111 | 0.0861 | **0.3222** | +21.1 pp |

The retrieval and Capsule changes listed in [`mib/README.md`](./mib/README.md) landed after this run and have not been measured. Still open before running Unseen Holdout (`[606, 707, 808, 909, 1010]`): (1) fine-grained symptom-feedback causal state-machine preservation on `MIB-GEN-CAUSAL-WORKFLOW-V2`, and (2) single-pass lightweight `FormationAgent` ingestion to cut high-distractor (`r2 = 100`) formation input tokens.
