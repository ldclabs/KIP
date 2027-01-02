// Offline regression tests for the hooks, the MCP entry, the daemon manager and the installer.
// They run the real scripts against a mock Brain: no model, no anda_brain binary, no network.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import {
  chmodSync,
  closeSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  symlinkSync,
  unlinkSync,
  writeFileSync
} from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'

const PLUGIN = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const LIB = path.join(PLUGIN, 'hooks', 'lib.mjs')
const DAEMON = path.join(PLUGIN, 'scripts', 'brain-daemon.mjs')
const ROOT = mkdtempSync(path.join(os.tmpdir(), 'kip-hooks-test-'))
after(() => rmSync(ROOT, { recursive: true, force: true }))

for (const key of Object.keys(process.env)) if (key.startsWith('KIP_')) delete process.env[key]
process.env.PLUGIN_DATA = path.join(ROOT, 'default-data')
const lib = await import(pathToFileURL(LIB).href)
const daemon = await import(pathToFileURL(DAEMON).href)

const tmp = (name) => mkdtempSync(path.join(ROOT, `${name}-`))
const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'))
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function run(args, { env = {}, input = '' } = {}) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, args, {
      cwd: PLUGIN,
      env: { PATH: process.env.PATH, HOME: ROOT, KIP_NO_AUTOSTART: '1', KIP_HOOK_DEBUG: '1', ...env }
    })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (d) => (stdout += d))
    child.stderr.on('data', (d) => (stderr += d))
    child.on('close', (code) => resolve({ code, stdout, stderr }))
    child.stdin.end(input)
  })
}

