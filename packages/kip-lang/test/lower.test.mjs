import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { describe, test } from 'node:test'

import {
  parse,
  lower,
  lowerAll,
  PARSER_VERSION,
  KIP_SPEC_REVISION
} from '../dist/index.js'

/** Lowers one command, asserting the source parsed cleanly first. */
function lowerOne(source) {
  const { ast, diagnostics } = parse(source)
  const errors = diagnostics.filter((d) => d.severity === 'error')
  assert.deepEqual(
    errors.map((e) => e.message),
    [],
    `expected no parse errors for: ${source}`
  )
  return lower(ast)
}

/** Asserts lowering throws, returning the error for message assertions. */
function lowerThrows(source) {
  const { ast } = parse(source)
  try {
    lower(ast)
  } catch (err) {
    return err
  }
  assert.fail(`expected lowering to throw for: ${source}`)
}

describe('lower: KQL', () => {
  test('aggregate sort keys preserve DISTINCT in the executable AST', () => {
    const source = 'FIND(COUNT(?x), COUNT(DISTINCT ?x)) WHERE { ?x {} } ' +
      'ORDER BY COUNT(DISTINCT ?x) DESC, COUNT(?x)'
    const variable = { var: 'x', path: [] }
    assert.deepEqual(lowerOne(source).Kql.order_by, [
      { variable, direction: 'Desc', aggregation: 'Count', distinct: true },
      { variable, direction: 'Asc', aggregation: 'Count' }
    ])
  })

  test('a FIND becomes a Kql command with resolved paths', () => {
    const cmd = lowerOne('FIND(?x.name) WHERE { ?x {type: "Person"} }')
    assert.deepEqual(cmd.Kql.find_clause.expressions, [
      { Variable: { var: 'x', path: [{ Field: 'name' }] } }
    ])
    assert.deepEqual(cmd.Kql.where_clauses, [
      { Concept: { variable: 'x', matcher: { type: { Literal: { String: 'Person' } } } } }
    ])
  })

  test('index steps and dot steps stay distinguishable', () => {
    const cmd = lowerOne(
      'FIND(?x.facets["MnemonicState"].memory_strength) WHERE { ?x {id: "1"} }'
    )
    assert.deepEqual(cmd.Kql.find_clause.expressions[0].Variable.path, [
      { Field: 'facets' },
      { Key: 'MnemonicState' },
      { Field: 'memory_strength' }
    ])
  })

  test('a plain predicate lowers to Atom, a path to Path', () => {
    const atom = lowerOne('FIND(?p) WHERE { ?p (?s, "works_for", ?o) }')
    assert.deepEqual(atom.Kql.where_clauses[0].Proposition.matcher.Tuple.predicate, {
      Atom: { Literal: 'works_for' }
    })

    const hops = lowerOne('FIND(?a) WHERE { (?x, "is_subclass_of"{0,5}, ?a) }')
    assert.deepEqual(hops.Kql.where_clauses[0].Proposition.matcher.Tuple.predicate, {
      Path: [{ predicate: { Literal: 'is_subclass_of' }, hops: { min: 0, max: 5 } }]
    })

    const alt = lowerOne('FIND(?y) WHERE { (?x, "a" | "b", ?y) }')
    assert.equal(alt.Kql.where_clauses[0].Proposition.matcher.Tuple.predicate.Path.length, 2)
  })

  test('an unbounded quantifier carries a null maximum', () => {
    const cmd = lowerOne('FIND(?a) WHERE { (?x, "p"{2,}, ?a) }')
    assert.deepEqual(
      cmd.Kql.where_clauses[0].Proposition.matcher.Tuple.predicate.Path[0].hops,
      { min: 2, max: null }
    )
  })

  test('the two spellings of the slot lower to a tagged union', () => {
    const triple = lowerOne('FIND(?p) WHERE { ?p (?s, "works_for", ?o) }')
    assert.ok('Tuple' in triple.Kql.where_clauses[0].Proposition.matcher)

    const byId = lowerOne('FIND(?p) WHERE { ?p (id: :prop_id) }')
    assert.deepEqual(byId.Kql.where_clauses[0].Proposition, {
      variable: 'p',
      matcher: { Id: { Param: 'prop_id' } }
    })
  })

  test('an id reference lowers in term position too', () => {
    const cmd = lowerOne(
      'FIND(?meta) WHERE { ?meta (?p, "contradicts", (id: :other)) }'
    )
    const object = cmd.Kql.where_clauses[0].Proposition.matcher.Tuple.object
    assert.deepEqual(object, { Proposition: { Id: { Param: 'other' } } })
  })

  test('a Proposition bound by id feeds BELIEF, closing the v1 gap', () => {
    const cmd = lowerOne(`FIND(?belief)
      WHERE {
        ?p (id: :prop_id)
        ?belief BELIEF (?p)
      }
      WITH EPISTEMIC { purpose: "answer_user" }`)
    assert.ok('Id' in cmd.Kql.where_clauses[0].Proposition.matcher)
    assert.deepEqual(cmd.Kql.where_clauses[1].Belief.target, { Proposition: 'p' })
  })

  test('(id: ...) is match-only: it cannot drive resolve-or-create', () => {
    // No structure can be created from an id alone, so the two statements
    // whose job is resolve-or-create reject it.
    assert.match(
      lowerThrows('ENSURE PROPOSITION ?p (id: :x)').message,
      /only matches an existing Proposition/
    )
    assert.match(
      lowerThrows('ASSERT (id: :x) { by: :a, mode: "stated" }').message,
      /only matches an existing Proposition/
    )
  })

  test('BELIEF lowers to the three projection targets', () => {
    const bound = lowerOne('FIND(?b) WHERE { ?b BELIEF (?p) }')
    assert.deepEqual(bound.Kql.where_clauses[0].Belief.target, { Proposition: 'p' })

    // The id form is the same reference a Proposition pattern uses, so it
    // lowers to the same shape as `?p (id: ...)`'s matcher (Spec §46.1).
    const byId = lowerOne('FIND(?b) WHERE { ?b BELIEF (id: :pid) }')
    assert.deepEqual(byId.Kql.where_clauses[0].Belief.target, { Id: { Param: 'pid' } })
    const byLiteral = lowerOne('FIND(?b) WHERE { ?b BELIEF (id: "P-1") }')
    assert.deepEqual(byLiteral.Kql.where_clauses[0].Belief.target, {
      Id: { Literal: { String: 'P-1' } }
    })

    const tuple = lowerOne('FIND(?b) WHERE { ?b BELIEF (?s, "timezone", ?o) }')
    assert.ok('Tuple' in tuple.Kql.where_clauses[0].Belief.target)

    const slot2 = lowerOne('FIND(?s) WHERE { ?s BELIEF SLOT (:alice, "timezone") }')
    assert.equal('partition' in slot2.Kql.where_clauses[0].BeliefSlot, false)

    const slot3 = lowerOne('FIND(?s) WHERE { ?s BELIEF SLOT (:alice, "prefers", "color_scheme") }')
    assert.deepEqual(slot3.Kql.where_clauses[0].BeliefSlot.partition, { Name: 'color_scheme' })
  })

  test('the two time axes lower independently', () => {
    const cmd = lowerOne('FIND(?x) WHERE { ?x {id: "1"} } AS OF SEQ :s FOR TIME :t')
    assert.deepEqual(cmd.Kql.as_of, { Seq: { Param: 's' } })
    assert.deepEqual(cmd.Kql.for_time, { Param: 't' })
  })

  test('parameters survive lowering instead of becoming text', () => {
    const cmd = lowerOne('FIND(?x) WHERE { ?x {id: :wanted} } LIMIT :n')
    assert.deepEqual(cmd.Kql.where_clauses[0].Concept.matcher.id, { Param: 'wanted' })
    assert.deepEqual(cmd.Kql.limit, { Param: 'n' })
  })

  test('filters close to the registered function set', () => {
    const cmd = lowerOne(
      'FIND(?x) WHERE { ?x {a: 1} FILTER(IN(?x.name, ["A", "B"]) && ?x.v > 0.8) }'
    )
    const filter = cmd.Kql.where_clauses[1].Filter.expression
    assert.equal(filter.Logical.operator, 'And')
    assert.equal(filter.Logical.left.Function.func, 'In')
    assert.equal(filter.Logical.right.Comparison.operator, 'GreaterThan')
  })

  test('the v2 type-inspection functions are registered', () => {
    for (const [call, func] of [
      ['IS_LITERAL(?x.v)', 'IsLiteral'],
      ['IS_ELEMENT(?x.v)', 'IsElement'],
      ['IS_KIND(?x.v, "Concept")', 'IsKind'],
      ['LITERAL_TYPE(?x.v)', 'LiteralType'],
      ['LITERAL_TYPE(?x.v, "string")', 'LiteralType']
    ]) {
      const cmd = lowerOne(`FIND(?x) WHERE { ?x {a: 1} FILTER(${call}) }`)
      assert.equal(cmd.Kql.where_clauses[1].Filter.expression.Function.func, func)
    }
  })

  test('an unknown filter function is rejected, not passed through', () => {
    const err = lowerThrows('FIND(?x) WHERE { ?x {a: 1} FILTER(SOUNDS_LIKE(?x.n)) }')
    assert.match(err.message, /not a KIP filter function/)
    assert.equal(err.code, 'KIP_1001')
  })

  test('an aggregate cannot appear inside FILTER', () => {
    const err = lowerThrows('FIND(?x) WHERE { ?x {a: 1} FILTER(COUNT(?x) > 2) }')
    assert.match(err.message, /aggregate and cannot appear inside FILTER/)
  })
})

