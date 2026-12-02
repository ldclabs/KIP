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
  buildBeliefSlotQuery,
  HOT_PATH_TOOL_SCHEMAS
} from '../dist/index.js'

const root = new URL('../../../', import.meta.url)
const ajv = new Ajv2020({ strict: false, allErrors: true })
addFormats(ajv)
for (const file of await readdir(new URL('schemas/', root))) {
  if (file.endsWith('.json')) {
    ajv.addSchema(JSON.parse(await readFile(new URL('schemas/' + file, root), 'utf8')))
  }
}
const validateRequest = ajv.getSchema('urn:kip:2.0:schema:request')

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

  test('buildEntityBriefingQuery matches canonical entity-page KQL and validates as a KIP request', () => {
    const built = buildEntityBriefingQuery({
      entity_ref: 'C-alice',
      context_refs: ['C-work'],
      valid_at: '2026-09-10T00:00:00.000Z',
      as_of_seq: 42,
      limit: 20,
      cursor: 'cur-1',
      explanation: 'summary',
      op_id: 'brief-1'
    })

    const equivalentSource = `FIND(?p, ?belief.status, ?a)
    WHERE {
      ?p (:entity, ?predicate, ?object)
      UNION { ?p (?subject, ?predicate, :entity) }
      OPTIONAL { ?a ASSERTION {proposition: ?p} }
      ?belief BELIEF (?p)
    }
    AS OF SEQ :as_of_seq
    FOR TIME :valid_at
    WITH EPISTEMIC {policy: "kip:memory-default", purpose: "answer_user", context_refs: :contexts, explanation: "summary"}
    ORDER BY ?a.asserted_at DESC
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

  test('buildBeliefSlotQuery matches canonical BELIEF SLOT KQL and validates as a KIP request', () => {
    const built = buildBeliefSlotQuery({
      subject_ref: 'C-alice',
      predicate: 'lives_in',
      context_refs: ['C-work'],
      valid_at: '2026-09-10T00:00:00.000Z',
      explanation: 'ledger'
    })
    const lowered = lower(
      parse(`FIND(?slot)
        WHERE { ?slot BELIEF SLOT (:subject, "lives_in") }
        FOR TIME :valid_at
        WITH EPISTEMIC {policy: "kip:memory-default", purpose: "answer_user", context_refs: :contexts, explanation: "ledger"}`).ast
    )
    assert.deepEqual(built.ast, lowered)
    assert.deepEqual(built.parameters.subject, { id: 'C-alice' })
    assert.ok(validateRequest({ kip: '2.0', operations: [built] }))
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
