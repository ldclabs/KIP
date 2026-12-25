# `@ldclabs/kip-mcp`

Native **KIP 2.0 Memory Interface** MCP server built on `@ldclabs/kip-lang`'s `MemorySession`.

## Features

- **Five Memory Interface tools** (`observe`, `recall`, `revise`, `feedback`, `forget`) with flat JSON Schemas (zero `oneOf`/`anyOf`/`allOf`). Omit optional arguments.
- **Standalone inline staging & host `source_ref` mode**: `observe`, `revise`, and `feedback` accept either a pre-captured `source_ref` or inline `content` (staged automatically via `MemorySession.stage()` before mutation, so standalone MCP hosts need no capture middleware). The connected Brain must serve the optional `stage` operation; one that does not answers `UnsupportedCapability`.
- **Safe retries of inline content**: without `observed_at` the server adds the capture time and keeps it until the write is answered, so repeating an unanswered call sends the same idempotency key instead of a second observation. That memory lasts for the process. Pass `observed_at` or `idempotency_key` when a retry must survive a restart.
- **Automatic processing-barrier & cursor bookkeeping**: wraps `MemorySession` to retain pending `receipt_ref`s, attach `after` barriers on subsequent `recall` calls, clear receipts only after a trusted `available` response, and carry `attention_cursor` across `attention` / `resume` recalls.
- **Deterministic entity briefings**: calling `recall` with `target_ref` and no `query` forwards the model-free entity briefing contract (Memory Interface §4).
- **On-demand MCP Resources**: exposes compact KIP 2.0 role and vocabulary cards (`kip://docs/memory-interface`, `kip://docs/vocabulary-basic`, `kip://docs/vocabulary`, `kip://docs/recall-card`, `kip://docs/formation-card`, `kip://docs/syntax`) so models load ~5–15 KB on demand instead of 100 KB+ of full specs.
- **Zero external runtime dependencies**: depends only on `@ldclabs/kip-lang`.

## Environment variables (stdio CLI)

| Variable | Default | Purpose |
| --- | --- | --- |
| `KIP_MEMORY_URL` | `http://127.0.0.1:8042/v1/{space_id}/memory` | Anda Brain's local endpoint for the configured Space. Set a full URL for another deployment. |
| `KIP_API_KEY` | *(unset)* | Optional Bearer token sent in `Authorization` |
| `KIP_SPACE_ID` | `personal://default` | Authorized MemorySpace ID |
| `KIP_TASK_REF` | *(unset)* | Optional task handle for `scope.task_ref` |
| `KIP_CONTEXT_REFS` | *(unset)* | Optional comma-separated context Concept IDs |
| `KIP_SESSION_FILE` | *(unset)* | Path to the host's session checkpoint. Use a dedicated file per client session, credential and Space to resume its receipts and attention cursor after restarting the CLI. |

## Running

```sh
pnpm --filter @ldclabs/kip-mcp... build
KIP_SPACE_ID=my_space node packages/kip-mcp/dist/cli.js
```

## Programmatic embedding

```ts
import { KipMcpServer, createHttpMemoryTransport } from '@ldclabs/kip-mcp'

const server = new KipMcpServer({
  session: {
    space_id: 'my_space',
    scope: { task_ref: 'task-9', context_refs: [] },
    outstanding: []
  },
  transport: createHttpMemoryTransport({
    url: 'http://127.0.0.1:8042/v1/my_space/memory',
    apiKey: process.env.KIP_API_KEY
  })
})
```