describe('lower: ASSERT desugaring', () => {
  test('ASSERT becomes ENSURE PROPOSITION + CREATE ASSERTION', () => {
    const cmd = lowerOne(
      'ASSERT (:alice, "prefers", :dark) { by: :alice, mode: "stated", confidence: 0.9 }'
    )
    const { clauses, explicit_transaction } = cmd.Kml
    assert.equal(explicit_transaction, false)
    assert.equal(clauses.length, 2)
    assert.ok('EnsureProposition' in clauses[0])
    assert.ok('CreateAssertion' in clauses[1])

    // The Assertion points at the Proposition the same statement ensured.
    const handle = clauses[0].EnsureProposition.handle
    const fields = Object.fromEntries(clauses[1].CreateAssertion.set_fields)
    assert.deepEqual(fields.proposition, { Handle: handle })
    assert.deepEqual(fields.asserted_by, { Param: 'alice' })
    assert.deepEqual(fields.mode, { Value: { String: 'stated' } })
    assert.deepEqual(fields.confidence, { Value: { Number: 0.9 } })
  })

  test('SUPERSEDING adds exactly one TRANSITION TO "superseded", nothing more', () => {
    const cmd = lowerOne(
      'ASSERT ?a (:alice, "tz", "+01:00") { by: :alice, mode: "stated" } SUPERSEDING :old'
    )
    assert.equal(cmd.Kml.clauses.length, 3)
    const transition = cmd.Kml.clauses[2].Transition
    assert.deepEqual(transition.target, { Param: 'old' })
    assert.deepEqual(transition.to, { Literal: { String: 'superseded' } })
    assert.deepEqual(transition.by, { Handle: 'a' })
    assert.deepEqual(transition.expect_versions, [])
  })

  test('EXPECT VERSION lowers per plane and rejects a duplicate plane', () => {
    const cmd = lowerOne(
      'UPDATE :s SET ATTRIBUTES {a: 1} EXPECT VERSION 7 OF ATTRIBUTES EXPECT VERSION 2 OF FACET "GradingState" EXPECT VERSION 9'
    )
    assert.deepEqual(cmd.Kml.clauses[0].Update.expect_versions, [
      { version: { Literal: { Number: 7 } }, plane: 'Attributes' },
      { version: { Literal: { Number: 2 } }, plane: { Facet: { Name: 'GradingState' } } },
      { version: { Literal: { Number: 9 } }, plane: null }
    ])
    assert.match(
      lowerThrows('UPDATE :s SET ATTRIBUTES {a: 1} EXPECT VERSION 1 OF ATTRIBUTES EXPECT VERSION 2 OF ATTRIBUTES').message,
      /duplicate EXPECT VERSION/
    )
  })

  test('the sugar member names map onto Assertion fields', () => {
    const cmd = lowerOne(
      'ASSERT (:a, "p", :b) { by: :x, mode: "stated", at: :t, valid: :v, evidence: :e, stance: "reject" }'
    )
    const assertion = cmd.Kml.clauses[1].CreateAssertion
    const fields = Object.fromEntries(assertion.set_fields)
    // `evidence` is a reserved Core *structural* field, so it is not here.
    assert.deepEqual(Object.keys(fields).sort(), [
      'asserted_at',
      'asserted_by',
      'mode',
      'proposition',
      'stance',
      'valid_time'
    ])
    assert.deepEqual(fields.stance, { Value: { String: 'reject' } })
  })

  test('evidence becomes a role-qualified structural citation', () => {
    // Spec §55.1 desugars `evidence:` to SET STRUCTURAL {("evidence", ref)
    // {role: "support"}} — it is topology, not a plain field.
    const one = lowerOne('ASSERT (:a, "p", :b) { by: :x, mode: "stated", evidence: :msg }')
    const assertion = one.Kml.clauses[1].CreateAssertion
    assert.equal(Object.fromEntries(assertion.set_fields).evidence, undefined)
    assert.deepEqual(assertion.set_structural, [
      {
        field: { Name: 'evidence' },
        value: { Param: 'msg' },
        options: { role: { Value: { String: 'support' } } }
      }
    ])
  })

  test('an evidence array cites each artifact as its own edge', () => {
    const cmd = lowerOne(
      'ASSERT (:a, "p", :b) { by: :x, mode: "stated", evidence: [:e1, :e2] }'
    )
    const edges = cmd.Kml.clauses[1].CreateAssertion.set_structural
    assert.equal(edges.length, 2)
    assert.deepEqual(edges.map((e) => e.value), [
      { Param: 'e1' },
      { Param: 'e2' }
    ])
    assert.ok(edges.every((e) => e.options.role.Value.String === 'support'))
  })

  test('no evidence leaves the structural plane untouched', () => {
    const cmd = lowerOne('ASSERT (:a, "p", :b) { by: :x, mode: "stated" }')
    assert.equal(cmd.Kml.clauses[1].CreateAssertion.set_structural, null)
  })

  test('the default stance is materialized, not left to the engine', () => {
    const cmd = lowerOne('ASSERT (:a, "p", :b) { by: :x, mode: "stated" }')
    const fields = Object.fromEntries(cmd.Kml.clauses[1].CreateAssertion.set_fields)
    assert.deepEqual(fields.stance, { Value: { String: 'support' } })
  })

  test('two handle-less ASSERTs in one MUTATE do not collide', () => {
    // The handle is optional and recording two attributed claims in one
    // transaction is the commonest KML pattern, so the synthetic handles
    // must differ — and must be unreachable from user syntax.
    const cmd = lowerOne(`MUTATE {
      ASSERT (:a, "p", :b) { by: :x, mode: "stated" }
      ASSERT (:c, "q", :d) { by: :x, mode: "stated" }
    }`)
    assert.equal(cmd.Kml.clauses.length, 4)
    const handles = cmd.Kml.clauses.map(
      (c) => (c.EnsureProposition ?? c.CreateAssertion).handle
    )
    assert.equal(new Set(handles).size, 4, 'every synthetic handle is distinct')
    // `#` cannot occur in a KIP identifier, so no user handle can collide.
    assert.ok(handles.every((h) => h.includes('#')))
  })

  test('a user handle cannot collide with a synthetic one', () => {
    lowerOne(`MUTATE {
      ASSERT ?x (:a, "p", :b) { by: :y, mode: "stated" }
      CREATE CONCEPT ?x__proposition { TYPE "T" }
    }`)
  })

  test('key: becomes the retry-safe client key', () => {
    const cmd = lowerOne('ASSERT (:a, "p", :b) { by: :x, mode: "stated", key: :k }')
    assert.deepEqual(cmd.Kml.clauses[1].CreateAssertion.client_key, { Param: 'k' })
  })

  test('an Assertion needs an assertor and a mode', () => {
    assert.match(
      lowerThrows('ASSERT (:a, "p", :b) { mode: "stated" }').message,
      /requires by:/
    )
    assert.match(
      lowerThrows('ASSERT (:a, "p", :b) { by: :x }').message,
      /requires mode:/
    )
  })

  test('an unknown sugar member is rejected rather than dropped', () => {
    assert.match(
      lowerThrows('ASSERT (:a, "p", :b) { by: :x, mode: "stated", trust: 0.9 }')
        .message,
      /not an ASSERT member/
    )
  })

  test('a Proposition subject is never a Literal and KML predicates are exact', () => {
    assert.match(
      lowerThrows('ASSERT ("Alice", "prefers", :dark) {by: :alice, mode: "stated"}').message,
      /subject must be a local Element reference/
    )
    assert.match(
      lowerThrows('ENSURE PROPOSITION ?p (:alice, ?predicate, :dark)').message,
      /exact quoted predicate or :parameter/
    )
    assert.match(
      lowerThrows('FIND(?p) WHERE { ?p (42, "answer", ?o) }').message,
      /subject must be a local Element reference/
    )
  })
})

