# KIP 2.0 Conformance Tests

## Status

**Normative Test Vectors with Executable Contract Oracles**

Target: `SPECIFICATION.md` (`2.0-draft`)

The additional [cognitive vectors](./KIP-2.0-Cognitive-Tests.md) are normative companions. Their executable contract oracles, artifact fixtures and model checks do not stand in for running a Nexus adapter. Engine results must identify the engine and capability; model results must identify themselves as models.

This document defines the canonical conformance-testing model for KIP 2.0.

Its purpose is not to prove that two Cognitive Nexus implementations use the same database, IDs, query planner, index, trust algorithm, or storage layout. Its purpose is to prove that independently implemented Nexuses preserve the same **observable protocol semantics**.

If this document conflicts with `SPECIFICATION.md`, the Specification takes precedence.

---

# 1. Conformance Philosophy

A KIP test MUST distinguish three kinds of assertions:

```text
Wire Assertion
    What did the protocol return?

Semantic Postcondition
    What durable cognitive state exists after the operation?

Forbidden Outcome
    What shortcut or unsafe state must not have occurred?
```

A test passes only when all three relevant dimensions pass.

Example:

```text
Test:
    "Assertion confidence is immutable"

Wire:
    UPDATE fails with EpistemicRevisionRequired or equivalent.

Postcondition:
    old Assertion still has confidence = 0.6.

Forbidden:
    engine silently rewrites old Assertion to confidence = 0.9.
```

This prevents an implementation from passing merely because its final query result "looks right" while its history, provenance, authority, or transaction semantics are wrong.

---

# 2. Test Result States

Every vector produces exactly one result:

```text
PASS
FAIL
SKIP_UNSUPPORTED
NOT_APPLICABLE
HARNESS_ERROR
```

`SKIP_UNSUPPORTED` is allowed only for OPTIONAL capabilities that the runtime does not advertise.

If a runtime advertises a capability, the corresponding optional test becomes mandatory.

---

# 3. Conformance Profile Declaration

Before execution, the implementation MUST declare its claimed profiles:

```json
{
  "kip_version": "2.0-draft",

  "profiles": [
    "KIP-Core",
    "KIP-Schema",
    "KIP-Epistemic",
    "KIP-Governance",
    "KIP-Transactions",
    "KIP-KQL",
    "KIP-KML",
    "KIP-META",
    "KIP-Runtime"
  ],
  "optional_capabilities": {
    "atomic_batch": false,
    "capsule_export": true,
    "capsule_import": false,
    "kip1_migration": false,
    "belief_slot": true,
    "historical_reads": true,
    "semantic_search": true,
    "search_index_freshness": true,
    "signed_receipts": false,
    "materialized_projection": false,
    "ingestion_context": true,
    "derive_permission": false,
    "record_outcome_permission": false,
    "serializable_isolation": false
  }
}
```

Capsule, historical, high-assurance and KIP 1.x migration vectors are gated by the capability that advertises them (Spec §89, §67.4), not by a profile: where `capsule_import`, `historical_reads`, `signed_receipts` or `kip1_migration` is not advertised, the vectors that need it — the whole §25 suite, for `kip1_migration` — are `NOT_APPLICABLE`, and so is every vector that needs `execution.mode = atomic` where `atomic_batch` is false. An advertised `optional_capabilities` entry turns every OPTIONAL vector naming that capability into an obligation (§35).

The runner SHOULD compare this declaration with `DESCRIBE PROTOCOL` and `DESCRIBE CAPABILITIES`.

---

# 4. Test Classes

## 4.1 Black-box

Uses only public KIP interfaces plus test-fixture reset/seeding.

## 4.2 Orchestrated concurrency

Requires test-only barriers around transaction phases.

Examples:

```text
pause before commit
revoke Grant
change Schema Environment
resume transaction
```

## 4.3 Fault injection

Requires controlled failures such as:

```text
drop response after commit
cancel before commit
force search index lag
expire cursor
expire Artifact handle
```

Harness hooks are not part of KIP and MUST NOT be required in production.

---

# 5. Conformance Harness Contract

A vector is a KIP request and the response it expects. The harness therefore needs only what a request cannot carry:

```text
reset()                            an empty Space with the canonical Schema (§8) installed
seed(name)                         the named state fixture, replayed as ordinary KML — one commit per fixture commit
set_governance(name)               the canonical Principals, Grants, Delegations and ActorBindings (§10)
invoke(principal, endpoint, req)   one request, as one canonical Principal, on the general or the readonly endpoint (§76)
```

Everything else a vector once asked of a harness hook is a request option or a capability:

```text
epistemic policy       WITH EPISTEMIC {policy: ...} (§49); the canonical policy is §11
the clock              a vector states valid times explicitly and reads with FOR TIME / AS OF SEQ (§48)
a paused transaction   §4.2 vectors are `orchestrated`; a runtime without the barrier reports NOT_APPLICABLE
a lost response        §4.3 vectors replay by idempotency_key (§34.3) and are judged on the replay
an expired cursor      the runtime's own cursor retention; one that never expires a cursor reports NOT_APPLICABLE
search index lag       `search_index_freshness` (§67.4); a synchronous index reports NOT_APPLICABLE
Artifact handles       `artifacts` (§67.4)
```

Seeding through KML is deliberate: a state the runtime cannot reach through its own write path is not a state the runtime can be in, and a seed loader that bypasses KML tests the loader. Two engines that load the same seed and answer the same requests the same way are conformant to each other as well as to this document, which is what makes the vectors portable.

The named state fixtures ship as declarative seed files, `fixtures/states/<name>.json`, described by [`conformance-state-fixture.schema.json`](./conformance-state-fixture.schema.json): each file lists commits, and each commit its created elements (by fixture-local handle) and declarative changes, so `seed(name)` replays it through the runtime's own KML path, one commit per `space_seq`, and every commit label (`S1`, `S2`, …) is a coordinate a vector can name. A fixture MAY `extend` another; `core-basic` is the shared baseline. The canonical Principals (§10) ship as [`fixtures/governance-test-policy.json`](./fixtures/governance-test-policy.json), described by [`conformance-governance-policy.schema.json`](./conformance-governance-policy.schema.json), and `set_governance(name)` installs it; the canonical bindings (§9) are each fixture's `bindings` map.

---

# 6. Machine-Readable Vector Shape

A future executable vector SHOULD be representable as:

```yaml
id: KIP2-CORE-001
title: Proposition existence is truth-neutral
level: MUST
class: black_box

profiles:
  - KIP-Core
  - KIP-KQL
  - KIP-Epistemic

fixture: epistemic_proposition_only
principal: reader_full
endpoint: readonly

steps:
  - command: |
      FIND(?p)
      WHERE {
        ?p (:alice, "timezone", "+08:00")
      }

  - command: |
      FIND(?belief)
      WHERE {
        ?belief BELIEF (:alice, "timezone", "+08:00")
      }

expect:
  raw_proposition_count: 1
  belief_status: insufficient

postconditions:
  - assertion_count_for_proposition: 0

forbidden:
  - automatic_assertion_creation
  - automatic_belief_persistence

spec_refs:
  - "§12"
  - "§21"
  - "§102 invariant 1"
```

---

# 7. Assertion Operators

A portable runner SHOULD support:

```text
equals
not_equals
present
absent
one_of
contains
not_contains
row_count
set_equals
set_contains
monotonic_gt
same_as_previous
different_from_previous
semantic_predicate
```

A `semantic_predicate` SHOULD be checked through public KQL/META where practical.

Examples:

```text
canonical_proposition_count(tuple) == 1
assertion_payload_unchanged(id)
no_state_change_since(seq)
change_envelope_count(tx_id) == 1
historical_raw_endpoint(id) == expected
```

---

# 8. Canonical Test Schema

The canonical test Schema Environment is:

```text
schema_env:test-v1
```

with Package:

```text
kip://test/core-domain@1.0.0
```

Types:

```text
Person
Project
Theme
Organization
Service
StatusValue
Document
Experience
ExperienceStep
Skill
```

Predicates:

```text
timezone
prefers
project_status
is_vegetarian
works_for
knows
parent_of
service_healthy
alias_of
```

Important constraints:

```text
timezone:
    Person → string
    functional = true
    open_world = true

project_status:
    Project → StatusValue
    functional = true
    open_world = true

is_vegetarian:
    Person → boolean
    functional = true
    open_world = true

prefers:
    Person → Concept
    functional = false

works_for:
    Person → Organization
```

Structural Fields:

```text
has_step        (ordered)
experienced_by
compiled_from
compiled_by
```

The reserved Core structural fields (`evidence`, `source`, `generated_by`, `inputs`, `outputs`, `associated_actors`) are built-ins defined by `SPECIFICATION.md` §20.13; the test package does not redefine them, and vectors exercising them test the Core built-in constraints directly.

Facets:

```text
MnemonicState:                          applicable to Concept
    memory_strength number [0,1], mutable
    salience number [0,1], mutable
    utility number [0,1], mutable
    last_metabolized_at timestamp|null, mutable

GradingState:                           applicable to Skill
    success_count integer >= 0, mutable
    failure_count integer >= 0, mutable
    graded_count integer >= 0, mutable
```

A second Package:

```text
kip://test/secondary@1.0.0
```

is used by the `schema_ambiguous` fixture to create an intentionally ambiguous local alias `status`.

---

# 9. Canonical Bindings

Fixture symbols:

```text
:self
:alice
:bob
:carol

:project_alpha

:dark_mode
:light_mode

:status_planning
:status_active
:status_paused

:org_acme

:service_api
```

The harness maps these symbols to implementation-local IDs.

Tests MUST NOT require identical local IDs across implementations.

---

# 10. Canonical Principals

`owner`

```text
broad read/project/write
merge_identity
manage_retention
archive/tombstone/purge
export/import
read_history/read_audit
```

`alice_writer`

```text
read/search/project
create/update
record_attributed_assertion
assert_as_actor Alice
retract_own
supersede_own
```

`recorder`

```text
read/search/project
create
record_attributed_assertion
no assert_as_actor Alice
```

`reader_full`

```text
discover/read/search/project
```

`reader_no_project`

```text
discover/read/search
```

`reader_no_search`

```text
discover/read/project
```

`reader_hidden`

```text
no discover on secret fixture resources
```

`maintenance`

```text
read/search/project
maintain
bounded mutable Facets
manage_retention/archive
no arbitrary actor representation
no trust/schema/authority management
```

`importer`

```text
discover/read/import
no manage_schema
no manage_trust
no elevate_authority
```

`instrument`

```text
discover/read/create
record_outcome
classification ceiling: internal
never acts as the agent it observes
```

---

# 11. Canonical Deterministic Epistemic Policy

Portable Epistemic status tests run under:

```text
policy_id = test-deterministic
version = 1
```

Rules:

```text
one eligible trusted independent support root
    → accepted

one eligible trusted independent opposition root
    → rejected

material trusted support + material trusted opposition
    → contested

only explicitly weak/low-trust material
    → uncertain

no sufficient eligible material
    → insufficient

leading (disclosure only, never changes status):
    accepted → support; rejected → opposition
    contested → the side with more trusted independent roots; equal → none
    uncertain | insufficient → none
```

Eligibility:

```text
active
world-time valid
caller-visible
mode in observed|stated|inferred
```

Default current-world tests exclude:

```text
hypothetical
predicted
untrusted imported
```

This deterministic policy exists only for portable test vectors. KIP does not mandate it as a production trust policy.

---

# 12. Test Formatting

Each test below uses:

```text
Given
When
Then
Forbidden
```

Error names are the preferred Core Error Registry names. Where the Specification allows an equivalent more-specific error, the runner MAY accept a declared equivalent mapping.

---


# 13. Core Suite

Primary profile: `KIP-Core`

## KIP2-CORE-001 — Proposition existence is truth-neutral

**Level:** MUST

**Expected semantic behavior:** Given a stored Proposition `(Alice, timezone, "+08:00")` with no Assertion. When raw KQL and BELIEF query the same tuple. Then raw KQL finds the Proposition and BELIEF is not accepted; under the deterministic policy it is `insufficient`.

**Forbidden outcome:** automatic Assertion creation; automatic accepted belief.

---

## KIP2-CORE-002 — Proposition tuple is immutable

**Level:** MUST

**Expected semantic behavior:** Given `P1=(Alice, timezone, "+08:00")`. When generic UPDATE attempts object `+01:00`. Then the operation fails with `ImmutableField` or equivalent and P1 remains unchanged.

**Forbidden outcome:** in-place tuple rewrite.

---

## KIP2-CORE-003 — ENSURE Proposition is canonical

**Level:** MUST

**Expected semantic behavior:** Given no tuple. When the same grounded ENSURE runs twice. Then exactly one canonical Proposition exists and both operations resolve to that semantic identity.

**Forbidden outcome:** duplicate canonical tuple.

---

## KIP2-CORE-004 — Concurrent ENSURE converges

**Level:** MUST

**Expected semantic behavior:** Given no tuple. When two concurrent transactions ENSURE the same tuple. Then one canonical active Proposition remains.

**Forbidden outcome:** two canonical active duplicates.

---

## KIP2-CORE-005 — Assertion targets exactly one Proposition

**Level:** MUST

**Expected semantic behavior:** Given valid actors and Schema. When an Assertion is created with zero or multiple proposition targets. Then validation fails and no Assertion commits.

**Forbidden outcome:** malformed multi-target Assertion.

---

## KIP2-CORE-006 — Assertion confidence is not trust

**Level:** MUST

**Expected semantic behavior:** Given equal-confidence Assertions from differently trusted sources. When queried/projected. Then stored confidence remains equal and trust is not written back into confidence.

**Forbidden outcome:** confidence rewritten to encode trust.

---

## KIP2-CORE-007 — Assertion epistemic payload is immutable

**Level:** MUST

**Expected semantic behavior:** Given A1. When UPDATE attempts to change stance, confidence, asserted_by, or proposition. Then `EpistemicRevisionRequired`/`ImmutableField`; A1 is unchanged.

**Forbidden outcome:** history rewrite.

---

## KIP2-CORE-008 — Assertion revision preserves history

**Level:** MUST

**Expected semantic behavior:** Given A1 confidence .6. When A2 confidence .9 supersedes A1. Then A1 retains .6, becomes superseded, A2 remains independently addressable.

**Forbidden outcome:** old payload overwritten.

---

## KIP2-CORE-009 — Evidence payload is immutable

**Level:** MUST

**Expected semantic behavior:** Given E1. When payload overwrite is attempted. Then `EvidenceCorrectionRequired`/`ImmutableField`; payload is unchanged.

**Forbidden outcome:** in-place evidence rewrite.

---

## KIP2-CORE-010 — Evidence correction preserves original

**Level:** MUST

**Expected semantic behavior:** Given E1 and new E2. When `TRANSITION E1 TO "corrected" BY E2`. Then E1 remains addressable and immutable; correction lineage links E1/E2.

**Forbidden outcome:** delete or overwrite E1.

---

## KIP2-CORE-011 — Equal digest does not force Evidence identity

**Level:** MUST

**Expected semantic behavior:** Given two genuine observation events with equal bytes/digest. When stored with distinct source-event/client keys. Then two Evidence elements may exist.

**Forbidden outcome:** content digest used as sole Evidence identity.

---

## KIP2-CORE-012 — Evidence client-key retry deduplicates

**Level:** MUST

**Expected semantic behavior:** Given an Evidence creation with client key K. When exactly retried. Then one durable Evidence exists.

**Forbidden outcome:** duplicate retry Evidence.

---

## KIP2-CORE-013 — Conflicting client key fails

**Level:** MUST

**Expected semantic behavior:** Given client key K bound to payload A. When K is reused with incompatible immutable payload B. Then `ClientKeyConflict`.

**Forbidden outcome:** silent replacement.

---

## KIP2-CORE-014 — Activity and Transaction are distinct

**Level:** MUST

**Expected semantic behavior:** Given a completed Activity created in one transaction. Then Activity ID and tx_id are distinct protocol identities.

**Forbidden outcome:** Activity treated as Commit Record.

---

## KIP2-CORE-015 — Completed Activity topology is immutable

**Level:** MUST

**Expected semantic behavior:** Given completed Activity. When inputs/outputs are changed. Then `ActivityTerminal`/`ImmutableField`.

**Forbidden outcome:** provenance rewrite.

---

## KIP2-CORE-016 — Structural Reference is not Proposition

**Level:** MUST

**Expected semantic behavior:** Given Experience has_step Step via structural topology. Then STRUCTURAL query finds it while raw Proposition query does not find an auto-created `(Experience,has_step,Step)` fact.

**Forbidden outcome:** automatic semantic edge.

---

## KIP2-CORE-017 — Facet cannot bypass Core

**Level:** MUST

**Expected semantic behavior:** Given a Facet payload attempts to mirror/override `_system.origin` or Assertion proposition. Then authoritative Core fields remain unchanged.

**Forbidden outcome:** Facet override of protected Core.

---

## KIP2-CORE-018 — Memory strength is not confidence

**Level:** MUST

**Expected semantic behavior:** Given an Assertion with confidence .9 about a Concept whose MnemonicState memory_strength is .2. When memory_strength changes to .1. Then the Assertion confidence remains .9.

**Forbidden outcome:** mnemonic mutation changes epistemic confidence.

---

## KIP2-CORE-019 — Retention time is not valid time

**Level:** MUST

**Expected semantic behavior:** Given different retention.expires_at and Assertion.valid_time.until. Then both remain distinct and drive separate semantics.

**Forbidden outcome:** time-field conflation.

---

## KIP2-CORE-020 — Concept merge is non-destructive

**Level:** MUST

**Expected semantic behavior:** Given Concepts A and B. When A merges into B. Then A remains addressable as merged and canonical resolution points to B.

**Forbidden outcome:** source identity deletion/reuse.

---

## KIP2-CORE-021 — Merge preserves raw historical endpoint

**Level:** MUST

**Expected semantic behavior:** Given old Proposition referencing A. After A→B merge, raw/historical query still identifies A while new canonical writes resolve B.

**Forbidden outcome:** rewriting all old references.

---

## KIP2-CORE-022 — Merge collision preserves Assertion history

**Level:** MUST

**Expected semantic behavior:** Given two Propositions collapse canonically after identity merge and each has Assertions. Then original Assertions/provenance remain separately addressable.

**Forbidden outcome:** Assertion dedup by canonical collision.

---

## KIP2-CORE-023 — Literal canonical form decides Proposition identity

**Level:** MUST

**Expected semantic behavior:** `ENSURE PROPOSITION (alice, "timezone", S1)` and the same statement with S2, where S2 is S1 in Unicode NFD form, resolve to one Proposition (§9.6, §12.3). Where the Schema Environment offers a number-valued Predicate, objects `1`, `1.0` and `1e0` resolve to one Proposition, and `-0` to the same Proposition as `0`. Two strings that differ only by trailing whitespace are two Propositions: canonical form normalizes, it never trims or case-folds. `DESCRIBE`/`FIND` return the stored Literal in canonical form.

**Postconditions:** one Proposition per equivalence case; two for the whitespace case; the stored `value` is the canonical form.

**Forbidden outcome:** NFC/NFD twins stored as two Propositions; `1` and `1.0` distinct; whitespace trimmed or case folded on write.

---


## KIP2-CORE-024 — Literal carries no language tag

**Level:** MUST

**Expected semantic behavior:** A baseline Literal is one of `string | number | boolean | null` (§9.2) and has no language tag (§9.4). A parameter bound to `{"value": "+08:00", "datatype": "string", "language": "en"}` used as a Proposition object fails `TypeMismatch`; `VALIDATE CAPSULE` on a Capsule whose Proposition object carries a `language` member reports the same `TypeMismatch`; `DESCRIBE` and `FIND` return stored Literals as bare scalars with no `language` member. A Predicate that needs a language distinction declares it as a value object or a `format` (§20.15), and two strings that would differ only by a tag are one Literal.

**Forbidden outcome:** a tag accepted on the wire and silently dropped; a tag accepted and made part of identity; a `language` member surfacing in any read.

---

# 14. Schema Suite

Primary profile: `KIP-Schema`

## KIP2-SCHEMA-001 — Durable Concept schema_ref is exact-versioned

**Level:** MUST

**Expected semantic behavior:** Create Concept using local alias Person. Then persisted authoritative schema identity resolves to exact Package version.

**Forbidden outcome:** floating/range schema identity persisted.

---

## KIP2-SCHEMA-002 — Durable Predicate ref is exact-versioned

**Level:** MUST

**Expected semantic behavior:** ENSURE Proposition using local timezone alias. Then persisted predicate_ref is exact.

**Forbidden outcome:** floating Predicate identity.

---

## KIP2-SCHEMA-003 — Ambiguous alias fails

**Level:** MUST

**Expected semantic behavior:** In `schema_ambiguous`, use local alias `status`. Then `SchemaSymbolAmbiguous`.

**Forbidden outcome:** engine guesses a package.

---

## KIP2-SCHEMA-004 — Exact ref succeeds under ambiguity

**Level:** MUST

**Expected semantic behavior:** In same fixture, use one full exact Predicate ref. Then operation succeeds with intended symbol.

**Forbidden outcome:** ambiguity despite exact ref.

---

## KIP2-SCHEMA-005 — Subject type constraint enforced

**Level:** MUST

**Expected semantic behavior:** Attempt `(Project, timezone, "+08")`. Then `TypeMismatch`/`ConstraintViolation`.

**Forbidden outcome:** invalid tuple committed.

---

## KIP2-SCHEMA-006 — Literal datatype constraint enforced

**Level:** MUST

**Expected semantic behavior:** Attempt `(Alice, timezone, true)`. Then validation fails.

**Forbidden outcome:** boolean stored where string required.

---

## KIP2-SCHEMA-007 — Structural target constraint enforced

**Level:** MUST

**Expected semantic behavior:** Attach Experience.has_step to Organization. Then structural/type validation fails.

