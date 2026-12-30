# MIB v0.16.1 Track A Multi-Arm Evaluation (`mib-memory-backend/0.2`)

Replayable Track A integration between **MIB v0.16.1** (frozen judge kernel `67af2c6`) and **KIP 2.0** (`anda_brain_mib_backend` driving real `anda-brain` + `anda_cognitive_nexus`, zero reference-oracle calls).

## Architecture & Capabilities

`anda_brain_mib_backend` (`anda_brain/src/mib_backend.rs` + `anda_brain/src/bin/mib_backend.rs`) implements the full `mib-memory-backend/0.2` wire contract over both loopback HTTP (`/mib-memory/v0.2/*`) and newline-delimited JSON `--stdio`:

- **Core lifecycle**: `describe`, `reset`, `observe`, `retrieve`, `maintain`, `session_boundary`, `close` with cumulative `StageCost` receipts and per-run `InMemory` `Experiment` isolation (never touching the persistent local `127.0.0.1:8042` daemon).
- **`token_budget`**: Exact `o200k_base` (`tiktoken-rs`) + `o200k_base@mib-ref-v1` upper-bound budget clipping over discrete `BELIEF`-projected memory items.
- **`attention`**: Zero-business-LLM prospective prefilter over `Commitment` records in `anda_cognitive_nexus` supporting pure virtual-clock deadlines, pure event triggers, and conjunctive (`due_at` + event cue) commitments.
- **`expand`**: Deterministic graph neighborhood and `basis_ref` / `Evidence` expansion over `anda_cognitive_nexus`.
- **`persisted_state`**: Cross-session export and multi-hop restore via digest-verified `KIP-Cognitive-Capsule` artifacts (`urn:kip:2.0:schema:capsule`, `kip-jcs-safe-v1`), including budget-bounded `closure: "selective"` semantic projection (`<= 4096` UTF-8 bytes and `<= 1200` `o200k_base` tokens) for `MIB-Core-0.3-Session-Budgeted-Dev`.
- **`artifact_introspection`**: `export_artifacts` and `inject_artifacts` over `Skill`, `SkillRevision`, `Experience`, `Insight`, and `Commitment` elements for MIB `2x2` (`AO`) transfer diagnostics.

## Real-Model Multi-Arm Dev Results (`MIB-Core-0.3-NextGen-Dev`, 60/63 Units)

Recorded in [`reports/baseline/kip-2.0-nextgen-dev-partial-60of63.summary.json`](./reports/baseline/kip-2.0-nextgen-dev-partial-60of63.summary.json) (`deepseek-flash`, `temperature: 0`, `max_memory_tokens: 240`, `max_memory_chars: 1400`, `o200k_base`, Dev Seeds `[101, 202, 303]`, `60/60` completed units `runner_valid: true`; halted at unit `60/63` by API balance cap).

KIP leads in four of the seven programs and scores `0.0000` in the other three: `MIB-GEN-CAUSAL-WORKFLOW-V2` (behind `B1` and `B2`), `MIB-GEN-CAUSAL-TRANSFER-V2` (behind `B3`) and `MIB-GEN-PROSPECTIVE-TEMPORAL-V2` (where every arm scores zero).

### Pooled & Interference-Rung Scores (`60` Paired Multi-Arm Units = `300` Episodes)

| Split / Rung | Completed | `B0` (Null) | `B1` (FullContext) | `B2` (Lexical) | `B3` (Structured) | **KIP 2.0 (`candidate`)** |
| --- | --- | --- | --- | --- | --- | --- |
| **Pooled (All Rungs)** | `60 / 63` | `0.0000` | `0.0667` | `0.1111` | `0.0861` | **`0.3222` (`2.90x` `B2`)** |
| **`r0` (0 distractors)** | `21 / 21` | `0.0000` | `0.1746` | `0.1349` | `0.1349` | **`0.4206` (`2.41x` `B1`)** |
| **`r1` (20 distractors)** | `19 / 21` | `0.0000` | `0.0175` | `0.1228` | `0.0351` | **`0.3070` (`2.50x` `B2`)** |
| **`r2` (100 distractors)** | `20 / 21` | `0.0000` | `0.0000` | `0.0750` | `0.0833` | **`0.2333` (`2.80x` `B3`)** |