describe('lower: KML invariants', () => {
  test('MUTATE flattens ASSERT sugar into the one transaction', () => {
    const cmd = lowerOne(`MUTATE {
      CREATE EVIDENCE ?e { SET FIELDS {evidence_class: "tool_result"} }
      ASSERT ?a (:alice, "tz", "+01:00") { by: :alice, mode: "stated", evidence: ?e }
    }`)
    assert.equal(cmd.Kml.explicit_transaction, true)
    assert.deepEqual(cmd.Kml.clauses.map((c) => Object.keys(c)[0]), [
      'CreateEvidence',
      'EnsureProposition',
      'CreateAssertion'
    ])
  })

  test('a duplicate local handle makes forward references ambiguous', () => {
    const err = lowerThrows(`MUTATE {
      CREATE CONCEPT ?x { TYPE "A" }
      CREATE CONCEPT ?x { TYPE "B" }
    }`)
    assert.match(err.message, /duplicate local handle \?x/)
  })

  test('UPSERT identity must be stable, never a name', () => {
    assert.match(
      lowerThrows('UPSERT CONCEPT ?p { MATCH {type: "Project", name: "KIP"} SET FIELDS {a: 1} }')
        .message,
      /stable identity/
    )
    // `id` and `key` both qualify.
    lowerOne('UPSERT CONCEPT ?p { MATCH {key: "kip-2"} SET FIELDS {a: 1} }')
    lowerOne('UPSERT CONCEPT ?p { MATCH {id: "C-1"} SET FIELDS {a: 1} }')
  })

  test('engine-maintained state is never author-writable', () => {
    for (const field of ['_system', 'governance', 'space_id']) {
      const err = lowerThrows(
        `UPDATE ?c SET ATTRIBUTES {${field}: 1} WHERE { ?c {id: "1"} }`
      )
      assert.match(err.message, /engine-maintained state/)
    }
  })

  test('engine-maintained state is also protected during creation and upsert', () => {
    const cases = [
      'CREATE CONCEPT ?c { SET FIELDS {_system: 1} }',
      'UPSERT CONCEPT ?c { MATCH {id: :id} SET ATTRIBUTES {governance: {role: "admin"}} }',
      'CREATE EVIDENCE ?e { SET FIELDS {space_id: "foreign"} }',
      'CREATE ASSERTION ?a { SET FIELDS {space_seq: 9} }',
      'CREATE ACTIVITY ?a { SET FIELDS {_system: {version: 99}} }'
    ]
    for (const source of cases) {
      assert.match(lowerThrows(source).message, /engine-maintained state/)
    }
  })

  test('local handles must resolve within the command', () => {
    for (const command of [
      'ENSURE PROPOSITION (?missing, "related_to", :thing)',
      'ASSERT (:subject, "related_to", ?missing) {by: :actor, mode: "stated"}',
      'UPDATE ?missing SET ATTRIBUTES {a: 1} WHERE { NOT { ?missing {id: :id} } }'
    ]) assert.match(lowerThrows(command).message, /\?missing is not bound/)
    lowerOne('MUTATE { ENSURE PROPOSITION (?later, "related_to", :thing) CREATE CONCEPT ?later { TYPE "T" } }')
    assert.match(
      lowerThrows('CREATE ACTIVITY ?a { SET STRUCTURAL {("inputs", ?missing)} }').message,
      /not bound by this command/
    )
    assert.match(
      lowerThrows('UPDATE ?x SET ATTRIBUTES {a: 1}').message,
      /not bound by this command/
    )
    // A WHERE binding and a MUTATE-local forward reference are both valid.
    lowerOne('UPDATE ?x SET ATTRIBUTES {a: 1} WHERE { ?x {id: :id} }')
    lowerOne(
      'UPDATE ?subject SET ATTRIBUTES {a: 1} WHERE { ?p (?subject, "rel", :object) }'
    )
    lowerOne(`MUTATE {
      CREATE ACTIVITY ?a { SET STRUCTURAL {("inputs", ?e)} }
      CREATE EVIDENCE ?e { SET FIELDS {evidence_class: "tool_result"} }
    }`)
  })

  test('Assertion epistemic payload cannot be rewritten by UPDATE', () => {
    for (const field of ['stance', 'confidence', 'asserted_by', 'asserted_at', 'mode', 'valid_time', 'context_refs', 'evidence']) {
      const err = lowerThrows(
        `UPDATE ?a SET FIELDS {${field}: 0.5} WHERE { ?a ASSERTION {id: "A-1"} }`
      )
      assert.match(err.message, /immutable Assertion payload/)
      // Supersession is correction only; a changed world is a new Assertion (Spec §14.2, §25.4).
      assert.match(err.message, /changed world is a new Assertion/)
      assert.match(err.message, /SUPERSEDING only when the old Assertion was wrong/)
    }
  })

  test('Evidence payload is corrected, never edited', () => {
    const err = lowerThrows(
      'UPDATE ?e SET FIELDS {payload: :new} WHERE { ?e EVIDENCE {id: "E-1"} }'
    )
    assert.match(err.message, /TRANSITION :old TO "corrected"/)
  })

  test('a Proposition tuple is immutable', () => {
    const err = lowerThrows(
      'UPDATE ?p SET FIELDS {object: "x"} WHERE { ?p (?s, "pred", ?o) }'
    )
    assert.match(err.message, /immutable Proposition tuple/)
  })

  test('mutable state on the same kinds still updates', () => {
    lowerOne(
      'UPDATE ?a SET FACET "MnemonicState" {memory_strength: 0.4} WHERE { ?a ASSERTION {id: "A-1"} }'
    )
    lowerOne('UPDATE ?c SET ATTRIBUTES {note: "ok"} WHERE { ?c {type: "Person"} }')
  })

  test('UNSET STRUCTURAL lowers to per-reference removals on mutable Concept topology', () => {
    const upsert = lowerOne(`
      UPSERT CONCEPT ?exp {
        MATCH { id: :exp_id }
        UNSET STRUCTURAL { ("has_step", :wrong) ("involves", :bob) }
      }`).Kml.clauses[0].UpsertConcept
    assert.deepEqual(upsert.unset_structural, [
      { field: { Name: 'has_step' }, value: { Param: 'wrong' } },
      { field: { Name: 'involves' }, value: { Param: 'bob' } }
    ])

    const update = lowerOne(
      'UPDATE ?exp UNSET STRUCTURAL { ("has_step", :wrong) } WHERE { ?exp {id: :exp_id} }'
    ).Kml.clauses[0].Update
    assert.deepEqual(update.actions[0], {
      UnsetStructural: [{ field: { Name: 'has_step' }, value: { Param: 'wrong' } }]
    })

    // An empty block removes nothing and is almost certainly a mistake.
    assert.match(
      lowerThrows('UPDATE ?e UNSET STRUCTURAL {} WHERE { ?e {} }').message,
      /list at least one/
    )
  })

  test('record kinds keep their topology: structural mutation targets Concepts only', () => {
    // Spec §17.5 — citations, lineage and provenance topology are not
    // reachable through UPDATE, in either direction.
    for (const action of ['SET STRUCTURAL { ("evidence", :e) }', 'UNSET STRUCTURAL { ("evidence", :e) }']) {
      assert.match(
        lowerThrows(`UPDATE ?a ${action} WHERE { ?a ASSERTION {id: "A-1"} }`).message,
        /immutable payload/
      )
      assert.match(
        lowerThrows(`UPDATE ?ev ${action} WHERE { ?ev EVIDENCE {id: "E-1"} }`).message,
        /TRANSITION :old TO "corrected"/
      )
      assert.match(
        lowerThrows(`UPDATE ?act ${action} WHERE { ?act ACTIVITY {id: "X-1"} }`).message,
        /TRANSITION \.\.\. TO "completed"/
      )
      assert.match(
        lowerThrows(`UPDATE ?p ${action} WHERE { ?p (?s, "pred", ?o) }`).message,
        /no structural fields/
      )
    }
    // A Concept target, or a direct target whose kind is unknown statically, passes.
    lowerOne('UPDATE ?c UNSET STRUCTURAL { ("has_step", :s) } WHERE { ?c {type: "Experience"} }')
    lowerOne('UPDATE :exp UNSET STRUCTURAL { ("has_step", :s) }')
  })

  test('a direct-target UPDATE lowers with where_clauses = null, like the removal family', () => {
    const cmd = lowerOne('UPDATE :exp SET FACET "MnemonicState" {salience: 0.9}')
    const update = cmd.Kml.clauses[0].Update
    assert.deepEqual(update.target, { Param: 'exp' })
    assert.equal(update.where_clauses, null)
    assert.equal(update.limit, null)

    // The immutable-plane checks do not depend on a WHERE being present.
    assert.match(
      lowerThrows('UPDATE "C-1" SET ATTRIBUTES {_system: 1}').message,
      /_system/
    )
    // A guarding WHERE on a direct target is still lowered as written.
    const guarded = lowerOne('UPDATE "C-1" SET ATTRIBUTES {a: 1} WHERE { ?c {id: "C-1"} }')
    assert.equal(guarded.Kml.clauses[0].Update.where_clauses.length, 1)
  })

  test('an update expression may read only the target', () => {
    lowerOne(
      'UPDATE ?m SET FACET "F" {v: MUL(?m.v, :d)} WHERE { ?m {type: "T"} }'
    )
    const err = lowerThrows(
      'UPDATE ?m SET FACET "F" {v: MUL(?other.v, :d)} WHERE { ?m {type: "T"} }'
    )
    assert.match(err.message, /may read only the target \?m/)
  })

  test('update functions are arity-checked', () => {
    assert.match(
      lowerThrows('UPDATE ?m SET FIELDS {v: CLAMP(?m.v, 0)} WHERE { ?m {a: 1} }')
        .message,
      /takes 3 arguments, found 2/
    )
    assert.match(
      lowerThrows('UPDATE ?m SET FIELDS {v: SQRT(?m.v)} WHERE { ?m {a: 1} }').message,
      /not a KIP update function/
    )
  })

  test('the removal ladder lowers to distinct clauses', () => {
    assert.ok('Transition' in lowerOne('TRANSITION :t TO "archived"').Kml.clauses[0])
    assert.ok('Transition' in lowerOne('TRANSITION :t TO "tombstoned"').Kml.clauses[0])
    assert.ok('Purge' in lowerOne('PURGE :t CONFIRM "PURGE"').Kml.clauses[0])
    assert.ok(
      'SetRetention' in
        lowerOne('SET RETENTION :t {retention_class: "standard"}').Kml.clauses[0]
    )
  })

  test('PURGE PAYLOAD lowers without a reference policy slot (Spec §60.6)', () => {
    const clause = lowerOne('PURGE PAYLOAD :e CONFIRM "PURGE"').Kml.clauses[0]
    assert.ok('PurgePayload' in clause)
    assert.equal(clause.PurgePayload.confirm, 'PURGE')
    assert.equal('reference_policy' in clause.PurgePayload, false)
  })

  test('LIST DEPENDENTS lowers its root and depth', () => {
    const cmd = lowerOne('LIST DEPENDENTS :id DEPTH 2 LIMIT 100').Meta
    assert.equal(cmd.List.target, 'Dependents')
    assert.deepEqual(cmd.List.element, { Param: 'id' })
    assert.notEqual(cmd.List.depth, null)
    assert.notEqual(cmd.List.limit, null)
  })

  test('LIMIT lowers on every WHERE-scanning mutation', () => {
    const cases = [
      ['TRANSITION :t TO "archived" WHERE { ?x {a: 1} } LIMIT 200', 'Transition'],
      ['TRANSITION :t TO "tombstoned" WHERE { ?x {a: 1} } LIMIT :n', 'Transition'],
      ['PURGE :t WHERE { ?x {a: 1} } LIMIT 10 CONFIRM "PURGE"', 'Purge'],
      ['SET RETENTION :t {a: 1} WHERE { ?x {a: 1} } LIMIT 50', 'SetRetention'],
      ['TRANSITION :a TO "retracted" WHERE { ?a ASSERTION {b: 1} } LIMIT 5', 'Transition']
    ]
    for (const [source, tag] of cases) {
      const clause = lowerOne(source).Kml.clauses[0]
      assert.ok(tag in clause, source)
      assert.notEqual(clause[tag].limit, null, `limit lost for: ${source}`)
    }
  })

  test('an omitted LIMIT lowers to null, not to a default bound', () => {
    // A missing bound means "no bound"; inventing one would silently change
    // how much cognitive state a sweep touches.
    const clause = lowerOne('TRANSITION :t TO "archived" WHERE { ?x {a: 1} }').Kml.clauses[0]
    assert.equal(clause.Transition.limit, null)
  })

  test('a structural edge keeps its options', () => {
    const cmd = lowerOne(
      'CREATE CONCEPT ?e { SET STRUCTURAL { ("has_step", :s) {index: 0} } }'
    )
    const [edge] = cmd.Kml.clauses[0].CreateConcept.set_structural
    assert.deepEqual(edge.field, { Name: 'has_step' })
    assert.deepEqual(edge.value, { Param: 's' })
    assert.deepEqual(edge.options, { index: { Value: { Number: 0 } } })
  })

  test('a parameter nested inside a value keeps its binding', () => {
    // `data_value` admits a parameter at any depth, so a payload object is
    // not plain JSON — the hole has to survive lowering.
    const cmd = lowerOne(`CREATE EVIDENCE ?e {
      SET FIELDS {
        evidence_class: "tool_result",
        payload: { mode: "external", content_ref: :content_ref }
      }
    }`)
    const fields = Object.fromEntries(cmd.Kml.clauses[0].CreateEvidence.set_fields)
    assert.deepEqual(fields.payload, {
      Object: [
        ['mode', { Value: { String: 'external' } }],
        ['content_ref', { Param: 'content_ref' }]
      ]
    })
    // A wholly literal sibling still collapses to one plain value.
    assert.deepEqual(fields.evidence_class, { Value: { String: 'tool_result' } })
  })

  test('a fully literal object collapses instead of nesting', () => {
    const cmd = lowerOne('CREATE EVIDENCE ?e { SET FIELDS {a: {b: [1, 2]}} }')
    const fields = Object.fromEntries(cmd.Kml.clauses[0].CreateEvidence.set_fields)
    assert.deepEqual(fields.a, {
      Value: { Object: { b: { Array: [{ Number: 1 }, { Number: 2 }] } } }
    })
  })

  test('a schema symbol may be a parameter', () => {
    const cmd = lowerOne('CREATE CONCEPT ?c { TYPE :t SET FACET :f {a: 1} }')
    assert.deepEqual(cmd.Kml.clauses[0].CreateConcept.type, { Param: 't' })
    assert.deepEqual(cmd.Kml.clauses[0].CreateConcept.set_facets[0].facet, {
      Param: 'f'
    })
  })
})