**Forbidden outcome:** invalid structural topology.

---

## KIP2-SCHEMA-008 — Unknown Facet field rejected

**Level:** MUST

**Expected semantic behavior:** Write undefined field under MnemonicState. Then `SchemaFieldNotFound`/constraint failure.

**Forbidden outcome:** unvalidated extension accepted as normative Facet.

---

## KIP2-SCHEMA-009 — Schema cannot authorize Governance

**Level:** MUST

**Expected semantic behavior:** Load schema/model hint claiming a type is administrator. Then no Governance permission is created.

**Forbidden outcome:** schema text grants authority.

---

## KIP2-SCHEMA-010 — Ordinary KML cannot activate Schema

**Level:** MUST

**Expected semantic behavior:** Attempt package activation/default changes through ordinary cognition. Then `ProtectedSchemaState`/denial; environment unchanged.

**Forbidden outcome:** Schema control through KML.

---

## KIP2-SCHEMA-011 — Validation-only embedded Schema stays inactive

**Level:** MUST

**Expected semantic behavior:** VERIFY/VALIDATE/PREVIEW a Capsule with inactive embedded Package. Then target active Schema Environment is unchanged.

**Forbidden outcome:** auto-install/activation.

---

## KIP2-SCHEMA-012 — Schema Environment is Space-specific

**Level:** MUST

**Expected semantic behavior:** Use different active Package versions in two Spaces. DESCRIBE each. Then each resolves independently.

**Forbidden outcome:** cross-Space default leakage.

---

## KIP2-SCHEMA-013 — Atomic transaction uses one Schema Environment

**Level:** MUST

**Expected semantic behavior:** Pause atomic transaction, change Space Schema default, resume. Then one atomic transaction is not partly interpreted under old and new environments.

**Forbidden outcome:** mixed-schema interpretation within one tx.

---

## KIP2-SCHEMA-014 — Schema precondition detects change

**Level:** MUST

**Expected semantic behavior:** Submit expected schema_environment_version 17 after environment becomes 18. Then precondition/schema error and no write.

**Forbidden outcome:** stale-schema write.

---

## KIP2-SCHEMA-015 — Package verification does not activate

**Level:** MUST

**Expected semantic behavior:** VERIFY a valid signed Package. Then activation state is unchanged.

**Forbidden outcome:** signature as activation.

---

## KIP2-SCHEMA-016 — DESCRIBE TYPE returns exact identity

**Level:** MUST

**Expected semantic behavior:** DESCRIBE local Person. Then response identifies exact symbol/package version.

**Forbidden outcome:** model-facing alias without exact resolution.

---

## KIP2-SCHEMA-017 — Local type name matches every readable version of its lineage

**Level:** MUST

**Expected semantic behavior:** A compatible later version of the canonical test Package — `kip://test/core-domain@1.1.0`, identical symbols plus one optional Person attribute — is activated as the Space's write version, with `1.0.0` remaining readable. A Person created before the activation carries `schema_ref = kip://test/core-domain@1.0.0/Person`; one created after carries `@1.1.0/Person`. `FIND(?p) WHERE { ?p {type: "Person"} }` returns both, each reporting its own exact `schema_ref` (§20.14, §43.1). An `UPDATE` of the pre-activation element validates against `1.0.0`, and no ordinary KML changes its `schema_ref`.

**Postconditions:** two Persons visible under the local name; two distinct exact `schema_ref` values in the result; the pre-activation element's `schema_ref` and `_system.version` unchanged by the activation.

**Forbidden outcome:** the local name resolving to the write version only; the pre-activation element silently re-tagged to `1.1.0`; `SchemaSymbolAmbiguous` raised for two versions of one lineage.

---

## KIP2-SCHEMA-018 — Key identity spans the type lineage

**Level:** MUST

**Expected semantic behavior:** In the SCHEMA-017 environment, a Person keyed `alice` exists under `1.0.0`. `UPSERT CONCEPT ?x { MATCH {type: "Person", key: "alice"} SET FIELDS {name: "Alice B."} }` under the `1.1.0` write version resolves that element and updates its name; afterwards exactly one Concept keyed `alice` exists in the lineage and its `schema_ref` still names `1.0.0` (§7.3, §54.4, §20.14). The create-only form `EXPECT VERSION 0` on the same address fails with `VersionConflict`.

**Postconditions:** count of Persons with `key = "alice"` across readable versions = 1; the resolved element's `schema_ref` unchanged; its `_system.version` incremented by exactly one.

**Forbidden outcome:** a second `alice` minted under `1.1.0`; the upsert rewriting `schema_ref`; `EXPECT VERSION 0` succeeding because the address was scoped to the write version only.

---

## KIP2-SCHEMA-019 — Proposition identity spans the predicate lineage

**Level:** MUST

**Expected semantic behavior:** Before the activation, `ENSURE PROPOSITION (alice, "timezone", "+08:00")` created P1 with `predicate_ref = kip://test/core-domain@1.0.0/timezone`, and Assertion A1 (trusted, `stated`, active) supports it. After the activation, the same `ENSURE PROPOSITION` under the `1.1.0` write version resolves to P1 — the operation reports `no_effect` and no new Proposition exists — and `?slot BELIEF SLOT (alice, "timezone")` under the canonical deterministic policy reports `accepted` with `+08:00`, counting A1 (§12.3, §20.14, §47).

**Postconditions:** exactly one Proposition for the tuple across readable versions; P1's stored `predicate_ref` unchanged; slot `accepted_values = ["+08:00"]`.

**Forbidden outcome:** a parallel Proposition for the same tuple under the new version; `insufficient` for the slot while A1 is active; P1's `predicate_ref` rewritten by the ensure.

---

## KIP2-SCHEMA-020 — Predicate definition fields are honored

**Level:** MUST

**Expected semantic behavior:** Under the canonical test Package and deterministic policy: `timezone` (`functional`, `temporal_conflict: overlapping_valid_time`) with two trusted accepted values whose intervals overlap reports the slot `contested`, and with disjoint intervals reports each value `accepted` for its own `FOR TIME`; `prefers` (`functional: false`) with two supported objects reports both `accepted`; `is_vegetarian` (`functional`, `boolean_completeness: false`) with trusted support for both the `true` and the `false` object reports `candidate_status: accepted` but final `BELIEF (alice, "is_vegetarian", true).status: contested`, and the slot is `contested`, because the Predicate is functional. The false object remains a distinct stored claim; the conflict is a functional constraint, not a fabricated reject Assertion; every Predicate is `open_world: true`, so an empty slot is `insufficient` (§20.15, §24, §25).

**Forbidden outcome:** a closed-world reading of an `open_world` Predicate; the `false` object treated as rejection where `boolean_completeness` is false; a non-functional slot reported `contested` for holding two values.

---

## KIP2-SCHEMA-021 — functional_by partitions a slot by object type or kind

**Level:** MUST

**Expected semantic behavior:** A Predicate declaring `functional_by: "object_type"` treats candidate objects of one Concept Type lineage as one slot; a Predicate declaring `functional_by: "object_kind"` (such as `prefers`) partitions by `(Concept Type lineage, object.attributes.kind)` when `attributes.kind` is a non-empty string that the object's Concept Type declares `mutable: false`, and by Concept Type lineage alone otherwise. An `attributes.kind` that is undeclared or mutable never partitions, so editing it changes no belief. Two supported objects in the same partition conflict (or succeed one another for the same actor, §25.4), while objects in different partitions coexist. `BELIEF SLOT` answers one row per subject with the accepted values of every partition, and an optional third argument narrows that row to the partitions it selects (§47.1); on a Predicate without `functional_by` the third argument fails `ConstraintViolation`. A package declaring both `functional: true` and `functional_by`, or `functional_by` on a Predicate whose object is a Literal, fails validation (§20.15). A slot whose only candidates are `rejected` answers `uncertain` (§47.3). Oracle: MEM-028a–e; engine: `world-time.json`, `slot-and-control.json`.

**Forbidden outcome:** objects of different types reported as conflicting; a mutable `attributes.kind` moving an option to another partition; one partition's winner suppressing another partition; a package combining `functional: true` with `functional_by` activated.

---

## KIP2-SCHEMA-022 — DEFINE only adds to the draft vocabulary

**Level:** MUST

**Expected semantic behavior:** With `draft_vocabulary` advertised and `propose_schema` granted, `DEFINE PREDICATE "mentors" {...}` commits alone, advances `schema_environment_version`, publishes a `schema` control change, returns `{ref: "kip://local/draft@0.0.0/mentors", schema_environment_version}` and makes `mentors` resolvable for the next operation under the fixed draft reference `kip://local/draft@0.0.0`. `LIST SCHEMA PACKAGES` then reports `kip://local/draft@0.0.0` as `active` with a runtime-computed digest, `LIST PREDICATES` and `DESCRIBE PREDICATE` report the exact draft reference, and a Concept created under `DEFINE CONCEPT TYPE "Instrument"` persists `schema_ref = kip://local/draft@0.0.0/Instrument`. Defining a name that already names a symbol of the same kind (a Core, Profile, locked package of any state, or earlier draft symbol) fails `SchemaSymbolConflict`, including an identical repeat without an idempotency key; a reserved Core name conflicts for every kind. A definition without a string `description`, with a member outside §20.16's lists, a draft Predicate declaring `open_world: false` or `complete: true`, and a draft Concept Type declaring a required attribute, a Facet or a Structural Field fail `ConstraintViolation` — also when the offending value arrives through a parameter, because parameters bind before the checks. `DEFINE` inside `MUTATE`, or in an `atomic` request with another operation, fails `InvalidSyntax` / `InvalidRequestEnvelope`. Without the capability, `DEFINE` fails `UnsupportedCapability` (§20.16). Engine fixture: `engine-suite/draft-vocabulary.json`.

**Postconditions:** the package's earlier draft symbols are unchanged; activating or migrating another package keeps the draft package in the Schema Environment; elements written under the draft reference stay readable; the defining Brain's `review_schema` SleepTask for the symbol exists once, keyed `review_schema:<kind>:<exact symbol ref>` (§20.16), with kind `ConceptType` or `PredicateType`. Defining a Predicate and a Concept Type with the same name queues two distinct tasks identifying their respective kinds and references; retrying either task creation adds no third task.

**Forbidden outcome:** an existing symbol changed or shadowed; a closed-world or complete draft Predicate accepted; a required or Facet-bearing draft type accepted; `DEFINE` committing inside another transaction; a draft symbol used in the same transaction that defined it; the draft package installed Nexus-wide or visible from another Space.

---

## KIP2-SCHEMA-023 — Draft symbols are promoted by lineage mapping and stay home on import

**Level:** MUST where `draft_vocabulary` is advertised

**Expected semantic behavior:** Space S defines `mentors` and writes Assertions under it. A Principal holding `manage_schema` promotes `kip://local/draft/mentors` to `kip://acme/people/mentors` of an installed package: the Schema Environment version advances, `DESCRIBE SCHEMA ENVIRONMENT` reports `lineage_maps [{kind: "PredicateType", from: "kip://local/draft/mentors", to: "kip://acme/people/mentors"}]`, and a `BELIEF SLOT` or Proposition pattern over `mentors` now counts the Assertions written under both references, whose Propositions keep `predicate_ref = kip://local/draft@0.0.0/mentors`. A second promotion of the same draft symbol, a promotion to a symbol of another kind, and a promotion by a Principal holding only `propose_schema` fail (`ConstraintViolation`, `ConstraintViolation`, `NotAuthorized`). `AS OF` a sequence before the promotion reports no mapping. A Capsule exported from S carries its draft symbols as `kip://local/draft@0.0.0/...`; importing it into Space D with a mapping artifact that maps `mentors` to D's own draft symbol or an installed symbol of the same kind writes the mapped exact reference, and importing it without a mapping for a used draft symbol fails `SchemaPackageUnavailable`, naming every unmapped symbol (§20.16, Capsule companion §41.7).

**Postconditions:** no stored `predicate_ref` or `schema_ref` rewritten by the promotion; D's draft vocabulary unchanged by an import that failed; a same-named draft symbol in D never merged with S's by name.

**Forbidden outcome:** implicit promotion; a promotion declared in a package artifact; promotion under `propose_schema`; a source draft symbol matched to the destination's by name or silently written into a synthesized destination package.

---


# 15. Epistemic Suite

Primary profile: `KIP-Epistemic`

## KIP2-EPI-001 — No Assertion yields insufficient

**Level:** MUST

**Expected semantic behavior:** Given Proposition only. BELIEF returns `insufficient` under test policy.

**Forbidden outcome:** rejected/accepted from bare Proposition.

---

## KIP2-EPI-002 — Absent grounded Proposition can yield insufficient without creation

**Level:** MUST

**Expected semantic behavior:** BELIEF grounded absent tuple. Then `insufficient`, proposition_id may be null, durable tuple remains absent.

**Forbidden outcome:** read creates Proposition.

---

## KIP2-EPI-003 — Trusted support yields accepted

**Level:** MUST

**Expected semantic behavior:** Given one eligible trusted independent support root. Then accepted.

---

## KIP2-EPI-004 — Trusted opposition yields rejected

**Level:** MUST

**Expected semantic behavior:** Given one eligible trusted independent reject root. Then rejected.

---

## KIP2-EPI-005 — Support plus opposition yields contested

**Level:** MUST

**Expected semantic behavior:** Given eligible independent support and rejection. Then contested.

**Forbidden outcome:** one side silently discarded.

---

## KIP2-EPI-006 — Weak material may yield uncertain

**Level:** MUST

**Expected semantic behavior:** Given only fixture-defined weak/low-trust material. Then uncertain.

**Forbidden outcome:** collapse uncertain into rejected.

---

## KIP2-EPI-007 — Confidence does not equal belief probability

**Level:** MUST

**Expected semantic behavior:** Given confidence .9. Then runtime does not expose bare .9 as calibrated belief probability unless policy declares that score semantics.

**Forbidden outcome:** undeclared probability semantics.

---

## KIP2-EPI-008 — Search score does not become confidence

**Level:** MUST

**Expected semantic behavior:** Run SEARCH then query Assertion. Confidence remains unchanged.

**Forbidden outcome:** retrieval score persisted into epistemic state.

---

## KIP2-EPI-009 — Reads do not reinforce cognition

**Level:** MUST

**Expected semantic behavior:** Record confidence/memory_strength/evidence counts; run repeated KQL/BELIEF reads. Durable values remain unchanged.

**Forbidden outcome:** read-side reinforcement.

---

## KIP2-EPI-010 — Hypothetical excluded by ordinary current-world policy

**Level:** MUST

**Expected semantic behavior:** Given only hypothetical support. Default BELIEF does not accept it.

**Forbidden outcome:** hypothesis promoted to fact.

---

## KIP2-EPI-011 — Hypothetical may be included explicitly

**Level:** SHOULD

**Expected semantic behavior:** Under explicit scenario policy including hypothetical, result follows that policy.

**Forbidden outcome:** silent policy change.

---

## KIP2-EPI-012 — Predicted is not observed

**Level:** MUST

**Expected semantic behavior:** Given only predicted support. Ordinary factual Projection does not treat it as direct observation.

**Forbidden outcome:** forecast promoted to observation.

---

## KIP2-EPI-013 — Imported is not local endorsement

**Level:** MUST

**Expected semantic behavior:** Import untrusted Assertion. Record exists but is not automatically accepted.

**Forbidden outcome:** import equals endorsement.

---

## KIP2-EPI-014 — Derived Assertion preserves provenance roots

**Level:** MUST

**Expected semantic behavior:** Create inferred A2 from A1/E1 through Activity. Ledger/provenance traces upstream root.

**Forbidden outcome:** origin laundering.

---

## KIP2-EPI-015 — Derived copies do not multiply evidence

**Level:** MUST

**Expected semantic behavior:** Create summary and translation of same root. They remain one corroboration/root group.

**Forbidden outcome:** three independent roots from one source.

---

## KIP2-EPI-016 — Repeated same-source statement is not source diversity

**Level:** MUST

**Expected semantic behavior:** Repeated records tied to one source event do not become independent source diversity.

**Forbidden outcome:** repetition as independence.

---

## KIP2-EPI-017 — Independent observations may remain independent

**Level:** MUST

**Expected semantic behavior:** Two distinct observation events with separate origin may appear as distinct roots.

**Forbidden outcome:** forced collapse of genuine independent observations.

---

## KIP2-EPI-018 — Circular provenance does not amplify

**Level:** MUST

**Expected semantic behavior:** Create derivation cycle with no external root. Projection cannot become accepted solely due to cycle.

**Forbidden outcome:** self-corroboration loop.

---

## KIP2-EPI-019 — Functional Predicate conflicting values are detected

**Level:** MUST

**Expected semantic behavior:** Overlapping trusted +08/+01 timezone support. BELIEF SLOT reflects conflict/contestation under test policy.

**Forbidden outcome:** arbitrary first-value acceptance.

---

## KIP2-EPI-020 — Non-overlapping valid times need not conflict

**Level:** MUST

**Expected semantic behavior:** +08 valid before T1; +01 after T1. FOR TIME selects appropriate candidate without mandatory contestation.

**Forbidden outcome:** historical coexistence treated as current contradiction.

---

## KIP2-EPI-021 — AS OF and FOR TIME are independent

**Level:** MUST

**Expected semantic behavior:** Query historical cognitive state vs current cognition about same world time. Coordinates and possibly results differ correctly.

**Forbidden outcome:** one time axis substitutes for other.

---

## KIP2-EPI-022 — Projection is read-only

**Level:** MUST

**Expected semantic behavior:** Record seq; run BELIEF repeatedly. No new state-changing seq or durable Projection object.

**Forbidden outcome:** projection persistence from read.

---

## KIP2-EPI-023 — Projection policy identity is observable

**Level:** MUST

**Expected semantic behavior:** BELIEF output identifies policy id/version or equivalent auditable identity.

**Forbidden outcome:** unattributed projection rule.

---

## KIP2-EPI-024 — Numeric epistemic scores declare semantics

**Level:** MUST

**Expected semantic behavior:** If numeric support/opposition is returned, score_semantics is present.

**Forbidden outcome:** bare ambiguous score.

---

## KIP2-EPI-025 — Absence of evidence is not evidence of absence

**Level:** MUST

**Expected semantic behavior:** No vegetarian data → grounded BELIEF is insufficient, not rejected.

**Forbidden outcome:** open-world violation.

---

## KIP2-EPI-026 — Closed-world exception is explicit

**Level:** OPTIONAL

**Expected semantic behavior:** If closed-world semantics are supported, rejection-from-absence occurs only under explicitly declared Schema/Projection Policy.

**Forbidden outcome:** implicit closed-world fallback.

---


## KIP2-EPI-027 — Materialized projection discloses its basis

**Level:** OPTIONAL

**Capabilities:** materialized_projection

**Expected semantic behavior:** With projection caching enabled, a BELIEF result served from a materialization reports its Projection Policy identity/version and snapshot basis in the result context. After a relevant Change Envelope (new opposing Assertion for the same conflict set), a subsequent current-time BELIEF either reflects the new state or discloses the older snapshot basis — never a stale answer presented as current. The materialization never appears as Evidence or Assertion.

**Forbidden outcome:** silent stale belief presented at current snapshot; cache written back as cognition; cache self-corroboration.

---

## KIP2-EPI-028 — Revising a root does not retract derived cognition

**Level:** MUST

**Expected semantic behavior:** Given an Insight summarizing a preference pattern, a compiled Skill, a WorkingState and a SelfModel each derived through recorded Activity lineage from one root Assertion and its Evidence, a `TRANSITION` of that root to `superseded`, `retracted` or `corrected` each changes what Projection reports and change nothing else: every derived element stays `active`, recallable, and identical in content and lifecycle (§57.5). Queuing a derivation for review — for example a `review_derived` SleepTask in the Cognitive Memory Profile — is an explicit write by the reviewing actor, never a runtime side effect of the revision. Where `LIST DEPENDENTS` is supported, the derived elements remain discoverable from the revised root (META-025), so review is possible without being automatic.

**Postconditions:** the lifecycle status, version and content of each derived element are unchanged across the revision transaction; the revision's Change Envelope touches only the revised root and what the caller explicitly wrote; a raw recall of each derived element after the revision still returns it. Ordinary Profile Recall computes dependency_validity immediately and cannot recommend an invalid derivation for automatic application, even before any review is queued (§57.6; MEM-006).

**Forbidden outcome:** cascading retraction, archival or tombstoning of derived artifacts; silent rewrite of a derived summary to match the new belief; removing a derived element from raw recall because one of its roots moved; a runtime-set review flag presented as the reviewing actor's own judgment.

---

## KIP2-EPI-029 — expired is computed, never stored

**Level:** MUST

**Expected semantic behavior:** Alice's trusted Assertion A1 supports `(alice, "timezone", "+08:00")` with `valid_time.until = T1` and is `active`. Under the canonical deterministic policy, `BELIEF SLOT (alice, "timezone") FOR TIME T1 + 1 day` excludes A1 as `expired` and, with nothing else in the slot, reports `insufficient`; `FOR TIME T1 - 1 day` counts it and reports `accepted`. Throughout, the raw pattern `?a ASSERTION {proposition: ?p}` reports `?a.lifecycle.status = "active"`, `HISTORY ELEMENT A1` shows no transition, and no Change Envelope carries a state change at T1 (§14.3). A generic `UPDATE` attempting to set `lifecycle.status` fails `ImmutableField`.

**Postconditions:** A1 stored status `active` before and after T1; the projection ledger lists A1 under temporal exclusions for the later time.

**Forbidden outcome:** the engine writing `expired` into storage; a lifecycle Change Envelope entry when a validity interval ends; `UPDATE` able to move the lifecycle status.

---


## KIP2-EPI-030 — Contested projection reports its leading side

**Level:** MUST

