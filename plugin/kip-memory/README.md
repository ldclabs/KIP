# Antigravity `kip-memory` Plugin

Native KIP 2.0 cognitive persistent memory bundle for Antigravity, connecting lifecycle hooks, a persistent local **Anda Brain** daemon manager, and `@ldclabs/kip-mcp`.

## Components

- `plugin.json`: Antigravity plugin manifest (`0.6.0`, no secret prompts). It ships with `"disabled": true`; see [Install](#install--manage-local-daemon) to turn it on.
- `mcp_config.json`: Launches `@ldclabs/kip-mcp` (`hooks/mcp-entry.mjs`) exposing the five KIP 2.0 Memory Interface tools (`observe`, `recall`, `revise`, `feedback`, `forget`) plus on-demand `kip://docs/*` resources. Dynamically routes every tool call to the active workspace's Space via `PLUGIN_DATA/routing.json` (never locking onto `PLUGIN_ROOT` or `~/.gemini`).
- `hooks.json`:
  - `SessionStart` (`hooks/session-start.mjs`): Skips derived child subagent conversations (`ConversationService/GetConversation` `parentConversationId` + trajectory fallback), atomically records the active workspace route, auto-ensures local `anda_brain` on `127.0.0.1:8042` when needed, and requests one portable, deterministic, model-free startup briefing through the standard Memory Interface (`recall({ mode: "resume", detail: "brief" })`) in `<300ms` and `<= 420` tokens (with zero private `/execute_kip_readonly` calls). Attention comes first, and attention that does not fit stays unread for the next recall or session. A derived memory whose premise has changed surfaces its dependency caveat. Writes the Brain could not process are reported once and then no longer waited for. Fails open (`{}`) when unreachable or empty.
  - `Stop` (`hooks/stop-observe.mjs`): Skips derived child subagent conversations and defers mid-turn pauses (`payload.fullyIdle === false`) without advancing the cursor, atomically updates the active workspace route, reads every completed `USER_INPUT` and final `PLANNER_RESPONSE` step after the last captured one from `transcriptPath` (oldest first, six messages per source; a long backlog continues at the next `Stop`), leaves out a turn in which `forget` ran, binds unnamed workspace user turns to canonical `workspace_user`, stages verbatim role-attributed sources with causal `SourceOrder`, submits `observe`, and shares `outstanding` processing receipts with MCP and `SessionStart` through `PLUGIN_DATA/sessions/<space>.json`. Always fails open (`{"decision":"allow"}`).
- `scripts/brain-daemon.mjs`: Safe local `anda_brain` daemon manager (`start` / `stop` / `status` / `ensure`) backed by persistent `PLUGIN_DATA/brain-db`, autonomous background sleep Maintenance (`WorkingState` refresh, completed `Commitment` closure, and `Event` consolidation), single-instance lockfile, log rotation, `/health` probe, and in-memory allowlisted `../anda-brain/.env` loading with zero secret exposure.
- `rules/AGENTS.md`: Always-on operational discipline for KIP memory usage.
- `skills/kip-memory/SKILL.md`: Progressive-disclosure KIP 2.0 memory skill (identical to `skill/kip-memory/SKILL.md`).

## Environment Variables

| Variable | Default | Purpose |
| --- | --- | --- |
| `KIP_BRAIN_BASE_URL` | `http://127.0.0.1:8042` | Base URL of local or remote `anda_brain`. |
| `KIP_MEMORY_URL` | `${KIP_BRAIN_BASE_URL}/v1/${KIP_SPACE_ID}/memory` | Explicit Memory Interface endpoint URL (overrides `KIP_BRAIN_BASE_URL` path). Without `KIP_SPACE_ID`, its `/v1/<space>/memory` path also names the Space. |
| `KIP_SPACE_ID` | `agy_<workspace_slug>` (or active `routing.json` / `agy_default`) | Explicit Space ID override (`[a-z0-9_]{1,64}`); auto-created via `/admin/create_space` on local `anda_brain` if absent. |
| `KIP_NO_AUTOSTART` | *(unset)* | Set to `1` to disable automatic local `127.0.0.1:8042` daemon startup when offline. |
| `KIP_DAEMON_DB_DIR` | `${PLUGIN_DATA}/brain-db` | Persistent storage directory used by `scripts/brain-daemon.mjs`. |
| `KIP_API_KEY` | *(unset)* | Optional bearer token for authenticated Brain endpoints. |
| `KIP_HOOK_DISABLED` | *(unset)* | Set to `1` to bypass `SessionStart` and `Stop` hooks immediately. |
| `KIP_HOOK_DEBUG` | *(unset)* | Set to `1` to print the reason to stderr when a hook fails open. |

The default Space comes from the workspace folder's name. A name without usable characters (such as `我的项目`) or a reserved one (such as `config`) also gets a short hash of its path, and a window without a workspace uses `agy_default`. Folders with the same name share one Space unless `KIP_SPACE_ID` separates them.

## Install & Manage Local Daemon

```sh
pnpm --filter @ldclabs/kip-lang build
pnpm --filter @ldclabs/kip-mcp build
node plugin/kip-memory/scripts/install-local.mjs
node ~/.gemini/config/plugins/kip-memory/scripts/brain-daemon.mjs ensure
node ~/.gemini/config/plugins/kip-memory/scripts/brain-daemon.mjs status
```

The installer replaces its target directory as a whole. It refuses one that is not empty unless it holds an earlier install of this plugin.

The plugin is installed disabled, so neither its hooks nor its tools run yet. To enable it, set `"disabled": false` in `~/.gemini/config/plugins/kip-memory/plugin.json`. Installing again resets the switch.

The startup briefing needs a Brain that answers `recall({ mode: "resume" })` without a query or `target_ref` ([`KIP2-MIF-022`](../../conformance/vectors/interface/KIP2-MIF-022.json)): `anda_brain` `0.16.0` or later. An older Brain refuses the request, and `SessionStart` then injects nothing; `KIP_HOOK_DEBUG=1` prints the refusal.

## Tests

The offline suite runs the hooks, the MCP entry, the daemon manager and the installer against a mock Brain. It needs only the two packages built above:

```sh
node --test plugin/kip-memory/test/hooks.test.mjs
```

The live end-to-end check drives the installed plugin against a real `anda_brain` and spends model tokens:

```sh
node plugin/kip-memory/test/e2e-live.test.mjs
```