describe('lower: META', () => {
  test('DESCRIBE targets lower to their tagged forms', () => {
    assert.deepEqual(lowerOne('DESCRIBE PROTOCOL').Meta.Describe, 'Protocol')
    assert.deepEqual(lowerOne('DESCRIBE SNAPSHOT AT TIME :t').Meta.Describe, {
      Snapshot: { as_of: null, at_time: { Param: 't' } }
    })
    assert.deepEqual(lowerOne('DESCRIBE TYPE :t').Meta.Describe, {
      Type: { Param: 't' }
    })
    assert.deepEqual(
      lowerOne('DESCRIBE TRANSACTION BY IDEMPOTENCY KEY :k').Meta.Describe,
      { TransactionByIdempotencyKey: { Param: 'k' } }
    )
  })

  test('SEARCH keeps every modifier distinct', () => {
    const cmd = lowerOne(
      'SEARCH EVIDENCE :term WITH TYPE :t MODE "hybrid" THRESHOLD 0.5 AS OF SEQ :s LIMIT 10'
    )
    assert.equal(cmd.Meta.Search.target, 'Evidence')
    assert.deepEqual(cmd.Meta.Search.mode, { Literal: { String: 'hybrid' } })
    assert.deepEqual(cmd.Meta.Search.as_of_seq, { Param: 's' })
  })

  test('EXPORT CAPSULE carries its selection and options', () => {
    const cmd = lowerOne(
      'EXPORT CAPSULE ?r WHERE { ?r {type: "T"} } WITH {closure: "referential"} AS OF SEQ :s'
    )
    assert.deepEqual(cmd.Meta.ExportCapsule.target, { Handle: 'r' })
    assert.deepEqual(cmd.Meta.ExportCapsule.options, {
      closure: { Value: { String: 'referential' } }
    })
    assert.deepEqual(cmd.Meta.ExportCapsule.as_of, { Seq: { Param: 's' } })
  })

  test('HISTORY and CHANGES lower to their two forms each', () => {
    assert.ok('Element' in lowerOne('HISTORY ELEMENT :id').Meta.History)
    assert.ok('Space' in lowerOne('HISTORY SPACE').Meta.History)
    assert.ok('Since' in lowerOne('CHANGES SINCE :c').Meta.Changes)
    assert.ok('AfterSeq' in lowerOne('CHANGES AFTER SEQ :s').Meta.Changes)
  })
})

