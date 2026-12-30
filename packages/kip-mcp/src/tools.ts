/**
 * MCP tool definitions for the five KIP 2.0 Memory Interface intents
 * (`observe`, `recall`, `revise`, `feedback`, `forget`).
 *
 * Every `inputSchema` is deliberately flat and omits `oneOf`, `anyOf`, and
 * `allOf` combinators. Optional arguments are represented by omission.
 */
export interface McpToolDefinition {
  name: 'observe' | 'recall' | 'revise' | 'feedback' | 'forget'
  description: string
  inputSchema: Record<string, unknown>
}

const SOURCE_INPUT_PROPERTIES = {
  source_ref: {
    type: 'string',
    minLength: 1,
    maxLength: 1024,
    description:
      'Immutable host-captured source handle. Provide exactly one of source_ref or content.'
  },
  content: {
    type: 'string',
    minLength: 1,
    description:
      'Source text to capture when the host issued no source_ref; the adapter sends it to the Brain, which stores it as an immutable source. Copy it verbatim: a paraphrase would be recorded as what the source said. Provide exactly one of source_ref or content.'
  },
  source_kind: {
    type: 'string',
    enum: ['message', 'tool_trace', 'document', 'artifact'],
    description: 'Optional source kind when staging inline content (defaults to "message").'
  },
  media_type: {
    type: 'string',
    minLength: 1,
    maxLength: 256,
    description: 'Optional media type when staging inline content (defaults to "text/plain").'
  },
  observed_at: {
    type: 'string',
    description:
      'Optional UTC millisecond timestamp (YYYY-MM-DDTHH:mm:ss.SSSZ) of when the source was said or happened. Set it for anything not happening now; omitted means the time of this call.'
  },
  source_actor: {
    type: 'string',
    minLength: 1,
    maxLength: 1024,
    description: 'Optional semantic actor ref associated with inline content.'
  }
} as const

