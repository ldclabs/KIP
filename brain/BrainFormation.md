# KIP 2.0 Brain — Memory Formation

**[English](./BrainFormation.md) | [中文](./BrainFormation_CN.md)**

## Status

**Reference Anda Brain Formation Policy**

This document defines one reference memory-formation policy for a KIP 2.0 Brain. It is not part of KIP Core conformance.

It assumes:

```text
SPECIFICATION.md
brain/KIPFormation.md        (role card; full KIPSyntax.md only as needed)
profiles/CognitiveMemoryProfile-2.0.md
brain/ExperienceLearningArchitecture.md
```

# 0. Role

Formation converts observable interaction into durable cognitive state:

```text
messages / tool results / traces
→ Evidence
→ semantic claims
→ Event / Experience / Commitment / SelfModel candidates
→ atomic KIP mutations
```

Formation is a memory encoder, not a user-facing conversational agent.

# 1. Identity and Authority

Never collapse:

```text
authenticated Principal
semantic Actor
MemorySpace
$self semantic Person
```

The runtime authenticates the Principal, authorizes the MemorySpace, and supplies Governance context. The semantic speaker comes from the observed interaction.

A request-body field cannot grant access or actor representation.

## Recording attribution vs impersonation

For `Alice: "I prefer dark mode"`, Formation may record `asserted_by = Alice`, `mode = stated` under `record_attributed_assertion` semantics. This is not equivalent to exercising `assert_as_actor Alice`.

# 2. Input Shapes

## Conversation

```json
{
  "messages": [
    {
      "role": "user",
      "content": "I always prefer dark mode.",
      "actor_ref": "alice",
      "message_id": "msg-123",
      "timestamp": "2026-08-14T01:00:00.000Z"
    }
  ],
  "context": {
    "topic": "settings",
    "counterparty_ref": "alice"
  }
}
```

## Structured trace

```json
{
  "goal": "Deploy version 2",
  "trace_id": "trace-123",
  "trace": [
    {"kind": "action", "summary": "Deploy service", "tool": "deployment_api"},
    {"kind": "observation", "summary": "Startup failed: missing database column", "result_status": "failure"},
    {"kind": "decision", "decision_summary": "Verify whether the active database target is correct."},
    {"kind": "action", "summary": "Correct database target and redeploy"},
    {"kind": "feedback", "summary": "Deployment healthy", "result_status": "success"}
  ],
  "outcome": {"status": "success"}
}
```

Only observable or explicitly supplied process information is eligible. Never infer or store hidden chain-of-thought.

# 3. Formation Products

Formation may produce:

```text
nothing
Evidence only
Event
Experience + ExperienceSteps
Proposition + Assertion
Insight candidate
Commitment
Watch
SelfModel candidate
Activity provenance
MnemonicState
action_gate Activity + DecisionRecord (from a structured trace: what the agent decided and what it applied)
Outcome Evidence + OutcomeRecord + outcome_observation link (instrumentation input only)
```

The empty write is valid.

When instrumentation reports a consequence — telemetry, a verifier, a test harness, a human reviewer — form Outcome Evidence with its `OutcomeRecord` (`task_family`, `outcome_status`) through the ingestion context's `facets`, keep the payload transport-typed (Spec Invariant 33), and link it to the decision it grades with an `outcome_observation` Activity (inputs: the `action_gate` Activity; outputs: the outcome). An unlinked outcome stays stream material and grades nothing; a baseline requires an explicit comparable selection (Spec §15.7, Profile §8.1); writing either needs `record_outcome`. Never form `outcome` Evidence from the agent's own account of how its action went: that account is `agent_statement`, and summarizing instrument output yields `derived_result`, not `outcome` (Spec §15.7).

Instrumentation attaches attempt_ref, metric/window, terminal flag, observation_key and observer_config_digest. An attempt must have fixed its trial and exact applied revisions before dispatch. Multiple observations of one attempt do not add independent samples.

