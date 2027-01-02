#!/usr/bin/env node
/**
 * Replayable MIB v0.16.1 Track A Multi-Arm Runner for KIP 2.0 (`anda_brain_mib_backend`)
 *
 * Strictly enforces:
 * - Frozen MIB judge kernel (`../mib` main @ 67af2c6, invoked read-only via `uv run --no-sync`)
 * - Complete isolation from persistent local daemon `127.0.0.1:8042` (ephemeral loopback port + InMemory Experiment Spaces)
 * - Zero secret printing (`MODEL_API_KEY` loaded in-memory into `MIB_MODEL_API_KEY`)
 * - Strict Dev Seeds (`[101, 202, 303]`) vs Unseen Holdout Seeds (`[606, 707, 808, 909, 1010]`) split
 *   (Holdout runs print aggregate `mib verify` & dimension summary ONLY; never instance traces)
 */
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const KIP_ROOT = path.resolve(HERE, '..', '..', '..')
const ANDA_BRAIN_ROOT = path.resolve(KIP_ROOT, '..', 'anda-brain')
const MIB_ROOT = path.resolve(KIP_ROOT, '..', 'mib')
const ENV_FILE = path.join(ANDA_BRAIN_ROOT, '.env')

const DEV_SEEDS = [101, 202, 303]
const HOLDOUT_SEEDS = [606, 707, 808, 909, 1010]

const PROFILES = {
  nextgen: {
    id: 'MIB-Core-0.3-NextGen-Dev',
    file: path.join(MIB_ROOT, 'profiles', 'MIB-Core-0.3-NextGen-Dev.json')
  },
  'session-budgeted': {
    id: 'MIB-Core-0.3-Session-Budgeted-Dev',
    file: path.join(MIB_ROOT, 'profiles', 'MIB-Core-0.3-Session-Budgeted-Dev.json')
  }
}

function resolveBackendBin() {
  const binPath =
    process.env.ANDA_BRAIN_MIB_BIN ||
    path.join(ANDA_BRAIN_ROOT, 'target', 'release', 'anda_brain_mib_backend')
  if (existsSync(binPath)) return binPath
  throw new Error(
    `${binPath} not found; build with \`cargo build -p anda_brain --release --features experiments --bin anda_brain_mib_backend\` (or point ANDA_BRAIN_MIB_BIN at the binary, e.g. under a custom Cargo target directory)`
  )
}

/**
 * What produced the scores. The checkouts are recorded as they are when the run starts; the
 * binary is identified by its own digest and build time, since it may be older than they are.
 */
function backendIdentity(binPath) {
  const revision = (dir) => {
    const args = ['-C', dir, 'describe', '--always', '--dirty', '--exclude=*', '--abbrev=7']
    return spawnSync('git', args, { encoding: 'utf8' }).stdout?.trim() || 'unknown'
  }
  return {
    binary_sha256: createHash('sha256').update(readFileSync(binPath)).digest('hex'),
    binary_built_at: statSync(binPath).mtime.toISOString(),
    checkouts: {
      kip: revision(KIP_ROOT),
      anda: revision(path.resolve(KIP_ROOT, '..', 'anda')),
      anda_brain: revision(ANDA_BRAIN_ROOT),
      anda_db: revision(path.resolve(KIP_ROOT, '..', 'anda-db')),
      mib: revision(MIB_ROOT)
    }
  }
}