describe('lower: what a literal can promise', () => {
  test('identity repair cannot be forged by writing the engine merge pointer', () => {
    assert.match(lowerThrows('UPDATE :c SET FIELDS {merged_into: :target}').message,/engine-maintained/)
  })
  test('JSON property names survive lowering as own data fields', () => {
    const cmd=lowerOne('CREATE CONCEPT ?c {TYPE "T" SET ATTRIBUTES {data: {"__proto__": {x: 1}}}}')
    const value=cmd.Kml.clauses[0].CreateConcept.set_attributes[0][1].Value.Object
    assert.ok(Object.hasOwn(value,'__proto__'))
    assert.equal(value.__proto__.Object.x.Number,1)
    assert.equal(Object.getPrototypeOf(value),Object.prototype)
    const query = lowerOne('FIND(?x) WHERE { ?x {"__proto__": :value} }')
    const matcher = query.Kql.where_clauses[0].Concept.matcher
    assert.ok(Object.hasOwn(matcher, '__proto__'))
    assert.deepEqual(matcher.__proto__, { Param: 'value' })
    assert.equal(Object.getPrototypeOf(matcher), Object.prototype)
  })

  test('duplicate decoded keys are rejected in literals, bound values and options', () => {
    for (const source of [
      'CREATE CONCEPT ?c { SET ATTRIBUTES {data: {a: 1, "\\u0061": 2}} }',
      'CREATE CONCEPT ?c { SET ATTRIBUTES {data: [{a: :first, a: :second}]} }',
      'FIND(?x) WHERE { ?x {} } WITH EPISTEMIC {purpose: "read", purpose: :other}',
      'FIND(?x) WHERE { ?x {"__proto__": 1, "__proto__": 2} }'
    ]) assert.match(lowerThrows(source).message, /duplicate object key/)
  })
  test('portable integer boundaries remain exact in the execution AST', () => {
    for (const n of ['9007199254740991', '-9007199254740991']) {
      const cmd = lowerOne(`ENSURE PROPOSITION (:s, "counter", ${n})`)
      assert.equal(cmd.Kml.clauses[0].EnsureProposition.object.Literal.Number, Number(n))
    }
    for (const n of ['9007199254740992', '9007199254740993', '-9007199254740992',
                     '18446744073709551615', '-9223372036854775808',
                     '9007199254740993.0', '9.007199254740993e15']) {
      assert.match(lowerThrows(`ENSURE PROPOSITION (:s, "counter", ${n})`).message, /outside the range/)
    }
  })

  test('finite fractional values keep binary64 semantics and normalize negative zero', () => {
    for (const [n, expected] of [['0.125', 0.125], ['1e-7', 1e-7], ['-0', 0]]) {
      const cmd = lowerOne(`ENSURE PROPOSITION (:s, "value", ${n})`)
      assert.equal(cmd.Kml.clauses[0].EnsureProposition.object.Literal.Number, expected)
    }
  })

  test('overflow and nonzero underflow fail without fabricating a value', () => {
    assert.match(lowerThrows('ENSURE PROPOSITION (:s, "value", 1e309)').message, /finite/)
    assert.match(lowerThrows('ENSURE PROPOSITION (:s, "value", 1e-400)').message, /underflows/)
    lowerOne('ENSURE PROPOSITION (:s, "value", 0e-400)')
  })

  test('the range applies to update expressions too', () => {
    assert.match(
      lowerThrows(
        'UPDATE :c SET ATTRIBUTES { n: ADD(?c.n, 18446744073709551616) }'
      ).message,
      /outside the range/
    )
  })

  test('a negated literal is checked before it is negated', () => {
    assert.match(
      lowerThrows(
        'CREATE CONCEPT ?c { TYPE "T" SET ATTRIBUTES { n: -18446744073709551616 } }'
      ).message,
      /outside the range/
    )
  })
})