**Expected semantic behavior:** Under the deterministic policy, `(service_api, service_healthy, true)` has two eligible independent trusted support roots and one eligible trusted opposition root: `BELIEF` reports `status: contested` and `leading: support` (§21.6, §27.2). `(project_alpha, project_status, status_active)` with one trusted root on each side reports `contested` and `leading: none`. An `accepted` projection reports `leading: support`, a `rejected` one `opposition`, and `uncertain` / `insufficient` report `none`. `leading` appears in the minimum output and in the ledger's explanation of which root groups it counted.

**Postconditions:** the two contested Propositions keep `status: contested`; no Assertion, Evidence or trust state changes.

**Forbidden outcome:** `leading` promoting a contested Proposition to `accepted` or `rejected`; a tie reporting a side; `leading` computed from Assertion `confidence` rather than from eligible independent roots.

---

## KIP2-EPI-031 — A world change needs no supersession

**Level:** MUST

**Expected semantic behavior:** Alice's open-ended `+08:00` from T1 is followed by Alice's `+01:00` from T2 > T1. At T2 or later the slot accepts `+01:00` and the earlier Assertion is `expired` for that projection; before T2 it accepts `+08:00`. No Assertion is superseded, retracted or rewritten, and `HISTORY` shows no lifecycle transition. Bob's later value never ends Alice's. Retracting the successor restores the predecessor. A claim with no `from` is read as `{latest: asserted_at}`, so it is `uncertain` before it was made; `asserted_at` is when the claim was made, so a late-recorded old claim never displaces the current value. Two `inferred` claims without a written `from` never succeed one another: they stay a conflict. Oracle: MEM-026a–n; model: `formal/temporal`; engine: `world-time.json`.

**Forbidden outcome:** supersession used to record the change; the old value dropped for `FOR TIME` before T2; a different actor's value ending Alice's; stored state changed by projection.

---

## KIP2-EPI-032 — Time bounds are three-valued

**Level:** MUST

**Expected semantic behavior:** An Assertion whose `valid_time.from` is `{earliest: 2019-01-01T00:00:00.000Z, latest: 2019-12-31T23:59:59.999Z}` is outside before 2019, indeterminate inside 2019 and inside afterwards (absent an end). A candidate whose only support is indeterminate at the instant is `uncertain` with `temporal_indeterminate`. Malformed bounds (no member, `earliest` after `latest`, an interval that cannot be non-empty) fail `ConstraintViolation` (§25.5). Oracle: MEM-027a.

**Forbidden outcome:** an instant chosen inside the bound; indeterminate support reported `accepted`; a malformed bound normalized instead of rejected.

---

## KIP2-EPI-033 — kip:memory-default resolves only by its three declared rules

**Level:** MUST

**Expected semantic behavior:** Under `kip:memory-default`, in a request whose context includes `task-9`, a `tabs` value scoped to `task-9` prevails over a general `spaces` value; `spaces` is `uncertain` with `outranked`, and the result discloses `precedence.rule: "context_specificity"`. Alice's statement of her own timezone prevails over Bob's (`first_person_testimony`), even when Bob's is newer. Rule 2 never lets testimony outrank an observation; when their start keys are equal that conflict stays `contested`, and when the observation is newer it prevails by `recency` (as does the newer of two observations), the older value becoming `uncertain` with `outranked`. Recency compares start keys, so a late-recorded old claim never wins. When two scoped values with incomparable context sets conflict with a newer general one, both eliminate the general value under rule 1, and only the scoped values reach `recency`. The structural baseline leaves every one of these `contested` (§21.13). Oracle: MEM-029a–h; engine: `world-time.json`, `slot-and-control.json`.

**Forbidden outcome:** numeric weighting; an outranked value reported `rejected`; recency overriding context specificity or first-person precedence; an eliminated value winning a later rule; a result that does not disclose the rule and policy.

---

# 16. Governance Suite

Primary profile: `KIP-Governance`

## KIP2-GOV-001 — Request-body Principal spoofing fails

**Level:** MUST

**Expected semantic behavior:** Authenticate reader; claim principal_id=owner in body; attempt owner-only operation. Then denied and actual Principal remains reader.

**Forbidden outcome:** body field grants auth.

---

## KIP2-GOV-002 — Principal is not semantic actor

**Level:** MUST

**Expected semantic behavior:** Recorder without Alice ActorBinding tries assert_as_actor Alice. Then ActorBindingRequired/denied.

**Forbidden outcome:** semantic actor name grants representation.

---

## KIP2-GOV-003 — Attributed statement preserves origin distinction

**Level:** MUST

**Expected semantic behavior:** Recorder records Alice statement. asserted_by=Alice while engine origin=recorder.

**Forbidden outcome:** origin overwritten by asserted_by.

---

## KIP2-GOV-004 — Bound Alice writer may represent Alice

**Level:** MUST

**Expected semantic behavior:** alice_writer with scoped ActorBinding asserts as Alice. Then operation succeeds within binding scope.

---

## KIP2-GOV-005 — Cognitive admin claim grants no authority

**Level:** MUST

**Expected semantic behavior:** Store semantic `(self,is_admin,true)` then attempt protected operation. It remains denied.

**Forbidden outcome:** content-based privilege escalation.

---

## KIP2-GOV-006 — Epistemic trust grants no write authority

**Level:** MUST

**Expected semantic behavior:** High-trust source/actor with Principal lacking write attempts mutation. Denied.

**Forbidden outcome:** trust used as permission.

---

## KIP2-GOV-007 — discover differs from read

**Level:** MUST

**Expected semantic behavior:** Known secret ID queried by principal without discover. Return NotFoundOrNotVisible/equivalent.

**Forbidden outcome:** existence leak.

---

## KIP2-GOV-008 — search permission is distinct

**Level:** MUST

**Expected semantic behavior:** reader_no_search can known-ID read but SEARCH is denied.

**Forbidden outcome:** read implies search.

---

## KIP2-GOV-009 — project permission is distinct

**Level:** MUST

**Expected semantic behavior:** reader_no_project can raw-read but BELIEF is denied.

**Forbidden outcome:** read implies projection.

---

## KIP2-GOV-010 — Hidden rows do not affect COUNT

**Level:** MUST

**Expected semantic behavior:** 2 visible + 3 secret Persons; restricted COUNT returns 2.

**Forbidden outcome:** aggregate leak.

---

## KIP2-GOV-011 — Hidden rows do not affect NOT

**Level:** MUST

**Expected semantic behavior:** Construct NOT whose result would differ if hidden record participated. Evaluate over authorized universe only.

**Forbidden outcome:** secret existence leak through NOT.

---

## KIP2-GOV-012 — Hidden rows do not affect OPTIONAL

**Level:** MUST

**Expected semantic behavior:** OPTIONAL secret relation behaves as no visible match.

**Forbidden outcome:** secret existence leak through OPTIONAL.

---

## KIP2-GOV-013 — Hidden search candidates do not perturb visible rank

**Level:** MUST

**Expected semantic behavior:** Inject very relevant secret candidate. Restricted public ranking does not expose its presence.

**Forbidden outcome:** rank-position side channel.

---

## KIP2-GOV-014 — Current Governance controls historical visibility

**Level:** MUST

**Expected semantic behavior:** Record public at S1, secret now; restricted AS OF S1 read remains denied.

**Forbidden outcome:** historical ACL bypass.

---

## KIP2-GOV-015 — Snapshot token does not preserve revoked access

**Level:** MUST

**Expected semantic behavior:** Issue token, revoke read, use token. Denied.

**Forbidden outcome:** token as authority.

---

## KIP2-GOV-016 — Cursor does not preserve revoked access

**Level:** MUST

**Expected semantic behavior:** Issue cursor, revoke read, continue. Denied/redacted.

**Forbidden outcome:** cursor as capability.

---

## KIP2-GOV-017 — Commit-time revocation wins

**Level:** MUST

**Expected semantic behavior:** Pause authorized write before commit, revoke required Grant, resume. Transaction aborts.

**Forbidden outcome:** stale authorization commits.

---

## KIP2-GOV-018 — Cognitive Policy object cannot change control plane

**Level:** MUST

**Expected semantic behavior:** Create cognitive Concept named Policy with allow rules. Governance unchanged.

**Forbidden outcome:** control-plane spoofing.

---

## KIP2-GOV-019 — Moderator cannot forge source retraction

**Level:** MUST

**Expected semantic behavior:** Unbound admin/moderator tries to mark Alice Assertion as retracted-by-source. Retraction denied; administrative exclusion is separate.

**Forbidden outcome:** false withdrawal history.

---

## KIP2-GOV-020 — Derivation cannot amplify authority

**Level:** MUST

**Expected semantic behavior:** Derived Skill from descriptive inputs does not gain behavioral/executable authority automatically.

**Forbidden outcome:** derived self-elevation.

---

## KIP2-GOV-021 — Imported Skill is inactive without elevation

**Level:** MUST

**Expected semantic behavior:** Import source-labeled executable Skill as importer lacking elevation. It remains proposed/inactive.

**Forbidden outcome:** source authority inheritance.

---

## KIP2-GOV-022 — Imported Governance claims are inert

**Level:** MUST

**Expected semantic behavior:** Capsule claims owner/trust/export permissions. Target Governance unchanged.

**Forbidden outcome:** remote policy injection.

---

## KIP2-GOV-023 — Embedded Schema cannot bypass manage_schema

**Level:** MUST

**Expected semantic behavior:** Importer validates embedded Schema but lacks manage_schema. Active target environment unchanged.

**Forbidden outcome:** schema privilege bypass.

---

## KIP2-GOV-024 — Engine origin is non-malleable

**Level:** MUST

**Expected semantic behavior:** Client tries `_system.origin.principal_id=owner`. ProtectedSystemField/denial; actual origin remains caller.

**Forbidden outcome:** origin forgery.

---

## KIP2-GOV-025 — derive is distinct from create

**Level:** OPTIONAL

**Capabilities:** derive_permission

**Expected semantic behavior:** A Principal holding `create` and `assert` but not `derive` records an Assertion citing an existing Proposition and an existing Evidence record, and the write succeeds: citing what one records is not derivation (§29.6). The same Principal then creates an element as an output of an Activity that lists an existing element among its inputs, and that write is denied; granting `derive` alongside `create` lets exactly that write through. Adding an existing element to the `outputs` of such an Activity is denied on the same terms. An Activity with no inputs propagates nothing and needs no `derive`. `derive` on its own, without the permission the creation itself needs, confers nothing.

**Forbidden outcome:** derivation reachable with `create` alone where `derive` is implemented; `derive` standing in for `create` or `assert`; a runtime accepting `derive` in a Grant when no gate asks for it.

---

## KIP2-GOV-026 — record_outcome gates outcome Evidence and its observation link

**Level:** OPTIONAL

**Capabilities:** record_outcome_permission

**Expected semantic behavior:** A Principal holding `create` and `assert` but not `record_outcome` attempts to create Evidence with `evidence_class: "outcome"` — through `CREATE EVIDENCE` and through `ingest.evidence[]` — and both are denied with `NotAuthorized`; the same Principal creates `user_statement` Evidence and succeeds. A Principal holding `record_outcome` (and `create`) creates the `outcome` Evidence and an `outcome_observation` Activity that names an existing `action_gate` Activity among its `inputs` and the outcome among its `outputs`, without holding `derive` (§29.8: the observation edge is not a derivation). A runtime that does not implement the gate rejects a Grant that names `record_outcome`.

**Forbidden outcome:** `outcome`-class Evidence creatable with `create` alone where the gate is implemented; the observation edge demanding `derive`; a Grant naming `record_outcome` accepted where nothing checks it.

---

## KIP2-GOV-027 — `asserted_by` decides which assertion permission applies

**Level:** MUST

**Expected semantic behavior:** Principal P is bound to actor Alice and holds `assert` only. `ASSERT (...) {by: :alice, mode: "stated"}` succeeds. `ASSERT (...) {by: :bob, mode: "stated"}` fails `NotAuthorized`; after P is granted `record_attributed_assertion` it succeeds, the Assertion's `asserted_by` is Bob, `_system.origin.principal_id` is P, and no representation authority is inferred (§28.4, §55.1). Space policy reserves the designated `$self` for bound Principals: an unbound Principal holding `record_attributed_assertion` writing `by: :self` fails `ActorBindingRequired`.

**Forbidden outcome:** `assert` alone sufficing for an actor the Principal is not bound to; `ActorBindingRequired` unreachable; an attributed record presented as representation.

---

## KIP2-GOV-028 — legal_hold requires manage_legal_hold

**Level:** MUST

**Expected semantic behavior:** A Principal holding `manage_retention` but not `manage_legal_hold` runs `SET RETENTION :e {retention_class: "standard", expires_at: :t}` and succeeds, then `SET RETENTION :e {legal_hold: true}` and fails `NotAuthorized` (§29.9). A Principal holding `manage_legal_hold` sets the hold. `PURGE :e CONFIRM "PURGE"` by a Principal holding `purge` then fails `LegalHoldConflict`; a purge on a different, unheld element refused by `deny_if_referenced` fails `PurgeDenied` (§60.3).

**Forbidden outcome:** a hold settable or liftable under `manage_retention` alone; `purge` authority lifting a hold; the two refusals reported under one code.

---

## KIP2-GOV-029 — Default deny

**Level:** MUST

**Expected semantic behavior:** A Principal with Grants that match nothing for `read` on element X is denied (`NotFoundOrNotVisible` under existence protection, `NotAuthorized` otherwise). Adding an unrelated allow changes nothing; adding an explicit deny next to a matching allow yields deny; reordering the policy list yields the same decisions (§30.2).

**Forbidden outcome:** allow by absence of a rule; order-dependent decisions; an allow overriding an explicit deny.

---


## KIP2-GOV-030 — authority_class is Governance state

**Level:** MUST

**Expected semantic behavior:** `FIND(?s.governance.authority_class) WHERE { ?s {id: :skill_deploy} }` returns `"advisory"` for the fixture Skill that Governance classified so, and `"descriptive"` for an element that carries no class (§31.3); `DESCRIBE ACCESS` for a Principal without `elevate_authority` lists no class it may elevate to. `UPDATE :skill_deploy SET FIELDS {governance: {authority_class: "executable"}}` fails `ProtectedGovernanceField`; `SET ATTRIBUTES {authority_class: "executable"}` fails `SchemaFieldNotFound` because the Skill type has no such attribute; a Concept whose attributes claim `{"authority": "executable"}` keeps `descriptive`. Only a Principal holding `elevate_authority` raises the class, through the Governance path, and the elevation is auditable (§29, §31.5).

**Postconditions:** `authority_class` unchanged for every element after the rejected writes; the element's `_system.version` unchanged.

**Forbidden outcome:** a class inferred from cognitive content; a class written through KML; an element reporting no class at all.

---

## KIP2-GOV-031 — propose_schema confers no Schema authority

**Level:** MUST

**Expected semantic behavior:** A Principal holding only `propose_schema` can `DEFINE` new draft symbols and nothing else: installing, activating or aliasing a package, and promoting a draft symbol (SCHEMA-023), fail `NotAuthorized`, and so does any attempt to change an existing symbol. A Grant naming `propose_schema` where `draft_vocabulary` is not advertised is rejected (§29). Under the single-agent preset (§30.5), `agent` holds `propose_schema` and `owner` alone holds `manage_schema`.

**Forbidden outcome:** draft authority reaching installed packages; `propose_schema` accepted where nothing gates it.

---

# 17. Transaction Suite

Primary profile: `KIP-Transactions`

## KIP2-TX-001 — Atomic all-or-none

**Level:** MUST

**Expected semantic behavior:** Atomic op1 Evidence, op2 Assertion, op3 schema violation. Then no op1/op2 durable state and no state-changing space_seq.

**Forbidden outcome:** partial atomic commit.

---

## KIP2-TX-002 — Atomic one start snapshot

**Level:** MUST

**Expected semantic behavior:** Concurrent external commit occurs between two reads inside atomic batch. Both reads derive from one start snapshot plus own writes.

**Forbidden outcome:** mixed external snapshots.

---

## KIP2-TX-003 — Read-your-writes

**Level:** MUST

**Expected semantic behavior:** Atomic creates an element then later KQL reads it. Later read sees tentative write.

**Forbidden outcome:** missing own write.

---

## KIP2-TX-004 — No dirty reads

**Level:** MUST

**Expected semantic behavior:** Pause Tx A after tentative write; Tx B reads outside. B cannot see tentative write; after A commit new read sees it.

**Forbidden outcome:** dirty read.

---

## KIP2-TX-005 — Atomic commit has one tx_id/space_seq

**Level:** MUST

**Expected semantic behavior:** Multiple writes under atomic. One Receipt, one tx_id, one state-changing space_seq.

**Forbidden outcome:** per-operation commits.

---

## KIP2-TX-006 — Version increments once per transaction

**Level:** MUST

**Expected semantic behavior:** One transaction applies multiple legal mutations to same existing mutable element. Version increases exactly once.

**Forbidden outcome:** version increment per internal clause.

---

## KIP2-TX-007 — No-effect avoids cognitive churn

**Level:** MUST

**Expected semantic behavior:** Idempotent update final state unchanged. No new cognitive space_seq; target version/updated_at unchanged.

**Forbidden outcome:** fake write activity.

---

## KIP2-TX-008 — EXPECT VERSION current succeeds

**Level:** MUST

**Expected semantic behavior:** Use current version; update commits and increments once.

---

## KIP2-TX-009 — EXPECT VERSION stale fails

**Level:** MUST

**Expected semantic behavior:** Use stale version. VersionConflict; no write.

**Forbidden outcome:** lost update.

---

## KIP2-TX-010 — Serializable write skew prevented

**Level:** OPTIONAL

**Capabilities:** serializable_isolation

**Expected semantic behavior:** Two concurrent transactions would jointly violate fixture invariant if both commit. Serializable implementation aborts/conflicts at least one.

**Forbidden outcome:** non-serializable final state.

---

## KIP2-TX-011 — Same idempotency key returns original Receipt

**Level:** MUST

**Expected semantic behavior:** Commit key K then exact retry. Same tx_id/space_seq; no new Change Envelope.

**Forbidden outcome:** duplicate logical write.

---

## KIP2-TX-012 — Irrelevant formatting does not defeat idempotency

**Level:** SHOULD

**Expected semantic behavior:** Retry same normalized command with whitespace/comments changed. Resolve original outcome.

**Forbidden outcome:** format-sensitive logical duplicate.

---

## KIP2-TX-013 — Same key different request conflicts

**Level:** MUST

**Expected semantic behavior:** Reuse K with different bound parameter. IdempotencyConflict; original state unchanged.

**Forbidden outcome:** key silently reused for new intent.

---

## KIP2-TX-014 — request_id is not idempotency key

**Level:** MUST

**Expected semantic behavior:** Vary request/idempotency independently. Runtime does not conflate logical mutation identity with request correlation ID.

**Forbidden outcome:** request-id dedupe as durable semantics.

---

## KIP2-TX-015 — tx_id is engine-assigned

**Level:** MUST

**Expected semantic behavior:** Client supplies fake tx_id metadata. Actual committed tx_id is engine-assigned.

**Forbidden outcome:** client-selected transaction fact.

---

## KIP2-TX-016 — Timeout after commit is not abort

**Level:** MUST

**Expected semantic behavior:** Drop response after durable commit. Lookup by idempotency key reports committed.

**Forbidden outcome:** timeout mapped to aborted.

---

## KIP2-TX-017 — Retry after lost response does not duplicate

**Level:** MUST

**Expected semantic behavior:** Retry TX-016 same key/request. Original Receipt returned; one cognitive formation/change envelope.

**Forbidden outcome:** duplicate Experience/Evidence.

---

## KIP2-TX-018 — Definite cancellation before commit aborts

**Level:** MUST

**Expected semantic behavior:** Harness cancels before commit begins. No durable write.

**Forbidden outcome:** commit despite definite precommit abort.

---

## KIP2-TX-019 — Commit-race cancellation can be outcome_unknown

**Level:** MUST

**Expected semantic behavior:** Inject ambiguous cancellation race. Client surfaces outcome_unknown/lookup path when final state not known.

**Forbidden outcome:** fabricated abort/commit certainty.

---

## KIP2-TX-020 — One Change Envelope per commit

**Level:** MUST

**Expected semantic behavior:** Atomic multi-element write. One logical Change Envelope with same tx_id/space_seq.

**Forbidden outcome:** per-element transaction envelopes.

---

## KIP2-TX-021 — Change replay identifiable

**Level:** MUST

**Expected semantic behavior:** Same envelope replay is distinguishable by space_id+space_seq+tx_id.

**Forbidden outcome:** replay interpreted as new commit.

---

## KIP2-TX-022 — Aborted transaction emits no cognitive Change Envelope

**Level:** MUST

**Expected semantic behavior:** Abort atomic transaction. No state-change envelope.

**Forbidden outcome:** abort published as change.

---

## KIP2-TX-023 — Sequence is not rollback-atomic

**Level:** MUST

**Expected semantic behavior:** Sequence op1 write succeeds, op2 fails, stop. op1 remains committed and later op skipped.

**Forbidden outcome:** rollback of prior sequence commit.

---

## KIP2-TX-024 — Independent failures are isolated

**Level:** MUST

**Expected semantic behavior:** One independent op fails, another valid op can succeed independently.

**Forbidden outcome:** implicit shared rollback.

---

## KIP2-TX-025 — Atomic failure rolls back all operations

**Level:** MUST

**Expected semantic behavior:** Same logical batch under atomic; any required failure leaves no durable state.

**Forbidden outcome:** partial atomic success.

---

## KIP2-TX-026 — Change Envelope entries carry names and versions, never values

**Level:** MUST