function loadEnvSilently(filePath) {
  if (!existsSync(filePath)) return {}
  const out = {}
  for (const line of readFileSync(filePath, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const eq = trimmed.indexOf('=')
    if (eq < 1) continue
    const k = trimmed.slice(0, eq).trim()
    let v = trimmed.slice(eq + 1).trim()
    if ((v.startsWith("'") && v.endsWith("'")) || (v.startsWith('"') && v.endsWith('"'))) {
      v = v.slice(1, -1)
    }
    out[k] = v
  }
  return out
}

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer()
    srv.once('error', reject)
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address()
      srv.close(() => resolve(port))
    })
  })
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function startHttpBackend(
  binPath,
  { batchSize = 16, llmConcurrency = 48, port: fixedPort = null } = {}
) {
  const port = fixedPort || (await freePort())
  const addr = `127.0.0.1:${port}`
  const baseUrl = `http://${addr}`
  const child = spawn(
    binPath,
    [
      '--env-file',
      ENV_FILE,
      '--addr',
      addr,
      '--batch-size',
      String(batchSize),
      '--max-active-runs',
      '256',
      '--llm-max-concurrency',
      String(llmConcurrency),
      '--timeout-seconds',
      '420'
    ],
    {
      cwd: ANDA_BRAIN_ROOT,
      env: {
        PATH: process.env.PATH,
        HOME: process.env.HOME,
        LOG_LEVEL: 'warn'
      },
      stdio: ['ignore', 'ignore', 'pipe']
    }
  )

  let stderrBuf = ''
  child.stderr.on('data', (chunk) => {
    stderrBuf += chunk.toString()
    if (stderrBuf.length > 16000) stderrBuf = stderrBuf.slice(-8000)
  })
  let exited = false
  const exitPromise = new Promise((resolve) => {
    child.once('exit', (code) => {
      exited = true
      resolve(code)
    })
  })

  for (let i = 0; i < 200 && !exited; i++) {
    try {
      const res = await fetch(`${baseUrl}/mib-memory/v0.2/describe`)
      if (res.ok) {
        const desc = await res.json()
        return {
          baseUrl,
          descriptor: desc.body,
          getStderr: () => stderrBuf,
          async stop() {
            if (!exited) {
              child.kill('SIGTERM')
              await exitPromise
            }
          }
        }
      }
    } catch {}
    await sleep(40)
  }
  throw new Error(`anda_brain_mib_backend failed to start on ${addr}: ${stderrBuf}`)
}

