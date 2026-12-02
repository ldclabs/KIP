import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { describe, test } from 'node:test'

import {
  checkBudget,
  diagnose,
  tokenize,
  KEYWORDS,
  FUNCTIONS,
  AGGREGATES,
  KipSyntaxError,
  TokenType,
  KIP_SPEC_REVISION,
  MAX_KIP_INPUT_LEN
} from '@ldclabs/kip-lang'

const readJson = async (relative) =>
  JSON.parse(await readFile(new URL(relative, import.meta.url), 'utf8'))

const pkg = await readJson('../package.json')

describe('VS Code extension package', () => {
  test('declares its draft command-text scope without a runtime dependency', () => {
    assert.equal(pkg.preview, true)
    assert.equal(pkg.kip.specRevision, KIP_SPEC_REVISION)
    assert.equal(pkg.kip.scope, 'command-text-editor')
    assert.deepEqual(pkg.kip.conformanceProfiles, [])
    assert.equal(pkg.dependencies, undefined)
    assert.equal(pkg.devDependencies['@ldclabs/kip-lang'], 'workspace:*')
    assert.equal(pkg.devDependencies['@types/vscode'], '1.85.0')
    assert.ok(!pkg.scripts['build:production'].includes('sourcemap'))
  })

  test('carries a version the Marketplace accepts', () => {
    // `vsce publish` rejects any SemVer pre-release: draft status is carried by
    // `preview` and `kip.specRevision`, never by a `-draft` version suffix.
    assert.match(pkg.version, /^\d+\.\d+\.\d+$/)
  })

  test('stays enabled where a pure text toolkit safely can', () => {
    // Undeclared, VS Code disables the extension in Restricted Mode, and with
    // it formatting, diagnostics and folding — nothing here runs workspace
    // code or touches the file system, so both are supported.
    assert.equal(pkg.capabilities.untrustedWorkspaces.supported, true)
    assert.equal(pkg.capabilities.virtualWorkspaces, true)
  })

  test('packaging builds the library it bundles, and skips dependency walking', () => {
    // The extension inlines @ldclabs/kip-lang from its `dist/`, so a stale or
    // missing build would ship silently; `--no-dependencies` keeps vsce out of
    // the pnpm workspace symlink farm it cannot walk.
    assert.match(pkg.scripts['vscode:prepublish'], /@ldclabs\/kip-lang build/)
    assert.match(pkg.scripts.package, /--no-dependencies/)
  })

  test('exposes every formatter option the library accepts', () => {
    // `indentSize` comes from the editor's own tabSize; `sortAttributes` has no
    // editor equivalent, so it needs a setting or it is unreachable.
    const setting =
      pkg.contributes.configuration.properties['kip.format.sortAttributes']
    assert.equal(setting.type, 'boolean')
    assert.equal(setting.default, false)
  })

  test('TextMate grammar tracks every registered keyword and function', async () => {
    const grammarText = await readFile(
      new URL('../syntaxes/kip.tmLanguage.json', import.meta.url),
      'utf8'
    )
    const grammar = JSON.parse(grammarText)

    // Compared as sets, not as substrings: `includes('IN')` is satisfied by
    // any rule, comment or longer word that happens to contain those letters,
    // so a keyword dropped from an alternation would still pass.
    const highlighted = new Set()
    for (const name of [
      'function',
      'keyword-element',
      'keyword-statement',
      'keyword-modifier'
    ]) {
      const alternation = grammar.repository[name].match.match(/\(\?:([^)]*)\)/)
      assert.ok(alternation, `${name} must list its words in one alternation`)
      for (const word of alternation[1].split('|')) highlighted.add(word)
    }
    const registered = new Set([...KEYWORDS.keys(), ...FUNCTIONS, ...AGGREGATES])
    assert.deepEqual(
      [...registered].filter((name) => !highlighted.has(name)),
      [],
      'registered but never highlighted'
    )
    assert.deepEqual(
      [...highlighted].filter((name) => !registered.has(name)),
      [],
      'highlighted but not a KIP word'
    )

    for (const rule of [
      grammar.repository.function,
      grammar.repository['keyword-element'],
      grammar.repository['keyword-statement'],
      grammar.repository['keyword-modifier']
    ]) {
      assert.ok(
        rule.match.endsWith('\\b(?!\\s*:)'),
        `${rule.name} must leave whitespace-separated object keys uncolored`
      )
    }
  })

  test('a string is highlighted only to the end of its line', async () => {
    // A KIP string never crosses a newline: the lexer closes one there, and an
    // escaped newline is invalid JSON either way. A rule that ends only at the
    // closing quote colors the rest of the file after one stray `"`.
    const grammar = await readJson('../syntaxes/kip.tmLanguage.json')
    assert.equal(grammar.repository.string.end, '"|$')

    const [token] = tokenize('"unterminated\nFIND(?x)').filter(
      (t) => t.type === TokenType.String
    )
    assert.equal(token.value, '"unterminated')
  })

  test('a brace inside a string or a comment is not a brace', () => {
    // The folding fallback runs on documents the parser rejected — exactly
    // when a brace is most likely to be sitting inside a half-typed string —
    // so it counts the lexer's tokens rather than raw characters.
    const braces = (source) =>
      tokenize(source).filter(
        (t) => t.type === TokenType.LBrace || t.type === TokenType.RBrace
      ).length
    assert.equal(braces('{name: "a { b"}'), 2)
    assert.equal(braces('{ // close the } later\n}'), 2)
  })

  test('the editor applies the protocol input budget', () => {
    // `diagnose` enforces the protocol input budget by default so neither the
    // editor nor an embedder can report a clean file that every KIP engine
    // refuses with KIP_4002.
    const tooLong = `// ${'x'.repeat(MAX_KIP_INPUT_LEN)}`
    const diags = diagnose(tooLong)
    assert.equal(diags.length, 1)
    assert.equal(diags[0].code, 'KIP_4002')
    assert.deepEqual(diagnose(tooLong, { enforceBudget: false }), [])
    assert.throws(
      () => checkBudget(tooLong),
      (err) => err instanceof KipSyntaxError && err.code === 'KIP_4002'
    )
  })

  test('language configuration indents blocks whose header contains strings', async () => {
    const config = await readJson('../language-configuration.json')
    const increase = new RegExp(config.indentationRules.increaseIndentPattern)
    const onEnter = new RegExp(config.onEnterRules[0].beforeText)
    for (const line of [
      'SET FACET "MnemonicState" {',
      'SET STRUCTURAL {',
      'WITH {',
      'payload: {'
    ]) {
      assert.ok(increase.test(line), line)
      assert.ok(onEnter.test(line), line)
    }
    assert.ok(!increase.test('name: "{"'))
  })

  test('editor diagnostics reject commands that cannot lower', () => {
    const invalid = [
      'FIND(?x.name == "Alice") WHERE { ?x {type: "Person"} }',
      'ASSERT ("Alice", "prefers", :dark) {by: :alice, mode: "stated"}',
      'CREATE CONCEPT ?c { SET FIELDS {_system: 1} }',
      'UPDATE :c SET FIELDS {merged_into: :target}',
      'UPDATE ?a SET FIELDS {confidence: 0.2} WHERE { ?a ASSERTION {id: "A-1"} }'
    ]
    for (const source of invalid) {
      assert.ok(
        diagnose(source).some((diagnostic) => diagnostic.severity === 'error'),
        source
      )
    }
  })

  test('editor diagnostics reject numbers that cannot survive lowering', () => {
    for (const source of [
      'ENSURE PROPOSITION (:s, "counter", 9007199254740993)',
      'ENSURE PROPOSITION (:s, "counter", 9007199254740993.0)',
      'ENSURE PROPOSITION (:s, "counter", 9.007199254740993e15)',
      'ENSURE PROPOSITION (:s, "value", 1e309)',
      'ENSURE PROPOSITION (:s, "value", 1e-400)'
    ]) {
      const errors = diagnose(source).filter(
        (diagnostic) => diagnostic.severity === 'error'
      )
      assert.equal(errors.length, 1, source)
      assert.equal(errors[0].code, 'KIP_1001', source)
    }
  })

  test('intelligence tracks every symbol from the standard Schema packages', async () => {
    const { STANDARD_VOCABULARY } = await import('../dist/intelligence.mjs')
    const namesByCategory = new Map()
    for (const entry of STANDARD_VOCABULARY) {
      if (!namesByCategory.has(entry.category)) namesByCategory.set(entry.category, new Set())
      namesByCategory.get(entry.category).add(entry.name)
    }
    const categories = [
      ['concept_types', 'concept_type'],
      ['predicates', 'predicate'],
      ['facets', 'facet'],
      ['structural_fields', 'structural_field']
    ]
    for (const file of [
      '../../../profiles/cognitive-memory-2.0.0.schema.json',
      '../../../profiles/general-domain-1.0.0.schema.json'
    ]) {
      const schemaPkg = await readJson(file)
      for (const [defKey, category] of categories) {
        const present = namesByCategory.get(category) ?? new Set()
        const missing = Object.keys(schemaPkg.definitions[defKey] ?? {}).filter(
          (name) => !present.has(name)
        )
        assert.deepEqual(missing, [], `missing ${category} symbols from ${file}`)
      }
    }

    const ignore = await readFile(new URL('../.vscodeignore', import.meta.url), 'utf8')
    assert.match(ignore, /^dist\/\*\.mjs$/m, 'test-only intelligence.mjs bundle must be excluded from VSIX')
  })

  test('intelligence provides hover docs for keywords and standard Schema symbols', async () => {
    const { lookupHoverDoc } = await import('../dist/intelligence.mjs')
    const belief = lookupHoverDoc('BELIEF')
    assert.ok(belief && belief.category === 'keyword')
    assert.match(belief.documentation, /Epistemic Projection/)

    const prefers = lookupHoverDoc('prefers')
    assert.ok(prefers && prefers.category === 'predicate')
    assert.match(prefers.detail, /functional_by/)

    const mnemonic = lookupHoverDoc('MnemonicState')
    assert.ok(mnemonic && mnemonic.category === 'facet')
    assert.equal(lookupHoverDoc('COUNT').category, 'aggregate')
    assert.equal(lookupHoverDoc('update').category, 'keyword')
    assert.equal(lookupHoverDoc('NonExistentSymbol123'), null)
  })

  test('intelligence completes Schema symbols inside strings and variables/keywords outside', async () => {
    const { collectCompletions, completionContext } = await import('../dist/intelligence.mjs')
    const doc = 'FIND(?alice.name) WHERE { ?alice CONCEPT {type: "Person", id: :target_id} }'

    assert.deepEqual(completionContext('FIND(?', 6), { inString: false, prefix: '?', start: 5, end: 6 })
    assert.deepEqual(completionContext('id: :', 5), { inString: false, prefix: ':', start: 4, end: 5 })
    assert.equal(completionContext('id:', 3), null)
    assert.equal(completionContext('// "Person"', 7), null)
    for (const [line, typed, suffix, name] of [
      ['FIND(?alice)', '?al', 'ice', '?alice'],
      ['id: :target_id', ':tar', 'get_id', ':target_id'],
      [String.raw`NAME "C:\\" TYPE "Person"`, 'Per', 'son', 'Person']
    ]) {
      const cursor = line.indexOf(typed) + typed.length
      const { prefix, start, end, inString } = completionContext(line, cursor)
      assert.equal(prefix, typed)
      assert.equal(inString, name === 'Person')
      assert.equal(line.slice(cursor, end), suffix)
      assert.equal(line.slice(0, start) + name + line.slice(end), line)
    }

    const inString = collectCompletions(doc, 'Per', true)
    assert.ok(inString.some((item) => item.name === 'Person' && item.category === 'concept_type'))

    const vars = collectCompletions(doc, '?', false)
    assert.ok(vars.every((item) => item.category === 'variable'))
    assert.ok(vars.some((item) => item.name === '?alice'))

    const params = collectCompletions(doc, ':', false)
    assert.ok(params.every((item) => item.category === 'parameter'))
    assert.ok(params.some((item) => item.name === ':target_id'))

    const kws = collectCompletions(doc, 'MUT', false)
    assert.ok(kws.some((item) => item.name === 'MUTATE' && item.category === 'keyword'))
    assert.deepEqual(collectCompletions(doc, 'COUNT', false).map(item => item.category), ['aggregate'])
  })

  test('intelligence distinguishes KQL filter functions from KML update functions in completion scope', async () => {
    const { collectCompletions, detectFunctionScope, lookupHoverDoc } = await import('../dist/intelligence.mjs')
    const filterDoc = 'FIND(?c.name) WHERE { ?c CONCEPT {type: "Person"} FILTER(CON'
    const filterScope = detectFunctionScope(filterDoc, { line: 0, column: filterDoc.length })
    assert.equal(filterScope, 'filter')
    const filterNames = collectCompletions(filterDoc, '', false, filterScope)
      .filter((item) => item.category === 'function')
      .map((item) => item.name)
    assert.ok(filterNames.includes('CONTAINS'))
    assert.ok(!filterNames.includes('CLAMP'))

    const updateDoc = 'UPDATE :c SET FACET "MnemonicState" { memory_strength: CL'
    const updateScope = detectFunctionScope(updateDoc, { line: 0, column: updateDoc.length })
    assert.equal(updateScope, 'update')
    const updateNames = collectCompletions(updateDoc, '', false, updateScope)
      .filter((item) => item.category === 'function')
      .map((item) => item.name)
    assert.ok(updateNames.includes('CLAMP'))
    assert.ok(updateNames.includes('ADD'))
    assert.ok(!updateNames.includes('CONTAINS'))
    const secondSet = 'UPDATE :c SET ATTRIBUTES {a: 1} SET FACET "MnemonicState" {memory_strength: CL'
    assert.equal(detectFunctionScope(secondSet, { line: 0, column: secondSet.length }), 'update')

    // Inside UPDATE ... WHERE { FILTER(...) }, filter functions take precedence again.
    const updateFilterDoc = 'UPDATE ?c SET ATTRIBUTES {a: 1} WHERE { ?c CONCEPT {} FILTER(IS_'
    assert.equal(
      detectFunctionScope(updateFilterDoc, { line: 0, column: updateFilterDoc.length }),
      'filter'
    )

    assert.match(lookupHoverDoc('CONTAINS').detail, /KQL filter function/)
    assert.match(lookupHoverDoc('CLAMP').detail, /KML update function/)
  })

  test('intelligence extracts hierarchical DocumentSymbol outline from KIP AST', async () => {
    const { extractOutlineSymbols } = await import('../dist/intelligence.mjs')
    const source = [
      'MUTATE {',
      '  CREATE CONCEPT ?alice { TYPE "Person" NAME "Alice" }',
      '  ASSERT (?alice, "lives_in", :city) { by: ?alice, mode: "stated", at: "2026-09-01T00:00:00.000Z" }',
      '}',
      'FIND(?alice.name) WHERE { ?alice CONCEPT {type: "Person"} }'
    ].join('\n')
    const symbols = extractOutlineSymbols(source)
    assert.equal(symbols.length, 2)
    assert.equal(symbols[0].name, 'MUTATE')
    assert.equal(symbols[0].children.length, 2)
    assert.equal(symbols[0].children[0].name, 'CREATE CONCEPT ?alice')
    assert.equal(symbols[0].children[1].name, 'ASSERT')
    assert.equal(symbols[1].name, 'FIND')
  })

  test('KIP_2103 binds source time in the diagnosed ASSERT and preserves adjacent syntax', async () => {
    const { computeQuickFixes } = await import('../dist/intelligence.mjs')
    const applyFix = source => {
      const starts = diagnose(source).filter(d => d.code === 'KIP_2103').map(d => d.range.start)
      const fixes = computeQuickFixes(source, starts)
      assert.equal(fixes.length, 1)
      const [{ range: { start, end }, text }] = fixes
      const lines = source.split('\n')
      assert.equal(start.line, end.line)
      lines[start.line] = lines[start.line].slice(0, start.column) + text + lines[end.line].slice(end.column)
      const fixed = lines.join('\n')
      assert.deepEqual(diagnose(fixed), [], fixed)
      return fixed
    }

    const single = 'ASSERT (:alice, "lives_in", :paris) { by: :alice, mode: "stated", evidence: :ev1 }'
    const fixed = single.replace('evidence:', 'at: :observed_at, evidence:')
    assert.equal(applyFix(single), fixed)
    assert.equal(applyFix(`MUTATE {${single}}`), `MUTATE {${fixed}}`)
    assert.equal(applyFix(fixed.replace(':observed_at', 'null')), fixed)

    const multi = [
      'ASSERT (:alice, "lives_in", :paris) {',
      '  by: :alice,',
      '  mode: "stated",',
      '  evidence: :ev1, // source handle',
      '}'
    ].join('\n')
    for (const eol of ['\n', '\r\n']) {
      const source = multi.replaceAll('\n', eol)
      assert.equal(applyFix(source), source.replace('  evidence:', '  at: :observed_at,' + eol + '  evidence:'))
    }
  })
})