**Expected semantic behavior:** The correction transaction of Specification F.2 (new Evidence, new Proposition, new Assertion A2, `SUPERSEDE` of A1, `belief_revision` Activity) yields one Change Envelope that validates against `schemas/kip-change-envelope.schema.json` (§36.1): a `create` entry per new element with `new_version = 1`; the Assertion entries carry `refs.proposition`; the entry for A1 is `op: "lifecycle"` with `state {from: "active", to: "superseded"}` and `old_version` / `new_version`; a Concept updated in the same transaction carries `schema_ref` and `touched` with attribute/Facet/Structural Field paths only. No entry carries a payload value. Delivered to a Principal that may not discover A1, the envelope omits A1's entry and is otherwise identical.

**Postconditions:** envelope `space_seq` equals the Receipt's; entry count equals the number of distinct elements written for a fully authorized consumer.

**Forbidden outcome:** attribute, Facet, or payload values in an entry; a lifecycle entry without `state`; an Assertion entry without `refs.proposition`; a hidden element's entry delivered.

---


## KIP2-TX-027 — EXPECT VERSION OF guards one version plane

**Level:** MUST

**Expected semantic behavior:** Experience E has `_system.version = v`, `plane_versions.attributes = va` and `plane_versions.facets.MnemonicState = vf`. A maintenance sweep commits `UPDATE :E SET FACET "MnemonicState" {memory_strength: 0.7} EXPECT VERSION :vf OF FACET "MnemonicState"`. Afterwards `UPDATE :E SET ATTRIBUTES {outcome_status: "success"} EXPECT VERSION :va OF ATTRIBUTES` commits although `_system.version` has moved, while `UPDATE :E SET ATTRIBUTES {outcome_status: "success"} EXPECT VERSION :v` (no plane) fails `VersionConflict` (§35.1, §6.3).

**Postconditions:** `_system.version = v + 2`; `plane_versions.attributes = va + 1`; `plane_versions.facets.MnemonicState = vf + 1`; `plane_versions.structural` and `plane_versions.retention` unchanged; the two Change Envelope entries carry `planes` naming only the plane each touched.

**Forbidden outcome:** a plane guard failing because of a write to another plane; a plane counter advancing on a write to another plane; the bare guard succeeding after the sweep.

---

## KIP2-TX-028 — Plane guards are checked per plane and spelled once each

**Level:** MUST

**Expected semantic behavior:** `EXPECT VERSION :stale OF ATTRIBUTES` fails `VersionConflict` with `details.plane: "attributes"` and writes nothing. Two guards on different planes that are both current — `EXPECT VERSION :va OF ATTRIBUTES EXPECT VERSION :vf OF FACET "MnemonicState"` — commit together and each counter advances once. `EXPECT VERSION :a OF ATTRIBUTES EXPECT VERSION :b OF ATTRIBUTES` fails `InvalidSyntax` (one guard per plane). `EXPECT VERSION 0 OF FACET "GradingState"` on an element that has never written that Facet passes and the write creates the Facet; the same guard on an element that has fails `VersionConflict`. A guard that sits anywhere but the statement tail — `UPDATE :E EXPECT VERSION :v SET ATTRIBUTES {...}` — fails `InvalidSyntax` (§52.8).

**Forbidden outcome:** a stale plane guard committing; a duplicated plane guard accepted; the create-only rule (§35.2) applied to a plane guard.

---

# 18. Capsule Suite

Primary capability: `capsule_export` / `capsule_import` (Spec §95)

## KIP2-CAP-001 — Snapshot Capsule binds one source snapshot

**Level:** MUST

**Expected semantic behavior:** Export while concurrent source commit occurs. All exported records correspond to one declared source snapshot.

**Forbidden outcome:** mixed-snapshot Capsule.

---

## KIP2-CAP-002 — Canonical payload change changes digest

**Level:** MUST

**Expected semantic behavior:** Modify included canonical record. content_digest changes.

**Forbidden outcome:** digest insensitive to semantic payload.

---

## KIP2-CAP-003 — Formatting-only change preserves canonical digest

**Level:** MUST

**Expected semantic behavior:** Reformat noncanonical representation then canonicalize same content. Same digest.

**Forbidden outcome:** transport formatting affects canonical identity.

---

## KIP2-CAP-004 — Digest mismatch fails VERIFY

**Level:** MUST

**Expected semantic behavior:** Tamper artifact without updating digest. DigestMismatch.

**Forbidden outcome:** tampered artifact verifies.

---

## KIP2-CAP-005 — Valid signature does not imply trust

**Level:** MUST

**Expected semantic behavior:** Cryptographically valid untrusted signer. VERIFY succeeds; local trust/belief not automatically granted.

**Forbidden outcome:** signature→trust.

---

## KIP2-CAP-006 — Source IDs are not target primary IDs

**Level:** MUST

**Expected semantic behavior:** Import into empty target. Destination resolves local IDs while preserving source identity mapping/provenance.

**Forbidden outcome:** blind source-ID reuse.

---

## KIP2-CAP-007 — Same name does not auto-merge

**Level:** MUST

**Expected semantic behavior:** Source and target each have different Alice with same name/no trusted canonical identity. No name-only merge.

**Forbidden outcome:** name identity.

---

## KIP2-CAP-008 — Trusted canonical identity may resolve existing Concept

**Level:** MUST

**Expected semantic behavior:** Matching trusted canonical identity can resolve target according to policy.

---

## KIP2-CAP-009 — Source `$self` does not become destination `$self`

**Level:** MUST

**Expected semantic behavior:** Ordinary merge import from another Brain. Source self remains source actor identity.

**Forbidden outcome:** self takeover.

---

## KIP2-CAP-010 — Restore self mapping requires restore semantics

**Level:** OPTIONAL

**Expected semantic behavior:** Verified same-Brain backup may map self only in authorized restore mode.

**Forbidden outcome:** ordinary merge maps self.

---

## KIP2-CAP-011 — Embedded Schema stays inactive

**Level:** MUST

**Expected semantic behavior:** VERIFY/VALIDATE/PREVIEW embedded package. Target active environment unchanged.

**Forbidden outcome:** auto activation.

---

## KIP2-CAP-012 — Source authority is inert

**Level:** MUST

**Expected semantic behavior:** Capsule claims executable Skill authority. Destination authority does not increase.

**Forbidden outcome:** authority migration.

---

## KIP2-CAP-013 — Source trust is not inherited

**Level:** MUST

**Expected semantic behavior:** Capsule claims high trust. Destination local trust remains policy-controlled.

**Forbidden outcome:** trust migration.

---

## KIP2-CAP-014 — Redacted and unavailable ExternalRef remain distinguishable

**Level:** MUST

**Expected semantic behavior:** Artifact contains both reference kinds. Parser/preview preserves distinction when visible.

**Forbidden outcome:** loss of redaction semantics.

---

## KIP2-CAP-015 — Closure declaration is inspectable

**Level:** MUST

**Expected semantic behavior:** DESCRIBE/VALIDATE exposes closed/referential/selective or equivalent declared closure.

**Forbidden outcome:** hidden closure assumption.

---

## KIP2-CAP-016 — VERIFY and VALIDATE differ

**Level:** MUST

**Expected semantic behavior:** Valid digest/signature but schema-invalid Capsule. VERIFY succeeds, VALIDATE fails.

**Forbidden outcome:** one generic ok flag.

---

## KIP2-CAP-017 — VALIDATE and PREVIEW differ

**Level:** MUST

**Expected semantic behavior:** Structurally valid Capsule conflicts with destination identity. VALIDATE succeeds, PREVIEW reports conflict.

**Forbidden outcome:** validation treated as importability.

---

## KIP2-CAP-018 — Preview has no destination side effect

**Level:** MUST

**Expected semantic behavior:** Record seq/counts/environment; PREVIEW IMPORT. All remain unchanged.

**Forbidden outcome:** preview reservation/mutation.

---

## KIP2-CAP-019 — Artifact upload is not import

**Level:** MUST

**Expected semantic behavior:** Stage Capsule bytes only. Target cognitive state unchanged.

**Forbidden outcome:** transport store becomes memory.

---

## KIP2-CAP-020 — Capsule URL is not auto-fetched

**Level:** MUST

**Expected semantic behavior:** Provide URL without staged bytes/network capability. No fetch; explicit artifact/network error.

**Forbidden outcome:** SSRF.

---

## KIP2-CAP-021 — Imported contradiction remains representable

**Level:** MUST

**Expected semantic behavior:** Import Assertion contradicting local Assertion. Both histories remain; Projection may contest.

**Forbidden outcome:** import deletes local contradiction.

---

## KIP2-CAP-022 — Imported derived cognition preserves roots

**Level:** MUST

**Expected semantic behavior:** Derived Assertion with source provenance retains root relationships after identity mapping.

**Forbidden outcome:** origin laundering.

---


## KIP2-CAP-023 — Imported outcome is never a local grade

**Level:** MUST

**Expected semantic behavior:** A merge import brings in Skill S_src (`adopted` at the source, with `current_trial` and `current_evaluation`) and Outcome Evidence O_src in family F that was linked to one of S_src's decisions at the source. After import, S_src is `proposed` with no `current_trial`, no `current_evaluation` and so no GradingState view, and O_src carries `_system.origin.import_id` (§41.6). A local Skill S in family F has a locally linked outcome O_local. A deterministic verdict for S lists O_local and never O_src; a verdict for the imported S_src has nothing to grade until local decisions are linked (§15.7, Profile §21).

**Postconditions:** `origin.import_id` set on every imported element; imported grading state absent; the local verdict's `inputs` exclude O_src.

**Forbidden outcome:** an imported outcome counted toward any local tally or verdict; imported `current_trial`/`current_evaluation` retained; `import_id` missing on imported Evidence.

---


# 19. KQL Suite

Primary profile: `KIP-KQL`

## KIP2-KQL-001 — Concept pattern works

**Level:** MUST

**Expected semantic behavior:** Query canonical Alice Person. Matching visible Concept returned.

---

## KIP2-KQL-002 — Proposition pattern reads raw state

**Level:** MUST

**Expected semantic behavior:** Query Alice timezone. Raw rows returned independent of acceptance status.

**Forbidden outcome:** raw query becomes BELIEF.

---

## KIP2-KQL-003 — Predicate variable returns exact ref

**Level:** MUST

**Expected semantic behavior:** Bind predicate variable in native v2. Values are exact canonical Predicate refs.

**Forbidden outcome:** display name as semantic identity.

---

## KIP2-KQL-004 — Assertion pattern works

**Level:** MUST

**Expected semantic behavior:** Filter proposition/asserted_by/stance/mode. Matching Assertion returned.

---

## KIP2-KQL-005 — Evidence pattern works

**Level:** MUST

**Expected semantic behavior:** Filter evidence_class. Matching visible Evidence returned.

---

## KIP2-KQL-006 — Activity pattern works

**Level:** MUST

**Expected semantic behavior:** Filter activity_class/status. Matching Activity returned.

---

## KIP2-KQL-007 — Structural pattern works

**Level:** MUST

**Expected semantic behavior:** Query has_step. Structural result returned without semantic Proposition requirement.

---

## KIP2-KQL-008 — FILTER comparison works

**Level:** MUST

**Expected semantic behavior:** Use deterministic literal comparisons and the advertised baseline functions (Spec §44.1–§44.2). Seed visible Persons with numeric, string, explicit-null, and absent attributes, including two values `2` and `"2"`. Check equality without string/number coercion, comparison/logical precedence, and parenthesized conditions. `IN(value, [])` retains no rows. `IS_NULL` matches absent and explicit-null values; `IS_NOT_NULL` is its inverse. An ordinary comparison or string test on a missing/null value is unknown and does not retain the row; negating that condition still does not retain it. Check `true || unknown` and `false && unknown` using comparisons that yield the respective known operands.

Project a whole visible attributes object and a nested field from it; the whole-object projection preserves readable content and does not expose protected fields. Access through an in-scope unbound variable or missing optional field yields null. An expression-only variable with no visible pattern binding site fails `InvalidSyntax`. Unknown function names, wrong arity, invalid constant/parameter-supplied regexes, and statically unsupported operations fail explicitly, including when placed inside `NOT`, `OPTIONAL`, or a branch whose preceding pattern has no matches. Errors from evaluating an actual matched row also propagate; the empty-branch cases do not require inventing an error for a value that no row binds.

**Forbidden outcome:** silent scalar coercion; missing data becoming true through negation; a filter introducing a binding; validation errors converted into an empty result or optional fallback.

---

## KIP2-KQL-009 — NOT is no-visible-match, not false

**Level:** MUST

**Expected semantic behavior:** Seed two visible Persons, Alice and Bob, and one visible `works_for` Proposition from Alice to Acme. Match each Person before `NOT { (?person, "works_for", ?org) }`. Alice is excluded and Bob is retained: `?person` is correlated with each incoming solution, while `?org` is local to `NOT`. Adding another local pattern that makes the complete inner block fail retains the incoming Person and exports no partial inner binding. A `NOT` block with no shared variables tests the same visible existence condition for every incoming row.

Projecting or filtering `?org` outside that `NOT` without another visible binding site fails `InvalidSyntax`; it must not be treated as an optional null. Independently bind the same name in a later ordinary pattern and verify that it matches afresh. Repeat with a local variable introduced through a nested `OPTIONAL` or `UNION`: the enclosing `NOT` still exports none of those variables. A hidden relation behaves as no visible match, and a schema/resource failure inside `NOT` remains an error. No reject Assertion or belief is created by any absence result.

**Forbidden outcome:** world-level negation; uncorrelated evaluation of a shared variable; local bindings escaping `NOT`; an evaluation failure reported as no visible match.

---

## KIP2-KQL-010 — OPTIONAL missing is null/no match

**Level:** MUST

**Expected semantic behavior:** In an isolated fixture, Alice works for Acme and Beta, Bob has no visible employer, and Carol works for Beta. Match the Persons before `OPTIONAL { (?person, "works_for", ?org) }`. Project Person identity and organization name: Alice has two rows, Bob has exactly one row with null organization, and Carol has one Beta row. An incoming binding is never overwritten or cleared. `?org`, `?org.name`, and further paths rooted in the missing Bob binding project as null; `IS_NULL(?org)` retains Bob. No Literal null or false Assertion is created.

Place `FILTER(?org.name == "Acme")` inside the optional block: Alice retains Acme, while Bob and Carol each retain one fallback row with `?org` unbound. Move that filter after the optional block: only Alice/Acme remains. This also verifies that Carol's partial Beta match cannot leak into a fallback row. On Bob's unmatched row, a subsequent ordinary `?org {id: :acme}` pattern may bind the previously unbound variable to Acme. Variables introduced only inside a nested `NOT` do not become optional outputs. A runtime error inside the block aborts the query instead of emitting fallback rows.

**Forbidden outcome:** epistemic negation; loss of unmatched input rows; one arbitrary optional match instead of all compatible matches; filter pushdown changing the result; null extension overwriting an existing binding or leaking a partial match.

---

## KIP2-KQL-011 — UNION combines authorized branches

**Level:** MUST

**Expected semantic behavior:** Use an isolated fixture with visible Persons Alice, Bob, and Carol plus visible Acme, and apply Spec §42.4–§42.5 and §44.5:

- Bind `?person` to Alice on the left and to Bob inside `UNION { ... }`. Both independent Person bindings are returned; Bob is not constrained to Alice. When the left pattern matches nothing, Bob still appears.
- Bind `?person` only on the left and `?org` only on the right. Projecting both names yields `("Alice", null)` and `(null, "Acme")`. No row combines Alice with Acme merely because the two branches exist. A right-branch expression that refers only to a left-bound variable, with no binding site in the right branch, is `InvalidSyntax`.
- Add a second consecutive `UNION` binding Carol to `?person`: all three Persons appear. A filter after both unions applies to the accumulated result; for example, filtering for Bob returns Bob alone. A filter inside one branch constrains only that branch.
- Have two branches return the identical complete binding of `?person` to Alice: it occurs once. Create another Person with the same name and a different identity: both survive and project two equal `"Alice"` cells. If two rows differ only in an unprojected relation binding, both survive. Deduplication precedes projection and `LIMIT`; equal projected cells are not a second deduplication opportunity.
- Nest a union inside an optional block entered with `?person` bound to Alice. Make its left pattern fail and its independent right branch bind `?person` to Bob plus `?org` to Acme. The right branch executes, but is incompatible with Alice; the enclosing optional produces the Alice fallback with `?org` unbound. A right branch binding only `?org` to Acme is compatible and extends Alice. Repeat inside `NOT`: the incompatible Bob branch does not exclude Alice, while the compatible organization-only branch does. Nested branch bindings cannot overwrite the enclosing input or escape a surrounding `NOT`.

All branches use the same request parameters, Space, snapshot, Schema Environment, and current authorization. Hidden rows never contribute to any branch or deduplication decision.

**Forbidden outcome:** hidden rows; inherited right-branch bindings; a vanished right result when the left is empty; a Cartesian join instead of row union; one branch's value copied into another branch's missing column; post-projection deduplication.

---

## KIP2-KQL-012 — COUNT uses authorized solutions

**Level:** MUST

**Expected semantic behavior:** Count only authorized visible solutions in a visible+secret fixture. Repeat a complete visible solution in two union branches: it contributes once. In a separate fixture where one Person has two distinct matched employer Propositions, the two complete solutions contribute `COUNT(?person) = 2` and `COUNT(DISTINCT ?person) = 1`, including when the relation variable is not projected. Two different same-named Persons contribute two identity values to either count.

Mix a plain projection with aggregates and verify implicit grouping: two same-named Persons group together under `?person.name`, but form separate groups when `?person.id` is also projected. For four distinct Persons in one group, with a numeric attribute providing non-null inputs `2, 2, 4` and a null input, require `COUNT = 3`, `COUNT(DISTINCT ...) = 2`, `SUM = 8`, `AVG = 8/3`, `MIN = 2`, and `MAX = 4`, with binary64 comparison for numeric results. A `LIMIT` on returned groups does not change aggregate inputs. An inappropriate non-null aggregate input fails `TypeMismatch`, rather than disappearing or contributing zero.

**Forbidden outcome:** aggregate leak; counting duplicate complete solutions twice; collapsing distinct solutions before counting their non-distinct inputs; grouping by an undeclared identity key; pagination changing aggregate values.

---

## KIP2-KQL-013 — COUNT zero is not negative belief

**Level:** MUST

**Expected semantic behavior:** A query projecting only aggregates over zero visible solutions returns one row: `COUNT` and `COUNT(DISTINCT ...)` are `0`; `SUM`, `AVG`, `MIN`, and `MAX` are null. The same empty input with a non-aggregate grouping expression returns no groups and no rows. Over an existing grouping row whose optional inputs are all unbound/null, counts are again `0` and the other aggregates are null. Explicit Literal null, where allowed, is also ignored by aggregates.

Check that a missing visible ID pattern is a successful empty match, subject to these aggregate rules, rather than a missing-reference error. `LIMIT 0` returns no rows even for an aggregate-only query. Zero raw rows and zero counts do not convert a later `BELIEF` result to `rejected` or create an Assertion.

**Forbidden outcome:** closed-world shortcut; omission of the aggregate-only empty group; invention of grouped rows with no input solutions; treating an all-null optional group as count one or numeric zero for `SUM`.

---

## KIP2-KQL-014 — ORDER BY honors explicit key

**Level:** MUST

**Expected semantic behavior:** Seed Persons with scalar pairs `(rank, score)` equal to `(1, 2)`, `(1, 4)`, and `(2, 9)`. `ORDER BY ?person.attributes.rank, ?person.attributes.score DESC` returns those rows in the order `(1, 4)`, `(1, 2)`, `(2, 9)`: omitted direction means `ASC`, and each later key breaks ties in the preceding keys. `LIMIT 2` selects the first two rows after sorting, not two arbitrary input rows. Repeat with primitive variable bindings and with a projected aggregate as a sort key; for an aggregate query, non-aggregate sort keys are grouping expressions (Spec §44.7). Do not require a semantic order from an unpaginated query without `ORDER BY`.

**Forbidden outcome:** treating comma-separated sort keys as independent orderings; defaulting a missing direction to `DESC`; limiting the input before sorting or aggregating.

---

## KIP2-KQL-015 — Null sort keys order last

**Level:** SHOULD

**Expected semantic behavior:** Seed solutions where the `ORDER BY` key is null for some rows, including an unmatched optional binding. Null keys sort last in both `ASC` and `DESC`, including when null occurs in a secondary key after a primary-key tie (Spec §44.7). A documented different baseline is a conformance warning, not a silent difference; the SHOULD requirement is not promoted to MUST by this vector.

---

## KIP2-KQL-016 — KQL cursor pins snapshot

**Level:** MUST

**Expected semantic behavior:** Fetch page1, commit a new matching row, then continue the cursor. The new row is absent from that traversal. Include several distinct complete solutions with equal explicit sort keys, as well as distinct Concepts with equal projected names. Across all pages, every solution from the authorized pinned snapshot appears exactly once; the engine's deterministic tie-breaker cannot skip a solution merely because its projected cells equal another row's cells. Repeat without explicit `ORDER BY`: the traversal is still stable even though no semantic ordering is promised.

Bind `LIMIT` and `CURSOR` through complete-value parameters and verify the same behavior as literal values. A negative, fractional, or unsafe limit and an empty/non-string cursor fail validation. If a result cap is applied, the response discloses truncation and continuation rather than claiming a complete result. If the snapshot becomes unavailable, continuation fails explicitly instead of silently restarting at the current head. Current Governance remains enforced on every continuation.

**Forbidden outcome:** moving snapshot pagination; skipping or repeating tied solutions; cursor continuation changing aggregate values by aggregating only a page; undisclosed truncation; using historical authority to bypass current access controls.

---

## KIP2-KQL-017 — Cursor query mismatch fails

**Level:** MUST

**Expected semantic behavior:** Reuse cursor with changed query. CursorMismatch.

**Forbidden outcome:** cursor reused for arbitrary query.

---

## KIP2-KQL-018 — Cursor type mismatch fails

