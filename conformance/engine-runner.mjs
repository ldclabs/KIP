/** Runner for the executable engine suite (conformance/engine-suite/).
 *
 * A case is one KIP command sent as a single-operation request — or, for a
 * request-level contract, one `operations` batch — compared with one expected
 * result or error code. This is the same contract both reference
 * engines implement in their own harnesses; the runner reproduces their
 * flattening and normalization so any engine can be run from this repository.
 *
 * Adapter contract:
 *   describe()                       -> {kind: 'engine'|'model', name, version, capabilities, control_actions?}
 *   resetSpace({name, packages, principals}) -> fresh isolated Space with the Cognitive Memory
 *                                    Profile, fixture packages and optional host Grants active
 *   execute(request, options?)       -> the raw KIP response envelope (options?.principal names
 *                                    an authenticated host Principal from fixture.principals)
 *   recordExposures?({entries, principal?}) -> host-side exposure recording for exposure_log setup;
 *                                    required of an engine that advertises exposure_log
 *   elementIdTag?(string)            -> the id's kind tag ('C', 'P', ...) or null
 */
import { readFile, readdir } from 'node:fs/promises'

/** Engine truth rather than behaviour: dropped before comparison. */
const VOLATILE = new Set(['created_at', 'updated_at', 'authorization_view', 'created_tx', 'updated_tx',
  'tx_id', 'committed_at', 'valid_at', 'content_digest', 'score'])

const defaultTag = value => /^([A-Z])-[A-Za-z0-9_]+$/.exec(value)?.[1] ?? null

/** Ids become `C:<1>`, `P:<2>` ... in the order a sorted-key walk reaches them. */
export function normalize(value, tagOf = defaultTag, seen = new Map()) {
  if (typeof value === 'string') {
    const tag = tagOf(value)
    if (tag === null) return value
    if (!seen.has(value)) seen.set(value, `${tag}:<${seen.size + 1}>`)
    return seen.get(value)
  }
  if (Array.isArray(value)) return value.map(item => normalize(item, tagOf, seen))
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().filter(key => !VOLATILE.has(key))
      .map(key => [key, normalize(value[key], tagOf, seen)]))
  }
  return value
}