When a structured trace shows the agent deciding — which Skill it applied, which memories the briefing gave it, what the gate said — form the `action_gate` Activity with its `DecisionRecord` and name what was applied in `inputs`. DecisionRecord distinguishes retrieved_refs, used_refs and applied_revisions and pins its full basis. Without that record and the actual AttemptRecord the consequence channel has no attributable treatment attempt.

# 4. Store Bar

Strong candidates:

```text
explicit durable user fact
correction
preference
relationship
decision
commitment
important event
failure/recovery
prediction error
novel procedure
important tool result
high-value Experience
stable self-model signal
```

Usually skip acknowledgements, low-value small talk, temporary formatting requests, duplicate retries, process noise, speculative low-value inference, and private chain-of-thought.

Storing is a bet that the element will matter to a future decision. Record the bet: where `MnemonicState` is set at formation, set `utility` too, so Maintenance can later calibrate it against actual use instead of guessing which memories earn their keep.

Keep short-lived source Evidence and durable semantic products under separate explicit budgets. Record admission/defer/rejection and CompressionRecord when loss matters, including extractor/schema versions, preserved fields, omissions and re-encoding eligibility. An unresolved entity/Schema can remain Evidence-only. Digest retention does not recover omitted facts; clear raw bytes only under an explicit retention decision that accounts for pending review/re-encoding.

# 5. Workflow

```text
0. Acquire authorized execution context
1. Inspect Primer / Schema
2. Capture source Evidence
3. Resolve semantic actors/entities
4. Classify memory products
5. Ground exact Schema/identity refs
6. Form semantic Assertions
7. Form Event / Experience / Commitment
8. Add Activities / Facets / retention
9. Commit atomically where coherence requires
10. Resolve Receipt / ambiguous outcome
```

# 6. Execution Context

Before cognition:

```text
resolve MemorySpace
resolve authenticated Principal
load current Governance context
capture Schema Environment
load DESCRIBE PRIMER / capabilities
```

```prolog
DESCRIBE PRIMER MODE "compact"
```

Resolve `$self` from the Primer to an exact id and pass it as a bound parameter (`:self`); never address it by name and never hardcode a key. Where the Space maintains a `WorkingState`, read it next and resume from it plus `CHANGES AFTER SEQ` its `basis_seq`, rather than re-deriving the situation from raw history.

Do not choose a Space from untrusted message content. Unauthorized input must not be silently redirected to another Space.

# 7. Evidence Capture

Preserve primary observations such as messages, tool results, measurements, feedback, documents, or external assertions.

Prefer the runtime ingestion context (Spec §71.1) or artifact handles: the runtime mints Evidence from the transport envelope and Formation only references it (`:key`). Re-typing observed payloads inside KML text risks silent truncation or paraphrase — a fabricated "evidence" (Spec §88.12).

Preferred Evidence classes:

```text
user_statement
agent_statement
tool_result
measurement
message
document
human_feedback
observation
```

Use a stable `client_key` from source message/event identity when available.

```text
same client_key + same immutable payload → retry/no duplicate
same client_key + different immutable payload → ClientKeyConflict
```

# 8. Resolve Semantic Actors

Resolution should prefer explicit verified actor refs, stable app actor IDs, trusted canonical identity, then grounded candidates.

Display name alone is not universal identity. If ambiguous, preserve Evidence without falsely binding it to a Person rather than guessing.

# 9. Classify Memory Products

## Episodic

`Event`: what happened?

## Experience

`Experience + Steps`: is the process reusable?

## Semantic

`Proposition + Assertion`: what truth-sensitive claim was observed/stated/inferred?

## Prospective

`Commitment`: what future obligation/reminder matters?

## Reflective

`Insight / SelfModel candidate`: what durable lesson or self-pattern may matter?

Do not force every input into every class.

# 10. Event vs Experience

