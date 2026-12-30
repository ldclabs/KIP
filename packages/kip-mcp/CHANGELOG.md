# Changelog

All notable changes to `@ldclabs/kip-mcp` are documented here.

## 0.3.0

- `observe`, `revise` and `feedback` accept inline `content` in place of
  `source_ref`. The server captures it through the Brain's `stage` operation
  and then sends the write.
- Repeating an inline call whose answer was lost sends the same idempotency
  key and capture time (isolated by intent and mutation arguments, and
  checkpointed to `KIP_SESSION_FILE` across CLI restarts), so the retry is not
  recorded as a second observation.
- A `forget` that returns `partial` no longer joins the receipts later recalls
  wait for. It reports incomplete erasure, not queued processing, and would keep
  every recall pending until someone retried it.
- `recall` accepts `mode: "resume"` without `query` or `target_ref`, forwarding
  the deterministic query-less resume request alongside the session's `after`
  barrier and `attention_cursor`.

## 0.2.0

- Process tool calls in session order so a recall sees receipts from earlier
  writes. A successful recall must account for every requested receipt and
  report complete coverage.
- Set `KIP_SESSION_FILE` to restore outstanding receipts and the attention
  cursor when the stdio CLI restarts in the same Space and scope.
- The CLI defaults to `http://127.0.0.1:8042/v1/{space_id}/memory`. Set
  `KIP_MEMORY_URL` to use another endpoint.
- Include all six reference cards in the npm package so `resources/read`
  works from an installed server.

## 0.1.0

- Add a stdio MCP server for the five KIP 2.0 Memory Interface intents
  (`observe`, `recall`, `revise`, `feedback` and `forget`).
- Expose the Memory Interface, vocabulary, recall, formation and syntax cards
  as MCP resources. Embedders can use `KipMcpServer` with a custom transport
  or connect to a Brain endpoint with `createHttpMemoryTransport`.