export function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`
  if (value !== null && typeof value === 'object')
    return `{${Object.keys(value).sort().map(k => `${JSON.stringify(k)}:${canonical(value[k])}`).join(',')}}`
  return JSON.stringify(value) ?? 'null'
}

function hasIdPlaceholder(value) {
  if (typeof value === 'string') return /^[A-Z]:<[1-9]\d*>$/.test(value)
  return value !== null && typeof value === 'object' && Object.values(value).some(hasIdPlaceholder)
}

export function requiresStableRowOrder(expected) {
  return Array.isArray(expected) && expected.length > 1 && expected.some(hasIdPlaceholder)
}

function checkResultOrder(expected, ordered) {
  if (ordered !== true && requiresStableRowOrder(expected))
    throw new FixtureSetupError('multi-row results with ID placeholders need a stable row order and ordered: true')
}

export function sameResult(actual, expected, ordered, tagOf = defaultTag) {
  checkResultOrder(expected, ordered)
  const left = normalize(actual, tagOf)
  if (!ordered && Array.isArray(left) && Array.isArray(expected)) {
    const sort = list => [...list].map(canonical).sort()
    return canonical(sort(left)) === canonical(sort(expected))
  }
  return canonical(left) === canonical(expected)
}

/** Partial object/array assertions for deployment-extensible META results. */
export function containsResult(actual, expected) {
  if (Array.isArray(expected)) return Array.isArray(actual) &&
    expected.every(item => actual.some(value => containsResult(value, item)))
  if (expected !== null && typeof expected === 'object') return actual !== null &&
    typeof actual === 'object' && !Array.isArray(actual) &&
    Object.entries(expected).every(([key, value]) => Object.hasOwn(actual, key) && containsResult(actual[key], value))
  return actual === expected
}

class FixtureSetupError extends Error {}

function captureResult(result, path) {
  if (path === '') return structuredClone(result)
  if (typeof path !== 'string' || !path.startsWith('/')) throw new FixtureSetupError('capture requires a JSON Pointer')
  let value = result
  for (const segment of path.slice(1).split('/')) {
    const key = segment.replace(/~1/g, '/').replace(/~0/g, '~')
    if (value === null || typeof value !== 'object' || !Object.hasOwn(value, key))
      throw new FixtureSetupError(`capture result is missing ${path}`)
    value = value[key]
  }
  return structuredClone(value)
}

/**
 * A request's answer: the top-level error, else the first operation error in
 * order, else the first result. For a one-command case that is its error or
 * its result; a batch case passes only when every operation succeeded.
 */
export function flatten(envelope, expectedCount) {
  if (envelope?.kip !== '2.0' || !Array.isArray(envelope.results)) throw new Error('invalid KIP response envelope')
  if (envelope.status === 'outcome_unknown') throw new Error('execution outcome_unknown')
  const { results, status } = envelope
  if (!envelope.error && (!results.length || (expectedCount !== undefined && results.length !== expectedCount))) {
    throw new Error(`expected ${expectedCount ?? 'at least one'} operation results, got ${results.length}`)
  }
  const failed = results.find(op => op?.error)
  const error = envelope.error ?? failed?.error
  if ((status === 'failed' || status === 'partial') && typeof error?.code === 'string' &&
      (envelope.error || ['failed', 'skipped', 'rolled_back'].includes(failed?.status))) {
    return { error: { code: error.code, message: error.message ?? '' } }
  }
  if (status !== 'succeeded' || error ||
      !results.every(op => op?.status === 'succeeded' || op?.status === 'no_effect')) {
    throw new Error('response did not establish success for every operation or return a KIP error')
  }
  return { result: results[0].result ?? null }
}

function buildOperation(spec, parameters = {}) {
  if (spec.control !== undefined) {
    return {
      language: spec.language ?? 'CONTROL',
      control: spec.control,
      ...(Object.keys(parameters).length ? { parameters } : {})
    }
  }
  if (spec.ast !== undefined) {
    return {
      ...(spec.language ? { language: spec.language } : {}),
      ast: spec.ast,
      parameters
    }
  }
  return {
    ...(spec.language ? { language: spec.language } : {}),
    command: spec.command,
    parameters
  }
}

const request = (command, parameters = {}, extra = {}) =>
  ({ kip: '2.0', operations: [{ command, parameters }], ...extra })

/**
 * A case's request: its one `command` / `ast` / `control`, or its `operations`
 * in order, each with the fixture's captured parameters under its own. The
 * envelope supplies the rest — for a batch, the `execution` block §75 requires.
 */
export function caseRequest(testCase, parameters = {}) {
  if (!testCase.operations) {
    return {
      kip: '2.0',
      operations: [buildOperation(testCase, { ...parameters, ...testCase.params })],
      ...(testCase.envelope ?? {})
    }
  }
  return {
    kip: '2.0',
    operations: testCase.operations.map(op => buildOperation(op, { ...parameters, ...op.params })),
    ...(testCase.envelope ?? {})
  }
}

export async function loadEngineSuite(directory = new URL('engine-suite/', import.meta.url)) {
  const files = (await readdir(directory)).filter(f => f.endsWith('.json') && f !== 'manifest.json').sort()
  return Promise.all(files.map(async file => JSON.parse(await readFile(new URL(file, directory), 'utf8'))))
}

function bindSetupScalar(value, parameters) {
  if (typeof value === 'string' && /^:[A-Za-z_][A-Za-z0-9_]*$/.test(value)) {
    const key = value.slice(1)
    if (!Object.hasOwn(parameters, key)) throw new FixtureSetupError(`unbound setup parameter ${value}`)
    return parameters[key]
  }
  return value
}

export async function runEngineSuite(adapter, fixtures) {
  const about = await adapter.describe()
  if (!['engine', 'model'].includes(about.kind)) throw new Error('adapter must disclose engine or model')
  const tagOf = adapter.elementIdTag?.bind(adapter) ?? defaultTag
  const capabilities = Array.isArray(about.capabilities) ? new Set(about.capabilities) : null
  const controlActions = Array.isArray(about.control_actions) ? new Set(about.control_actions) : null
  const tests = []
  let executed = 0
  fixturesLoop: for (const fixture of fixtures) {
    const parameters = Object.create(null)
    try {
      await adapter.resetSpace({
        name: fixture.name,
        packages: fixture.packages ?? [],
        principals: fixture.principals ?? []
      })
      for (const setup of fixture.setup ?? []) {
        if (typeof setup === 'object' && setup !== null && Array.isArray(setup.record_exposures)) {
          const entries = setup.record_exposures.map(entry => ({
            element_id: bindSetupScalar(entry.element_id, parameters),
            exposure: entry.exposure,
            snapshot_seq: bindSetupScalar(entry.snapshot_seq, parameters),
            ...(entry.decision_ref !== undefined ? { decision_ref: bindSetupScalar(entry.decision_ref, parameters) } : {}),
            ...(entry.recall_ref !== undefined ? { recall_ref: bindSetupScalar(entry.recall_ref, parameters) } : {})
          }))
          if (typeof adapter.recordExposures === 'function') {
            await adapter.recordExposures({ entries, principal: setup.principal })
          } else if (about.kind === 'engine' && (!capabilities || capabilities.has('exposure_log'))) {
            throw new FixtureSetupError('engine adapter advertising exposure_log must implement recordExposures')
          }
          continue
        }
        const step = typeof setup === 'string' ? { command: setup } : setup
        const execOpts = step.principal ? { principal: step.principal } : undefined
        const outcome = flatten(await adapter.execute(request(step.command, { ...parameters, ...step.params }), execOpts), 1)
        if (outcome.error) throw new FixtureSetupError(`setup failed with ${outcome.error.code}: ${outcome.error.message}`)
        // Capture raw read values, including the engine's actual basis. Never
        // normalize IDs or manufacture snapshot/authorization coordinates.
        for (const [name, path] of Object.entries(step.capture ?? {}))
          parameters[name] = captureResult(outcome.result, path)
      }
    } catch (error) {
      tests.push({ id: `${fixture.name}/setup`, status: 'HARNESS_ERROR', error: { code: 'AdapterError', message: error.message } })
      if (error instanceof FixtureSetupError) continue
      break
    }
    for (const testCase of fixture.cases) {
      const id = `${fixture.name}/${testCase.name}`
      const expect = testCase.expect ?? {}
      const required = Object.entries(testCase.envelope?.requires ?? {}).filter(([, value]) => value === true)
      const ops = testCase.operations ?? [testCase]
      const neededActions = ops.flatMap(op => typeof op.control?.action === 'string' ? [op.control.action] : [])
      const missingControlAction = neededActions.length > 0 && (
        (capabilities && !capabilities.has('control_operations')) ||
        (controlActions && neededActions.some(action => !controlActions.has(action)))
      )
      const missingCapability = Boolean(
        (capabilities && required.some(([name]) => !capabilities.has(name))) ||
        missingControlAction
      )
      const expectedError = expect.check_requires && missingCapability ? 'UnsupportedCapability' : expect.error
      const acceptedErrors = expectedError === undefined ? [] : [expectedError]
      let outcome, response
      try {
        checkResultOrder(expect.result, testCase.ordered)
        if (expect.check_requires && (!capabilities || !required.length))
          throw new FixtureSetupError('check_requires needs declared capabilities and a true request requirement')
        if (expect.alternative_errors !== undefined) {
          if (!expect.error || expect.check_requires || !Array.isArray(expect.alternative_errors) ||
              !expect.alternative_errors.every(code => typeof code === 'string' && code.length > 0))
            throw new FixtureSetupError('alternative_errors needs an expected error and a list of error codes')
          acceptedErrors.push(...expect.alternative_errors)
        }
        if (expect.result_contains_any !== undefined &&
            (!Array.isArray(expect.result_contains_any) || !expect.result_contains_any.length))
          throw new FixtureSetupError('result_contains_any needs a nonempty list of partial results')
        const req = caseRequest(testCase, parameters)
        const statuses = expect.operation_statuses
        if (statuses !== undefined && (!Array.isArray(statuses) || statuses.length !== req.operations.length ||
            statuses.some(s => s !== 'succeeded' && s !== 'no_effect') || expect.error !== undefined))
          throw new FixtureSetupError('operation_statuses needs one success status per operation and no expected error')
        executed++
        const execOpts = testCase.principal ? { principal: testCase.principal } : undefined
        response = await adapter.execute(req, execOpts)
        outcome = flatten(response, req.operations.length)
      } catch (error) {
        // A lost response may still have committed. An invalid case also stops the run.
        const code = error instanceof FixtureSetupError ? 'FixtureError' : 'AdapterError'
        tests.push({ id, status: 'HARNESS_ERROR', error: { code, message: error.message } })
        break fixturesLoop
      }
      if (outcome.error) {
        if (acceptedErrors.includes(outcome.error.code)) tests.push({ id, status: 'PASS' })
        else if (outcome.error.code === 'UnsupportedCapability' && missingCapability)
          tests.push({ id, status: 'SKIP_UNSUPPORTED', skip: { reason: 'unsupported_capability', message: outcome.error.message } })
        else tests.push({ id, status: 'FAIL', failures: [{ phase: 'assertion',
          message: `expected ${acceptedErrors.join(' or ') || 'a result'}, got ${outcome.error.code}: ${outcome.error.message}` }] })
        continue
      }
      if (expectedError !== undefined) {
        tests.push({ id, status: 'FAIL', failures: [{ phase: 'assertion', message: `expected ${expectedError}, got a result` }] })
        continue
      }
      if (expect.operation_statuses !== undefined) {
        const actual = response.results.map(op => op.status)
        if (actual.some((status, i) => status !== expect.operation_statuses[i])) {
          tests.push({ id, status: 'FAIL', failures: [{ phase: 'assertion',
            message: `expected operation statuses ${JSON.stringify(expect.operation_statuses)}, got ${JSON.stringify(actual)}` }] })
          continue
        }
      }
      const pass = (expect.result === undefined ||
        sameResult(outcome.result, expect.result, testCase.ordered === true, tagOf)) &&
        (expect.result_contains === undefined || containsResult(outcome.result, expect.result_contains)) &&
        (expect.result_contains_any === undefined || expect.result_contains_any.some(shape => containsResult(outcome.result, shape)))
      tests.push(pass ? { id, status: 'PASS' } : { id, status: 'FAIL', failures: [{ phase: 'assertion',
        message: `expected ${JSON.stringify(testCase.expect)}, got ${JSON.stringify(normalize(outcome.result, tagOf))}` }] })
    }
  }
  const summary = { pass: 0, fail: 0, skip_unsupported: 0, not_applicable: 0, harness_error: 0 }
  for (const result of tests) summary[result.status.toLowerCase()]++
  const cases = fixtures.reduce((n, f) => n + f.cases.length, 0)
  return {
    implementation: { name: `[${about.kind}] ${about.name}`, version: about.version, kip_version: '2.0-draft' },
    profiles_claimed: [], profiles: {}, summary, tests,
    overall_status: summary.fail || summary.harness_error || !summary.pass ? 'FAIL' : 'PASS',
    warnings: [{ code: 'EngineSuite', message: 'The engine suite is necessary evidence for a conformance level, not sufficient by itself; unsupported cases are listed, never counted as passes.' }],
    extensions: { 'kip.org/evidence': { critical: false, kind: about.kind, selected: cases, executed,
      // Fixtures no engine has verified yet (Specification Status): their passes are evidence, never prior verification.
      pending_engine: fixtures.filter(f => f.status === 'pending_engine').map(f => f.name) } }
  }
}