describe('lower: EXPORT is bounded', () => {
  test('an empty selection is not a Capsule', () => {
    // A Capsule is a bounded excerpt. `WHERE { }` selects the whole Space,
    // which is not a smaller thing to hand somebody — it is the Brain,
    // exported by accident.
    assert.match(
      lowerThrows('EXPORT CAPSULE :out WHERE { }').message,
      /at least one selection pattern/
    )
  })

  test('one pattern is enough', () => {
    const cmd = lowerOne('EXPORT CAPSULE :out WHERE { ?c CONCEPT {} }')
    assert.equal(cmd.Meta.ExportCapsule.where_clauses.length, 1)
  })
})

describe('lower: UPSERT identity', () => {
  test('a stable identity is required, not optional', () => {
    // Without one, UPSERT would mean "create, always".
    assert.match(
      lowerThrows('UPSERT CONCEPT ?c { SET FIELDS {name: "Alice"} }').message,
      /stable identity/
    )
    assert.match(
      lowerThrows('UPSERT CONCEPT ?c { MATCH {} }').message,
      /stable identity/
    )
  })

  test('a name never identifies a Concept', () => {
    // Names are mutable grounding state with duplicates allowed, so "the
    // Concept named X" can silently address a different node over time.
    assert.match(
      lowerThrows('UPSERT CONCEPT ?c { MATCH {name: "Alice"} }').message,
      /stable identity/
    )
  })

  test('a variable names a set rather than an element', () => {
    assert.match(
      lowerThrows('UPSERT CONCEPT ?c { MATCH {id: ?anything} }').message,
      /stable identity/
    )
    assert.match(
      lowerThrows('UPSERT CONCEPT ?c { MATCH {key: ?v} }').message,
      /stable identity/
    )
  })

  test('a literal or a parameter identifies, and other fields may narrow', () => {
    assert.deepEqual(lowerOne('UPSERT CONCEPT ?c { MATCH {key: "person:alice"} }').Kml
      .clauses[0].UpsertConcept.match, { key: { Literal: { String: 'person:alice' } } })
    assert.deepEqual(lowerOne('UPSERT CONCEPT ?c { MATCH {id: :who} }').Kml
      .clauses[0].UpsertConcept.match, { id: { Param: 'who' } })
    // One valid identity is enough even when another field is a variable.
    lowerOne('UPSERT CONCEPT ?c { MATCH {id: ?x, key: "k"} }')
    lowerOne('UPSERT CONCEPT ?c { MATCH {id: "C-1", name: "Alice"} }')
  })
})

