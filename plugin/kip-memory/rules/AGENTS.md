# KIP 2.0 Persistent Memory Rules

This plugin connects Antigravity to a KIP 2.0 Cognitive Nexus / Anda Brain through lifecycle hooks, an auto-ensured local `anda_brain` daemon (`127.0.0.1:8042`), and the `kip-memory` MCP server (`observe`, `recall`, `revise`, `feedback`, `forget`).

## Lifecycle Automation

- **Dynamic Workspace Routing**: `SessionStart` and `Stop` skip derived child subagents and atomically maintain the active root workspace-to-Space routing table under `PLUGIN_DATA/routing.json` so `mcp-entry.mjs` routes every tool call to the active workspace's `agy_<repo>` Space across multi-window switches.
- **SessionStart**: Auto-ensures local `127.0.0.1:8042` (unless `KIP_NO_AUTOSTART=1`) and injects a concise, `<300ms`, `<=420`-token deterministic memory briefing from one `recall({ mode: "resume" })`: raised `attention`, then the in-scope `WorkingState`, open `Commitment`s, constraints and other high-value memory the Brain selects.
- **Stop**: Defers mid-turn background-task pauses (`fullyIdle === false`), incrementally captures completed root conversation turns from the session transcript with canonical `workspace_user` attribution, and submits immutable staged sources to `observe` with causal `SourceOrder` and shared `MemorySession` receipts. A turn in which `forget` ran is not captured, so what it erased is not stored again.

## Active Tool Discipline

1. **Recall before consequential decisions or edits**: Call `recall` (`mode: "action"` or `mode: "answer"`) before making architectural choices, adding schemas/APIs, or acting on project conventions where implicit constraints or past debugging skills may apply. Use `target_ref` alone for deterministic model-free entity briefings, and `detail: "evidence"` when provenance or completeness coverage matters.
2. **Preserve revision history semantics**: When updating an existing belief via `revise`, always pick the accurate `change_kind`:
   - `world_change`: the earlier fact was true at its time and changed later (temporal succession).
   - `correction`: the actor misstated an earlier claim (same-actor supersession).
   - `misrecorded`: the Brain recorded something the actor never said (recording repair; never fabricate an actor withdrawal).
3. **Never self-grade**: Record human or instrumented outcomes via `feedback` with verbatim content/origin. Applicability or agent commentary never promotes a Skill to `adopted` or `validated`.
4. **Governed forgetting**: Call `forget` only on explicit user deletion/erasure requests and inspect the returned erasure status (`completed` vs `planned`/`partial`).
5. **Load the `kip-memory` skill** or MCP resources (`kip://docs/memory-interface`, `kip://docs/vocabulary-basic`) when you need detailed protocol guidance without bloating context.
