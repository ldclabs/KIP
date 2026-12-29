#!/usr/bin/env node
import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const PLUGIN_SRC = path.resolve(HERE, '..')
const KIP_ROOT = path.resolve(PLUGIN_SRC, '..', '..')
const TARGET_DIR =
  process.argv[2] || path.join(os.homedir(), '.gemini', 'config', 'plugins', 'kip-memory')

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

// Smoke-test standalone MCP server from /tmp without monorepo node_modules.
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
    cwd: os.tmpdir(),
    input: smokeInput,
    encoding: 'utf8',
    timeout: 10000
  }
)
if (smoke.status !== 0) {
  throw new Error(`Standalone MCP smoke test failed (exit ${smoke.status}): ${smoke.stderr}`)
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
