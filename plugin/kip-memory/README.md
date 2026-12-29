# Antigravity `kip-memory` Plugin

Native KIP 2.0 cognitive persistent memory bundle for Antigravity, connecting lifecycle hooks, a persistent local **Anda Brain** daemon manager, and `@ldclabs/kip-mcp`.

## Components

- `plugin.json`: Antigravity plugin manifest (`0.5.0`, enabled by default, no secret prompts).
- `mcp_config.json`: Launches `@ldclabs/kip-mcp` (`hooks/mcp-entry.mjs`) exposing the five KIP 2.0 Memory Interface tools (`observe`, `recall`, `revise`, `feedback`, `forget`) plus on-demand `kip://docs/*` resources. Dynamically routes every tool call to the active workspace's Space via `PLUGIN_DATA/routing.json` (never locking onto `PLUGIN_ROOT` or `~/.gemini`).
- `hooks.json`:
  - `SessionStart` (`hooks/session-start.mjs`): Skips derived child subagent conversations (`ConversationService/GetConversation` `parentConversationId` + trajectory fallback), atomically records the active workspace route, auto-ensures local `anda_brain` on `127.0.0.1:8042` when needed, and assembles a deterministic, model-free startup briefing (`recall` `mode: "attention"` + indexed high-value `execute_kip_readonly` Concept batch over `WorkingState`, `Insight`, `Commitment`, `Skill`, `SelfModel`, `Person`, and domain entities ordered by freshness + parallel `recall(target_ref)` entity briefings) in `<300ms` and `<= 420` tokens. Fails open (`{}`) when unreachable or empty.
  - `Stop` (`hooks/stop-observe.mjs`): Skips derived child subagent conversations and defers mid-turn pauses (`payload.fullyIdle === false`) without advancing the cursor, atomically updates the active workspace route, incrementally reads completed `USER_INPUT` and final `PLANNER_RESPONSE` steps from `transcriptPath`, binds unnamed workspace user turns to canonical `workspace_user`, stages verbatim role-attributed sources with causal `SourceOrder`, submits `observe`, and shares `outstanding` processing receipts with MCP and `SessionStart` through `PLUGIN_DATA/sessions/<space>.json`. Always fails open (`{"decision":"allow"}`).
- `scripts/brain-daemon.mjs`: Safe local `anda_brain` daemon manager (`start` / `stop` / `status` / `ensure`) backed by persistent `PLUGIN_DATA/brain-db`, autonomous background sleep Maintenance (`WorkingState` refresh, completed `Commitment` closure, and `Event` consolidation), single-instance lockfile, log rotation, `/health` probe, and in-memory allowlisted `../anda-brain/.env` loading with zero secret exposure.
- `rules/AGENTS.md`: Always-on operational discipline for KIP memory usage.
- `skills/kip-memory/SKILL.md`: Progressive-disclosure KIP 2.0 memory skill (identical to `skill/kip-memory/SKILL.md`).

## Environment Variables

| Variable | Default | Purpose |
| --- | --- | --- |
| `KIP_BRAIN_BASE_URL` | `http://127.0.0.1:8042` | Base URL of local or remote `anda_brain`. |
| `KIP_MEMORY_URL` | `${KIP_BRAIN_BASE_URL}/v1/${KIP_SPACE_ID}/memory` | Explicit Memory Interface endpoint URL (overrides `KIP_BRAIN_BASE_URL` path). |
| `KIP_SPACE_ID` | `agy_<workspace_slug>` (or active `routing.json` / `agy_default`) | Explicit Space ID override (`[a-z0-9_]{1,64}`); auto-created via `/admin/create_space` on local `anda_brain` if absent. |
| `KIP_NO_AUTOSTART` | *(unset)* | Set to `1` to disable automatic local `127.0.0.1:8042` daemon startup when offline. |
| `KIP_DAEMON_DB_DIR` | `${PLUGIN_DATA}/brain-db` | Persistent storage directory used by `scripts/brain-daemon.mjs`. |
| `KIP_API_KEY` | *(unset)* | Optional bearer token for authenticated Brain endpoints. |
| `KIP_HOOK_DISABLED` | *(unset)* | Set to `1` to bypass `SessionStart` and `Stop` hooks immediately. |

## Install & Manage Local Daemon

```sh
pnpm --filter @ldclabs/kip-lang build
pnpm --filter @ldclabs/kip-mcp build
node plugin/kip-memory/scripts/install-local.mjs
node ~/.gemini/config/plugins/kip-memory/scripts/brain-daemon.mjs ensure
node ~/.gemini/config/plugins/kip-memory/scripts/brain-daemon.mjs status
```

## Live End-to-End Verification

```sh
node plugin/kip-memory/test/e2e-live.test.mjs
```
