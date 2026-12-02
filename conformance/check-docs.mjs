#!/usr/bin/env node
/**
 * Validates maintained KIP 2.0 documentation integrity:
 * 1. Relative file links in maintained Markdown documents resolve to existing files/directories.
 * 2. Maintained EN / *_CN.md mirror pairs preserve numbered section structure and heading counts.
 *
 * Excludes frozen archives (v1/, design/), untracked scratch (debug/), essays (post/), and misc/.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const MAINTAINED_DIRS = ['', 'brain', 'profiles', 'conformance', 'formal', 'migration', 'v2']
// Files intentionally without a Chinese mirror (English-only or generated).
const ENGLISH_ONLY = new Set([
  'AGENTS.md',
  'brain/KIPVocabulary.md',
  'brain/KIPVocabulary-basic.md',
  'conformance/README.md',
  'conformance/Brain-Implementation-Evidence.md',
  'conformance/KIP-2.0-Cognitive-Tests.md',
  'conformance/KIP-2.0-Conformance-Tests.md',
  'conformance/KIP-2.0-Memory-Interface-Tests.md',
  'conformance/KIP-2.0-Reliability-Tests.md',
  'conformance/engine-suite/README.md',
  'skill/kip-memory/SKILL.md'
])

function collectMarkdownFiles() {
  const files = []
  for (const dir of MAINTAINED_DIRS) {
    const abs = path.join(root, dir)
    if (!existsSync(abs)) continue
    for (const entry of readdirSync(abs)) {
      if (!entry.endsWith('.md')) continue
      const rel = dir ? `${dir}/${entry}` : entry
      if (statSync(path.join(root, rel)).isFile()) files.push(rel)
    }
  }
  if (existsSync(path.join(root, 'conformance/engine-suite/README.md'))) {
    files.push('conformance/engine-suite/README.md')
  }
  if (existsSync(path.join(root, 'skill/kip-memory/SKILL.md'))) {
    files.push('skill/kip-memory/SKILL.md')
  }
  return files.sort()
}

function stripFencedCode(md) {
  const lines = md.split('\n')
  const out = []
  let fenceMarker = ''
  for (const line of lines) {
    if (fenceMarker) {
      const closing = line.match(/^ {0,3}(`+|~+)\s*$/)
      if (closing?.[1].startsWith(fenceMarker)) fenceMarker = ''
      out.push('')
      continue
    }
    const opening = line.match(/^ {0,3}(`{3,}|~{3,})/)
    fenceMarker = opening?.[1] ?? ''
    out.push(fenceMarker ? '' : line)
  }
  return out.join('\n')
}

function extractRelativeLinks(md) {
  const cleaned = stripFencedCode(md).replace(/`[^`\n]+`/g, '')
  const links = []
  // Match inline markdown links [label](target) while ignoring images and inline code.
  const re = /(?<!!)\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g
  let m
  while ((m = re.exec(cleaned)) !== null) {
    const raw = m[1]
    if (/^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(raw)) continue
    links.push(raw)
  }
  return links
}

function extractHeadings(md) {
  const cleaned = stripFencedCode(md)
  const sections = []
  for (const line of cleaned.split('\n')) {
    const heading = line.match(/^ {0,3}(#{1,6})(?:\s+|$)(.*)/)
    if (!heading) continue
    const level = heading[1].length
    const number = heading[2].match(/^(?:(?:Appendix|附录)\s*([A-Z])|([A-Z](?:\.\d+)+)|§?(\d+(?:\.\d+)*))(?:\b|(?=\s|[.:：、]))/i)
    const token = number ? (number[1] || number[2] || number[3]).toUpperCase() : ''
    sections.push(`${level}:${token}`)
  }
  return sections
}

const files = collectMarkdownFiles()
const errors = []
let linkChecks = 0
let pairChecks = 0

// 1. Validate relative links in every maintained Markdown file.
for (const rel of files) {
  const abs = path.join(root, rel)
  const content = readFileSync(abs, 'utf8')
  const dir = path.dirname(abs)
  for (const rawTarget of extractRelativeLinks(content)) {
    linkChecks++
    const [filePart] = rawTarget.split('#')
    if (!filePart) continue
    const resolved = path.resolve(dir, decodeURIComponent(filePart))
    if (!existsSync(resolved)) {
      errors.push(`[broken-link] ${rel} -> ${rawTarget}`)
    }
  }
}

// 2. Validate EN / *_CN.md mirror structural parity.
const fileSet = new Set(files)
for (const rel of files) {
  if (rel.endsWith('_CN.md')) {
    const enRel = rel.replace(/_CN\.md$/, '.md')
    if (!fileSet.has(enRel)) errors.push(`[missing-source] ${rel} has no ${enRel}`)
    continue
  }
  if (ENGLISH_ONLY.has(rel)) continue
  const cnRel = rel.replace(/\.md$/, '_CN.md')
  if (!fileSet.has(cnRel)) {
    errors.push(`[missing-mirror] ${rel} has no ${cnRel}`)
    continue
  }
  pairChecks++
  const enContent = readFileSync(path.join(root, rel), 'utf8')
  const cnContent = readFileSync(path.join(root, cnRel), 'utf8')
  const enSec = extractHeadings(enContent)
  const cnSec = extractHeadings(cnContent)
  if (enSec.join(',') !== cnSec.join(',')) {
    const enOnly = enSec.filter(s => !cnSec.includes(s)).slice(0, 6)
    const cnOnly = cnSec.filter(s => !enSec.includes(s)).slice(0, 6)
    errors.push(
      `[section-drift] ${rel} (${enSec.length}) vs ${cnRel} (${cnSec.length})` +
      (enOnly.length ? ` | EN-only: ${enOnly.join(', ')}` : '') +
      (cnOnly.length ? ` | CN-only: ${cnOnly.join(', ')}` : '')
    )
  }
}

if (errors.length > 0) {
  for (const err of errors) console.error(err)
  console.error(`\nDocumentation check failed with ${errors.length} issue(s).`)
  process.exit(1)
}

console.log(`Verified ${files.length} docs, ${linkChecks} relative links, and ${pairChecks} EN/CN mirror pairs.`)
