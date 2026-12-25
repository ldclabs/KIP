import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import { describe, test } from 'node:test'
import Ajv2020 from 'ajv/dist/2020.js'
import addFormats from 'ajv-formats'
import {
  parse,
  lower,
  buildAssertOperation,
  buildEntityBriefingQuery,
  buildEntityStructureQuery,
  buildBeliefSlotQuery,
  buildUpsertConceptOperation,
  buildDefineOperation,
  HOT_PATH_TOOL_SCHEMAS
} from '../dist/index.js'
import { loadEngineSuite } from '../../../conformance/engine-runner.mjs'

const root = new URL('../../../', import.meta.url)
const ajv = new Ajv2020({ strict: false, allErrors: true })
addFormats(ajv)
for (const file of await readdir(new URL('schemas/', root))) {
  if (file.endsWith('.json')) {
    ajv.addSchema(JSON.parse(await readFile(new URL('schemas/' + file, root), 'utf8')))
  }
}
const validateRequest = ajv.getSchema('urn:kip:2.0:schema:request')
const validateExecAst = ajv.getSchema('urn:kip:2.0:schema:exec-ast')

function assertNoSchemaCombinators(node, path = '$') {
  if (!node || typeof node !== 'object') return
  if (Array.isArray(node)) {
    node.forEach((item, idx) => assertNoSchemaCombinators(item, `${path}[${idx}]`))
    return
  }
  for (const forbidden of ['oneOf', 'anyOf', 'allOf']) {
    assert.equal(
      Object.hasOwn(node, forbidden),
      false,
      `model-facing schema must not contain ${forbidden} at ${path}`
    )
  }
  for (const [key, value] of Object.entries(node)) {
    assertNoSchemaCombinators(value, `${path}.${key}`)
  }
}

