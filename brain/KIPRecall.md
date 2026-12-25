# Direct KIP: Recall card

**[English](./KIPRecall.md) | [中文](./KIPRecall_CN.md)**

For a model implementing Brain Recall. The [Recall policy](./BrainRecall.md) owns
selection and interpretation; [Core](../SPECIFICATION.md) owns semantics.
Use a read-only execution path. No read changes strength, confidence or grades.

Start from the authorized context and live vocabulary:

```kip
DESCRIBE PRIMER MODE "compact"
```

The [vocabulary card](./KIPVocabulary.md) lists the standard types, Predicates, Facets and
Structural Fields in one line each; for `memory_basic` deployments, load the trimmed
[basic vocabulary card](./KIPVocabulary-basic.md) instead (~6 KB vs 100 KB+ for the full
specification and Profile), and let `DESCRIBE PRIMER` add this Space's own draft symbols.

Ground unfamiliar entities, preserving ambiguity. Keyword is the baseline; use
semantic/hybrid only where advertised. A search miss is not canonical absence.

```kip
SEARCH CONCEPT :query MODE "keyword" LIMIT 10
```

When grounding and belief belong in one read, bind the hits inside the query; the
pattern's LIMIT bounds the candidates and the score is relevance, never confidence:

```kip
FIND(?person.name, ?home)
WHERE {
  ?person SEARCH CONCEPT :query WITH TYPE "Person" LIMIT 10
  ?home BELIEF SLOT (?person, "lives_in")
}
WITH EPISTEMIC {context_refs: :contexts, purpose: "answer_user", policy: "kip:memory-default"}
LIMIT 5
```

Use final BELIEF for facts. All parameters below are complete bound values and
exact known references; context is supplied, never guessed as universal.

```kip
FIND(?belief)
WHERE { ?belief BELIEF (:subject, :predicate, :object) }
WITH EPISTEMIC {context_refs: :contexts, purpose: "answer_user", explanation: "summary"}
```

Use a slot to inspect alternative values. Both forms account for applicable conflicts.
Under `kip:memory-default` a task-scoped value outranks a general one in its task and a
person's own statement outranks hearsay; an outranked value is `uncertain`, never
`rejected`. A value that changed is not a conflict: its successor ends it, and `FOR TIME`
before the change still answers it.

```kip
FIND(?slot)
WHERE { ?slot BELIEF SLOT (:subject, :predicate) }
FOR TIME :world_time
WITH EPISTEMIC {context_refs: :contexts, purpose: "answer_user", explanation: "ledger"}
```

To read everything held about one known entity, use bounded deterministic queries instead
of a free-form search: deduplicated Propositions in both directions (newest first, each
with its final belief) paired with authorized structural memory products (`Commitment`,
`Event`, `Insight`, `Watch`) linked to the entity (also available as a deterministic,
model-free `recall` with `target_ref` and no `query` in Memory Interface §4, or via
`buildEntityBriefingQuery` and `buildEntityStructureQuery` in `@ldclabs/kip-lang`). Page
with the cursor; an entity with no visible claim returns no rows, which is not absence.

```kip
FIND(?p, ?belief)
WHERE {
  ?p (:entity, ?predicate, ?object)
  UNION { ?p (?subject, ?predicate, :entity) }
  ?belief BELIEF (?p)
}
WITH EPISTEMIC {context_refs: :contexts, purpose: "answer_user", policy: "kip:memory-default"}
ORDER BY ?p._system.created_at DESC, ?p.id DESC
LIMIT 20
```

Raw history is for source inspection, not a shortcut to accepted belief:

```kip
FIND(?assertion)
WHERE { ?assertion ASSERTION {proposition: :proposition} }
LIMIT 20
```

AS OF SEQ selects retained cognitive history; FOR TIME selects world validity.
Cursors are opaque and current authorization still applies. Follow every required
page or disclose incomplete coverage. For resume, use task-scoped WorkingState
plus changes through a declared watermark, validating all computation dependencies.

Return essential facts, constraints, conflicts, failures, candidates and unknowns.
Check virtual dependency validity before using derived cognition. Keep applicable
warnings even when output is short; a basis or ranking score is not permission.
A pending Memory Interface after barrier cannot be satisfied by a fresh index alone.
Expand evidence only as needed; full ProjectionBasis/RecallCoverage stay attached
to the result or a governed binding handle. Never invent unavailable history.

[Complete syntax](../KIPSyntax.md) is available for aggregates, paths and uncommon
META operations. It need not be loaded for each ordinary recall.