/** A Brain that accepts everything unless a handler returns `{ http, body }`. */
async function mockBrain(handlers = {}) {
  const seen = { staged: [], observed: [], recalls: [] }
  let count = 0
  const receipt = (phase) => {
    const receipt_ref = `rcpt-${(count += 1)}`
    return { receipt: { receipt_ref }, progress: { receipt_ref, phase } }
  }
  const server = http.createServer((req, res) => {
    let raw = ''
    req.on('data', (d) => (raw += d))
    req.on('end', async () => {
      const body = raw ? JSON.parse(raw) : null
      const [, , space, ...rest] = req.url.split('/')
      const route = rest.join('/')
      let reply = await handlers[route.split('/').slice(0, 2).join('/')]?.(body, { space, route, seen })
      if (!reply && route === 'memory/sources') {
        seen.staged.push({ space, ...body })
        reply = { body: { result: { source_ref: `src-${seen.staged.length}` } } }
      } else if (!reply && route === 'memory' && body.operation === 'recall') {
        seen.recalls.push(body)
        reply = { body: { status: 'succeeded', result: { items: [], after: [], coverage: {} } } }
      } else if (!reply && route === 'memory') {
        seen.observed.push({ space, ...body })
        reply = { body: { status: 'pending', ...receipt('recorded') } }
      }
      reply ??= { body: { result: { concepts: 1, propositions: 0, conversations: 0 } } }
      res.writeHead(reply.http ?? 200, { 'content-type': 'application/json' })
      res.end(JSON.stringify(reply.body))
    })
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  server.unref() // a failed test must not keep the runner alive
  const close = () => {
    server.closeAllConnections()
    return new Promise((resolve) => server.close(resolve))
  }
  return { url: `http://127.0.0.1:${server.address().port}`, seen, receipt, close }
}

const refusal = (http, code) => ({
  http,
  body: { error: { data: { code, retry: { class: 'requires_different_input' } } } }
})

/** One conversation whose transcript grows turn by turn, at real times. */
function conversation(name, env) {
  const dir = tmp(name)
  const transcriptPath = path.join(dir, 'transcript.jsonl')
  const steps = []
  const say = (type, content) =>
    steps.push({
      step_index: steps.length,
      type,
      status: 'DONE',
      created_at: new Date().toISOString(),
      content
    })
  return {
    dir,
    say,
    turn: (text) => (say('USER_INPUT', text), say('PLANNER_RESPONSE', `answer to ${text}`)),
    stop: async (extra = {}) => {
      writeFileSync(transcriptPath, steps.map((s) => JSON.stringify(s)).join('\n') + '\n')
      const payload = { conversationId: name, workspacePaths: ['/w/app'], transcriptPath, ...extra }
      const res = await run([path.join(PLUGIN, 'hooks', 'stop-observe.mjs')], {
        env: { PLUGIN_DATA: dir, ...env },
        input: JSON.stringify(payload)
      })
      assert.equal(res.code, 0, res.stderr)
      assert.deepEqual(JSON.parse(res.stdout), { decision: 'allow' })
      return res
    },
    cursor: () => readJson(path.join(dir, 'cursors', `${name}.json`))
  }
}
const texts = (staged) => staged.map((s) => s.messages.map((m) => m.content[0].text))
const questions = (staged) => texts(staged).flat().filter((t) => !t.startsWith('answer'))

async function sessionStart(env, extra = {}) {
  const res = await run([path.join(PLUGIN, 'hooks', 'session-start.mjs')], {
    env,
    input: JSON.stringify({ conversationId: 'start', workspacePaths: ['/w/app'], ...extra })
  })
  assert.equal(res.code, 0, res.stderr)
  return JSON.parse(res.stdout).injectSteps?.[0].systemMessage.systemMessage ?? null
}

test('a workspace without a usable name never reaches another project’s Space', () => {
  const dataDir = tmp('routes')
  const hook = (conversationId, workspacePaths) => {
    const payload = { conversationId, workspacePaths, dataDir, cwd: PLUGIN }
    lib.recordWorkspaceRoute(dataDir, payload)
    return { hook: lib.deriveSpaceId(payload), tools: lib.deriveSpaceId({ dataDir, cwd: PLUGIN }) }
  }
  assert.deepEqual(hook('a', ['/w/secret-project']), {
    hook: 'agy_secret_project',
    tools: 'agy_secret_project'
  })
  const ids = ['/w/config', '/w/我的项目', '/w/另一个', '/x/config'].map((p) => hook(p, [p]))
  for (const { hook: id, tools } of ids) {
    assert.match(id, /^agy_(config_)?[0-9a-f]{10}$/)
    assert.equal(tools, id)
  }
  assert.equal(new Set(ids.map((r) => r.hook)).size, ids.length)
  for (const paths of [[], [os.homedir()], [PLUGIN]]) {
    assert.deepEqual(hook('none', paths), { hook: 'agy_default', tools: 'agy_default' })
  }
  assert.equal(hook('a', []).hook, 'agy_secret_project', 'a known conversation keeps its Space')
})

test('explicit Space settings are used exactly as given', () => {
  try {
    process.env.KIP_SPACE_ID = `${'a'.repeat(60)}_end`
    assert.equal(lib.deriveSpaceId({}), process.env.KIP_SPACE_ID)
    delete process.env.KIP_SPACE_ID
    process.env.KIP_MEMORY_URL = 'http://127.0.0.1:9/v1/team_space/memory/'
    const spaceId = lib.deriveSpaceId({ workspacePaths: ['/w/app'] })
    assert.equal(spaceId, 'team_space')
    assert.deepEqual(lib.resolveEndpoints(spaceId), {
      baseUrl: 'http://127.0.0.1:9',
      memoryUrl: 'http://127.0.0.1:9/v1/team_space/memory',
      sourcesUrl: 'http://127.0.0.1:9/v1/team_space/memory/sources',
      receiptsUrl: 'http://127.0.0.1:9/v1/team_space/memory/receipts',
      apiKey: undefined
    })
  } finally {
    delete process.env.KIP_SPACE_ID
    delete process.env.KIP_MEMORY_URL
  }
})

test('Stop captures a whole backlog in order, and only the tail of a conversation it joins late', async () => {
  const brain = await mockBrain()
  const env = { KIP_BRAIN_BASE_URL: brain.url }
  const chat = conversation('backlog', env)
  chat.turn('q1')
  await chat.stop()
  for (let n = 2; n <= 8; n++) chat.turn(`q${n}`)
  await chat.stop({ fullyIdle: false })
  assert.equal(brain.seen.staged.length, 1, 'a paused turn is not captured yet')
  await chat.stop()
  await chat.stop()
  assert.deepEqual(questions(brain.seen.staged), ['q1', 'q2', 'q3', 'q4', 'q5', 'q6', 'q7', 'q8'])
  assert.deepEqual(
    brain.seen.staged.map((s) => [s.order.ordinal, s.order.predecessor_receipts]),
    [[1, []], [2, ['rcpt-1']], [3, ['rcpt-2']], [4, ['rcpt-3']]]
  )
  const session = readJson(path.join(chat.dir, 'sessions', 'agy_app.json'))
  assert.deepEqual(session.outstanding, ['rcpt-1', 'rcpt-2', 'rcpt-3', 'rcpt-4'])

  brain.seen.staged.length = 0
  const late = conversation('late', env)
  for (let n = 1; n <= 12; n++) late.turn(`q${n}`)
  await late.stop()
  assert.deepEqual(questions(brain.seen.staged), ['q10', 'q11', 'q12'])
  await brain.close()
})

test('Stop starts a new chain when the previous receipt failed or is unknown', async () => {
  for (const kind of ['failed', 'unknown']) {
    let brain
    brain = await mockBrain({
      'memory/sources': (body) =>
        kind === 'unknown' && body.order.predecessor_receipts.includes('rcpt-1')
          ? refusal(404, 'NotFoundOrNotVisible')
          : undefined,
      memory: (body, { seen }) => {
        const source = seen.staged[Number(body.input.source_ref.slice(4)) - 1]
        return source.order.predecessor_receipts.includes('rcpt-1')
          ? { body: { status: 'failed', ...brain.receipt('failed') } }
          : undefined
      }
    })
    const chat = conversation(`chain-${kind}`, { KIP_BRAIN_BASE_URL: brain.url })
    for (const text of ['q1', 'q2', 'q3']) {
      chat.turn(text)
      await chat.stop()
      assert.equal(chat.cursor().lastStepIndex, (Number(text[1]) - 1) * 2 + 1)
    }
    const [, , third] = [...new Map(brain.seen.staged.map((s) => [s.order.ordinal, s])).values()]
    assert.equal(brain.seen.staged.at(-1), third)
    assert.equal(third.order.predecessor_receipts.length, 1, 'later turns are chained again')
    assert.notEqual(third.order.predecessor_receipts[0], 'rcpt-1')
    assert.equal(new Set(brain.seen.staged.map((s) => s.idempotency_key)).size, brain.seen.staged.length)
    await brain.close()
  }
})

test('Stop skips a batch the Brain will never take, but keeps one it may take later', async () => {
  let down = false
  const brain = await mockBrain({
    'memory/sources': (body) => {
      if (down) return { http: 503, body: { error: { message: 'closing' } } }
      return body.messages[0].content[0].text === 'huge' ? refusal(400, 'ResultLimitExceeded') : undefined
    }
  })
  const chat = conversation('refused', { KIP_BRAIN_BASE_URL: brain.url })
  chat.turn('huge')
  await chat.stop()
  chat.turn('q2')
  down = true
  await chat.stop()
  assert.equal(chat.cursor().lastStepIndex, 1, 'a temporary failure must not move the cursor')
  down = false
  await chat.stop()
  assert.deepEqual(questions(brain.seen.staged), ['q2'])
  await brain.close()
})

test('Stop leaves out the turn in which forget ran', async () => {
  const brain = await mockBrain()
  const env = { KIP_BRAIN_BASE_URL: brain.url }
  const chat = conversation('forget', env)
  chat.turn('call me at 555-0100')
  await chat.stop()
  await sleep(1100)
  chat.say('USER_INPUT', 'forget my number 555-0100')
  chat.say('USER_INPUT', 'and be quick')
  const forget = { name: 'forget', arguments: { target_ref: 'src-1', mode: 'semantic' } }
  await run([path.join(PLUGIN, 'hooks', 'mcp-entry.mjs')], {
    env: { PLUGIN_DATA: chat.dir, KIP_SPACE_ID: 'agy_app', ...env },
    input: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: forget }) + '\n'
  })
  chat.say('PLANNER_RESPONSE', 'Deleted 555-0100.')
  await sleep(5)
  chat.turn('what is next?')
  await chat.stop()
  assert.deepEqual(texts(brain.seen.staged), [
    ['call me at 555-0100', 'answer to call me at 555-0100'],
    ['what is next?', 'answer to what is next?']
  ])
  await brain.close()
})