describe('typed hot-path ExecAst builders', () => {
  test('HOT_PATH_TOOL_SCHEMAS stay flat with zero oneOf/anyOf/allOf combinators', () => {
    assertNoSchemaCombinators(HOT_PATH_TOOL_SCHEMAS)
    for (const [name, schema] of Object.entries(HOT_PATH_TOOL_SCHEMAS)) {
      const validate = ajv.compile(schema)
      assert.equal(typeof validate, 'function', name)
    }
  })

  test('buildAssertOperation matches lower(parse(ASSERT ...)) and validates as a KIP request', () => {
    const built = buildAssertOperation({
      subject_ref: 'C-alice',
      predicate: 'lives_in',
      object_ref: 'C-tokyo',
      asserted_by: 'C-alice',
      mode: 'stated',
      asserted_at: '2026-09-01T08:00:00.000Z',
      valid_time: { from: '2026-09-01T00:00:00.000Z' },
      context_refs: ['C-work'],
      evidence_refs: ['E-1', 'E-2'],
      client_key: 'assert:alice:tokyo',
      superseding_ref: 'A-old',
      op_id: 'op-1',
      idempotency_key: 'idem-1'
    })

    const equivalentSource = `ASSERT (:subject, "lives_in", :object_ref) {
      by: :asserted_by,
      mode: "stated",
      stance: "support",
      at: "2026-09-01T08:00:00.000Z",
      valid: :valid_time,
      context: :context_refs,
      evidence: [:evidence_0, :evidence_1],
      key: :client_key
    } SUPERSEDING :superseding`
    const lowered = lower(parse(equivalentSource).ast)
    assert.deepEqual(built.ast, lowered)
    assert.deepEqual(built.parameters, {
      subject: { id: 'C-alice' },
      asserted_by: 'C-alice',
      object_ref: { id: 'C-tokyo' },
      valid_time: { from: '2026-09-01T00:00:00.000Z' },
      context_refs: ['C-work'],
      evidence_0: 'E-1',
      evidence_1: 'E-2',
      client_key: 'assert:alice:tokyo',
      superseding: 'A-old'
    })

    const request = { kip: '2.0', operations: [built] }
    assert.ok(validateRequest(request), JSON.stringify(validateRequest.errors))
  })

  test('buildAssertOperation supports primitive literal objects and time bounds', () => {
    const built = buildAssertOperation({
      subject_ref: 'C-alice',
      predicate: 'timezone',
      object_literal: '+08:00',
      asserted_by: 'C-alice',
      mode: 'stated',
      confidence: 0.9,
      asserted_at: '2026-09-01T08:00:00.000Z',
      valid_time: { from: { earliest: '2026-08-01T00:00:00.000Z', latest: '2026-09-01T00:00:00.000Z' } }
    })
    const lowered = lower(
      parse(
        'ASSERT (:subject, "timezone", "+08:00") { by: :asserted_by, mode: "stated", confidence: 0.9, at: "2026-09-01T08:00:00.000Z", valid: :valid_time }'
      ).ast
    )
    assert.deepEqual(built.ast, lowered)
    assert.ok(validateRequest({ kip: '2.0', operations: [built] }))
  })

  test('buildAssertOperation rejects invalid inputs cleanly', () => {
    const base = {
      subject_ref: 'C-alice',
      predicate: 'timezone',
      object_literal: '+08:00',
      asserted_by: 'C-alice',
      mode: 'stated'
    }
    assert.throws(() => buildAssertOperation({ ...base, object_ref: 'C-tz' }), /exactly one/)
    assert.throws(() => buildAssertOperation({ ...base, object_literal: undefined }), /exactly one/)
    assert.throws(() => buildAssertOperation({ ...base, mode: 'guessed' }), RangeError)
    assert.throws(() => buildAssertOperation({ ...base, stance: 'maybe' }), RangeError)
    assert.throws(() => buildAssertOperation({ ...base, confidence: 1.5 }), RangeError)
    assert.throws(() => buildAssertOperation({ ...base, asserted_at: '2026-09-01' }), RangeError)
    assert.throws(
      () => buildAssertOperation({ ...base, valid_time: { from: {} } }),
      RangeError
    )
    const first = '2026-09-01T00:00:00.000Z'
    const second = '2026-09-02T00:00:00.000Z'
    for (const valid_time of [
      { from: first, until: first },
      { from: { earliest: second }, until: { latest: first } }
    ]) {
      assert.throws(() => buildAssertOperation({ ...base, valid_time }), /start before its end/)
    }
    assert.doesNotThrow(() => buildAssertOperation({
      ...base, valid_time: { from: { latest: second }, until: { earliest: first } }
    }))
    assert.throws(
      () =>
        buildAssertOperation({
          ...base,
          valid_time: { from: { earliest: '2026-09-02T00:00:00.000Z', latest: '2026-09-01T00:00:00.000Z' } }
        }),
      RangeError
    )
  })

  test('buildEntityBriefingQuery deduplicates Propositions and validates as a KIP request', () => {
    const built = buildEntityBriefingQuery({
      entity_ref: 'C-alice',
      context_refs: ['C-work'],
      valid_at: '2026-09-10T00:00:00.000Z',
      as_of_seq: 42,
      include_imported: true,
      limit: 20,
      cursor: 'cur-1',
      explanation: 'summary',
      op_id: 'brief-1'
    })

    const equivalentSource = `FIND(?p, ?belief)
    WHERE {
      ?p (:entity, ?predicate, ?object)
      UNION { ?p (?subject, ?predicate, :entity) }
      ?belief BELIEF (?p)
    }
    AS OF SEQ :as_of_seq
    FOR TIME :valid_at
    WITH EPISTEMIC {policy: "kip:memory-default", purpose: "answer_user", context_refs: :contexts, include_imported: true, explanation: "summary"}
    ORDER BY ?p._system.created_at DESC, ?p.id DESC
    LIMIT 20
    CURSOR :cursor`

    const lowered = lower(parse(equivalentSource).ast)
    assert.deepEqual(built.ast, lowered)
    assert.deepEqual(built.parameters, {
      entity: { id: 'C-alice' },
      contexts: ['C-work'],
      as_of_seq: 42,
      valid_at: '2026-09-10T00:00:00.000Z',
      cursor: 'cur-1'
    })
    assert.ok(validateRequest({ kip: '2.0', operations: [built] }))

    assert.throws(() => buildEntityBriefingQuery({ entity_ref: '' }), RangeError)
    assert.throws(() => buildEntityBriefingQuery({ entity_ref: 'C-1', limit: 0 }), RangeError)
    assert.throws(() => buildEntityBriefingQuery({ entity_ref: 'C-1', valid_at: 'bad' }), RangeError)
    assert.throws(() => buildEntityBriefingQuery({ entity_ref: 'C-1', as_of_seq: -1 }), RangeError)
  })

  test('buildEntityStructureQuery retrieves structural memory products linked to an entity', () => {
    const built = buildEntityStructureQuery({
      entity_ref: 'C-alice',
      as_of_seq: 10,
      limit: 15
    })
    const equivalentSource = `FIND(?record)
    WHERE {
      STRUCTURAL (?record, "committed_to", :entity)
      UNION { STRUCTURAL (?record, "owed_to", :entity) }
      UNION { STRUCTURAL (?record, "involves", :entity) }
      UNION { STRUCTURAL (?record, "mentions", :entity) }
      UNION { STRUCTURAL (?record, "about", :entity) }
      UNION { STRUCTURAL (?record, "watches", :entity) }
    }
    AS OF SEQ :as_of_seq
    ORDER BY ?record._system.updated_at DESC, ?record.id DESC
    LIMIT 15`
    assert.deepEqual(built.ast, lower(parse(equivalentSource).ast))
    assert.ok(validateRequest({ kip: '2.0', operations: [built] }))
  })

  test('buildBeliefSlotQuery supports optional partition and include_imported and validates as a KIP request', () => {
    const built = buildBeliefSlotQuery({
      subject_ref: 'C-alice',
      predicate: 'prefers',
      partition: 'color_scheme',
      context_refs: ['C-work'],
      valid_at: '2026-09-10T00:00:00.000Z',
      include_imported: false,
      explanation: 'ledger'
    })
    const lowered = lower(
      parse(`FIND(?slot)
        WHERE { ?slot BELIEF SLOT (:subject, "prefers", "color_scheme") }
        FOR TIME :valid_at
        WITH EPISTEMIC {policy: "kip:memory-default", purpose: "answer_user", context_refs: :contexts, include_imported: false, explanation: "ledger"}`).ast
    )
    assert.deepEqual(built.ast, lowered)
    assert.deepEqual(built.parameters.subject, { id: 'C-alice' })
    assert.ok(validateRequest({ kip: '2.0', operations: [built] }))
  })

  test('buildUpsertConceptOperation and buildDefineOperation validate against ExecAst and Request schemas', () => {
    const upsert = buildUpsertConceptOperation({
      type: 'Choice',
      key: 'color_scheme:dark',
      name: 'Dark mode',
      attributes: { kind: 'color_scheme' },
      structural: [{ field: 'about', target_ref: 'C-ui' }]
    })
    assert.ok(validateExecAst(upsert.ast), JSON.stringify(validateExecAst.errors))
    assert.ok(validateRequest({ kip: '2.0', operations: [upsert] }))

    const defPred = buildDefineOperation({
      kind: 'Predicate',
      name: 'mentors',
      description: 'Subject mentors object.',
      subject_types: ['Person'],
      object_types: ['Person'],
      functional: false
    })
    assert.deepEqual(
      defPred.ast,
      lower(
        parse(
          'DEFINE PREDICATE "mentors" { description: "Subject mentors object.", subject: {concept_types: ["Person"]}, object: {concept_types: ["Person"]}, functional: false }'
        ).ast
      )
    )
    assert.ok(validateRequest({ kip: '2.0', operations: [defPred] }))

    assert.throws(
      () =>
        buildDefineOperation({
          kind: 'Predicate',
          name: 'bad',
          description: 'conflict',
          object_types: ['Choice'],
          functional: true,
          functional_by: 'object_kind'
        }),
      /cannot be combined/
    )
  })

  test('kip-exec-ast.schema.json validates every lowered command in the engine conformance suite', async () => {
    const fixtures = await loadEngineSuite(new URL('conformance/engine-suite/', root))
    let checked = 0
    for (const fixture of fixtures) {
      const commands = [
        ...(fixture.setup ?? []).map((s) => (typeof s === 'string' ? s : s.command)),
        ...fixture.cases.flatMap((c) => c.operations?.map((o) => o.command) ?? [c.command])
      ].filter((cmd) => typeof cmd === 'string')
      for (const cmd of commands) {
        const parsed = parse(cmd)
        if (parsed.diagnostics.some((d) => d.severity === 'error')) continue
        let ast
        try {
          ast = lower(parsed.ast)
        } catch {
          continue
        }
        assert.ok(validateExecAst(ast), `${fixture.name}: ${cmd}\n${JSON.stringify(validateExecAst.errors)}`)
        checked++
      }
    }
    assert.ok(checked > 400)
  })

  test('hot-path builders name only symbols of the standard packages', async () => {
    const memory = JSON.parse(await readFile(new URL('profiles/cognitive-memory-2.0.0.schema.json', root), 'utf8'))
    const types = new Set(Object.keys(memory.definitions.concept_types))
    // Type names a model reads in a tool description must resolve in a standard Space.
    for (const field of ['type', 'attributes', 'key']) {
      const text = HOT_PATH_TOOL_SCHEMAS.upsert_concept.properties[field].description
      const named = [...text.matchAll(/"([A-Z][A-Za-z]+)"|for an? ([A-Z][A-Za-z]+)/g)].map(m => m[1] ?? m[2])
      for (const name of named) assert.ok(types.has(name), `${field}: ${name}`)
    }
    const fields = new Set(Object.keys(memory.definitions.structural_fields))
    const structural = buildEntityStructureQuery({ entity_ref: 'C-1' }).ast.Kql.where_clauses
      .map(clause => (clause.Union?.[0] ?? clause).Structural.field.Name)
    for (const name of structural) assert.ok(fields.has(name), name)
    // Memory Interface §4 lists exactly these links for the deterministic briefing.
    const contract = await readFile(new URL('KIP-2.0-Memory-Interface.md', root), 'utf8')
    const listed = contract.match(/linked to `target_ref` \(([^)]*)\)/)[1].match(/[a-z_]+/g)
    assert.deepEqual(structural, listed)
  })

  test('kip-exec-ast.schema.json keeps DEFINE standalone and PURGE confirmed', () => {
    const define = buildDefineOperation({ kind: 'ConceptType', name: 'Instrument', description: 'x' }).ast
    assert.ok(validateExecAst(define))
    const create = lower(parse('MUTATE { CREATE CONCEPT ?a { TYPE "Person" NAME "A" } }').ast)
    const mixed = structuredClone(create)
    mixed.Kml.clauses.push(define.Kml.clauses[0])
    assert.equal(validateExecAst(mixed), false)
    const inside = structuredClone(define)
    inside.Kml.explicit_transaction = true
    assert.equal(validateExecAst(inside), false)
    const purge = lower(parse('PURGE :x CONFIRM "PURGE"').ast)
    assert.ok(validateExecAst(purge))
    purge.Kml.clauses[0].Purge.confirm = ''
    assert.equal(validateExecAst(purge), false)
  })

  test('kip-request.schema.json accepts concise CONTROL operations and rejects mixed command/ast/control payloads', () => {
    const controlOps = [
      {
        language: 'CONTROL',
        control: { action: 'read_exposures', after_seq: 0, limit: 50 }
      },
      {
        language: 'CONTROL',
        control: { action: 'promote_draft', kind: 'PredicateType', from: 'kip://local/draft/mentors', to: 'kip://domains/general/mentors' }
      },
      {
        language: 'CONTROL',
        control: { action: 'set_quarantine', target_ref: { id: 'A-1' }, quarantined: true, reason: 'unverified import' }
      }
    ]
    for (const op of controlOps) {
      assert.ok(validateRequest({ kip: '2.0', operations: [op] }), JSON.stringify(validateRequest.errors))
    }
    assert.equal(
      validateRequest({
        kip: '2.0',
        operations: [{ language: 'KML', control: { action: 'read_exposures' } }]
      }),
      false
    )
    assert.equal(
      validateRequest({
        kip: '2.0',
        operations: [{ language: 'CONTROL', command: 'DESCRIBE PRIMER', control: { action: 'read_exposures' } }]
      }),
      false
    )
  })

  test('briefing and slot builders advertise and accept only §49.1 explanation levels', () => {
    for (const [build, input, schema] of [
      [buildEntityBriefingQuery, { entity_ref: 'C-1' }, HOT_PATH_TOOL_SCHEMAS.entity_briefing],
      [buildBeliefSlotQuery, { subject_ref: 'C-1', predicate: 'lives_in' }, HOT_PATH_TOOL_SCHEMAS.belief_slot]
    ]) {
      assert.deepEqual(schema.properties.explanation.enum, ['none', 'summary', 'ledger'])
      assert.throws(() => build({ ...input, explanation: 'full' }), /explanation/)
    }
  })
})