export const MEMORY_INTERFACE_TOOLS: readonly McpToolDefinition[] = [
  {
    name: 'observe',
    description:
      'Admit an immutable source into KIP 2.0 Brain formation. Supply `source_ref` when pre-captured by the host, or verbatim `content` when there is no handle. Repeat an unanswered call with the same arguments: the retry reuses its idempotency key.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        ...SOURCE_INPUT_PROPERTIES,
        idempotency_key: {
          type: 'string',
          minLength: 1,
          maxLength: 1024,
          description: 'Optional caller-supplied idempotency key; auto-derived canonically when omitted.'
        },
        request_id: {
          type: 'string',
          minLength: 1,
          maxLength: 1024,
          description: 'Optional transport correlation ID (never affects idempotency key).'
        },
        max_output_tokens: {
          type: 'integer',
          minimum: 1,
          description: 'Optional response token budget.'
        },
        deadline_ms: {
          type: 'integer',
          minimum: 1,
          description: 'Optional request deadline in milliseconds.'
        },
        requires: {
          type: 'array',
          items: {
            type: 'string',
            enum: ['memory_basic', 'memory_experience', 'memory_learning']
          },
          description: 'Optional Memory Interface bundle requirements (defaults to memory_basic).'
        }
      }
    }
  },
  {
    name: 'recall',
    description:
      'Read-only KIP 2.0 memory recall. Provide `query` for open search, `target_ref` for a deterministic entity briefing or handle expansion, `mode: "resume"` (without `query` or `target_ref`) for a deterministic model-free task/session resume briefing with raised attention, or `mode: "attention"` to poll attention without a query. Outstanding processing receipts are included in `after`.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        query: {
          type: 'string',
          minLength: 1,
          maxLength: 4096,
          description:
            'Question or retrieval intent. Provide query, target_ref, or mode "resume" / "attention".'
        },
        target_ref: {
          type: 'string',
          minLength: 1,
          maxLength: 1024,
          description:
            'Entity/Concept ref for a deterministic model-free entity briefing (when query is omitted), or a continuation/result handle to expand.'
        },
        mode: {
          type: 'string',
          enum: ['answer', 'action', 'resume', 'attention'],
          description: 'Recall mode: answer (default), action, resume, or attention.'
        },
        goal: {
          type: 'string',
          minLength: 1,
          maxLength: 4096,
          description: 'Optional current task goal.'
        },
        context: {
          type: 'string',
          minLength: 1,
          maxLength: 4096,
          description: 'Transient caller-supplied situation (never an implicit write).'
        },
        after: {
          type: 'array',
          items: { type: 'string', minLength: 1, maxLength: 1024 },
          description: 'Optional extra receipt_refs to wait for in addition to session outstanding receipts.'
        },
        detail: {
          type: 'string',
          enum: ['brief', 'evidence'],
          description: 'brief (default) or evidence (expands ProjectionBasis and RecallCoverage).'
        },
        valid_at: {
          type: 'string',
          description: 'Optional world-validity UTC timestamp (YYYY-MM-DDTHH:mm:ss.SSSZ).'
        },
        as_of_seq: {
          type: 'integer',
          minimum: 0,
          description: 'Optional historical cognitive snapshot sequence.'
        },
        attention_cursor: {
          type: 'string',
          minLength: 1,
          maxLength: 1024,
          description: 'Optional explicit attention cursor; defaults to the session kept cursor.'
        },
        request_id: {
          type: 'string',
          minLength: 1,
          maxLength: 1024
        },
        max_output_tokens: {
          type: 'integer',
          minimum: 1
        },
        deadline_ms: {
          type: 'integer',
          minimum: 1
        },
        requires: {
          type: 'array',
          items: {
            type: 'string',
            enum: ['memory_basic', 'memory_experience', 'memory_learning']
          }
        }
      }
    }
  },
  {
    name: 'revise',
    description:
      'Record a revision from an immutable `source_ref` (or verbatim `content`), distinguishing `correction` (actor supersession), `world_change` (temporal succession), `misrecorded` (recording repair without actor withdrawal), or `unspecified`.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        ...SOURCE_INPUT_PROPERTIES,
        target_ref: {
          type: 'string',
          minLength: 1,
          maxLength: 1024,
          description: 'Optional existing memory/Assertion handle being revised.'
        },
        change_kind: {
          type: 'string',
          enum: ['correction', 'world_change', 'misrecorded', 'unspecified'],
          description: 'Which of the three revision histories applies (never use correction for a world change or misrecording).'
        },
        idempotency_key: {
          type: 'string',
          minLength: 1,
          maxLength: 1024
        },
        request_id: {
          type: 'string',
          minLength: 1,
          maxLength: 1024
        },
        max_output_tokens: {
          type: 'integer',
          minimum: 1
        },
        deadline_ms: {
          type: 'integer',
          minimum: 1
        },
        requires: {
          type: 'array',
          items: {
            type: 'string',
            enum: ['memory_basic', 'memory_experience', 'memory_learning']
          }
        }
      }
    }
  },
  {
    name: 'feedback',
    description:
      'Preserve attributed human or instrumented feedback (`source_ref` or verbatim `content`) without treating self-report as a validated Skill grade.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        ...SOURCE_INPUT_PROPERTIES,
        decision_ref: {
          type: 'string',
          minLength: 1,
          maxLength: 1024,
          description: 'Optional action_gate DecisionRecord Activity ref.'
        },
        attempt_ref: {
          type: 'string',
          minLength: 1,
          maxLength: 1024,
          description: 'Optional Skill AttemptRecord Activity ref.'
        },
        idempotency_key: {
          type: 'string',
          minLength: 1,
          maxLength: 1024
        },
        request_id: {
          type: 'string',
          minLength: 1,
          maxLength: 1024
        },
        max_output_tokens: {
          type: 'integer',
          minimum: 1
        },
        deadline_ms: {
          type: 'integer',
          minimum: 1
        },
        requires: {
          type: 'array',
          items: {
            type: 'string',
            enum: ['memory_basic', 'memory_experience', 'memory_learning']
          }
        }
      }
    }
  },
  {
    name: 'forget',
    description:
      'Execute a bounded, governed KIP 2.0 ErasurePlan on an exact `target_ref` (`payload_only` or `semantic`) and report actual coverage.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      required: ['target_ref', 'mode'],
      properties: {
        target_ref: {
          type: 'string',
          minLength: 1,
          maxLength: 1024,
          description: 'Exact bounded target element or selection handle (never raw KIP command text).'
        },
        mode: {
          type: 'string',
          enum: ['payload_only', 'semantic'],
          description: 'payload_only removes Evidence bytes while preserving structure; semantic runs full controlled-copy forgetting.'
        },
        idempotency_key: {
          type: 'string',
          minLength: 1,
          maxLength: 1024
        },
        request_id: {
          type: 'string',
          minLength: 1,
          maxLength: 1024
        },
        max_output_tokens: {
          type: 'integer',
          minimum: 1
        },
        deadline_ms: {
          type: 'integer',
          minimum: 1
        },
        requires: {
          type: 'array',
          items: {
            type: 'string',
            enum: ['memory_basic', 'memory_experience', 'memory_learning']
          }
        }
      }
    }
  }
] as const