test('SessionStart calls portable recall({ mode: "resume" }), shows attention first, and marks as read only what it showed', async () => {
  const items = Array.from({ length: 10 }, (_, i) => ({
    ref: `basis-1:${i}`,
    role: 'constraint',
    epistemic_status: i === 0 ? 'uncertain' : 'accepted',
    text: `Constraint: rule ${i + 1} ${'with a long reason '.repeat(9)}`
  }))
  let attention = []
  let sawPrivateReadonlyBackdoor = false
  const brain = await mockBrain({
    execute_kip_readonly: () => {
      sawPrivateReadonlyBackdoor = true
      return { http: 500, body: { error: { message: 'execute_kip_readonly must never be called' } } }
    },
    memory: (body, { seen }) => {
      seen.recalls.push(body)
      return {
        body: {
          status: 'succeeded',
          result: { summary: '', items, attention, attention_cursor: 'cursor-2', after: [], coverage: {} }
        }
      }
    }
  })
  const start = async () => {
    const dir = tmp('attention')
    const text = await sessionStart({ PLUGIN_DATA: dir, KIP_BRAIN_BASE_URL: brain.url })
    assert.ok(lib.estimateTokens(text) <= 420)
    return { text, cursor: readJson(path.join(dir, 'sessions', 'agy_app.json')).attention_cursor }
  }
  attention = [{ ref: 'C-90', kind: 'commitment_due', summary: 'rotate the signing key today' }]
  const all = await start()
  assert.equal(sawPrivateReadonlyBackdoor, false, 'SessionStart must never call private /execute_kip_readonly')
  assert.equal(brain.seen.recalls[0].input.mode, 'resume')
  assert.equal(brain.seen.recalls[0].input.query, undefined)
  assert.equal(brain.seen.recalls[0].input.target_ref, undefined)
  assert.match(all.text, /Attention:\n- rotate the signing key today \(C-90\)\nActive context:\n/)
  assert.match(all.text, /- \[constraint\|uncertain\] Constraint: rule 1 /)
  assert.match(all.text, /- \[constraint\] Constraint: rule 2 /)
  assert.equal(all.cursor, 'cursor-2')

  attention = Array.from({ length: 9 }, (_, i) => ({ ref: `C-9${i}`, summary: `due ${i} ${'details '.repeat(30)}` }))
  const some = await start()
  assert.equal(sawPrivateReadonlyBackdoor, false)
  assert.match(some.text, /\(\d more: call recall with mode "attention"\)\nActive context:\n/)
  assert.equal(some.cursor, undefined)
  await brain.close()
})