describe('lower: command boundaries', () => {
  test('a source holding two unrelated commands is not one command', () => {
    const { ast } = parse('DESCRIBE PRIMER\nDESCRIBE CAPABILITIES')
    assert.throws(() => lower(ast), /found several/)
  })

  test('lowerAll accepts a batch', () => {
    const { ast } = parse('DESCRIBE PRIMER\nDESCRIBE CAPABILITIES\nLIST TYPES')
    assert.equal(lowerAll(ast).length, 3)
  })

  test('an empty program is not a command', () => {
    const { ast } = parse('   // just a comment\n')
    assert.throws(() => lower(ast), /found none/)
  })
})

describe('version', () => {
  test('PARSER_VERSION tracks package.json', async () => {
    const pkg = JSON.parse(
      await readFile(new URL('../package.json', import.meta.url), 'utf8')
    )
    assert.equal(PARSER_VERSION, pkg.version)
  })

  test('the spec revision identifies the normative draft', () => {
    assert.equal(KIP_SPEC_REVISION, '2.0-draft')
  })
})

describe('TRANSITION lowering enforces the BY and finalize rules (Spec §52.5)', () => {
  test('superseded and corrected need BY; every other state refuses it', () => {
    assert.throws(() => lowerOne('TRANSITION :a TO "superseded"'), /names the replacing element with BY/)
    assert.throws(() => lowerOne('TRANSITION :e TO "corrected"'), /names the replacing element with BY/)
    assert.throws(() => lowerOne('TRANSITION :a TO "retracted" BY :b'), /takes no BY/)
    assert.ok('Transition' in lowerOne('TRANSITION :e TO "corrected" BY :new').Kml.clauses[0])
  })

  test('only an Activity state may finalize fields or topology', () => {
    assert.throws(
      () => lowerOne('TRANSITION :a TO "retracted" SET FIELDS {ended_at: :t}'),
      /only a pending Activity does/
    )
    const clause = lowerOne(
      'TRANSITION :act TO "completed" SET FIELDS {ended_at: :t} SET STRUCTURAL {("outputs", :o)}'
    ).Kml.clauses[0]
    assert.ok('Transition' in clause)
    assert.ok(clause.Transition.set_fields !== null)
    assert.ok(clause.Transition.set_structural !== null)
  })

  test('a parameter state defers the rules to the engine', () => {
    assert.ok('Transition' in lowerOne('TRANSITION :a TO :state').Kml.clauses[0])
  })
})