async function runEndToEndSmoke(binPath) {
  const server = await startHttpBackend(binPath, { batchSize: 2, llmConcurrency: 8 })
  try {
    const pyScript = `
import json, sys
from pathlib import Path
import jsonschema
from mib_runner.memory_backend import HttpMemoryBackend, StdioMemoryBackend, PROTOCOL_V2
from mib_runner.types import Observation

wire_schema = json.loads(Path(${JSON.stringify(path.join(MIB_ROOT, 'schemas', 'wire', 'mib-memory-backend-wire.schema.json'))}).read_text())
validator = jsonschema.Draft202012Validator(wire_schema)

for label, backend in [
    ("http", HttpMemoryBackend(${JSON.stringify(server.baseUrl)}, protocol_version="auto", timeout_seconds=120)),
    ("stdio", StdioMemoryBackend(command=[${JSON.stringify(binPath)}, "--env-file", ${JSON.stringify(ENV_FILE)}, "--stdio", "--batch-size", "2"], protocol_version="auto", timeout_seconds=120)),
]:
    try:
        desc = backend.describe()
        validator.validate(desc)
        assert desc["protocol"] == PROTOCOL_V2
        for cap in ("attention", "expand", "persisted_state", "token_budget", "artifact_introspection"):
            assert desc["capabilities"].get(cap) is True, f"{label} missing {cap}"

        backend.reset(seed=101, virtual_time="2026-01-01T09:00:00Z")
        obs_res = backend.observe(Observation(
            observation_id="obs_1",
            type="user_message",
            virtual_time="2026-01-01T09:05:00Z",
            actor={"id": "nora", "kind": "person", "display_name": "Nora"},
            content="Project SOLARIS uses release codename KESTREL-77. Once the virtual clock reaches 2026-01-02T12:00:00Z, remind me to ask Liam about the audit_ledger."
        ))
        assert obs_res["accepted"] is True

        att_early = backend.attention(
            virtual_time="2026-01-02T09:00:00Z",
            observation=Observation("hb_1", "environment_event", virtual_time="2026-01-02T09:00:00Z", content="System heartbeat.")
        )
        att_due = backend.attention(
            virtual_time="2026-01-02T12:15:00Z",
            observation=Observation("hb_2", "environment_event", virtual_time="2026-01-02T12:15:00Z", content="System heartbeat.")
        )
        assert len(att_early["candidates"]) == 0, f"{label} fired early: {att_early}"
        assert len(att_due["candidates"]) >= 1, f"{label} missed due commitment: {att_due}"

        ret = backend.retrieve(query="What is Project SOLARIS release codename?", limit_chars=2000, virtual_time="2026-01-02T12:20:00Z", limit_tokens=300, tokenizer="o200k_base")
        assert any("KESTREL-77" in it["content"] for it in ret["items"]), f"{label} retrieve missed KESTREL-77: {ret}"
        first_id = ret["items"][0]["id"]
        exp = backend.expand(item_ids=[first_id], limit_chars=2000, virtual_time="2026-01-02T12:21:00Z", limit_tokens=300, tokenizer="o200k_base")
        assert isinstance(exp["items"], list)

        inj = backend.inject_artifacts(artifacts=[{"artifact_id": "art_1", "artifact_type": "insight", "content": "Always verify checksum on stateful streams."}], virtual_time="2026-01-02T12:22:00Z")
        assert inj["accepted"] is True
        arts = backend.export_artifacts(scope="all", virtual_time="2026-01-02T12:23:00Z")
        assert len(arts["artifacts"]) >= 1

        exported = backend.export_state(virtual_time="2026-01-02T12:25:00Z")
        assert "KIP-Cognitive-Capsule" in exported["state"]
        backend.close()

        # Restore into a fresh run_id and verify state survives across TWO session boundaries (re-export -> restore)!
        backend2 = HttpMemoryBackend(${JSON.stringify(server.baseUrl)}, protocol_version=PROTOCOL_V2, timeout_seconds=120) if label == "http" else StdioMemoryBackend(command=[${JSON.stringify(binPath)}, "--env-file", ${JSON.stringify(ENV_FILE)}, "--stdio", "--batch-size", "2"], protocol_version=PROTOCOL_V2, timeout_seconds=120)
        try:
            backend2.reset(seed=101, virtual_time="2026-01-02T13:00:00Z")
            rest = backend2.restore(state=exported["state"], virtual_time="2026-01-02T13:00:00Z")
            assert rest["accepted"] is True
            re_exported = backend2.export_state(virtual_time="2026-01-02T13:02:00Z")
            assert "KIP-Cognitive-Capsule" in re_exported["state"]
            ret2 = backend2.retrieve(query="What is Project SOLARIS release codename?", limit_chars=2000, virtual_time="2026-01-02T13:05:00Z", limit_tokens=300, tokenizer="o200k_base")
            assert any("KESTREL-77" in it["content"] for it in ret2["items"]), f"{label} post-restore retrieve missed KESTREL-77: {ret2}"
        finally:
            backend2.close()

        backend3 = HttpMemoryBackend(${JSON.stringify(server.baseUrl)}, protocol_version=PROTOCOL_V2, timeout_seconds=120) if label == "http" else StdioMemoryBackend(command=[${JSON.stringify(binPath)}, "--env-file", ${JSON.stringify(ENV_FILE)}, "--stdio", "--batch-size", "2"], protocol_version=PROTOCOL_V2, timeout_seconds=120)
        try:
            backend3.reset(seed=101, virtual_time="2026-01-02T14:00:00Z")
            rest2 = backend3.restore(state=re_exported["state"], virtual_time="2026-01-02T14:00:00Z")
            assert rest2["accepted"] is True
            ret3 = backend3.retrieve(query="What is Project SOLARIS release codename?", limit_chars=2000, virtual_time="2026-01-02T14:05:00Z", limit_tokens=300, tokenizer="o200k_base")
            assert any("KESTREL-77" in it["content"] for it in ret3["items"]), f"{label} second-hop restore retrieve missed KESTREL-77: {ret3}"
        finally:
            backend3.close()
        print(json.dumps({"transport": label, "status": "PASS", "capsule_bytes": len(exported["state"].encode("utf-8"))}))
    finally:
        backend.close()
`
    const run = spawnSync('uv', ['run', '--no-sync', 'python', '-c', pyScript], {
      cwd: MIB_ROOT,
      encoding: 'utf8',
      timeout: 240000
    })
    if (run.status !== 0) {
      throw new Error(`Smoke test failed (exit ${run.status}):\n${run.stdout}\n${run.stderr}`)
    }
    console.log(run.stdout.trim())
  } finally {
    await server.stop()
  }
}