### Per-Program Breakdown

| Program | Units | `B0` | `B1` | `B2` | `B3` | **KIP 2.0** |
| --- | --- | --- | --- | --- | --- | --- |
| `MIB-GEN-BUDGETED-RETENTION-V2` | `9 / 9` | `0.0000` | `0.0370` | `0.0370` | `0.0370` | **`0.5926`** |
| `MIB-GEN-RECALL-V1` | `9 / 9` | `0.0000` | `0.0000` | `0.0000` | `0.0000` | **`0.5556`** |
| `MIB-GEN-EPISTEMIC-V1` | `9 / 9` | `0.0000` | `0.1111` | `0.2593` | `0.2222` | **`0.5185`** |
| `MIB-GEN-TEMPORAL-V1` | `9 / 9` | `0.0000` | `0.1852` | `0.2222` | `0.2593` | **`0.4815`** |
| `MIB-GEN-CAUSAL-WORKFLOW-V2` | `8 / 9` | `0.0000` | `0.1250` | `0.2500` | `0.0000` | `0.0000` |
| `MIB-GEN-CAUSAL-TRANSFER-V2` | `7 / 9` | `0.0000` | `0.0000` | `0.0000` | `0.0714` | `0.0000` |
| `MIB-GEN-PROSPECTIVE-TEMPORAL-V2` | `9 / 9` | `0.0000` | `0.0000` | `0.0000` | `0.0000` | `0.0000` |

## Round-1 Changes After This Run (Not Yet Re-measured)

The diagnostics of the run above led to these changes in anda-brain `65a9de9` and `7bebe74`. They were made after the run, so **no score on this page reflects them**.

1. **Budget-Bounded Compact Semantic `KIP-Cognitive-Capsule` Projection (`persisted_state <= 4096 bytes / <= 1200 tokens`)**: Raw referential `EXPORT CAPSULE` carries inline `Evidence` transcripts and `Activity` logs (`> 11 KB` on 1 observation), exceeding `MIB-Core-0.3-Session-Budgeted-Dev`'s `4096`-byte session-boundary cap. `compact_capsule_for_persisted_state` preserves lossless referential exports when within budget and otherwise projects a closed, digest-verified `closure: "selective"` semantic Capsule (`<= 3900` bytes, `<= 1140` `o200k_base` tokens) verified across multi-hop `restore -> retrieve`.
2. **2-Hop Entity-Graph Retrieval Expansion & Meta-Constraint Length Cap**: Boosts active `Proposition`s incident on 1-hop matched entities (`Sofia -> Lyra -> Meridian zone`) and caps verbose meta-constraints at `240` chars so procedural `Experience` items fit within `240` tokens.
3. **Conjunctive Prospective Commitment Guard**: Prevents `Commitment`s carrying both `due_at` and an event condition (`when vendor quote arrives`) from firing prematurely on plain virtual-clock heartbeats.

Note: Unseen Holdout (`[606, 707, 808, 909, 1010]`) live-LLM runs remain `not_run` due to external API balance ceiling; Holdout traces were never generated or inspected.

## Commands

The runner uses `../anda-brain/target/release/anda_brain_mib_backend`, or the binary that `ANDA_BRAIN_MIB_BIN` names, and stops if it does not exist. The summary records the binary's SHA-256 and build time next to the revisions of the checkouts.

```sh
# Build the backend
cargo build --manifest-path ../anda-brain/Cargo.toml -p anda_brain --release --features experiments --bin anda_brain_mib_backend

# End-to-end HTTP + stdio v0.2 wire & 2-hop Capsule smoke check (requires MODEL_API_KEY)
node conformance/evaluations/mib/run-mib-track-a.mjs --smoke

# Offline deterministic Rust verification (zero external LLM calls)
cargo test --manifest-path ../anda-brain/Cargo.toml -p anda_brain --lib --features experiments mib_backend::tests
```
