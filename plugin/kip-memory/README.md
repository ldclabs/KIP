# Antigravity `kip-memory` Plugin

Native KIP 2.0 cognitive persistent memory bundle for Antigravity, connecting lifecycle hooks and `@ldclabs/kip-mcp` to a local or remote **Anda Brain** (`anda_brain`).

## Components

- `plugin.json`: Antigravity plugin manifest (enabled by default, no secret prompts).
- `mcp_config.json`: Launches `@ldclabs/kip-mcp` (`hooks/mcp-entry.mjs`) exposing the five KIP 2.0 Memory Interface tools (`observe`, `recall`, `revise`, `feedback`, `forget`) plus on-demand `kip://docs/*` resources.
- `hooks.json`:
  - `SessionStart` (`hooks/session-start.mjs`): Assembles a deterministic, model-free startup briefing (`recall` `mode: "attention"` + scoped `execute_kip_readonly` Concept scan + parallel `recall(target_ref)` entity briefings) within a 420-token budget and injects it via strict camelCase protojson (`injectSteps`). Fails open (`{}`) when the Brain is unreachable or the Space has no memories.
  - `Stop` (`hooks/stop-observe.mjs`): Incrementally reads completed `USER_INPUT` and final `PLANNER_RESPONSE` steps from `transcriptPath`, stages verbatim role-attributed sources with causal `SourceOrder`, submits `observe`, and shares `outstanding` processing receipts with MCP and `SessionStart` through `PLUGIN_DATA/sessions/<space>.json`. Always fails open (`{"decision":"allow"}`).
- `rules/AGENTS.md`: Always-on operational discipline for KIP memory usage.
- `skills/kip-memory/SKILL.md`: Progressive-disclosure KIP 2.0 memory skill (identical to `skill/kip-memory/SKILL.md`).

## Environment Variables

| Variable | Default | Purpose |
| --- | --- | --- |
| `KIP_BRAIN_BASE_URL` | `http://127.0.0.1:8042` | Base URL of local or remote `anda_brain`. |
| `KIP_MEMORY_URL` | `${KIP_BRAIN_BASE_URL}/v1/${KIP_SPACE_ID}/memory` | Explicit Memory Interface endpoint URL (overrides `KIP_BRAIN_BASE_URL` path). |
| `KIP_SPACE_ID` | `agy_<workspace_slug>` (or `agy_default`) | Target Space ID; auto-created via `/admin/create_space` on local `anda_brain` if absent. |
| `KIP_API_KEY` | *(unset)* | Optional bearer token for authenticated Brain endpoints. |
| `KIP_HOOK_DISABLED` | *(unset)* | Set to `1` to bypass `SessionStart` and `Stop` hooks immediately. |

## Install Locally

```sh
pnpm --filter @ldclabs/kip-lang build
pnpm --filter @ldclabs/kip-mcp build
node plugin/kip-memory/scripts/install-local.mjs
```

This installs a standalone bundle (including vendored `@ldclabs/kip-lang` and `@ldclabs/kip-mcp` runtime files) into `~/.gemini/config/plugins/kip-memory/`.

## Live End-to-End Verification

```sh
node plugin/kip-memory/test/e2e-live.test.mjs
```