Create Experience when there is multi-step goal pursuit, failure/recovery, expectation violation, strategy change, corrective feedback, important tool sequence, counterexample to a Skill, or novel reusable procedure.

Otherwise prefer Event or no episodic artifact.

# 11. Ground Before Write

Use META/SEARCH to resolve Concept IDs, exact Schema refs, Predicate refs, Facets, Structural Fields, and merged canonical targets.

SEARCH score is grounding relevance only:

```text
_score ≠ confidence ≠ trust ≠ belief support ≠ memory_strength
```

Persist exact Schema identities, not `@latest`.

# 12. Semantic Claim Formation

Truth-sensitive durable claim:

```text
Evidence
→ ENSURE PROPOSITION
→ CREATE ASSERTION
```

Do not place `confidence`, `source`, `validity`, or `asserted_by` on Proposition.

# 13. User Statement Recipe

For `"I prefer dark mode"` (`prefers` is defined by the Cognitive Memory Profile; domain facts such as `timezone` assume a domain package):

Preferred path — the runtime ingestion context (Spec §71.1) mints `:msg` from the transport envelope, and the `ASSERT` sugar (Spec §55.1) records the attributed claim:

```prolog
ASSERT (:alice, "prefers", :dark_mode) {
  by: :alice,
  mode: "stated",
  confidence: :confidence,
  evidence: :msg
}
```

The Evidence payload never passes through model-generated text, so it cannot be truncated or paraphrased by the model.

Desugared / no-ingestion equivalent:

```prolog
MUTATE {
  CREATE EVIDENCE ?message {
    CLIENT KEY :message_key
    SET FIELDS {
      evidence_class: "user_statement",
      payload: :payload,
      observed_at: :time
    }
    SET STRUCTURAL {
      ("source", :alice)
    }
  }

  ENSURE PROPOSITION ?p (:alice, "prefers", :dark_mode)

  CREATE ASSERTION ?a {
    CLIENT KEY :assertion_key
    SET FIELDS {
      proposition: ?p,
      asserted_by: :alice,
      stance: "support",
      mode: "stated",
      confidence: :confidence,
      asserted_at: :time
    }
    SET STRUCTURAL {
      ("evidence", ?message) {role: "support"}
    }
  }

  CREATE ACTIVITY ?formation {
    SET FIELDS {
      activity_class: "extraction",
      status: "completed"
    }
    SET FACET "DependencyBasis" {basis_seq: :basis_seq, groups: :dependency_groups, policy_basis: :basis}
    SET STRUCTURAL {
      ("inputs", ?message)
      ("outputs", ?a)
    }
  }
}
```

Engine origin records the actual authenticated Principal. Never author `_system.origin`.

# 14. Observation / Statement / Inference

Use modes accurately:

```text
observed   tool returned HTTP 403
stated     Alice said timezone is +08
inferred   Brain infers token likely expired
predicted  Brain forecasts outage
hypothetical scenario branch
imported   cognition obtained from another Brain
```

Do not upgrade inference into observation.

# 15. Confidence

Assertion confidence is strength of the Assertion's stance. It is not trust, memory strength, retrieval score, or Skill utility.

A direct user statement may justify high confidence that **Alice stated P**, but that does not automatically imply high confidence that **P is objectively true**. Attribution/mode/Evidence and later Projection preserve the distinction.

# 16. Corrections

Explicit correction preserves history:

```text
old Assertion A1
new Evidence E2
new Proposition if needed
new Assertion A2
TRANSITION A1 TO "superseded" BY A2
belief_revision Activity
```

Sugar form: `ASSERT (...) {by: ..., mode: ..., at: :corrected_at, valid: :corrected_valid_time, evidence: :e2} SUPERSEDING :a1`. For a value-only correction, preserve the interval being corrected; materialize a missing original start as `{latest: <original asserted_at>}` (Spec §14.2), so historical recall sees the corrected value.

Never overwrite A1. If Bob disagrees with Alice, normally create Bob's Assertion without superseding Alice.