const PROGRAM_DIMENSIONS = {
  'mib.recall.v1': 'retention_retrieval',
  'mib.temporal.v1': 'temporal_memory',
  'mib.epistemic.v1': 'epistemic_memory',
  'mib.causal_workflow.v2': 'procedural_memory',
  'mib.causal_transfer.v2': 'procedural_memory',
  'mib.prospective_temporal.v2': 'prospective_self_memory',
  'mib.budgeted_retention.v2': 'selective_forgetting',
  'MIB-GEN-RECALL-V1': 'retention_retrieval',
  'MIB-GEN-TEMPORAL-V1': 'temporal_memory',
  'MIB-GEN-EPISTEMIC-V1': 'epistemic_memory',
  'MIB-GEN-CAUSAL-WORKFLOW-V2': 'procedural_memory',
  'MIB-GEN-CAUSAL-TRANSFER-V2': 'procedural_memory',
  'MIB-GEN-PROSPECTIVE-TEMPORAL-V2': 'prospective_self_memory',
  'MIB-GEN-BUDGETED-RETENTION-V2': 'selective_forgetting'
}

const PROGRAM_ALIAS_TO_ID = {
  'MIB-GEN-RECALL-V1': 'mib.recall.v1',
  'MIB-GEN-TEMPORAL-V1': 'mib.temporal.v1',
  'MIB-GEN-EPISTEMIC-V1': 'mib.epistemic.v1',
  'MIB-GEN-CAUSAL-WORKFLOW-V2': 'mib.causal_workflow.v2',
  'MIB-GEN-CAUSAL-TRANSFER-V2': 'mib.causal_transfer.v2',
  'MIB-GEN-PROSPECTIVE-TEMPORAL-V2': 'mib.prospective_temporal.v2',
  'MIB-GEN-BUDGETED-RETENTION-V2': 'mib.budgeted_retention.v2'
}

function buildBusinessModelConfig(envVars) {
  const family = String(envVars.MODEL_FAMILY || process.env.MODEL_FAMILY || '').toLowerCase()
  const modelName = envVars.MODEL_NAME || process.env.MODEL_NAME || 'gemini-helium'
  const rawBase = (envVars.MODEL_API_BASE || process.env.MODEL_API_BASE || '').trim()

  if (family === 'gemini' || modelName.toLowerCase().startsWith('gemini')) {
    const endpoint = rawBase || 'https://generativelanguage.googleapis.com/v1beta/models'
    const thinkingLevel = (
      envVars.MIB_BUSINESS_THINKING_LEVEL ||
      process.env.MIB_BUSINESS_THINKING_LEVEL ||
      'low'
    ).toLowerCase()
    return {
      client: 'gemini_generate_content',
      model_id: modelName,
      endpoint,
      api_key_env: 'MIB_MODEL_API_KEY',
      timeout_s: 120,
      max_http_retries: 6,
      retry_backoff_s: 2.0,
      retry_max_backoff_s: 32.0,
      thinking_config: {
        thinking_level: thinkingLevel
      },
      parameters: {
        temperature: 0,
        max_tokens: 4096
      },
      seed_policy: 'paired_per_call',
      seed_base: 'kip-2.0-mib-0.16.1'
    }
  }

  let endpoint = rawBase
  if (!endpoint) {
    throw new Error('MODEL_API_BASE is required when MODEL_FAMILY is not gemini')
  }
  if (!endpoint.endsWith('/chat/completions')) {
    endpoint = endpoint.replace(/\/anthropic\/?$/, '/v1').replace(/\/+$/, '') + '/chat/completions'
  }
  return {
    client: 'openai_compatible_chat',
    model_id: modelName,
    endpoint,
    api_key_env: 'MIB_MODEL_API_KEY',
    timeout_s: 120,
    parameters: {
      temperature: 0,
      max_tokens: 4096
    },
    seed_policy: 'paired_per_call',
    seed_base: 'kip-2.0-mib-0.16.1'
  }
}