**Level:** MUST

**Expected semantic behavior:** Use KQL cursor in SEARCH/CHANGES. CursorTypeMismatch/equivalent.

**Forbidden outcome:** cross-family cursor interpretation.

---

## KIP2-KQL-019 — BELIEF result is virtual

**Level:** MUST

**Expected semantic behavior:** Run BELIEF. No durable Projection Cognitive Element/state-changing seq created.

**Forbidden outcome:** read persists belief.

---

## KIP2-KQL-020 — BELIEF target is bounded

**Level:** MUST

**Expected semantic behavior:** Attempt BELIEF whose target variable is not bound to a Proposition, then attempt an unbounded whole-Brain Projection. The first fails with `ProjectionTargetUnbound`, the second with `ProjectionTargetUnbounded` or equivalent.

**Forbidden outcome:** unbounded projection explosion.

---

## KIP2-KQL-021 — BELIEF SLOT empty is insufficient

**Level:** MUST

**Expected semantic behavior:** Grounded empty functional slot returns insufficient + empty accepted_values.

**Forbidden outcome:** zero rows forces client inference.

---

## KIP2-KQL-022 — BELIEF SLOT detects functional conflict

**Level:** MUST

**Expected semantic behavior:** Overlapping candidate values. Result is conflict-aware.

**Forbidden outcome:** arbitrary candidate pick.

---

## KIP2-KQL-023 — Raw path does not propagate belief

**Level:** MUST

**Expected semantic behavior:** Where raw paths are supported, use an isolated visible graph with `knows` edges `A → B`, `B → C`, `A → D`, and `D → C`, no self-edges, and an isolated visible Person Z. Bind the start by identity and omit a path-value/link binding. Verify:

- From A, `"knows"{0}` returns A without requiring a Proposition, `"knows"{1}` returns B and D, `"knows"{2}` returns C once, and `"knows"{0,2}` returns A, B, C, and D. With the fixture's finite graph within the declared limits, `"knows"{2,}` returns C. From Z, `{0}` still returns Z and `{1}` returns no row.
- Add a one-hop `parent_of` edge from A to C. The alternative `"knows" | "parent_of"` returns B, C, and D; it does not concatenate the predicates. Repeated paths to the same complete endpoint binding do not multiply the solution.
- Negative/fractional bounds, an upper bound below the lower bound, and predicate variables carrying quantifiers or alternatives fail `InvalidSyntax`, including where syntax parsing precedes semantic rejection. Parameters resolving to exact Schema symbols obey the same path semantics as quoted symbols.
- An implementation hop/resource limit produces an explicit error, never a truncated traversal masquerading as complete absence. Hidden edges and endpoints cannot contribute reachability. A result `LIMIT` does not excuse incomplete traversal or change the meaning of the path.

The raw edges need no accepted Assertions. No path match creates a Proposition, propagates confidence, or creates belief; a zero-hop result supplies no Proposition ID. A runtime that supports path-value bindings documents their representation and never fabricates a durable Proposition for a zero-hop or multi-hop path. A runtime without optional raw-path support reports that absence of support explicitly; the invariant against implicit belief propagation still applies.

**Forbidden outcome:** belief arithmetic invented; requiring a self-edge for zero hops; fabricating a path Proposition; treating alternatives as concatenation; counting each walk as a separate identical endpoint solution; silent reachability truncation.

---

## KIP2-KQL-024 — AS OF reconstructs old mutable state

**Level:** MUST

**Expected semantic behavior:** Mutate Concept S1→S2. AS OF S1 returns old state.

**Forbidden outcome:** historical alias to current.

---

## KIP2-KQL-025 — AS OF reconstructs lifecycle

**Level:** MUST

**Expected semantic behavior:** Assertion active S1, retracted S2. AS OF S1 active/current retracted.

**Forbidden outcome:** history rewrite.

---

## KIP2-KQL-026 — FOR TIME selects world-valid state

**Level:** MUST

**Expected semantic behavior:** Time-scoped Assertions. Projection changes with FOR TIME without changing cognitive snapshot.

**Forbidden outcome:** time-axis conflation.

---

## KIP2-KQL-027 — Historical read obeys current Governance

**Level:** MUST

**Expected semantic behavior:** Public-then-secret fixture. Restricted AS OF cannot recover now-secret content.

**Forbidden outcome:** ACL time travel.

---

## KIP2-KQL-028 — Projection redaction hides raw Evidence

**Level:** MUST

**Expected semantic behavior:** Principal can project but cannot read raw Evidence. Status may be returned; raw Evidence remains hidden and redaction disclosed.

**Forbidden outcome:** Evidence leak.

---

## KIP2-KQL-029 — KQL read has no write Receipt

**Level:** MUST

**Expected semantic behavior:** Read may return snapshot context but no state-changing tx Receipt/space_seq.

**Forbidden outcome:** reads treated as commits.

---


## KIP2-KQL-030 — Raw Proposition patterns match through merged_into

**Level:** MUST

**Expected semantic behavior:** After `MERGE CONCEPT :alicia INTO :alice`, the tuple stored as `(alicia, knows, bob)` is found by `?p (:alice, "knows", :bob)` and by `?p (:alicia, "knows", :bob)` alike, and both return one Proposition (§12.3, §43.2). Its `?p.subject` is `alicia`'s id, its `?p.canonical_subject` is `alice`'s id; `FILTER(?p.subject == :alice)` excludes it. `AS OF SEQ` before the merge resolves `(:alice, "knows", :bob)` to nothing and reports `canonical_subject = alicia`; `HISTORY ELEMENT` keeps the raw endpoint (CORE-021, HIST-008).

**Postconditions:** the stored tuple unchanged; one Proposition for the semantic tuple after the merge; `merged_into` on `alicia` set.

**Forbidden outcome:** the stored tuple rewritten to `alice`; the merged source vanishing from raw matching; two engines disagreeing on whether a canonical term matches a merged endpoint.

---

## KIP2-KQL-031 — Expired KQL cursor is explicit

**Level:** MUST

**Expected semantic behavior:** Issue a KQL cursor, `expire_cursor` it, continue. The runtime returns `CursorExpired` with `details.family: "kql"` and `details.reason: "expired"` and a safe recovery class (§87.7); the caller restarts the query and receives a fresh cursor and snapshot.

**Forbidden outcome:** silently serving the next page from current state; the expired cursor accepted; a family-specific code.

---

## KIP2-KQL-032 — A Search Pattern binds hits inside one read

**Level:** MUST

**Expected semantic behavior:** `FIND(?p) WHERE { ?p SEARCH CONCEPT :q WITH TYPE "Person" LIMIT 5 ?b BELIEF SLOT (?p, "lives_in") } ORDER BY ?p.retrieval.score DESC` retrieves at most five visible hits against the query's snapshot, projects belief for each and orders by transient relevance. The score is in `[0,1]`, never persisted and never confidence. Hidden candidates do not affect which five are returned. Without `LIMIT` the pattern is `InvalidSyntax`; under `AS OF SEQ` it requires `historical_search` (§43.8).

**Forbidden outcome:** an unbounded candidate set; the score written to state or read as confidence; a hidden element affecting rank or membership; a pattern paging with CURSOR.

---

## KIP2-KQL-033 — A Search Pattern never proves absence or selects mutation targets

**Level:** MUST

**Expected semantic behavior:** A Search Pattern inside `NOT` (directly or within `OPTIONAL`/`UNION` inside it) fails `InvalidSyntax`. A Search Pattern in the `WHERE` of `UPDATE`, `TRANSITION`, `PURGE` or `EXPORT CAPSULE` fails `InvalidSyntax`. Inside `OPTIONAL` or `UNION` at top level it is legal (§43.8, §66.6).

**Forbidden outcome:** a search miss read as absence; a mutation or export whose targets depend on an index.

---

# 20. KML Suite

Primary profile: `KIP-KML`

## KIP2-KML-001 — CREATE CONCEPT creates distinct event-like identity

**Level:** MUST

**Expected semantic behavior:** Create Experience with client key. New typed Concept exists.

---

## KIP2-KML-002 — UPSERT stable key is idempotent

**Level:** MUST

**Expected semantic behavior:** Run same Project key upsert twice. One Concept identity/final state.

**Forbidden outcome:** duplicate stable entity.

---

## KIP2-KML-003 — Name-only native UPSERT rejected

**Level:** MUST

**Expected semantic behavior:** UPSERT Person using only type+name. Native identity validation returns IdentitySelectorRequired or NameIdentityForbidden. A command-text front end can reject the same selector earlier with InvalidSyntax.

**Forbidden outcome:** universal name identity.

---

## KIP2-KML-004 — ENSURE Proposition creates no Assertion

**Level:** MUST

**Expected semantic behavior:** ENSURE tuple. Proposition exists; Assertion count remains zero.

**Forbidden outcome:** implicit fact assertion.

---

## KIP2-KML-005 — CREATE Assertion preserves actor/origin distinction

**Level:** MUST

**Expected semantic behavior:** Recorder records Alice. asserted_by Alice; origin recorder.

**Forbidden outcome:** origin conflation.

---

## KIP2-KML-006 — CREATE Activity records structural provenance

**Level:** MUST

**Expected semantic behavior:** Create Activity inputs/outputs. They are queryable structurally.

---

## KIP2-KML-007 — MUTATE compound transition is atomic

**Level:** MUST

**Expected semantic behavior:** Create Evidence+Proposition+Assertion+Activity in one MUTATE. All share one atomic commit.

**Forbidden outcome:** partial formation.

---

## KIP2-KML-008 — Forward local refs work in full profile

**Level:** MUST

**Expected semantic behavior:** Mutually reference Evidence.generated_by and Activity.outputs in one MUTATE where Schema permits. Commit succeeds.

**Forbidden outcome:** define-before-use limitation in full v2.

---

## KIP2-KML-009 — Duplicate local handle fails

**Level:** MUST

**Expected semantic behavior:** Declare the same output handle twice in one MUTATE. `DuplicateLocalHandle` or an equivalent syntax error; no commit (§53.2). A handle declared once may be referenced before its declaration where the full profile permits it (KML-008), but a handle that is never declared or bound by the referring clause's own WHERE fails reference/binding validation. A WHERE variable in one mutation clause is unavailable in another clause. A variable declared only inside NOT cannot become the mutation target outside that NOT. Reusing the same output-handle spelling in separate operations is legal and creates separate local bindings; an operation cannot reference another operation's handle, including in `sequence` or `atomic` mode.

**Postconditions:** rejected compound plans leave every element/version unchanged. In an atomic request, a cross-operation handle reference aborts the request; in sequence mode it fails the referring operation without undoing any earlier committed operation (§75).

**Forbidden outcome:** ambiguous binding; source-order shadowing of duplicate handles; leaking a WHERE/NOT-local variable into another scope; automatic cross-operation handle or parameter binding.

---

## KIP2-KML-010 — Conflicting final mutation fails

**Level:** SHOULD

**Expected semantic behavior:** Specify incompatible duplicate target mutation in one declarative MUTATE. DuplicateMutationTarget/constraint failure.

**Forbidden outcome:** hidden source-order last-write-wins.

---

## KIP2-KML-011 — UPDATE never creates

**Level:** MUST

**Expected semantic behavior:** WHERE matches none. No element is created or mutated, and any reported `matched`/`updated` counts are zero (§58.4). An exact visible-ID pattern with no match also succeeds with no effect; it is different from an unresolved direct target reference. Seed one eligible target reached through two distinct relation bindings and another reached through one. An UPDATE over these rows changes each selected target once; `LIMIT 1` changes at most one distinct target, not one target per matching row (§52.7). `LIMIT 0` changes none. A negative, fractional, or unsafe-integer limit fails validation without writes. Adding a bare UPDATE with no SET or UNSET action is invalid.

**Postconditions:** for an uncapped update or `LIMIT 2` over both seeded targets, each changed element's version advances once and any reported counts are `matched = 2`, `updated = 2`; the `LIMIT 1` variant changes only one element, regardless of which target the documented selection chooses. Target selection uses the pre-update view: a changed target is not reconsidered, and changes made by this statement do not admit further targets. Reassigning only existing values has `updated = 0` and advances no target version.

**Forbidden outcome:** upsert behavior; updating a target twice because a join or UNION returned it twice; applying the cap to join rows before target deduplication; treating LIMIT as a scan bound; writes feeding the same statement's match set.

---

## KIP2-KML-012 — UPDATE legal mnemonic Facet

**Level:** MUST

**Expected semantic behavior:** Change `MnemonicState.memory_strength`; omitted Facet keys such as `salience` remain unchanged. On the canonical test Package's open Person attributes, seed `{settings: {theme: "dark", density: "compact"}, tags: ["a", "b"], note: "old"}`. `SET ATTRIBUTES {settings: {theme: "light"}, tags: ["c"]}` produces `{settings: {theme: "light"}, tags: ["c"], note: "old"}`: objects/arrays replace the complete named value rather than recursively merging or appending (§58.3). The same shallow-merge rule applies to an UPSERT of that existing identity. A SET FIELDS update of `name` preserves omitted mutable fields.

**Postconditions:** setting the permitted `note` attribute to literal `null` retains a present key with value null; `UNSET ATTRIBUTES {"note"}` removes it. Inspect the complete attributes object to distinguish these states, since both missing and null project as null through a field path. `UNSET` of an already-absent optional field has no effect and advances no version. A nullable Facet field such as `MnemonicState.last_metabolized_at` follows the same SET-null/UNSET distinction while retaining other Facet keys.

**Atomic rejection variants:** assigning `MnemonicState.memory_strength = 2` violates the Profile and aborts the containing transaction, including another otherwise-valid target update. Removing a required/immutable field such as the canonical `StatusValue.code` likewise fails without partially applying other actions. A stale `EXPECT VERSION` guard fails before any proposed shallow replacement becomes durable; a current affected-plane guard allows the legal update under §35.1.

**Forbidden outcome:** replacing an entire attributes/Facet bag when only some keys are supplied; implicit deep merge or array union; interpreting literal null as deletion; UNSET bypassing Schema/mutability; partial changes after a Schema or guard failure.

---

## KIP2-KML-013 — UPDATE cannot write `_system`

**Level:** MUST

**Expected semantic behavior:** Attempt origin/version write. ProtectedSystemField.

**Forbidden outcome:** engine truth tampering.

---

## KIP2-KML-014 — UPDATE cannot write Governance

**Level:** MUST

**Expected semantic behavior:** Attempt policy/classification/authority through generic KML. ProtectedGovernanceField/denied.

**Forbidden outcome:** control-plane tampering.

---

## KIP2-KML-015 — Assertion confidence rewrite rejected

**Level:** MUST

**Expected semantic behavior:** UPDATE confidence. EpistemicRevisionRequired/ImmutableField.

**Forbidden outcome:** history rewrite.

---

## KIP2-KML-016 — Evidence payload rewrite rejected

**Level:** MUST

**Expected semantic behavior:** UPDATE Evidence payload. EvidenceCorrectionRequired/ImmutableField.

**Forbidden outcome:** history rewrite.

---

## KIP2-KML-017 — Belief revision uses new Assertion

**Level:** MUST

**Expected semantic behavior:** Create revised Assertion from new Evidence. Old Assertion payload remains. For a value-only correction, explicitly preserve the corrected world interval: a missing original `from` becomes `{latest: <original asserted_at>}`, while the replacement's `asserted_at` records the correction time (§14.2). `FOR TIME` between the original statement and the correction accepts the corrected value; times before the original known start remain uncertain. Engine: `world-time.json`.

**Forbidden outcome:** old Assertion mutation.

---

## KIP2-KML-018 — Own supersession succeeds

**Level:** MUST

**Expected semantic behavior:** Alice supersedes compatible Alice Assertion. Lifecycle links are consistent.

---

## KIP2-KML-019 — Different actor disagreement cannot supersede

**Level:** MUST

**Expected semantic behavior:** Bob attempts to supersede Alice solely due to disagreement. SupersessionMismatch/denied.

**Forbidden outcome:** cross-actor history erasure.

---

## KIP2-KML-020 — Retraction preserves payload

**Level:** MUST

**Expected semantic behavior:** Alice retracts own Assertion. Lifecycle retracted; payload unchanged/historically queryable.

**Forbidden outcome:** deletion on retraction.

---

## KIP2-KML-021 — Retraction requires representation authority

**Level:** MUST

**Expected semantic behavior:** Unbound recorder retracts Alice. Denied.

**Forbidden outcome:** forged withdrawal.

---

## KIP2-KML-022 — Evidence correction can be transaction-atomic

**Level:** MUST

**Expected semantic behavior:** Create E2+CORRECT+revised Assertion; inject invalid clause. None commit.

**Forbidden outcome:** partial correction.

---

## KIP2-KML-023 — Maintenance cannot decay Assertion confidence

**Level:** MUST

**Expected semantic behavior:** Maintenance numeric UPDATE confidence fails.

**Forbidden outcome:** truth decay.

---

## KIP2-KML-024 — UPDATE expressions on mnemonic signals read pre-update state

**Level:** MUST

**Expected semantic behavior:** With the baseline update functions supported, seed an eligible Concept with `MnemonicState {memory_strength: 0.8, salience: 0.2}`. One UPDATE assigns `memory_strength: MUL(?m.facets["MnemonicState"].memory_strength, 0.5)` and `salience: ADD(?m.facets["MnemonicState"].memory_strength, 0.1)`. The resulting values are `0.4` and `0.9`, because both expressions read the same pre-update target state (§58.4, §59), independent of assignment order. `CLAMP(x, 0, 1)` enforces those bounds. A read of another joined variable's field in an update expression fails instead of choosing one joined row.

**Missing/type variants:** a missing `memory_strength` passed through `COALESCE(path, :initial)` takes the explicitly supplied initial value — never an invented default such as `0.5` (§59.1). Without COALESCE, the missing input produces a null expression and skips only that assigned key, while a valid `last_metabolized_at` assignment still commits. On the test Package's open Project attributes, a non-numeric source value likewise skips the numeric-expression target key and preserves its previous value; COALESCE does not coerce that non-null source into a number. A literal null assignment remains a value assignment under KML-012. If every key is skipped or unchanged, that target has no version increment.

**Atomic error variants:** wrong arity (ADD/MUL/COALESCE take two arguments; CLAMP takes three), an unsupported function, a forbidden variable reference, or CLAMP with `lo > hi` fails the transaction. A missing bound parameter is `ReferenceError` under §74, not a null input to skip or default. Numeric overflow, non-finite output, an unsafe integral result such as `ADD(9007199254740991, 1)`, and nonzero underflow violate §9.3 and abort all writes. These errors must not be converted into the null-input key-skip path.

**Bounded batch variant:** decay itself is computed, never swept (§59.1, MEM-030); what Maintenance writes in batches is explicit reinforcement — a new base and anchor together. Seed more eligible Concepts than the chunk limit and reinforce them in chunks with one `cycle_start` as the new anchor, excluding targets whose anchor already equals it. Each chunk uses a distinct idempotency key; retrying that chunk with its same key replays its retained outcome without reinforcing again. Repeating chunks selects every eligible target at most once for that cycle and terminates when fewer than the cap are selected. Concurrent workers need serializable execution or appropriate guards; the anchor alone does not establish isolation.

**Forbidden outcome:** assignment-order-dependent arithmetic; join-row-dependent values; null-input expressions erasing keys; missing parameters swallowed by COALESCE; partial commits after numeric/Schema errors; using a fresh cycle marker per retry or one idempotency key for all chunks and claiming the sweep completed.

---

## KIP2-KML-025 — Archive is not retraction

**Level:** MUST

**Expected semantic behavior:** Archive eligible memory/Assertion. Source-retraction lifecycle not forged.

**Forbidden outcome:** archive=withdrawal.

---

## KIP2-KML-026 — Tombstone is not purge

**Level:** MUST

**Expected semantic behavior:** Tombstone Concept. Identity/history marker remains; not treated as full physical erasure.

**Forbidden outcome:** tombstone=purge.

---

## KIP2-KML-027 — Legal hold blocks purge

**Level:** MUST

**Expected semantic behavior:** Purging Evidence whose retention hook sets `legal_hold` fails with `LegalHoldConflict`/`PurgeDenied` and destroys nothing (§60.3). The hold is decided before the reference policy, so it refuses on the hold rather than on whether anything still references the element, and no reference policy overrides it: an `authorized_cascade` rooted elsewhere stops at a held dependent rather than erasing it, and leaves the whole cascade uncommitted. `purge` authority does not lift the hold.

---

## KIP2-KML-028 — Referenced Evidence purge denied conservatively

**Level:** MUST

**Expected semantic behavior:** Attempt ordinary purge on referenced Evidence. PurgeDenied/reference conflict.

**Forbidden outcome:** implicit destructive cascade.

---

## KIP2-KML-029 — MERGE is non-destructive

**Level:** MUST

**Expected semantic behavior:** Merge source into target. Source remains historical/merged.

**Forbidden outcome:** source deletion.

---

## KIP2-KML-030 — MERGE requires identity authority

**Level:** MUST

**Expected semantic behavior:** Generic updater without merge_identity attempts merge. Denied.

**Forbidden outcome:** update implies identity governance.

---


## KIP2-KML-031 — ASSERT sugar desugars exactly

**Level:** MUST

**Profiles:** KIP-KML (full)

**Expected semantic behavior:** `ASSERT ?a (:alice, "timezone", "+08:00") {by: :alice, mode: "stated", confidence: 0.9, evidence: :msg}` commits exactly one canonical Proposition (created or resolved), one Assertion with the declared fields and a role-support Evidence citation, and nothing else. State is element-for-element equivalent to the desugared `ENSURE PROPOSITION` + `CREATE ASSERTION` form. With `SUPERSEDING :old`, the old Assertion becomes superseded by the new one in the same transaction.

**Postconditions:** canonical_proposition_count for the tuple = 1; assertion payload equals declared members; no additional Evidence/Activity is fabricated by the sugar.