test('SessionStart injects nothing for an empty Space', async () => {
  const brain = await mockBrain({
    memory: () => ({
      body: {
        status: 'succeeded',
        result: { summary: 'Scoped resume briefing at snapshot 0.', items: [], attention: [], after: [], coverage: {} }
      }
    })
  })
  assert.equal(await sessionStart({ PLUGIN_DATA: tmp('empty'), KIP_BRAIN_BASE_URL: brain.url }), null)
  await brain.close()
})

test('SessionStart outwaits a pending receipt and asks for a budget its rules fit in', async () => {
  // Like anda_brain: it waits for receipts until the deadline, and refuses the recall when the
  // required constraints and commitments (up to 32 of each) do not fit the budget.
  const items = Array.from({ length: 64 }, (_, i) => ({
    ref: `basis-${'0'.repeat(32)}:${i}`,
    role: 'constraint',
    epistemic_status: 'accepted',
    text: `Constraint: rule ${i} ${'with a long reason '.repeat(9)}`
  }))
  const brain = await mockBrain({
    'memory/receipts': () => ({ body: { result: { progress: { phase: 'recorded' } } } }),
    memory: async (body, { seen }) => {
      seen.recalls.push(body)
      if (lib.estimateTokens(JSON.stringify(items)) > body.budget.max_output_tokens) {
        return { body: { status: 'failed', error: { code: 'ResultLimitExceeded' } } }
      }
      await sleep(body.budget.deadline_ms + 200)
      return { body: { status: 'pending', result: { summary: '', items, attention: [], after: [], coverage: {} } } }
    }
  })
  const dir = tmp('pending')
  mkdirSync(path.join(dir, 'sessions'), { recursive: true })
  writeFileSync(
    path.join(dir, 'sessions', 'agy_app.json'),
    JSON.stringify({ space_id: 'agy_app', scope: { context_refs: [] }, outstanding: ['rcpt-live'] })
  )
  assert.match(await sessionStart({ PLUGIN_DATA: dir, KIP_BRAIN_BASE_URL: brain.url }), /Constraint: rule 0 /)
  assert.equal(brain.seen.recalls.length, 1)
  await brain.close()
})

