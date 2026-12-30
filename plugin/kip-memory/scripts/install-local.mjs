#!/usr/bin/env node
import { spawnSync } from 'node:child_process'
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  unlinkSync,
  writeFileSync
} from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const PLUGIN_SRC = path.resolve(HERE, '..')
const KIP_ROOT = path.resolve(PLUGIN_SRC, '..', '..')
const ANDA_BRAIN_ROOT = path.resolve(KIP_ROOT, '..', 'anda-brain')
const TARGET_DIR = path.resolve(
  process.argv[2] || path.join(os.homedir(), '.gemini', 'config', 'plugins', 'kip-memory')
)
const DEFAULT_PLUGIN_DATA = path.join(
  os.homedir(),
  '.gemini',
  'antigravity',
  'plugin_data',
  'kip-memory'
)

const langDist = path.join(KIP_ROOT, 'packages', 'kip-lang', 'dist', 'index.js')
const mcpDist = path.join(KIP_ROOT, 'packages', 'kip-mcp', 'dist', 'index.js')
if (!existsSync(langDist) || !existsSync(mcpDist)) {
  throw new Error(
    'Build @ldclabs/kip-lang and @ldclabs/kip-mcp first: pnpm --filter @ldclabs/kip-lang build && pnpm --filter @ldclabs/kip-mcp build'
  )
}

// Verify skill parity before installing.
const repoSkill = readFileSync(path.join(KIP_ROOT, 'skill', 'kip-memory', 'SKILL.md'), 'utf8')
const pluginSkill = readFileSync(
  path.join(PLUGIN_SRC, 'skills', 'kip-memory', 'SKILL.md'),
  'utf8'
)
if (repoSkill !== pluginSkill) {
  throw new Error('plugin/kip-memory/skills/kip-memory/SKILL.md differs from skill/kip-memory/SKILL.md')
}

// The target is replaced as a whole, so it must be free or an earlier install of this plugin.
function isReplaceable(dir) {
  if (!existsSync(dir) || readdirSync(dir).length === 0) return true
  if (realpathSync(dir) === realpathSync(PLUGIN_SRC)) return false
  try {
    return JSON.parse(readFileSync(path.join(dir, 'plugin.json'), 'utf8')).name === 'kip-memory'
  } catch {
    return false
  }
}
if (!isReplaceable(TARGET_DIR)) {
  throw new Error(
    `Refusing to replace ${TARGET_DIR}: it is not empty and not an installed copy of this plugin`
  )
}
rmSync(TARGET_DIR, { recursive: true, force: true })
mkdirSync(TARGET_DIR, { recursive: true })

for (const entry of [
  'plugin.json',
  'README.md',
  'mcp_config.json',
  'hooks.json',
  'assets',
  'rules',
  'skills',
  'hooks'
]) {
  cpSync(path.join(PLUGIN_SRC, entry), path.join(TARGET_DIR, entry), { recursive: true })
}

mkdirSync(path.join(TARGET_DIR, 'scripts'), { recursive: true })
const daemonTarget = path.join(TARGET_DIR, 'scripts', 'brain-daemon.mjs')
cpSync(path.join(PLUGIN_SRC, 'scripts', 'brain-daemon.mjs'), daemonTarget)
chmodSync(daemonTarget, 0o755)

// Record non-secret local daemon host paths (binary & .env file paths ONLY, zero secret values)
// so standalone installed hooks/MCP can auto-start `anda_brain` from any workspace cwd.
writeFileSync(
  path.join(TARGET_DIR, 'daemon-host.json'),
  JSON.stringify(
    {
      andaBrainRoot: ANDA_BRAIN_ROOT,
      andaBrainBin: path.join(ANDA_BRAIN_ROOT, 'target', 'release', 'anda_brain'),
      andaBrainEnvPath: path.join(ANDA_BRAIN_ROOT, '.env')
    },
    null,
    2
  ) + '\n',
  { mode: 0o644 }
)

// Clean up any legacy split-brain session files on disk.
for (const legacyFile of ['agy_kip-memory.json', 'agy_kip_memory.json']) {
  const p = path.join(DEFAULT_PLUGIN_DATA, 'sessions', legacyFile)
  if (existsSync(p)) {
    try {
      unlinkSync(p)
    } catch {}
  }
}

// Vendor built @ldclabs/kip-lang and @ldclabs/kip-mcp under vendor/node_modules
// so hooks and @ldclabs/kip-mcp share a single ESM module instance standalone.
const vendorLang = path.join(TARGET_DIR, 'vendor', 'node_modules', '@ldclabs', 'kip-lang')
const vendorMcp = path.join(TARGET_DIR, 'vendor', 'node_modules', '@ldclabs', 'kip-mcp')
mkdirSync(vendorLang, { recursive: true })
mkdirSync(vendorMcp, { recursive: true })

cpSync(path.join(KIP_ROOT, 'packages', 'kip-lang', 'package.json'), path.join(vendorLang, 'package.json'))
cpSync(path.join(KIP_ROOT, 'packages', 'kip-lang', 'dist'), path.join(vendorLang, 'dist'), {
  recursive: true
})
cpSync(path.join(KIP_ROOT, 'packages', 'kip-mcp', 'package.json'), path.join(vendorMcp, 'package.json'))
cpSync(path.join(KIP_ROOT, 'packages', 'kip-mcp', 'dist'), path.join(vendorMcp, 'dist'), {
  recursive: true
})

// Smoke-test standalone MCP server with cwd = TARGET_DIR (reproducing Antigravity's launch cwd)
// and isolated PLUGIN_DATA to verify zero agy_kip-memory split-brain file creation.
const smokeDataDir = mkdtempSync(path.join(os.tmpdir(), 'kip-install-smoke-'))
try {
  const smokeInput =
    [
      JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }),
      JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }),
      JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'resources/list', params: {} })
    ].join('\n') + '\n'

  const smoke = spawnSync(
    process.execPath,
    [path.join(TARGET_DIR, 'hooks', 'mcp-entry.mjs')],
    {
      cwd: TARGET_DIR,
      input: smokeInput,
      encoding: 'utf8',
      timeout: 10000,
      env: {
        PATH: process.env.PATH,
        HOME: process.env.HOME,
        PLUGIN_DATA: smokeDataDir,
        KIP_NO_AUTOSTART: '1'
      }
    }
  )
  if (smoke.status !== 0) {
    throw new Error(`Standalone MCP smoke test failed (exit ${smoke.status}): ${smoke.stderr}`)
  }
  if (
    existsSync(path.join(smokeDataDir, 'sessions', 'agy_kip-memory.json')) ||
    existsSync(path.join(smokeDataDir, 'sessions', 'agy_kip_memory.json'))
  ) {
    throw new Error('Split-brain regression: mcp-entry.mjs created agy_kip-memory session file')
  }
  const replies = smoke.stdout
    .trim()
    .split(/\r?\n/)
    .map((line) => JSON.parse(line))
  const tools = replies.find((r) => r.id === 2)?.result?.tools ?? []
  const resources = replies.find((r) => r.id === 3)?.result?.resources ?? []
  if (tools.length !== 5 || resources.length < 4) {
    throw new Error(`Unexpected standalone MCP surface: ${tools.length} tools, ${resources.length} resources`)
  }

  console.log(
    JSON.stringify(
      {
        installed: TARGET_DIR,
        tools: tools.map((t) => t.name),
        resources: resources.map((r) => r.uri)
      },
      null,
      2
    )
  )
} finally {
  rmSync(smokeDataDir, { recursive: true, force: true })
}