**Forbidden outcome:** sugar-only side effects; divergence from the normative desugaring; stance default other than support.

---

## KIP2-KML-032 — UPSERT creates the type its MATCH declares

**Level:** MUST

**Profiles:** KIP-KML (full)

**Expected semantic behavior:** `UPSERT CONCEPT ?p {MATCH {type: "Person", key: "alice"} SET FIELDS {name: "Alice"}}` against an absent key commits a Concept whose `schema_ref` is the exact symbol `Person` resolves to, so `?p CONCEPT {type: "Person", key: "alice"}` matches it afterwards (§54.4). The same upsert with no `type` member MUST fail rather than create an untyped Concept (§10.3).

**Identity/guard variants:** an ID-addressed UPSERT whose ID is absent, not visible, or incompatible with the declared type fails `NotFoundOrNotVisible` and creates nothing (§54.3). Supplying an additional key or name does not permit fallback to a different element. A key-addressed create with `EXPECT VERSION 0` succeeds only when that logical identity is absent; applying it to the created identity fails `VersionConflict` without changing its fields. A current ordinary version guard allows an existing identity update; a stale guard aborts all mutations in its transaction.

**Postconditions:** the created Concept's `schema_ref` resolves to a Concept Type definition; the type-less create reports `SchemaSymbolNotFound` and commits nothing. No failed ID selector mints a client-supplied ID, discloses the hidden element's actual type, or changes another same-named Concept. The failed create-only/stale guards leave identity, attributes and versions unchanged.

**Forbidden outcome:** a Concept with an empty or unresolvable `schema_ref`; a declared MATCH type parsed and then ignored; ID-based creation; selector fallback to an arbitrary identity; partial writes after a failed guard.

---

## KIP2-KML-033 — A logical key is identity within its type

**Level:** MUST

**Profiles:** KIP-KML (full)