test('SessionStart reports failed writes once and stops waiting for them', async () => {
  const brain = await mockBrain({
    'memory/receipts': (_, { route }) => {
      if (route.endsWith('rcpt-gone')) return refusal(404, 'NotFoundOrNotVisible')
      return { body: { result: { progress: { phase: route.endsWith('rcpt-bad') ? 'failed' : 'recorded' } } } }
    }
  })
  const dir = tmp('receipts')
  const file = path.join(dir, 'sessions', 'agy_app.json')
  const scope = { context_refs: [] }
  mkdirSync(path.dirname(file), { recursive: true })
  const outstanding = ['rcpt-bad', 'rcpt-gone', 'rcpt-live']
  writeFileSync(file, JSON.stringify({ space_id: 'agy_app', scope, outstanding }))
  const env = { PLUGIN_DATA: dir, KIP_BRAIN_BASE_URL: brain.url }
  assert.match(await sessionStart(env), /Note: 2 earlier write\(s\) could not be processed/)
  assert.deepEqual(brain.seen.recalls[0].input.after, ['rcpt-live'])
  assert.deepEqual(readJson(file).outstanding, ['rcpt-live'])
  assert.equal(await sessionStart(env), null)
  await brain.close()
})

test('SessionStart recovers stale receipts when a reset Brain has not created the Space yet', async () => {
  let spaceCreated = false
  const brain = await mockBrain({
    '': (_, { space }) => {
      if (space === 'create_space') {
        spaceCreated = true
        return { body: { result: { space_id: 'agy_app' } } }
      }
      return undefined
    },
    info: () =>
      spaceCreated ? { body: { result: { concepts: 0 } } } : { http: 404, body: { error: { message: 'space not found' } } },
    'memory/receipts': () =>
      spaceCreated
        ? refusal(404, 'NotFoundOrNotVisible')
        : { http: 404, body: { error: { message: 'space not found' } } }
  })
  const dir = tmp('reset-space')
  const file = path.join(dir, 'sessions', 'agy_app.json')
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, JSON.stringify({ space_id: 'agy_app', scope: { context_refs: [] }, outstanding: ['rcpt-stale'] }))
  const env = { PLUGIN_DATA: dir, KIP_BRAIN_BASE_URL: brain.url }
  assert.match(await sessionStart(env), /Note: 1 earlier write\(s\) could not be processed/)
  assert.equal(spaceCreated, true)
  assert.deepEqual(brain.seen.recalls[0].input.after ?? [], [])
  assert.deepEqual(readJson(file).outstanding, [])
  await brain.close()
})

test('concurrent writers keep every receipt and never move the attention cursor back', async () => {
  const file = path.join(tmp('race'), 's.json')
  const code = `
    const { saveSessionDelta } = await import(${JSON.stringify(pathToFileURL(LIB).href)})
    const scope = { context_refs: [] }
    for (let i = 0; i < 10; i++) saveSessionDelta(${JSON.stringify(file)}, 's', scope,
      { scope, outstanding: [], attention_cursor: 'old' },
      { scope, outstanding: [process.argv[1] + i], attention_cursor: 'old' })`
  const scope = { context_refs: [] }
  lib.saveSessionDelta(file, 's', scope, { scope, outstanding: [] }, { scope, outstanding: [], attention_cursor: 'new' })
  // Hold the lock longer than the old 300ms retry cap to confirm writers keep waiting instead of
  // falling through unlocked and dropping a receipt under CI contention.
  const lockPath = `${file}.lock`
  const fd = openSync(lockPath, 'wx', 0o600)
  writeFileSync(fd, JSON.stringify({ pid: process.pid, ts: Date.now(), token: 'hold' }))
  let released = false
  const release = () => {
    if (released) return
    released = true
    try {
      closeSync(fd)
    } catch {}
    try {
      unlinkSync(lockPath)
    } catch {}
  }
  try {
    const pending = Promise.all(
      ['a', 'b', 'c', 'd'].map((id) => run(['--input-type=module', '-e', code, id]))
    )
    await sleep(400)
    assert.equal(readJson(file).outstanding.length, 0, 'writers must wait while the lock is held')
    release()
    const writers = await pending
    for (const res of writers) assert.equal(res.code, 0, res.stderr)
  } finally {
    release()
  }
  assert.equal(readJson(file).outstanding.length, 40)
  assert.equal(readJson(file).attention_cursor, 'new')
})

