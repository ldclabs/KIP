# KIP 2.0 Persistent Memory Rules

This plugin connects Antigravity to a KIP 2.0 Cognitive Nexus / Anda Brain through lifecycle hooks and the `kip-memory` MCP server (`observe`, `recall`, `revise`, `feedback`, `forget`).

## Lifecycle Automation

- **SessionStart**: Automatically injects a concise, deterministic model-free memory briefing (`attention` + scoped `execute_kip_readonly` Concept scan + `target_ref` entity briefings) from the workspace's KIP Space when the local Brain is reachable.
- **Stop**: Automatically captures completed conversation turns incrementally from the session transcript and submits immutable staged sources to `observe` with causal `SourceOrder` and shared `MemorySession` receipts.

## Active Tool Discipline

1. **Recall before consequential decisions or edits**: Call `recall` (`mode: "action"` or `mode: "answer"`) before making architectural choices, adding schemas/APIs, or acting on project conventions where implicit constraints may apply. Use `target_ref` alone for deterministic model-free entity briefings, and `detail: "evidence"` when provenance or completeness coverage matters.
2. **Preserve revision history semantics**: When updating an existing belief via `revise`, always pick the accurate `change_kind`:
   - `world_change`: the earlier fact was true at its time and changed later (temporal succession).
   - `correction`: the actor misstated an earlier claim (same-actor supersession).
   - `misrecorded`: the Brain recorded something the actor never said (recording repair; never fabricate an actor withdrawal).
3. **Never self-grade**: Record human or instrumented outcomes via `feedback` with verbatim content/origin. Applicability or agent commentary never promotes a Skill to `validated`.
4. **Governed forgetting**: Call `forget` only on explicit user deletion/erasure requests and inspect the returned erasure status (`completed` vs `planned`/`partial`).
5. **Load the `kip-memory` skill** or MCP resources (`kip://docs/memory-interface`, `kip://docs/vocabulary-basic`) when you need detailed protocol guidance without bloating context.