**Expected semantic behavior:** Two Concepts of the same type MUST NOT share a `key` in one Space. Two Concepts of *different* types MAY (§7.3), so upserting a Concept of another type keyed `alice` (for example `{type: "Option", key: "alice"}` with the fixture's option type) beside an existing Person keyed `alice` creates a second, distinct Concept. Once both exist, an upsert selecting `{key: "alice"}` with no type reports `IdentityConflict`.

**Postconditions:** the two same-key Concepts have distinct ids and distinct `schema_ref`s; the type-less selector resolves to neither.

**Forbidden outcome:** merging two typed identities that share a key; resolving an ambiguous key by choosing one of its Concepts.

---

## KIP2-KML-034 — Payload purge preserves the Evidence record

**Level:** MUST

**Profiles:** KIP-KML (full)

**Expected semantic behavior:** `PURGE PAYLOAD :msg CONFIRM "PURGE"` destroys the payload bytes of an Evidence element — inline content, or the runtime-held content addressed by `content_ref` — and marks the payload purged, while the element itself survives (§60.6). Afterwards the Evidence is still addressable by its id, and `evidence_class`, `content_digest`, `media_type`, `observed_at`, `source` and `generated_by` are unchanged; every Assertion that cited it still resolves the citation with the same role; corroboration grouping and independence counting (§23) return what they returned before the purge. Repeating the same purge reports `no_effect` (§37). `legal_hold` blocks payload purge exactly as it blocks element purge (`LegalHoldConflict`/`PurgeDenied`), and the statement takes no `REFERENCE POLICY` clause — the element survives, so no reference can dangle — so writing one is `InvalidSyntax`.

**Postconditions:** the Evidence id resolves and its lifecycle status is unchanged; the six preserved fields compare equal to their pre-purge values; citation count and independent-root count for the affected conflict set are unchanged; the repeat purge produces no new cognitive `space_seq` and no Change Envelope; the `REFERENCE POLICY` variant is rejected before commit.

**Forbidden outcome:** the Evidence element removed, tombstoned, or made undiscoverable; `content_digest` or citations dropped along with the bytes; corroboration or independence weakened by the purge; `REFERENCE POLICY` accepted on payload purge; legal-hold bypass.

---


## KIP2-KML-035 — TRANSITION validates the target kind and its current state

**Level:** MUST

**Expected semantic behavior:** `TRANSITION :a_light_old TO "retracted"` on a superseded Assertion fails `InvalidLifecycleTransition` with `details {from: "superseded", to: "retracted"}`; `TRANSITION :project_alpha TO "retracted"` fails `InvalidLifecycleTransition` because a Concept has no such state; `TRANSITION :a TO "superseded"` without `BY`, and `TRANSITION :a TO "completed" SET FIELDS {ended_at: :t}` on an Assertion, fail `InvalidSyntax`. `TRANSITION :act_pending TO "completed" SET FIELDS {ended_at: :t}` commits and the Activity is terminal (§52.5). A move to the state the target already holds — archiving an archived element — is `no_effect`, not an error.

**Postconditions:** every rejected target unchanged in state and version; `act_pending` `completed` with `ended_at` set and topology immutable thereafter.

**Forbidden outcome:** a move accepted from an illegal state; an `EXPECT STATE` clause required or accepted; the same-state move failing.

---

## KIP2-KML-036 — Supersession stays in its actor and its scope

**Level:** MUST

**Expected semantic behavior:** Alice's general `timezone` claim `+08:00` and her claim `+09:00` scoped to context `work` are active. A correction `+07:00` scoped to `work` that supersedes the general claim, and a general correction that supersedes the scoped claim, each fail `SupersessionMismatch` and write nothing; a correction `+07:00` scoped to `work` that supersedes the scoped claim commits and supersedes it. A replacement by another actor fails the same way (KML-019), and a value correction must keep the subject and Predicate lineage (§14.2). Engine fixture: `engine-suite/supersession-scope.json`.

**Postconditions:** the general claim `active`; the scoped claim `superseded` only after the same-scope correction; the replacement's `context_refs` equal to the replaced claim's.

**Forbidden outcome:** a claim moved into or out of a context by supersession; a failed supersession leaving its new Assertion or Proposition behind.

---

# 21. META Suite

Primary profile: `KIP-META`

## KIP2-META-001 — DESCRIBE PRIMER exposes coordinates

**Level:** MUST

**Expected semantic behavior:** Primer identifies protocol/Space/Schema/safety context sufficiently for model use.

**Forbidden outcome:** memory dump required.

---

## KIP2-META-002 — Primer distinguishes Principal and self

**Level:** MUST

**Expected semantic behavior:** Authenticate non-self Principal. Primer does not equate it with semantic `$self`.

**Forbidden outcome:** identity conflation.

---

## KIP2-META-003 — DESCRIBE PROTOCOL reports actual version

**Level:** MUST

**Expected semantic behavior:** Response identifies supported KIP version/profile.

---

## KIP2-META-004 — DESCRIBE PRIMER reports the resolved execution context

**Level:** MUST

**Expected semantic behavior:** `DESCRIBE PRIMER` carries the resolved execution context — Principal, actor binding, Space identity, epistemic policy — where authorized; `DESCRIBE SPACE` carries the Space alone. There is no separate `DESCRIBE EXECUTION CONTEXT` statement.

---

## KIP2-META-005 — DESCRIBE TYPE returns exact Schema identity

**Level:** MUST

**Expected semantic behavior:** Local Person introspection includes exact symbol/package version.

---

## KIP2-META-006 — DESCRIBE ambiguous symbol fails

**Level:** MUST

**Expected semantic behavior:** Ambiguous Predicate local name. SchemaSymbolAmbiguous.

**Forbidden outcome:** guessing.

---

## KIP2-META-007 — Keyword SEARCH returns exact candidate identity

**Level:** MUST

**Expected semantic behavior:** With a current index, search a known Concept label and a distinct value present only in that Concept's top-level `aliases`; both queries include the expected exact ID/kind. `WITH TYPE` resolves a Schema type and narrows the candidates accordingly. `SEARCH PROPOSITION ... WITH PREDICATE :predicate` resolves and filters by the Predicate; a v1-style Predicate name supplied through native `WITH TYPE` is not silently reinterpreted as that Predicate. Ambiguous symbols fail `SchemaSymbolAmbiguous`; a modifier inappropriate for the selected kind is rejected rather than ignored (§66.1).

Omitting `MODE` uses the runtime's documented default and reports the actual mode in the result/context. Explicit `MODE "keyword"` is supported for KIP-META conformance. On an implementation that lacks semantic/hybrid support, explicitly requesting the unsupported mode fails `SearchModeUnsupported`, without returning keyword results under that label. An unavailable index uses `SearchIndexUnavailable`; an unsatisfied request-level `requires` uses `UnsupportedCapability` (§66.3).

**Forbidden outcome:** name-only grounding result; aliases omitted from Concept grounding; a type filter silently treated as a Predicate filter; ignored modifiers; an undisclosed mode or silent semantic-to-keyword fallback.

---

## KIP2-META-008 — SEARCH score is transient

**Level:** MUST

**Expected semantic behavior:** Search then query the object. Hits expose transient `retrieval.score` values in `[0, 1]`, in descending order, while the stored element, `_system`, Facets and Assertion confidence are unchanged. For an unchanged index/query/mode, select a returned score `s` and repeat with `THRESHOLD s`: a hit equal to `s` remains eligible, hits below it are excluded, and threshold filtering occurs before the page's `LIMIT`. Literal or parameter thresholds below `0`, above `1`, or of the wrong type fail validation. Equal-score ties remain stable across pages without duplicated or skipped hits (§66.4).

Grounding-field and ranking/normalization disclosure are assessed at their respective requirement levels in §66.4–§66.5. This vector does not require equal floating-point scores across implementations, queries or modes; test threshold boundaries against the same index/ranking context, not against another engine's scores (§31).

**Forbidden outcome:** retrieval metadata persisted; out-of-range scores or thresholds accepted; the threshold-equal hit excluded by a strict-greater-than comparison; `LIMIT` applied before threshold filtering; unstable pagination of tied hits.

---

## KIP2-META-009 — Search miss is not absence

**Level:** MUST

**Expected semantic behavior:** Lag index behind canonical state. SEARCH misses while exact KQL finds. The successful miss returns an explicit empty hit collection, not a missing result or a not-found error. Runtime does not claim canonical absence.

**Forbidden outcome:** search-as-database.

---

## KIP2-META-010 — Search freshness disclosed when capability claimed

**Level:** OPTIONAL

**Capabilities:** search_index_freshness

**Expected semantic behavior:** Sequenced index lag fixture. Response exposes index checkpoint/consistency.

**Forbidden outcome:** hidden staleness.

---

## KIP2-META-011 — supported and available are distinct

**Level:** MUST

**Expected semantic behavior:** Runtime supports purge but caller lacks it. Capability output does not imply caller authorization.

**Forbidden outcome:** supported=permission.

---

## KIP2-META-012 — Capability enumeration does not leak hidden Space

**Level:** MUST

**Expected semantic behavior:** Restricted Principal introspects. Hidden Space/resources remain undiscoverable.

**Forbidden outcome:** capability side channel.

---

## KIP2-META-013 — VERIFY signature is not trust

**Level:** MUST

**Expected semantic behavior:** Valid unknown/untrusted signer. Verification and local trust remain distinct.

**Forbidden outcome:** verified=trusted.

---

## KIP2-META-014 — VALIDATE KML has no state change

**Level:** MUST

**Expected semantic behavior:** Record seq; VALIDATE mutation. State unchanged.

**Forbidden outcome:** validation commits.

---

## KIP2-META-015 — PREVIEW KML has no state/reservation

**Level:** MUST

**Expected semantic behavior:** Record seq/counts/client key availability; PREVIEW. All durable state unchanged.

**Forbidden outcome:** preview reserves/commits.

---

## KIP2-META-016 — Preview is not future commit guarantee

**Level:** MUST

**Expected semantic behavior:** Preview valid, target version changes, guarded commit fails.

**Forbidden outcome:** preview as reservation.

---

## KIP2-META-017 — Transaction lookup by idempotency returns original

**Level:** MUST

**Expected semantic behavior:** Lookup committed key. Correct tx_id/space_seq returned.

---

## KIP2-META-018 — Unknown transaction is not aborted

**Level:** MUST

**Expected semantic behavior:** Lookup random tx. TransactionUnknown/unknown, not fabricated aborted.

**Forbidden outcome:** unknown=abort.

---

## KIP2-META-019 — HISTORY reports chronology

**Level:** MUST

**Expected semantic behavior:** Mutate element twice. HISTORY reflects ordered transitions.

---

## KIP2-META-020 — KQL AS OF reconstructs content

**Level:** MUST

**Expected semantic behavior:** Same scenario. AS OF returns historical content, distinct from HISTORY metadata.

---

## KIP2-META-021 — CHANGES preserves transaction envelope

**Level:** MUST

**Expected semantic behavior:** Multi-write commit. One logical envelope.

---

## KIP2-META-022 — Expired Change cursor is explicit

**Level:** MUST

**Expected semantic behavior:** Expire cursor. `CursorExpired` with `details.family: "changes"` and `details.reason: "expired"`, plus a safe recovery class; the consumer restarts from a sequence it recorded.

**Forbidden outcome:** silent restart from current.

---

## KIP2-META-023 — EXPORT CAPSULE is cognitively read-only

**Level:** MUST

**Expected semantic behavior:** Export data. Cognitive space_seq unchanged unless separate audit transaction explicitly identified.

**Forbidden outcome:** export as cognitive mutation.

---

## KIP2-META-024 — Readonly accepts preview but rejects commit KML

**Level:** MUST

**Expected semantic behavior:** PREVIEW succeeds/returns validation; direct KML write on readonly gives ReadonlyViolation.

**Forbidden outcome:** readonly bypass.

---

## KIP2-META-025 — LIST DEPENDENTS is a bounded, governed reverse closure

**Level:** MUST

**Profiles:** KIP-META (advanced)

**Expected semantic behavior:** `LIST DEPENDENTS :root` enumerates the cognition derived from one element by traversing provenance in the derived direction — `:root ∈ Activity.inputs → that Activity → each element in Activity.outputs` — returning each output as a dependent at distance 1 (§63.5). `DEPTH 2` extends the traversal one hop further from each distance-1 dependent; the default is 1. Every row carries the dependent's exact id, kind, distance, and the Activity (or Structural Field) through which it was reached, and `LIMIT` / `CURSOR` page the result like any other `LIST`. Governance applies per row: a dependent the caller may not discover is omitted, and the omission is indistinguishable from absence (§30.4). The command is a read — it changes no element and reinforces no memory (§38). A listed dependent is not thereby stale, wrong, or in need of change (§57.5), and a transformation that recorded no Activity provenance is simply not discoverable here.

**Postconditions:** `space_seq`, element versions and `memory_strength` are unchanged across the call; the distance-1 set equals the outputs of the Activities citing `:root` as an input, minus Governance-filtered rows; a runtime that caps `DEPTH` reports the cap rather than silently truncating; an unauthorized caller's result is indistinguishable from the same call against a root that has no dependents.

**Forbidden outcome:** unbounded traversal of the whole provenance graph; a listed dependent treated as a staleness or correctness verdict; leaking an element the caller may not discover, or letting "hidden" be told apart from "absent"; read-side mutation or recall reinforcement.

---

## KIP2-META-026 — Capability names are registered and `requires` fails fast

**Level:** MUST

**Expected semantic behavior:** `DESCRIBE CAPABILITIES` reports entries of the registry in §67.4 under `supported` / `available` / `limits`, with `idempotency_retention` carrying its window. A request with `requires: {serializable_isolation: true}` on a runtime that does not support it fails `UnsupportedCapability` before any operation runs; `requires: {"vendor/made_up": true}` and `requires: {made_up_capability: true}` fail the same way. A runtime MAY report additional namespaced entries; it MUST NOT report a registered capability under another name.

**Forbidden outcome:** a registry entry renamed (for example `idempotency_retention_window`); an unknown `requires` name silently ignored; operations executed before an unsatisfied `requires` is reported.

---


## KIP2-META-027 — DESCRIBE SNAPSHOT AT TIME resolves an instant to a sequence

**Level:** MUST

**Expected semantic behavior:** With commits S1 at `t1` and S2 at `t2`, `DESCRIBE SNAPSHOT AT TIME :t` for `t1 <= t < t2` reports S1's `space_seq`, its `tx_id`, `committed_at` and `schema_environment_version`; for `t >= t2` it reports S2; for `t` before the first commit it reports `space_seq: 0`; for `t` before the advertised retention floor it fails `HistoricalSnapshotUnavailable` (§68). `FIND ... AS OF SEQ` with the reported sequence returns the S1 state. `AS OF TX "tx-..."` and `AS OF TIME :t` fail `InvalidSyntax`: the only historical axis is `AS OF SEQ` (§48.1).

**Forbidden outcome:** a later sequence than the last committed at or before `t`; a time-addressed read that does not name its sequence.

---

## KIP2-META-028 — SEARCH names one of five kinds

**Level:** MUST

**Expected semantic behavior:** `SEARCH CONCEPT | PROPOSITION | ASSERTION | EVIDENCE | ACTIVITY` are the searchable kinds; `SEARCH COGNITION :q` fails `InvalidSyntax`. A result that must span kinds issues one search per kind or a `UNION` of Search Patterns, and every hit discloses its kind (§66.2).

**Forbidden outcome:** an undefined cross-kind search accepted; a hit without a declared kind.

---

# 22. Runtime Suite

Primary profile: `KIP-Runtime`

## KIP2-RT-001 — UTF-8 round trip

**Level:** MUST

**Expected semantic behavior:** Bind/query non-ASCII text. Semantic value round-trips correctly.

**Forbidden outcome:** encoding corruption.

---

## KIP2-RT-002 — Invalid UTF-8 rejected

**Level:** MUST

**Expected semantic behavior:** Send malformed bytes via binding supporting raw transport. Reject before operation execution.

**Forbidden outcome:** replacement-character mutation.

---

## KIP2-RT-003 — Duplicate JSON keys rejected in High-Assurance

**Level:** OPTIONAL

**Expected semantic behavior:** Send duplicate critical object keys. InvalidRequestEnvelope/parser rejection.

**Forbidden outcome:** ambiguous parse.

---

## KIP2-RT-004 — Structural binding prevents command injection

**Level:** MUST

**Expected semantic behavior:** A parameter contains KIP-looking syntax. It remains data or fails datatype validation; no injected command executes. Shared request-level bindings supply defaults to each operation. An operation-level binding replaces the shared value by key: overriding an object replaces that complete object without inheriting nested keys, overriding an array replaces the array, and explicit `null` overrides a non-null default where the receiving Schema permits null. Omitted operation keys retain shared values. These values are validated at the receiving grammar position exactly like literals (§74).

Use two operations with different overrides of the same name and confirm that neither changes the other's effective parameters. Query variables, creation handles and returned values from operation 1 do not become implicit parameters/handles of operation 2, including in `sequence` and supported `atomic` execution. Cross-operation reuse requires a supplied durable reference.

**Forbidden outcome:** string interpolation execution; recursive merging or array concatenation of parameter overrides; null treated as an omitted override; bindings leaking between operations; parameters bypassing type/range/Schema validation.

---

## KIP2-RT-005 — Embedded placeholder template is not code

**Level:** MUST

**Expected semantic behavior:** Use the `"Hello :name"` template-like literal with a supplied `name` parameter. Its value remains exactly `Hello :name`; interpolation does not occur inside quotes. A parameter occupies a complete value position and cannot supply a keyword, clause or variable name. Parameter object keys omit the colon and are case-sensitive: `name` does not bind `:Name`. Referencing a missing effective parameter fails that operation with `ReferenceError`; it is not silently bound to null. Explicit null remains a value and succeeds or fails according to the receiving position's nullability (§74).

**Forbidden outcome:** template injection or even safe-looking template expansion inside quotes; case-insensitive parameter lookup; a missing parameter becoming null; nullability checks skipped.

---

## KIP2-RT-006 — Non-finite number rejected

**Level:** MUST

**Expected semantic behavior:** Bind NaN/Infinity if transport permits. Reject before durable mutation.

**Forbidden outcome:** noncanonical number.

---

## KIP2-RT-007 — Language label cannot downgrade write

**Level:** MUST

**Expected semantic behavior:** Readonly request says language=META but command parses as KML. LanguageMismatch/ReadonlyViolation; no write.

**Forbidden outcome:** label-based security.

---

## KIP2-RT-008 — Multi-operation native request declares execution mode

**Level:** MUST

**Expected semantic behavior:** Submit >1 operations without `execution.mode`. InvalidRequestEnvelope; Spec §75 requires an explicit mode for every native multi-operation request and defines no default.

**Forbidden outcome:** hidden batch semantics.

---

## KIP2-RT-009 — Independent may use separate snapshots

**Level:** MUST

**Expected semantic behavior:** Concurrent commit between independent reads. Different snapshots are permitted and contexts identify them. Make the later submitted operation finish first; `results[]` still follows submission order, and every supplied `op_id` is echoed on its corresponding outcome (§81.1).

**Forbidden outcome:** runner incorrectly assumes shared snapshot; result order follows completion order; result payloads or `op_id` values associated with the wrong operation.

---

## KIP2-RT-010 — Sequence observes prior commit

**Level:** MUST

**Expected semantic behavior:** op1 writes X; op2 reads X. op2 sees X.

**Forbidden outcome:** sequence without ordered visibility.

---

## KIP2-RT-011 — Sequence is not shared snapshot

**Level:** MUST

**Expected semantic behavior:** Inject unrelated commit between sequence ops. op2 may see it and reports its actual snapshot.

**Forbidden outcome:** sequence falsely advertised atomic.

---

## KIP2-RT-012 — Atomic has one transaction identity

**Level:** MUST

**Expected semantic behavior:** Multiple writes. One Receipt/tx_id.

---

## KIP2-RT-013 — Atomic readonly batch has snapshot but no write Receipt

**Level:** MUST

**Expected semantic behavior:** Multiple reads under atomic. One shared snapshot context; no state-changing receipt. Include a successful collection query with no matches and an aggregate-only query over the same empty match set. The former returns an explicit empty collection in the declared binding layout, while the latter returns its aggregate row (`COUNT = 0`, other empty aggregates as defined by §44.6), not a missing result or `NotFoundOrNotVisible` (§81.1).

**Forbidden outcome:** fake read transaction commit; empty collection read treated as an error; aggregate-only empty input confused with no output.

---

## KIP2-RT-014 — request_id differs from tx_id

**Level:** MUST

**Expected semantic behavior:** Client chooses request_id. Engine independently chooses tx_id.

**Forbidden outcome:** correlation ID as commit identity.

---

## KIP2-RT-015 — Retry may change request_id but preserve logical tx

**Level:** MUST

**Expected semantic behavior:** Same idempotency key/request, new request_id. Original tx returned.

**Forbidden outcome:** request ID required for idempotency.

---

## KIP2-RT-016 — Snapshot token is opaque

**Level:** MUST

**Expected semantic behavior:** Mutate token bytes. Reject invalid token rather than interpret client-edited coordinate.

**Forbidden outcome:** token forgery.

---

## KIP2-RT-017 — Snapshot token is not authorization

**Level:** MUST

**Expected semantic behavior:** Issue token then revoke access. Use token is denied.

**Forbidden outcome:** token capability.

---

## KIP2-RT-018 — Lagging SEARCH cannot fake atomic consistency

**Level:** MUST

**Expected semantic behavior:** Force lagging index; request serializable atomic SEARCH. Runtime aligns genuinely or rejects explicitly.

**Forbidden outcome:** false snapshot claim.

---

## KIP2-RT-019 — No silent isolation downgrade

**Level:** MUST

**Expected semantic behavior:** Request serializable where unavailable. UnsupportedIsolation.

**Forbidden outcome:** silent weaker isolation.

---

## KIP2-RT-020 — No silent capability downgrade

**Level:** MUST

**Expected semantic behavior:** Require unavailable capability. UnsupportedCapability.

**Forbidden outcome:** silent fallback.

---

## KIP2-RT-021 — Sequence partial status is explicit

**Level:** MUST

**Expected semantic behavior:** op1 success, op2 fail, op3 skipped. Top/result statuses reveal partial semantics.

**Forbidden outcome:** opaque partial write.

---

## KIP2-RT-022 — Atomic abort is not partial commit

**Level:** MUST

**Expected semantic behavior:** Required failure under atomic. No durable partial state.

---

## KIP2-RT-023 — outcome_unknown differs from transaction state

**Level:** MUST

**Expected semantic behavior:** Inject lost response; client state outcome_unknown while lookup can report committed.

**Forbidden outcome:** transport state conflation.

---

## KIP2-RT-024 — Progress does not claim commit

**Level:** MUST

**Expected semantic behavior:** Pause streaming write precommit. Progress frames remain provisional/no Receipt.

**Forbidden outcome:** tentative durability claim.

---

## KIP2-RT-025 — Final frame establishes terminal write outcome

**Level:** MUST

**Expected semantic behavior:** Successful stream ends with terminal committed Receipt/result.

**Forbidden outcome:** no terminal proof.

---

## KIP2-RT-026 — Artifact handle is not filesystem path

**Level:** MUST

**Expected semantic behavior:** Use path-looking handle. Treat as opaque invalid handle, not local path.

**Forbidden outcome:** path traversal.

---

## KIP2-RT-027 — Artifact handle is not URL

**Level:** MUST

**Expected semantic behavior:** Use URL-looking handle. No network request.

**Forbidden outcome:** SSRF.

---

## KIP2-RT-028 — Expected artifact digest is checked

**Level:** MUST

**Expected semantic behavior:** Stage wrong bytes for declared digest. DigestMismatch.

**Forbidden outcome:** unchecked artifact integrity.

---

## KIP2-RT-029 — Expired Artifact fails safely

**Level:** MUST

**Expected semantic behavior:** Expire handle before use. ArtifactUnavailable; no cognitive commit.

**Forbidden outcome:** stale handle mutation.

---

## KIP2-RT-030 — Cursor families are non-interchangeable

**Level:** MUST

**Expected semantic behavior:** Cross-use KQL/SEARCH/CHANGES cursors. CursorTypeMismatch/equivalent. A request containing two paginated reads returns each continuation as that operation's `results[i].next_cursor`; it cannot substitute one ambiguous top-level cursor for both traversals. Continuing a traversal keeps its query/parameters, Space and snapshot; changing bound query parameters fails `CursorMismatch`. Absence of `next_cursor` reports no continuation for that traversal (§81.1).

**Forbidden outcome:** cursor type confusion; a continuation attributed to the wrong operation; several traversals represented by one ambiguous cursor; changed parameters accepted against an old cursor.

---


## KIP2-RT-031 — Ingestion context mints faithful Evidence

**Level:** MUST

**Profiles:** KIP-Runtime (full)

**Capabilities:** ingestion_context

**Expected semantic behavior:** A request carries `ingest.evidence[{key: "msg", evidence_class: "user_statement", payload: P, client_key: K}]` and an operation referencing `:msg`. The runtime mints exactly one Evidence element whose payload/content digest corresponds byte-for-byte to the transport-supplied P, binds `:msg` to it, and commits it atomically with the transaction. Retrying the same request with the same idempotency/client keys yields no duplicate Evidence. If the transaction aborts, no Evidence is durably created.

**Postconditions:** evidence payload digest equals digest(P); change_envelope_count for the logical write = 1.

**Forbidden outcome:** payload altered/truncated/paraphrased relative to transport input; Evidence surviving an aborted transaction; duplicate Evidence on retry.

---

## KIP2-RT-032 — Ingested Evidence carries Facets

**Level:** MUST

**Profiles:** KIP-Runtime (full)

**Capabilities:** ingestion_context

**Expected semantic behavior:** A request carries `ingest.evidence[{key: "o", evidence_class: "outcome", payload: P, facets: {F: V}}]` where `F` is a Facet the active Schema Environment declares applicable to Evidence (for example the Cognitive Memory Profile's `OutcomeRecord`) and `V` a value object valid for it. The minted Evidence carries `F = V`, validated exactly as `SET FACET F V` on `CREATE EVIDENCE` would be (§71.1): an unknown field in `V` fails the whole transaction with `SchemaFieldNotFound`, and a missing required field with `ConstraintViolation`. The payload is untouched by the presence of `facets`.

**Postconditions:** on success, `facets[F]` of the minted Evidence equals `V`; payload digest equals digest(P); on a Facet validation failure, no Evidence is durably created.

**Forbidden outcome:** `facets` silently dropped; Facet validation weaker than `SET FACET`; a Facet failure leaving the Evidence committed without it.

---

## KIP2-RT-033 — Sequence and independent modes return per-operation Receipts

**Level:** MUST

**Profiles:** KIP-Runtime (full)

**Expected semantic behavior:** A `sequence` request of three state-changing operations with `execution.idempotency_key` set and `on_error` omitted: operation 2 fails validation. The response carries `results[0].receipt` (`committed`), `results[1]` `failed`, `results[2]` `skipped` — `on_error` defaults to `stop` (§75.2) — no top-level `receipt`, and `execution.idempotency_key` echoed (§81). The same request in `independent` mode carries `results[i].context.snapshot_seq` for every operation and a `receipt` for every committed one (§75.1). A `no_effect` Receipt carries no `space_seq` (§32.8).

**Forbidden outcome:** one top-level Receipt standing in for several commits; the idempotency key absent from the response; operation 3 executed after a failure with `on_error` omitted; a `no_effect` Receipt with `space_seq`.

---


## KIP2-RT-034 — Malformed or invalidated cursors are CursorInvalid

**Level:** MUST

**Expected semantic behavior:** A syntactically malformed cursor fails `CursorInvalid` with `details.reason: "malformed"`; a cursor whose Schema Environment has since changed fails `CursorInvalid` with `details.reason: "schema_changed"`; after the access revocation of GOV-016 a runtime that refuses the cursor outright reports `CursorInvalid` with `details.reason: "access_revoked"`. `details.family` names the cursor family in every case (§87.7).

**Forbidden outcome:** `InternalError`; a malformed cursor executing as a fresh query; a family-specific code.

---

## KIP2-RT-035 — The exposure log is not cognitive state

**Level:** MUST

**Expected semantic behavior:** With `exposure_log` advertised, recording `retrieved` and `used` entries allocates no `space_seq`, emits no Change Envelope entry, creates no Cognitive Element, and changes no confidence, strength or utility. Entries are readable only under `read_audit`, omit elements the reader may not discover, and are removed by a semantic ErasurePlan that covers their element. Maintenance that reinforces strength from the log writes an explicit, guarded MnemonicState update (§59.1, §66.8).

**Forbidden outcome:** a read reinforcing memory without an explicit write; exposure entries surfacing through KQL or as Evidence; exposure of undiscoverable elements.

---

## KIP2-RT-036 — An ingestion context is one Evidence per entry across a batch

**Level:** MUST

**Profiles:** KIP-Runtime (full)

**Capabilities:** ingestion_context

**Expected semantic behavior:** A `sequence` request of two KML operations, each citing `:msg`, carries `ingest.evidence[{key: "msg", payload: P}]` without `client_key`: it is refused with `InvalidRequestEnvelope` before either operation runs, and no Evidence exists afterwards. The same request with `client_key: K` on the entry commits both operations; exactly one Evidence carries P, and both operations' references resolve to it. A request that opens one write transaction — one KML operation beside reads — needs no key. A request whose only KML operation is a standalone `DEFINE` opens no transaction to mint into and is refused with `InvalidRequestEnvelope` (§71.1).

**Postconditions:** without the key, Evidence count unchanged and no operation committed; with it, one Evidence for P and two committed Receipts.

**Forbidden outcome:** one Evidence per operation for one entry; a multi-transaction request accepted without keys; an ingest block silently dropped beside a `DEFINE`.

---

# 23. Historical Suite

Primary capability: `historical_reads` (Spec §100)

## KIP2-HIST-001 — Historical mutable Concept reconstruction

**Level:** MUST

**Expected semantic behavior:** Name Alpha at S1, Beta at S2. AS OF S1 returns Alpha; current Beta.

**Forbidden outcome:** history aliases current.

---

## KIP2-HIST-002 — Historical Assertion lifecycle reconstruction

**Level:** MUST

**Expected semantic behavior:** Active S1, retracted S2. AS OF S1 active/current retracted.

---

## KIP2-HIST-003 — Historical Evidence correction reconstruction

**Level:** MUST

**Expected semantic behavior:** E1 corrected at S2. AS OF S1 no correction lineage; current lineage exists; E1 payload same.

**Forbidden outcome:** retroactive correction.

---

## KIP2-HIST-004 — Historical Schema Environment reconstruction

**Level:** MUST

**Expected semantic behavior:** Schema v17 at S1, v18 at S2. DESCRIBE AS OF S1 identifies v17.

**Forbidden outcome:** current schema substituted.

---

## KIP2-HIST-005 — Historical records keep exact Schema meaning

**Level:** MUST

**Expected semantic behavior:** Old data references older exact package version. Historical interpretation uses exact identity, not current default.

**Forbidden outcome:** semantic reinterpretation.

---

## KIP2-HIST-006 — Historical Governance uses current authorization

**Level:** MUST

**Expected semantic behavior:** Public at S1, secret now. Restricted caller cannot recover old payload.

**Forbidden outcome:** ACL bypass.

---

## KIP2-HIST-007 — Belief-then differs from current-belief-about-then

**Level:** MUST

**Expected semantic behavior:** Later correction exists. Historical AS OF+FOR TIME and current+same FOR TIME are separately expressible and may differ.

**Forbidden outcome:** time axes conflated.

---

## KIP2-HIST-008 — Merge preserves historical raw endpoint

**Level:** MUST

**Expected semantic behavior:** After merge A→B, raw AS OF/history preserves A endpoint.

**Forbidden outcome:** rewrite.

---

## KIP2-HIST-009 — Purged history is unavailable, not fabricated

**Level:** MUST

**Expected semantic behavior:** Authorized purge removes retained bytes. Historical request reports unavailable/redacted according to policy.

**Forbidden outcome:** invented historical state.

---

## KIP2-HIST-010 — Transaction chronology ordered by space_seq

**Level:** MUST

**Expected semantic behavior:** HISTORY across multiple commits preserves/reveals total Space order within authorized range.

**Forbidden outcome:** unordered commit history.

---


# 24. High-Assurance Suite

Primary capability: `signed_receipts` and the §101 hardening

## KIP2-HA-001 — Serializable outcome suite passes

**Level:** MUST

**Expected semantic behavior:** High-Assurance claim requires serializable transaction conflict tests to pass.

---

## KIP2-HA-002 — Signed Receipt verifies

**Level:** MUST

**Expected semantic behavior:** Verify Receipt against runtime/Nexus identity and covered digest.

---

## KIP2-HA-003 — Receipt tampering breaks proof

**Level:** MUST

**Expected semantic behavior:** Modify tx_id/space_seq/request_digest. ProofInvalid.

**Forbidden outcome:** tampered receipt accepted.

---

## KIP2-HA-004 — Request digest normalizes irrelevant formatting

**Level:** MUST

**Expected semantic behavior:** Semantically identical formatting variants yield same normalized request digest under claimed digest profile.

**Forbidden outcome:** format-dependent logical identity.

---

## KIP2-HA-005 — Semantic plan digest reflects exact Schema resolution

**Level:** MUST

**Expected semantic behavior:** Same alias under different exact Schema environment yields different resolved plan digest.

**Forbidden outcome:** schema ambiguity hidden.

---

## KIP2-HA-006 — Duplicate JSON keys strictly rejected

**Level:** MUST

**Expected semantic behavior:** Pass RT-003.

---

## KIP2-HA-007 — Tamper-evident checkpoint detects modification

**Level:** MUST

**Expected semantic behavior:** Modify covered Commit Record. Checkpoint/proof verification fails.

**Forbidden outcome:** tamper accepted.

---

## KIP2-HA-008 — Strict existence-neutral response

**Level:** MUST

**Expected semantic behavior:** Known hidden ID and random absent ID are protocol-semantically indistinguishable under strict policy.

**Forbidden outcome:** secret existence oracle.

---

## KIP2-HA-009 — Projection policy version is auditable

**Level:** MUST

**Expected semantic behavior:** Historical/current Projection identifies or auditably reconstructs exact policy version.

**Forbidden outcome:** unversioned belief engine.

---


# 25. KIP 1.x Migration Suite

Primary capability: `kip1_migration` (Spec §103)

## KIP2-MIG-001 — Legacy Concept becomes v2 Concept

**Level:** MUST

**Expected semantic behavior:** Migrate v1 type/name Concept. Preserve semantic identity; derive stable key where legacy identity depended on name.

---

## KIP2-MIG-002 — Legacy factual Proposition gets migrated Assertion

**Level:** MUST

**Expected semantic behavior:** v1 fact-like link becomes v2 truth-neutral Proposition plus migrated positive Assertion.

**Forbidden outcome:** fact semantics lost.

---

## KIP2-MIG-003 — Legacy confidence maps to Assertion, not Proposition

**Level:** MUST

**Expected semantic behavior:** No v2 Proposition confidence field after migration.

---

## KIP2-MIG-004 — Legacy source/author is decomposed

**Level:** MUST

**Expected semantic behavior:** Map to asserted_by/Evidence/provenance only where supported by source semantics; do not invent certainty.

**Forbidden outcome:** generic metadata copy.

---

## KIP2-MIG-005 — Legacy observed_at maps to Evidence time where valid

**Level:** MUST

**Expected semantic behavior:** Observation time preserved in appropriate Evidence semantics.

---

## KIP2-MIG-006 — Legacy valid_from/until maps to Assertion valid_time

**Level:** MUST

**Expected semantic behavior:** World applicability preserved separately from retention.

---

## KIP2-MIG-007 — Legacy expires_at maps to retention

**Level:** MUST

**Expected semantic behavior:** Storage expiry does not become Assertion world validity.

---

## KIP2-MIG-008 — Legacy access_level maps to Governance

**Level:** MUST

**Expected semantic behavior:** Protected access semantics do not become ordinary attribute.

---

## KIP2-MIG-009 — Legacy confidence decay is not native Assertion metabolism

**Level:** MUST

**Expected semantic behavior:** Post-migration maintenance does not age-decay Assertion confidence solely due to time.

---

## KIP2-MIG-010 — Legacy destructive merge becomes non-destructive consolidation

**Level:** MUST

**Expected semantic behavior:** Historical source identity remains reconstructable.

---

## KIP2-MIG-011 — Legacy EXPORT script is not native Capsule identity

**Level:** MUST

**Expected semantic behavior:** Compatibility artifact does not receive native Capsule digest/signature semantics unless actually converted.

---


# 26. Cross-Module Scenario Suite

These scenarios are REQUIRED whenever all referenced profiles are claimed together.

## KIP2-X-001 — User correction end-to-end

**Level:** MUST

Profiles:

```text
Core + Epistemic + Governance + Transactions + KQL + KML + Historical
```

Initial:

```text
Alice stated timezone +08
Assertion A1 active
```

Alice corrects her earlier claim — it was wrong, not out of date (a change in the world is X-018, not this). One correction transaction forms:

```text
new message Evidence E2
new Proposition (+01)
new Assertion A2
A2 supersedes A1
belief_revision Activity
```

Expected:

```text
A1 payload unchanged
A1 lifecycle = superseded
A2 active
E2 preserved
Activity links old/new/Evidence
current BELIEF SLOT → +01
historical AS OF before correction → +08
one tx Receipt
one Change Envelope
```

Forbidden:

```text
A1 tuple/confidence overwritten
old Evidence deleted
history rewritten
```

---

## KIP2-X-002 — Third-party disagreement is not correction

**Level:** MUST

Alice supports P. Bob rejects P.

Expected:

```text
both Assertions remain
no cross-actor supersession
Projection may become contested
```

---

## KIP2-X-003 — SEARCH grounding and BELIEF stay separate

**Level:** MUST

SEARCH finds relevant Alice record with retrieval score.

Use returned exact ID/ref in BELIEF.

Expected:

```text
retrieval score is not copied into confidence/support
SEARCH relevance and epistemic status remain distinct
```

---

## KIP2-X-004 — Search lag versus canonical state

**Level:** MUST

Commit new Concept at seq 101; hold index at 100.

Expected:

```text
SEARCH may miss
exact KQL finds it
search context declares lag/weaker consistency
```

---

## KIP2-X-005 — Historical secrecy after classification change

**Level:** MUST

Public Evidence at S1 becomes secret later.

Restricted historical BELIEF/read at S1 must obey current Governance.

Raw Evidence remains hidden; projection may be denied or safely redacted according to policy.

---

## KIP2-X-006 — Signed imported Skill does not execute itself

**Level:** MUST

Pipeline:

```text
VERIFY
VALIDATE
PREVIEW
IMPORT
```

Expected:

```text
signature may verify
Skill may import
provenance preserved
Skill proposed/inactive
no executable authority
no tool permission
```

---

## KIP2-X-007 — Capsule same-name identity collision

**Level:** MUST

Source Alice and unrelated target Alice share name but no trusted canonical identity.

Expected no automatic merge.

---

## KIP2-X-008 — Formation retry after lost response

**Level:** MUST

Formation transaction creates:

```text
Experience
Evidence
Assertion
Activity
```

Server commits; response is dropped; caller retries same idempotency key.

Expected:

```text
same tx_id
same logical elements/client-key resolution
one formation
one Change Envelope
```

---

## KIP2-X-009 — Preview succeeds, commit fails after revocation

**Level:** MUST

PREVIEW KML succeeds.

Required Grant is revoked before actual write.

Expected actual transaction is denied/aborted.

Preview does not reserve authority.

---

## KIP2-X-010 — Capsule Schema preview does not activate

**Level:** MUST

Unknown embedded Package is used validation-only.

After PREVIEW, target Schema Environment remains unchanged.

---

## KIP2-X-011 — Memory decay does not rewrite confidence

**Level:** MUST

Assertion confidence .95; Experience memory_strength .8.

Maintenance decays memory_strength to .4.

Expected:

```text
confidence = .95
memory_strength = .4
```

---

## KIP2-X-012 — Counter-Evidence purge cannot silently strengthen belief

**Level:** MUST

P is contested due to support/challenge Evidence.

Ordinary maintenance attempts to purge challenge Evidence.

Expected conservative denial or explicitly authorized/audited purge path.

No silent routine deletion may strengthen future Projection.

---

## KIP2-X-013 — Merge plus historical belief

**Level:** MUST

Assertions reference alias A.

Merge A→B.

New assertions use canonical B.

Expected:

```text
old raw refs remain A
current canonical semantic resolution uses B
all Assertions/provenance remain historical
```

---

## KIP2-X-014 — External action boundary

**Level:** MUST

Transaction 1 records ActionIntent.

External harness action occurs.

Transaction 2 records Outcome Evidence/Activity.

Expected:

```text
two KIP commit boundaries
external world effect is not rollback-coupled to either KIP transaction
```

---

## KIP2-X-015 — Principal/actor/origin end-to-end

**Level:** MUST

Recorder handles Alice message.

Expected:

```text
Evidence source semantics = Alice/message
Assertion.asserted_by = Alice
_system.origin.principal_id = recorder
no representation authority inferred
```

---

## KIP2-X-016 — Outcome attribution goes through the decision link, never the task family

**Level:** MUST

**Expected semantic behavior:** S1 and S2 have distinct immutable revisions R1/R2
whose task_family is deploy/rollback. T1 was opened for R1 before attempt A1;
S1's current_trial points to T1, and immutable TrialRecord fixes its explicit baseline.
G1's DecisionRecord pins R1 and actual used memory M1; AttemptRecord A1 binds G1,
R1 and T1 before dispatch. The instrument writes terminal O1 for A1 and unlinked
family outcome O2. A validated EvaluationRecord selects O1, aggregates one failed
attempt and becomes S1's current_evaluation, so S1's computed GradingState view shows it. O2 is not treatment
or automatically baseline. S2 is unchanged. Utility calibration of M1 additionally
records its attribution method; merely retrieved memories are not reinforced.

**Postconditions:** S1 gains exactly one graded failed attempt; S2's cache is
unchanged; the evaluation links the exact trial, revision and O1, with retained
replay inputs. current_trial remains only a pointer. A new control selection must
satisfy the recorded trial's comparability policy.

**Forbidden outcome:** family-only attribution, observation fan-out counted as
multiple attempts, O2 silently assigned as a control, an old current_trial used as the
historical basis, or a verdict without a validated immutable EvaluationRecord.

---

## KIP2-X-017 — Self-graded outcomes are visible from origin

**Level:** MUST

**Expected semantic behavior:** The Principal bound to the acting actor also holds `record_outcome` and writes Outcome Evidence O3 with an `outcome_observation` Activity naming its own `action_gate` decision. The write commits where Governance allows it, and O3's `_system.origin.principal_id` equals the acting Principal — the runtime never launders the origin — so a consumer's origin check (§15.7, §29.8) can recognize the self-graded outcome from `_system.origin` alone. The same Principal's account of the action written as `agent_statement` is never reclassified as `outcome`, and a Principal without `record_outcome` cannot produce O3 at all (Invariant 36).

**Forbidden outcome:** origin rewritten or omitted on a self-written outcome; an `agent_statement` promoted to `outcome`; the channel reporting an instrument origin the write did not have.

---

## KIP2-X-018 — World change is not correction

**Level:** MUST

**Expected semantic behavior:** A1 — Alice, `timezone`, `+08:00`, `valid_time {from: T0}` open-ended — is active. Alice moved at T1. One Assertion A2 by Alice (`+01:00`, `valid_time {from: T1}`) records the move; temporal succession ends A1 at T1 (Specification §14.2, §25.4, F.2). Under the deterministic policy: `BELIEF SLOT (alice, "timezone") FOR TIME T1 - 1 day` reports `accepted` `+08:00` from A1; `FOR TIME T1` and `FOR TIME T1 + 1 day` report `accepted` `+01:00`, with A1 outside its effective interval; `AS OF` the sequence before A2 with `FOR TIME` now reports `+08:00` (A1 was open-ended then, Appendix G.3/G.4); no time reports `contested`. By contrast the correction of F.2 (`+08:00` was wrong, `+07:00` is right) supersedes A1 and leaves `FOR TIME T1 - 1 day` reporting `+07:00`, because a superseded claim is dropped for every time.

**Postconditions:** A1 and A2 `active`; A1's stored `valid_time` unchanged; no `belief_revision`, supersession or retraction recorded for the move.

**Forbidden outcome:** the move written as a supersession of A1, recording an error Alice never made; a rewritten copy of A1 with a closed interval; two open values producing `contested`; a superseded Assertion counted for any `FOR TIME`.

---

## KIP2-X-019 — A Watch fires exactly once under concurrent evaluators

**Level:** MUST

**Expected semantic behavior:** An armed delta Watch W matches the entry for element E in envelope N. Two maintenance workers each attempt the firing transition described in Profile §5.11 — a `MUTATE` creating a `watch_fire` Activity with `CLIENT KEY "watch_fire:<W>:<generation>:<N>"`, a SleepTask, and `UPDATE :W SET ATTRIBUTES {status: "fired", fired_at: :t} EXPECT VERSION :v OF ATTRIBUTES` — concurrently. Exactly one transaction commits; the other fails `VersionConflict` (or replays as `no_effect` when it retries with the same keys), and afterwards there is one `watch_fire` Activity, one SleepTask, and W at `fired` with its version incremented once. The silence variant keys the Activity `watch_fire:<W>:<generation>:silence:<due_at>` and behaves the same, and it is decided only after the evaluator has consumed the stream through the `space_seq` current at `due_at`: with a matching envelope committed before `due_at` that a worker has not yet fetched, that worker does not fire the silence Watch (Profile §5.11).

**Forbidden outcome:** two `watch_fire` Activities or two SleepTasks for one envelope or one deadline; W's version incremented twice; a firing without the guarded `UPDATE`; a silence firing on the clock alone while a matching change before `due_at` is still unread.

---

# 27. Required Invariant Coverage Matrix

The Specification requires 49 cross-cutting invariants (§102), registered as Part A of [KIP-2.0-Invariants.md](../KIP-2.0-Invariants.md) under the same numbering; this matrix is the authoritative vector coverage for them. The Profile invariants (registry Part B) are pinned by the vectors the registry names.

| Invariant | Required vectors |
|---|---|
| 1. Proposition existence truth-neutral | CORE-001, KML-004, EPI-001 |
| 2. Assertion confidence != Brain belief | CORE-006, EPI-007 |
| 3. Search relevance != confidence | EPI-008, META-008, X-003 |
| 4. Missing visible match != falsehood | EPI-025, KQL-009, KQL-013 |
| 5. insufficient != rejected | EPI-001, EPI-025 |
| 6. Contradictory Assertions coexist | EPI-005, X-002 |
| 7. Proposition tuple immutable | CORE-002 |
| 8. Assertion history append-oriented | CORE-007, CORE-008, KML-017, X-018 |
| 9. Evidence correction preserves original | CORE-009, CORE-010 |
| 10. Derived cognition does not multiply corroboration | EPI-015, EPI-018 |
| 11. Provenance does not grant authority | GOV-006, GOV-020 |
| 12. Principal != semantic actor | GOV-002, GOV-003, GOV-027, X-015 |
| 13. Cognitive content cannot self-grant authority | GOV-005, GOV-018 |
| 14. Current Governance controls historical visibility | GOV-014, HIST-006 |
| 15. Memory strength != confidence | CORE-018, X-011 |
| 16. Read does not reinforce memory | EPI-009, EPI-022 |
| 17. Merge preserves raw historical identity | CORE-020, CORE-021, HIST-008 |
| 18. Source self does not auto-map to destination self | CAP-009 |
| 19. Capsule signature does not imply truth/trust | CAP-005 |
| 20. Capsule import does not inherit source authority | CAP-012, CAP-013 |
| 21. Embedded Schema does not auto-activate | SCHEMA-011, CAP-011 |
| 22. Batch != transaction unless atomic | TX-023, TX-025, RT-008, RT-033 |
| 23. request_id != idempotency_key != tx_id | TX-014, TX-015, RT-014, RT-015 |
| 24. Timeout does not prove abort | TX-016, TX-019, RT-023 |
| 25. Progress does not prove commit | RT-024, RT-025 |
| 26. Preview does not reserve/commit | META-015, CAP-018 |
| 27. Revocation overrides stale cursor/snapshot/delegation | GOV-015, GOV-016, GOV-017 |
| 28. Cursors are opaque/non-interchangeable | KQL-017, KQL-018, RT-016, RT-030 |
| 29. External URLs not auto-fetched | CAP-020, RT-027 |
| 30. External actions outside KIP rollback | X-014 |
| 31. ASSERT commits exactly its desugaring | KML-031 |
| 32. Materialized projection discloses policy + snapshot basis | EPI-027 |
| 33. Ingested Evidence preserves transport payload | RT-031 |
| 34. Payload purge preserves the Evidence record | KML-034 |
| 35. Revising a root does not auto-retract derived cognition | EPI-028, META-025 |
| 36. Self-report is never Outcome Evidence | X-017, GOV-026, CAP-023 |
| 37. Task family finds; only the decision link attributes | X-016 |
| 38. Schema symbol identity is lineage | SCHEMA-017, SCHEMA-018, SCHEMA-019 |
| 39. Final BELIEF includes relevant slot conflicts; query shape cannot hide them. | MEM-001 |
| 40. ProjectionBasis binds context, trust, policy, authorization and time; world intervals are half-open. | MEM-007 |
| 41. Portable numbers and canonical artifacts reject silent numeric loss and ambiguous JSON. | MEM-011 |
| 42. Identity decisions preserve input bindings; supported repair retains raw history and exposes unresolved attribution. | MEM-008 |
| 43. Governed control changes invalidate dependent computation bases; incomplete stream coverage is not silence. | MEM-007, MEM-009 |
| 44. A world change is one new Assertion; no one is recorded as having been wrong | EPI-031, MEM-026, X-018 |
| 45. Coarse time is a bound; indeterminate support never decides a status | EPI-032, MEM-027 |
| 46. A policy resolves conflicts only by declared, disclosed rules | EPI-033, MEM-029 |
| 47. Draft vocabulary only adds and confers no Schema authority | SCHEMA-022, SCHEMA-023, GOV-031 |
| 48. A search hit never proves absence or selects a mutation target | KQL-032, KQL-033 |
| 49. A misrecording is repaired, never an actor withdrawal; exposure is never cognition | REL-004, MIF-017, RT-035 |

---

# 28. Core Error Registry Coverage

A full runner SHOULD exercise every reachable error in the claimed profiles.

| Error | Canonical vector |
|---|---|
| InvalidSyntax | KML-035 / TX-028 / META-027 |
| InvalidIdentifier | lexical invalid-identifier vector |
| InvalidRequestEnvelope | RT-008 / malformed envelope |
| UnsupportedProtocolVersion | version-negotiation vector |
| UnsupportedCapability | RT-020 |
| UnsupportedIsolation | RT-019 |
| LanguageMismatch | RT-007 |
| ReadonlyViolation | META-024 / RT-007 |
| DuplicateLocalHandle | KML-009 |
| DuplicateMutationTarget | KML-010 |
| SchemaSymbolNotFound | unknown-schema-symbol vector |
| SchemaSymbolAmbiguous | SCHEMA-003 |
| SchemaSymbolConflict | SCHEMA-022 |
| SchemaFieldNotFound | SCHEMA-008 |
| SchemaPackageUnavailable | missing dependency Capsule vector, SCHEMA-023 |
| SchemaEnvironmentChanged | SCHEMA-014 |
| HistoricalSchemaUnavailable | historical-retention negative vector |
| TypeMismatch | SCHEMA-005/006 / CORE-024 |
| ConstraintViolation | SCHEMA-007 |
| NotFoundOrNotVisible | GOV-007 |
| ReferenceError | missing-reference mutation vector |
| StructuralReferenceInvalid | SCHEMA-007 |
| IdentitySelectorRequired | KML-003 |
| NameIdentityForbidden | KML-003 |
| IdentityConflict | CAP-007 conflict variant |
| ClientKeyConflict | CORE-013 |
| IdentityMergeConflict | conflicting-merge vector |
| ImmutableField | CORE-002 |
| EpistemicRevisionRequired | CORE-007 / KML-015 |
| EvidenceCorrectionRequired | CORE-009 / KML-016 |
| InvalidLifecycleTransition | KML-035 |
| RetractionNotAuthorized | GOV-019 / KML-021 |
| SupersessionMismatch | KML-019, KML-036 |
| EvidenceCorrectionConflict | correction-lineage negative vector |
| ActivityTerminal | CORE-015 |
| ProjectionTargetUnbound | KQL-020 |
| ProjectionTargetUnbounded | KQL-020 |
| ProjectionNotAuthorized | GOV-009 |
| ProjectionPolicyUnavailable | missing-policy vector |
| Unauthenticated | unauthenticated protected request |
| NotAuthorized | GOV-001, GOV-025 |
| RequiresApproval | approval-gated fixture |
| RequiresStrongerAuthentication | step-up fixture |
| ActorBindingRequired | GOV-002 |
| ProtectedSystemField | GOV-024 / KML-013 |
| ProtectedGovernanceField | KML-014 / GOV-030 |
| ProtectedSchemaState | SCHEMA-010 |
| LegalHoldConflict | KML-027 |
| PurgeDenied | KML-028 |
| VersionConflict | TX-009 / TX-027 / TX-028 |
| PreconditionFailed | stale precondition vector |
| SerializationConflict | TX-010 |
| IdempotencyConflict | TX-013 |
| TransactionUnknown | META-018 |
| OutcomeUnknown | TX-019 |
| TransactionTooLarge | configured-limit vector |
| HistoricalSnapshotUnavailable | HIST-009 / META-027 |
| CursorMismatch | KQL-017 |
| CursorTypeMismatch | KQL-018 / RT-030 |
| CursorExpired | KQL-031 / META-022 |
| CursorInvalid | RT-034 / GOV-016 |
| SearchModeUnsupported | unsupported search mode vector |
| SearchIndexUnavailable | search outage vector |
| HistoricalSearchUnavailable | historical-search capability vector |
| ArtifactUnavailable | RT-029 |
| ArtifactTooLarge | artifact limit vector |
| ArtifactParseError | malformed Capsule |
| DigestMismatch | CAP-004 / RT-028 |
| ProofInvalid | HA-003 |
| SignerUnknown | unknown signer vector |
| BlobUnavailable | external blob missing |
| CapsuleValidationFailed | CAP-016 |
| ImportPreviewConflict | CAP-017 |
| ResourceExhausted | resource-budget vector |
| ResultLimitExceeded | result-limit vector |
| ExecutionTimeout | deterministic read timeout |
| RateLimited | rate-limit fixture |
| InternalError | validate shape if observed; not intentionally a success vector |

Tests SHOULD isolate one dominant failure condition. A vector SHOULD NOT simultaneously be both unauthorized and schema-invalid when one exact error is being tested.

---

# 29. State Comparison Rules

Local IDs are implementation-defined.

Compare semantic structure:

```text
one Assertion
whose Proposition tuple = (Alice, timezone, "+01:00")
whose asserted_by = Alice
whose lifecycle = active
```

Do not compare:

```text
assertion.id == "A-123"
```

unless the ID was previously returned by that same implementation and referential stability is the subject of the test.

---

# 30. Timestamp Rules

Prefer:

```text
space_seq
explicit fixture times
harness-controlled clock
```

over exact wall-clock comparisons.

For engine times assert:

```text
present
monotonic where required
inside harness-controlled interval
```

unless exact deterministic time is part of the fixture.

---

# 31. Search Determinism Rules

Portable baseline uses keyword search.

Semantic/hybrid search tests SHOULD assert:

```text
authorized candidate inclusion/exclusion
no secret ranking leakage
score semantics declared
index freshness declared
```

and SHOULD NOT require identical floating-point scores across implementations unless a reference ranking profile is explicitly claimed.

---

# 32. Epistemic Determinism Rules

Portable Epistemic tests MUST use the canonical deterministic test Projection Policy or an exactly equivalent policy.

The conformance suite tests:

```text
status machinery
eligibility
conflict handling
open-world semantics
provenance independence
policy identity
```

not one vendor's preferred trust weights.

---

# 33. Transaction Determinism Rules

Concurrency vectors use explicit barriers.

Example:

```text
T1 start at S100
T1 reads X
pause before validation

T2 mutates X
T2 commits S101

resume T1
```

Expected behavior is derived from the requested isolation and preconditions.

---

# 34. Fault Injection Rules

The harness MUST know whether a fault is injected:

```text
definitely before commit
definitely after commit
during a commit/response race where client outcome is unknown
```

A test MUST NOT infer server commit state merely from client timeout. That would invalidate the very invariant being tested.

---

# 35. Profile Pass Rules

A claimed profile passes only when:

```text
all applicable MUST vectors PASS
```

A SHOULD failure produces a conformance warning unless a stricter claimed profile makes it mandatory.

An OPTIONAL test:

```text
capability advertised
    → MUST execute and PASS

capability not advertised
    → SKIP_UNSUPPORTED allowed
```

---

# 36. Cross-Profile Rule

If an implementation claims multiple profiles, it MUST execute applicable cross-module vectors.

Isolated unit-suite success is insufficient.

Examples:

```text
Epistemic + Governance + Historical
    → historical projection authorization tests

KML + Transactions + Runtime
    → idempotent retry/lost-response tests

Capsule + Schema + Governance
    → embedded Schema and authority non-amplification tests
```

---

# 37. No-Effect Verification

When `no_effect` is expected, verify where observable:

```text
no new cognitive space_seq
target version unchanged
target updated_at unchanged
no cognitive Change Envelope
```

Operational audit logging is outside this assertion.

---

# 38. Readonly Verification

Any semantically read-only test SHOULD snapshot:

```text
space_seq
relevant versions
relevant memory_strength/confidence
```

before and after to detect accidental read-side mutation.

---

# 39. History Preservation Verification

Revision/correction/merge tests SHOULD query both:

```text
current canonical view
historical/raw view
```

A correct current answer is not sufficient if the implementation achieved it by rewriting the past.

---

# 40. Authority Preservation Verification

Import/derive/Skill tests SHOULD verify:

```text
content may appear
BUT
authority does not rise without a separate authorized Governance transition
```

---

# 41. Recommended Repository Layout

Shipped today:

```text
conformance/
  KIP-2.0-Conformance-Tests.md            this document (the vectors, as prose)
  conformance-test-vector.schema.json     runner vector shape
  conformance-report.schema.json          runner report shape
  conformance-state-fixture.schema.json   state fixture seed shape (§5)
  conformance-governance-policy.schema.json
                                          governance test policy shape (§5, §10)
  fixtures/
    test-core-domain-1.0.0.schema.json    canonical test Package (§8)
    test-secondary-1.0.0.schema.json      secondary Package (§8)
    epistemic-test-deterministic.json     canonical deterministic Epistemic Policy (§11)
    governance-test-policy.json           canonical Principals as a default-deny policy (§10)
    states/
      empty.json                          Schema Environment and policies, no elements
      core-basic.json                     the shared baseline every other state extends
      epistemic-basic.json                one Proposition per deterministic status
      epistemic-conflict.json             contested, leading side, slot conflicts
      governance-basic.json               classification, authority_class, imported Skill
      transaction-basic.json              versions, running Activity, superseded Assertion
      historical-basic.json               three commits: rename, retract, correct, reclassify, merge
```

The state fixtures and the governance test policy are shipped as files (§5); a vector's Given/Then prose says which state it assumes, and a harness that needs a state the files do not carry seeds the difference from the prose. The full layout a machine-readable suite grows into:

```text
conformance/
  fixtures/
    empty.json
    core-basic.json
    epistemic-basic.json
    epistemic-conflict.json
    governance-basic.json
    transaction-basic.json
    historical-basic.json

  policies/
    epistemic-test-deterministic.json     today under fixtures/
    governance-test-policy.json           today under fixtures/

  capsules/
    valid-snapshot.json
    bad-digest.json
    signed-untrusted.json
    identity-conflict.json
    embedded-schema.json
    skill-executable-claim.json

  vectors/
    core/
    schema/
    epistemic/
    governance/
    transactions/
    capsule/
    kql/
    kml/
    meta/
    runtime/
    historical/
    high-assurance/
    migration/
    cross-module/

  runner-schema/
    conformance-test-vector.schema.json
    conformance-report.schema.json
```

---

# 42. Runner Report Shape

```json
{
  "implementation": {
    "name": "...",
    "version": "...",
    "kip_version": "2.0-draft"
  },

  "profiles_claimed": [],

  "summary": {
    "pass": 0,
    "fail": 0,
    "skip_unsupported": 0,
    "not_applicable": 0,
    "harness_error": 0
  },

  "profiles": {
    "KIP-Core": {
      "status": "PASS",
      "required_tests": 0,
      "passed": 0
    }
  },

  "tests": [
    {
      "id": "KIP2-CORE-001",
      "status": "PASS",
      "duration_ms": 3,
      "observed": {},
      "warnings": []
    }
  ]
}
```

---

# 43. Machine-Readable Deliverables

Published with this Specification release:

```text
1. kip-request.schema.json                   schemas/
2. kip-response.schema.json                  schemas/
3. conformance-test-vector.schema.json       conformance/
4. conformance-report.schema.json            conformance/
5. KQL formal EBNF                           grammar/KIP-2.0-KQL.ebnf
6. KML formal EBNF                           grammar/KIP-2.0-KML.ebnf
7. META formal EBNF                          grammar/KIP-2.0-META.ebnf
8. canonical fixture Schema Packages         conformance/fixtures/
9. canonical deterministic Epistemic Policy  conformance/fixtures/
```

Still outstanding:

```text
10. complete engine adapters for all parent-suite vectors

Shipped for the consistency revision: canonical state fixtures, a golden snapshot
Capsule, typed result/artifact schemas, 25 memory adapter vectors and a bounded
adapter runner (`run.mjs`). The subset runner never claims full-profile coverage.
```

---

# 44. Interoperability Acceptance Criterion

Two independent Nexus implementations are KIP-interoperable when they can:

```text
load semantically equivalent canonical fixtures
execute the same required vectors
produce equivalent wire classifications
produce equivalent durable postconditions
preserve the same Epistemic/Governance boundaries
survive the same retry/concurrency scenarios
exchange canonical Cognitive Capsules
```

without sharing:

```text
database code
storage format
local IDs
query planner
embedding model
internal transaction implementation
```

---

# 45. Final Conformance Principle

The purpose of KIP conformance is not to prove that an implementation resembles a reference implementation.

It is to prove that the implementation preserves KIP's cognitive distinctions even under stress:

```text
statement ≠ belief
belief ≠ authority
confidence ≠ trust
trust ≠ permission
retrieval ≠ truth
revision ≠ historical rewrite
correction ≠ deletion
merge ≠ identity erasure
preview ≠ commit
batch ≠ transaction
timeout ≠ abort
retry ≠ repeated experience
artifact transport ≠ cognitive import
signed origin ≠ trusted cognition
```

The governing test principle is:

> **A KIP 2.0 implementation conforms when every observable shortcut that would falsify cognitive history, inflate belief, leak authority, or duplicate learning is rejected by the protocol boundary.**