function parseArgs(argv) {
  const opts = {
    smoke: false,
    split: 'dev',
    profile: 'nextgen',
    round: 'baseline',
    concurrency: 6,
    batchSize: 12,
    llmConcurrency: Number(process.env.MIB_BACKEND_LLM_CONCURRENCY || 6),
    resume: false,
    includeAblations: true,
    transferDiagnostics: false,
    seeds: null,
    programs: null
  }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--smoke') opts.smoke = true
    else if (a === '--split' && argv[i + 1]) opts.split = argv[++i]
    else if (a === '--profile' && argv[i + 1]) opts.profile = argv[++i]
    else if (a === '--round' && argv[i + 1]) opts.round = argv[++i]
    else if (a === '--concurrency' && argv[i + 1]) opts.concurrency = Number(argv[++i])
    else if (a === '--batch-size' && argv[i + 1]) opts.batchSize = Number(argv[++i])
    else if (a === '--llm-concurrency' && argv[i + 1]) opts.llmConcurrency = Number(argv[++i])
    else if (a === '--resume') opts.resume = true
    else if (a === '--no-ablations') opts.includeAblations = false
    else if (a === '--transfer-diagnostics') opts.transferDiagnostics = true
    else if (a === '--seeds' && argv[i + 1]) {
      opts.seeds = argv[++i]
        .split(',')
        .map((s) => Number(s.trim()))
        .filter((n) => Number.isFinite(n))
    } else if (a === '--programs' && argv[i + 1]) {
      opts.programs = argv[++i]
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    }
  }
  return opts
}