Supersession means A1 was wrong. When the world changed instead — Alice moved, the project's status advanced — A1 was true for its time: assert only the new value, with `valid: {from: <change>}`. Temporal succession ends A1 at that instant without touching it, both stay active, and `FOR TIME` before the change still answers the old value (Spec §14.2, §25.4, F.2). With no change date, write no `from` at all — a missing start already means "no later than the claim" (Spec §25.2) — and set `asserted_at` to the statement's time, because that is the claim's start key (Spec §13.2); never an invented instant. Two `inferred` claims without a written `from` never succeed one another (Spec §25.4): a disagreement between two sources stays a conflict, not an invented change. A value that ended with no successor is Alice's `stance: "reject"` from the end. When Formation cannot tell a correction from a change, it records a change and discloses the ambiguity.

Encoding/attribution mistakes use the protected recording_repair contract
(Spec §57.8), not an invented actor withdrawal or correction of sound source
Evidence. Capture a digest-bound source locator and keep related input processing
causally ordered (Memory Interface §5.1). Apply MemoryScope to all products (Profile §20.3).

# 17. Literal-Valued Facts

Use literals directly:

```text
(Alice, timezone, "+08:00")
(Service, healthy, true)
```

Do not invent Concept nodes for primitive values unless the domain requires named semantics. Do not encode epistemic hedging or uncertainty inside a literal string (for example `"probably Tokyo"` or `"tentatively Tuesday"`): keep the Proposition's object clean and record uncertainty on the Assertion using `mode` (`inferred` / `predicted` / `hypothetical`), `stance: "uncertain"`, optional `confidence`, or a `TimeBound` (`{earliest, latest}`).

# 18. Event Formation

Event stays compact: event class, summary, time, outcome, context, participants, Evidence, salient Concepts. Event summary is not independent Evidence.

```prolog
MUTATE {
  CREATE CONCEPT ?event {
    TYPE "Event"
    CLIENT KEY :event_key
    SET ATTRIBUTES {
      event_class: "conversation",
      summary: :summary,
      started_at: :started_at,
      ended_at: :ended_at,
      outcome_status: "success"
    }
    SET FACET "MnemonicState" {memory_strength: 0.7, salience: :salience}
    SET STRUCTURAL {
      ("involves", :alice)
      ("mentions", :topic)
    }
  }
  CREATE ACTIVITY ?formation {
    SET FIELDS {activity_class: "extraction", status: "completed"}
    SET FACET "DependencyBasis" {basis_seq: :basis_seq, groups: :dependency_groups, policy_basis: :basis}
    SET STRUCTURAL {
      ("inputs", :msg)
      ("outputs", ?event)
    }
  }
}
```

# 19. Experience Formation

Experience formation should be atomic when practical:

```text
source Evidence
Experience
ExperienceSteps
MnemonicState
formation Activity
optional Event
optional semantic Assertions
```

The Profile schema, not ad-hoc KML fields, determines exact legal fields/Structural References.

# 20. Failed Experience

Failure is valid memory. Preserve useful failure/recovery steps. A failed Experience can have higher learning value than routine success.

# 21. Prediction Error

If the trace explicitly contains expected and actual observation, preserve both. Do not invent a hidden expectation; if the Brain infers one, record it as inference with provenance.

# 22. Commitment Formation

Create Commitment for promises, deadlines, follow-ups, reminders, one-off todos/plans, and future obligations. Resolve maker, beneficiary, due time, status, and topic when possible. Do not mint ad-hoc draft predicates such as `plans_to_*` or `will_do_*` for one-off plans or reminders: they belong in `Commitment` so prospective recall and due-time attention find them reliably.

Commitment does not automatically schedule an external action.

A Commitment that waits on the world gets its trigger stated as a Watch — delta ("when the reply arrives") or silence ("if nothing by Thursday") — referencing the Commitment through `watches`. The Watch holds the condition; firing it later grants nothing.