test('the MCP entry answers a ping during a tool call and survives a bad setting', async () => {
  const brain = await mockBrain({ memory: () => sleep(600) })
  const lines = (...messages) => messages.map((m) => JSON.stringify({ jsonrpc: '2.0', ...m }) + '\n').join('')
  const recall = { id: 1, method: 'tools/call', params: { name: 'recall', arguments: { query: 'x' } } }
  const entry = path.join(PLUGIN, 'hooks', 'mcp-entry.mjs')
  const busy = await run([entry], {
    env: { PLUGIN_DATA: tmp('mcp'), KIP_SPACE_ID: 's', KIP_BRAIN_BASE_URL: brain.url },
    input: lines(recall, { id: 2, method: 'ping' })
  })
  assert.deepEqual(busy.stdout.trim().split('\n').map((l) => JSON.parse(l).id), [2, 1])
  const broken = await run([entry], {
    env: { PLUGIN_DATA: tmp('mcp'), KIP_MEMORY_URL: 'not a url' },
    input: lines({ id: 3, method: 'tools/list' }, { id: 4, method: 'ping' })
  })
  assert.equal(broken.code, 0, broken.stderr)
  assert.deepEqual(broken.stdout.trim().split('\n').map((l) => JSON.parse(l).error.code), [-32603, -32603])
  await brain.close()
})

test('the daemon manager handles localhost, live logs, symlinks and a binary it cannot run', async () => {
  const dir = tmp('daemon')
  const { listenAddr } = daemon.resolveDaemonConfig({ dataDir: dir, baseUrl: 'http://localhost:8042' })
  assert.equal(listenAddr, '127.0.0.1:8042')

  const log = path.join(dir, 'daemon.log')
  const fd = openSync(log, 'a')
  writeFileSync(fd, 'x'.repeat(600))
  assert.equal(daemon.rotateLogsIfNeeded(log, 512), true)
  writeFileSync(fd, 'after')
  assert.equal(readFileSync(log, 'utf8'), 'after', 'an open log keeps receiving output')
  assert.equal(statSync(`${log}.1`).size, 600)

  const link = path.join(dir, 'plugin')
  symlinkSync(PLUGIN, link)
  const unused = await mockBrain()
  await unused.close()
  const env = { PLUGIN_DATA: dir, KIP_BRAIN_BASE_URL: unused.url }
  const status = await run([path.join(link, 'scripts', 'brain-daemon.mjs'), 'status'], { env })
  assert.equal(JSON.parse(status.stdout).status, 'stopped')

  const binary = path.join(dir, 'anda_brain')
  writeFileSync(binary, 'not a program')
  chmodSync(binary, 0o644)
  const autostart = { KIP_NO_AUTOSTART: '', KIP_AUTOSTART_FORCE: '1', ANDA_BRAIN_BIN: binary, MODEL_API_KEY: 'none' }
  assert.equal(await sessionStart({ ...env, ...autostart }), null)
})

test('the installer refuses to replace a directory that is not this plugin', async () => {
  // Run a copy: the source tree is one of the targets, and a broken guard would delete it.
  const repo = tmp('repo')
  const source = path.join(repo, 'plugin', 'kip-memory')
  cpSync(PLUGIN, source, { recursive: true })
  for (const dir of ['packages', 'skill']) symlinkSync(path.resolve(PLUGIN, '..', '..', dir), path.join(repo, dir))
  const install = (target) => run([path.join(source, 'scripts', 'install-local.mjs'), target])

  const foreign = tmp('foreign')
  writeFileSync(path.join(foreign, 'notes.txt'), 'keep me')
  for (const target of [foreign, source, path.join(source, 'hooks')]) {
    const before = readdirSync(target)
    const res = await install(target)
    assert.notEqual(res.code, 0)
    assert.match(res.stderr, /Refusing to replace/)
    assert.deepEqual(readdirSync(target), before)
  }
  const fresh = path.join(tmp('install'), 'kip-memory')
  for (const attempt of ['install', 'reinstall']) {
    const res = await install(fresh)
    assert.equal(res.code, 0, `${attempt}: ${res.stderr}`)
    assert.ok(existsSync(path.join(fresh, 'hooks', 'mcp-entry.mjs')))
  }
})