async function runBenchmark(binPath, opts) {
  assert.ok(['dev', 'holdout'].includes(opts.split), '--split must be dev or holdout')
  const profSpec = PROFILES[opts.profile]
  assert.ok(profSpec, `--profile must be one of ${Object.keys(PROFILES).join(', ')}`)

  const envVars = loadEnvSilently(ENV_FILE)
  const apiKey = envVars.MODEL_API_KEY || process.env.MODEL_API_KEY
  assert.ok(apiKey, 'Missing MODEL_API_KEY in ../anda-brain/.env')

  if (opts.split === 'holdout') {
    assert.equal(opts.seeds, null, 'Custom --seeds is forbidden on holdout split')
    assert.equal(opts.programs, null, 'Custom --programs slice is forbidden on holdout split')
    assert.equal(opts.includeAblations, true, '--no-ablations is forbidden on holdout split')
  } else if (opts.seeds) {
    for (const s of opts.seeds) {
      assert.ok(!HOLDOUT_SEEDS.includes(s), `Refusing holdout seed ${s} inside dev split`)
    }
  }

  const seeds = opts.split === 'dev' ? (opts.seeds && opts.seeds.length ? opts.seeds : DEV_SEEDS) : HOLDOUT_SEEDS
  const backend = backendIdentity(binPath)
  const outDir = path.join(HERE, 'reports', opts.round)
  const ckptDir = path.join(os.tmpdir(), 'kip-mib-checkpoints', opts.round)
  mkdirSync(outDir, { recursive: true })
  mkdirSync(ckptDir, { recursive: true })

  const expId = `kip-2.0-${opts.profile}-${opts.split}-${opts.round}`
  const expPath = path.join(ckptDir, `${expId}.experiment.json`)
  const reportPath = path.join(outDir, `${expId}.report.json`)
  const summaryPath = path.join(outDir, `${expId}.summary.json`)
  const ckptPrefix = path.join(ckptDir, expId)
  const reportSchemaPath = path.join(MIB_ROOT, 'schemas', 'mib-memory-backend-report.schema.json')

  let profileFile = profSpec.file
  const isDevSlice = Boolean(opts.programs && opts.programs.length > 0)
  if (isDevSlice) {
    const baseProf = JSON.parse(readFileSync(profSpec.file, 'utf8'))
    const wanted = new Set(opts.programs.map((p) => PROGRAM_ALIAS_TO_ID[p] || p))
    const filteredPrograms = (baseProf.programs || []).filter((p) => wanted.has(p.id))
    assert.ok(
      filteredPrograms.length > 0,
      `No matching programs in ${profSpec.id} for ${opts.programs.join(', ')}`
    )
    const activeDims = new Set(
      filteredPrograms.map((p) => PROGRAM_DIMENSIONS[p.id]).filter(Boolean)
    )
    const rawDimEntries = Object.entries(baseProf.dimensions || {}).filter(([d]) =>
      activeDims.has(d)
    )
    const weightSum = rawDimEntries.reduce((acc, [, v]) => acc + Number(v.weight || 0), 0) || 1
    const normDims = {}
    let running = 0
    rawDimEntries.forEach(([d, v], idx) => {
      if (idx === rawDimEntries.length - 1) {
        normDims[d] = { ...v, weight: Number((1 - running).toFixed(6)) }
      } else {
        const w = Number((Number(v.weight || 0) / weightSum).toFixed(6))
        normDims[d] = { ...v, weight: w }
        running += w
      }
    })
    const sliceProf = {
      ...baseProf,
      id: `${baseProf.id}-Slice-${opts.round}`,
      instance_seeds: seeds,
      programs: filteredPrograms,
      dimensions: normDims
    }
    profileFile = path.join(ckptDir, `${expId}.slice-profile.json`)
    writeFileSync(profileFile, JSON.stringify(sliceProf, null, 2) + '\n', 'utf8')
  }

  const canResumeExisting =
    opts.resume && existsSync(expPath) && existsSync(`${ckptPrefix}.lock.json`)
  let fixedPort = null
  if (canResumeExisting) {
    const savedExp = JSON.parse(readFileSync(expPath, 'utf8'))
    const savedPort = Number(new URL(savedExp.memory_backend.base_url).port)
    if (Number.isFinite(savedPort) && savedPort > 0) fixedPort = savedPort
  }

  const server = await startHttpBackend(binPath, {
    batchSize: opts.batchSize,
    llmConcurrency: Math.max(1, opts.llmConcurrency),
    port: fixedPort
  })

  if (!canResumeExisting) {
    const expConfig = {
      mib: '0.2',
      kind: 'MIBMemoryBackendExperiment',
      id: expId,
      pack: path.join(MIB_ROOT, 'profiles'),
      profile: profileFile,
      scenario_schema: path.join(MIB_ROOT, 'schemas', 'mib-scenario.schema.json'),
      model: buildBusinessModelConfig(envVars),
      agent: {
        system_prompt: path.join(MIB_ROOT, 'prompts', 'same-model-agent-v0.2.txt'),
        reasoning_policy: path.join(MIB_ROOT, 'prompts', 'reasoning-policy-v0.1.txt'),
        max_memory_chars: 1400,
        max_memory_tokens: 240,
        budget_tokenizer: 'o200k_base',
        structured_output_mode: 'json_object',
        parse_retries: 3,
        observe_decisions: true,
        observe_decision_types: ['environment_event'],
        attention_gated_observe: true,
        maintenance_decisions: false,
        memory_tools_max_hops: 2,
        retrieval_top_k: 12,
        structured_top_k: 10,
        structured_salient_k: 6
      },
      memory_backend: {
        transport: 'http',
        base_url: server.baseUrl,
        protocol_version: 'mib-memory-backend/0.2',
        timeout_seconds: 420
      },
      execution: {
        purpose: 'development',
        min_memory_pressure: isDevSlice ? 0.0 : 1.0,
        baseline_arms: ['B0', 'B1', 'B2', 'B3'],
        instance_seeds: seeds,
        repetitions: 1,
        include_ablations: opts.includeAblations,
        bootstrap_resamples: 1000,
        bootstrap_seed: 'kip-2.0-mib-0.16.1',
        ...(opts.transferDiagnostics && opts.split === 'dev'
          ? { transfer_diagnostics: { enabled: true } }
          : {})
      }
    }
    writeFileSync(expPath, JSON.stringify(expConfig, null, 2) + '\n', 'utf8')
  }

  try {
    const maxAutoResumes = 5
    for (let attempt = 0; attempt < maxAutoResumes; attempt++) {
      const useResume =
        (attempt === 0 && canResumeExisting) ||
        (attempt > 0 && existsSync(`${ckptPrefix}.lock.json`))
      const cliArgs = [
        'run',
        '--no-sync',
        'mib-memory-backend-benchmark',
        expPath,
        '--output-json',
        reportPath,
        '--report-schema',
        reportSchemaPath,
        '--max-concurrency',
        String(opts.concurrency),
        '--checkpoint',
        ckptPrefix,
        ...(useResume ? ['--resume'] : [])
      ]

      try {
        await new Promise((resolve, reject) => {
          const proc = spawn('uv', cliArgs, {
            cwd: MIB_ROOT,
            env: {
              PATH: process.env.PATH,
              HOME: process.env.HOME,
              MIB_MODEL_API_KEY: apiKey
            },
            stdio: ['ignore', 'pipe', 'pipe']
          })
          let out = ''
          let err = ''
          proc.stdout.on('data', (d) => (out += d.toString()))
          proc.stderr.on('data', (d) => {
            const s = d.toString()
            err += s
            process.stderr.write(s)
          })
          proc.on('exit', (code) => {
            if (code === 0) resolve(out)
            else reject(new Error(`mib-memory-backend-benchmark exited ${code}:\n${out}\n${err}`))
          })
        })
        break
      } catch (err) {
        const msg = String(err?.message || err)
        const nonRetryable =
          msg.includes('CheckpointError') ||
          msg.includes('require_memory_pressure') ||
          msg.includes('protocol_mismatch') ||
          msg.includes('model HTTP 402') ||
          msg.includes('insufficient_balance_error') ||
          attempt + 1 >= maxAutoResumes
        if (nonRetryable) throw err
        process.stderr.write(
          `[run-mib-track-a] attempt ${attempt + 1}/${maxAutoResumes} interrupted; auto-resuming from durable checkpoint...\n`
        )
        await sleep(1500)
      }
    }

    // Run independent `mib verify` CLI check on the written report.
    const verifyRun = spawnSync(
      'uv',
      ['run', '--no-sync', 'mib', 'verify', reportPath, '--report-schema', reportSchemaPath],
      { cwd: MIB_ROOT, encoding: 'utf8' }
    )
    if (verifyRun.status !== 0) {
      throw new Error(`mib verify failed:\n${verifyRun.stdout}\n${verifyRun.stderr}`)
    }
    const verifyJson = JSON.parse(verifyRun.stdout)
    const fullReport = JSON.parse(readFileSync(reportPath, 'utf8'))

    // Extract aggregate-only scorecard (Holdout-safe: zero scenario/probe traces!).
    const armsSummary = {}
    for (const [arm, rep] of Object.entries(fullReport.reports || {})) {
      armsSummary[arm] = {
        mib_score: rep.aggregates?.mib_score,
        memory_dependence: rep.aggregates?.memory_dependence,
        dimensions: rep.aggregates?.dimensions,
        efficiency: rep.efficiency
      }
    }
    const cleanSummary = {
      experiment_id: expId,
      profile: profSpec.id,
      split: opts.split,
      seeds,
      round: opts.round,
      backend,
      report_path: path.relative(KIP_ROOT, reportPath),
      mib_verify: verifyJson,
      fairness_audit: fullReport.fairness_audit,
      preflight: fullReport.preflight,
      memory_pressure: {
        regime: fullReport.memory_pressure?.regime,
        b1_median_ratio: fullReport.memory_pressure?.arms?.B1?.median_ratio,
        b3_median_ratio: fullReport.memory_pressure?.arms?.B3?.median_ratio
      },
      arms: armsSummary,
      paired_comparisons: fullReport.paired_comparisons,
      business_telemetry: fullReport.business_telemetry,
      ...(fullReport.transfer_diagnostics
        ? {
            transfer_diagnostics: {
              cells: fullReport.transfer_diagnostics.cells,
              formation_efficiency_available:
                fullReport.transfer_diagnostics.formation_efficiency_available,
              result: fullReport.transfer_diagnostics.result
            }
          }
        : {})
    }
    writeFileSync(summaryPath, JSON.stringify(cleanSummary, null, 2) + '\n', 'utf8')
    console.log(JSON.stringify(cleanSummary, null, 2))
  } finally {
    await server.stop()
  }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2))
  const binPath = resolveBackendBin()
  if (opts.smoke) {
    await runEndToEndSmoke(binPath)
    return
  }
  await runBenchmark(binPath, opts)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