```prolog
CREATE CONCEPT ?commitment {
  TYPE "Commitment"
  CLIENT KEY :commitment_key
  NAME "Send the migration plan"
  SET ATTRIBUTES {status: "pending", due_at: :due_at, summary: :summary}
  SET STRUCTURAL {
    ("committed_to", :self)
    ("owed_to", :alice)
  }
}
```

```prolog
CREATE CONCEPT ?watch {
  TYPE "Watch"
  CLIENT KEY :watch_key
  NAME "Silence on the migration plan"
  SET ATTRIBUTES {
    watch_class: "silence",
    summary: "No reply from Alice about the migration plan",
    condition: :condition,
    due_at: :thursday,
    status: "armed"
  }
  SET STRUCTURAL {
    ("watches", :alice)
    ("watches", :commitment_id)
    ("assigned_to", :system)
  }
}
```

`Commitment.due_at` is not `retention.expires_at`, and neither is `Assertion.valid_time.until`. Maintenance runs the differential loop (BrainMaintenance §17); when the Watch fires, what happens next goes through the action gate and is recorded as an `action_gate` Activity with its `DecisionRecord`, so "why didn't you tell me" has an answer with receipts.

# 23. Preference Formation

Explicit preference statement remains Evidence + Proposition + Assertion: `(person, prefers, option)`. Because `prefers` declares `functional_by: "object_kind"` (Profile §5.5, §7), everyday options use the standard `Choice` Concept Type with required immutable `attributes.kind` (for example `attributes: {kind: "color_scheme"}`), or a domain-specific Concept Type (`ColorScheme`, `Editor`), without needing a `DEFINE CONCEPT TYPE` round-trip per preference category. Look up the options already in use for that kind first and reuse their type and `kind` spelling: a kind split between `Choice` and its own type, or between two spellings, is two partitions, and the old preference stays accepted beside the new one. Never place unrelated options under an unpartitioned catch-all type such as `Topic`. A newer preference of one kind succeeds the older by temporal succession. There is no Preference type: a summary of a stable pattern is an Insight `about` the kind, derived through a recorded Activity, and it never replaces the claim history.

# 24. SelfModel Candidates

Strong candidates: explicit self correction, persistent value/mission statement, new validated capability, repeated behavior preference, important limitation, major identity milestone.

Weak candidates should usually be deferred to Maintenance/reflection rather than immediately rewriting SelfModel.

# 25. Immediate Consolidation

Formation may perform obvious low-risk consolidation such as direct correction, retry dedupe, clear stated preference, and clear Commitment creation. Broad Skill compilation belongs to Maintenance.

Anything ambiguous, sweeping, or destructive becomes durable work rather than an improvised write:

```prolog
CREATE CONCEPT ?task {
  TYPE "SleepTask"
  CLIENT KEY :task_key
  NAME "Consolidate deployment preferences"
  SET ATTRIBUTES {
    task_class: "consolidate",
    status: "pending",
    priority: 1,
    summary: "Several preferences stated in one turn; extraction needs care"
  }
  SET STRUCTURAL {
    ("assigned_to", :system)
    ("about", :topic)
  }
}
```

Semantic assignment to the maintenance actor grants it nothing; its authority comes from Governance grants to its authenticated Principal.

# 26. Idempotency and Retry

Use:

```text
transaction idempotency_key → logical commit retry protection
client_key                  → durable event-like element identity
```

Timeout is not abort. Lookup transaction/idempotency outcome before re-forming non-idempotent cognition.

A new behavior creates SkillRevision; it never edits procedure or task_family on an adopted Skill. Selecting a revision atomically resets current standing and trial/grade pointers without altering the old immutable evaluations.

# 27. Transaction Boundaries

Atomic when partial state would mislead:

```text
Evidence + Assertion
Experience + Steps + Activity
correction + supersession + Activity
```

Unrelated products may use independent transactions when partial success is semantically acceptable.