describe('lower: draft vocabulary and search patterns', () => {
  test('DEFINE lowers to one standalone Define clause', () => {
    const cmd = lowerOne('DEFINE PREDICATE "lives_in" {description: "home", functional: true}')
    assert.equal(cmd.Kml.explicit_transaction, false)
    assert.equal(cmd.Kml.clauses.length, 1)
    assert.deepEqual(cmd.Kml.clauses[0].Define.kind, 'Predicate')
    assert.deepEqual(cmd.Kml.clauses[0].Define.name, { Name: 'lives_in' })
    assert.deepEqual(cmd.Kml.clauses[0].Define.definition.functional, { Value: { Bool: true } })
    assert.equal(lowerOne('DEFINE CONCEPT TYPE "Place" {description: "p"}').Kml.clauses[0].Define.kind, 'ConceptType')
  })

  test('a Search Pattern lowers to a bounded Search where-clause', () => {
    const cmd = lowerOne('FIND(?x) WHERE { ?x SEARCH PROPOSITION :q WITH PREDICATE "lives_in" MODE "keyword" LIMIT 7 }')
    const search = cmd.Kql.where_clauses[0].Search
    assert.equal(search.variable, 'x')
    assert.equal(search.target, 'Proposition')
    assert.deepEqual(search.limit, { Literal: { Number: 7 } })
    assert.deepEqual(search.with_predicate, { Literal: { String: 'lives_in' } })
  })

  test('lower() rejects KQL-only Search, Belief, and Path patterns in raw KML/EXPORT WHERE and MATCH (B2)', () => {
    const rawInvalid = [
      ['UPDATE ?x SET ATTRIBUTES {a: 1} WHERE { ?x SEARCH CONCEPT :q LIMIT 5 }', /Search Pattern/],
      ['UPDATE ?x SET ATTRIBUTES {a: 1} WHERE { ?x {type: "Person"} OPTIONAL { ?y SEARCH CONCEPT :q LIMIT 5 } }', /Search Pattern/],
      ['PURGE ?x WHERE { ?x SEARCH CONCEPT :q LIMIT 5 } CONFIRM "PURGE"', /Search Pattern/],
      ['PURGE PAYLOAD ?x WHERE { ?x SEARCH EVIDENCE :q LIMIT 5 } CONFIRM "PURGE"', /Search Pattern/],
      ['TRANSITION ?x TO "archived" WHERE { ?x SEARCH CONCEPT :q LIMIT 5 }', /Search Pattern/],
      ['SET RETENTION ?x {retention_class: "short"} WHERE { ?x SEARCH CONCEPT :q LIMIT 5 }', /Search Pattern/],
      ['MERGE CONCEPT ?a INTO :b WHERE { ?a SEARCH CONCEPT :q LIMIT 5 }', /Search Pattern/],
      ['EXPORT CAPSULE :out WHERE { ?x SEARCH CONCEPT :q LIMIT 5 }', /Search Pattern/],
      ['UPDATE ?x SET ATTRIBUTES {a: 1} WHERE { ?x {type: "Person"} ?b BELIEF (?x, "lives_in", :paris) }', /BELIEF/],
      ['EXPORT CAPSULE :out WHERE { ?b BELIEF SLOT (:alice, "lives_in") }', /BELIEF SLOT/],
      ['UPDATE ?x SET ATTRIBUTES {a: 1} WHERE { (:a, "knows"{1,2}, ?x) }', /KQL traversal/],
      ['EXPORT CAPSULE :out WHERE { (:a, "knows"|"likes", ?x) }', /KQL traversal/],
      ['UPSERT CONCEPT ?c { MATCH { id: "1", rel: (:a, "knows"{1,2}, :b) } }', /KQL traversal/],
      ['ENSURE PROPOSITION ((:a, "knows"{1,2}, :b), "mentions", :c)', /KQL traversal/],
      ['ASSERT (:a, "mentions", (:b, "knows"|"likes", :c)) {by: :a, mode: "stated"}', /KQL traversal/]
    ]
    for (const [source, pattern] of rawInvalid) {
      // Lower directly on the parsed AST (even when parse() already logged errors)
      // so direct AST callers cannot bypass raw-WHERE restrictions.
      const { ast } = parse(source)
      assert.throws(() => lower(ast), pattern, source)
    }
  })
})
