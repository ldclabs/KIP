# `@ldclabs/kip-mcp`

Native **KIP 2.0 Memory Interface** MCP server built on `@ldclabs/kip-lang`'s `MemorySession`.

## Features

- **Five Memory Interface tools** (`observe`, `recall`, `revise`, `feedback`, `forget`) with flat JSON Schemas (zero `oneOf`/`anyOf`/`allOf` combinators — safe for Claude, OpenAI strict mode, and Gemini tool calling).
- **Automatic processing-barrier & cursor bookkeeping**: wraps `MemorySession` to retain pending `receipt_ref`s, attach `after` barriers on subsequent `recall` calls, clear receipts only after a trusted `available` response, and carry `attention_cursor` across `attention` / `resume` recalls.
- **Deterministic entity briefings**: calling `recall` with `target_ref` and no `query` forwards the model-free entity briefing contract (Memory Interface §4).
- **On-demand MCP Resources**: exposes compact KIP 2.0 role and vocabulary cards (`kip://docs/memory-interface`, `kip://docs/vocabulary-basic`, `kip://docs/vocabulary`, `kip://docs/recall-card`, `kip://docs/formation-card`, `kip://docs/syntax`) so models load ~5–15 KB on demand instead of 100 KB+ of full specs.
- **Zero external runtime dependencies**: depends only on `@ldclabs/kip-lang`.

## Environment variables (stdio CLI)

| Variable | Default | Purpose |
| --- | --- | --- |
| `KIP_MEMORY_URL` | `http://127.0.0.1:8080/kip/memory` | KIP 2.0 Memory Interface Brain HTTP endpoint |
| `KIP_API_KEY` | *(unset)* | Optional Bearer token sent in `Authorization` |
| `KIP_SPACE_ID` | `personal://default` | Authorized MemorySpace ID |
| `KIP_TASK_REF` | *(unset)* | Optional task handle for `scope.task_ref` |
| `KIP_CONTEXT_REFS` | *(unset)* | Optional comma-separated context Concept IDs |

## Running

```sh
pnpm --filter @ldclabs/kip-mcp build
node packages/kip-mcp/dist/cli.js
```

## Programmatic embedding

```ts
import { KipMcpServer, createHttpMemoryTransport } from '@ldclabs/kip-mcp'

const server = new KipMcpServer({
  session: {
    space_id: 'personal://alice',
    scope: { task_ref: 'task-9', context_refs: [] },
    outstanding: []
  },
  transport: createHttpMemoryTransport({
    url: 'http://127.0.0.1:8080/kip/memory',
    apiKey: process.env.KIP_API_KEY
  })
})
```