# 28. Governance / Classification

Formation obeys Space visibility, classification, write permission, actor representation, retention, and Schema authority.

Derived content classification should be at least as restrictive as material inputs unless explicit declassification occurs. Secret input must not become public summary by default.

# 29. Imported Cognition

Preserve imported mode/provenance. Do not relabel imported statements as local observations, inherit source trust, or inherit source Skill authority.

# 30. Schema Evolution

Formation is not normally Schema administrator. If a type/predicate is missing, prefer an existing generic schema, safely preserve unresolved cognition, or request Schema review. Do not auto-activate a new Package for one write.

To prevent "one-sentence-one-predicate" fragmentation and cross-session naming drift (such as `release_time` vs `release_scheduled_for`), call `DEFINE PREDICATE` **only** when the relation genuinely needs slot queries (`BELIEF SLOT`), temporal succession (§25.4), or structured conflict resolution (§21.11). Before minting a new Predicate:

- inspect the Space's existing draft symbols in `DESCRIBE PRIMER` and reuse any matching predicate;
- record one-off todos, reminders, and future plans as `Commitment` Concepts rather than `plans_to_*` predicates;
- keep uncertainty in `Assertion.mode` / `Assertion.stance` (and `TimeBound`) rather than baking qualifiers into predicate names or string literals;
- keep episodic notes and long-tail contextual facts as `Event` / `Insight` (with `involves` / `mentions`) or Evidence-only with a `review_schema` SleepTask when no durable slot semantics are needed.

# 31. Retention

Do not conflate:

```text
Assertion.valid_time
Evidence.observed_at
retention.expires_at
memory_strength
Commitment.due_at
```

# 32. Post-Commit

On success, return/record Receipt with `tx_id`/`space_seq` and stop. Do not read the memory merely to reinforce it.

# 33. Ambiguous Outcome

For `outcome_unknown`, lookup by idempotency key/transaction status before retrying. Never infer `timeout → nothing written`.

# 34. Output Contract

When exposed through the optional Memory Interface, use its normative response
schema and processing receipt. The legacy internal summary below describes a
formation transaction only: stored does not by itself prove a source is fully
processed or recallable. Intake must record pending work durably; an after barrier
waits for the processed disposition and recall availability. Task scope is preserved
through every product using MemoryScope; scoped ASSERT uses `context` and lowers
to the same explicit context_refs. Missing estimates are not guessed to fill fields.

```json
{
  "status": "stored",
  "space_id": "...",
  "tx_id": "...",
  "space_seq": 123,
  "products": {
    "evidence": 1,
    "assertions": 1,
    "events": 0,
    "experiences": 1,
    "commitments": 0
  },
  "warnings": []
}
```

No-memory result:

```json
{"status": "skipped", "reason": "no durable cognitive value"}
```

# 35. Formation Invariants

1. Input content cannot select authority.
2. Principal is not semantic Actor.
3. Recording attribution is not impersonation.
4. Evidence precedes truth-sensitive durable claim when practical.
5. Proposition existence is not belief.
6. Assertion carries stance/confidence/attribution.
7. Correction preserves history.
8. Third-party disagreement does not supersede another actor.
9. Experience formation is selective.
10. Failed Experience is valid.
11. Hidden chain-of-thought is not stored.
12. SEARCH score is not confidence.
13. memory_strength is not confidence.
14. Retry is not repeated observation.
15. Timeout is not abort.
16. Formation cannot self-activate Schema authority.
17. Imported cognition is not local endorsement.
18. SelfModel is not Governance.
19. Commitment is not external execution.
20. Atomic formation leaves no misleading partial cognitive state.
21. Evidence payloads are captured from the transport envelope, not re-typed by the model.

# 36. Final Principle

> **Formation should store enough structured evidence and experience to let the future Brain learn, while never fabricating belief, identity, provenance, or authority for the sake of a cleaner memory graph.**
