import { readFile } from 'node:fs/promises'

export interface McpResourceEntry {
  uri: string
  name: string
  description: string
  mimeType: string
  /** Repository-relative path from the KIP root. */
  relativePath: string
}

/**
 * On-demand KIP 2.0 reference cards exposed as MCP Resources so agents load
 * only the small card they need (~4–6 KB) instead of 100 KB+ of full specs.
 */
export const DEFAULT_RESOURCES: readonly McpResourceEntry[] = [
  {
    uri: 'kip://docs/memory-interface',
    name: 'KIP 2.0 Memory Interface Card',
    description: 'Compact role card for the five Memory Interface intents (observe, recall, revise, feedback, forget).',
    mimeType: 'text/markdown',
    relativePath: 'brain/MemoryInterface.md'
  },
  {
    uri: 'kip://docs/vocabulary-basic',
    name: 'KIP 2.0 Basic Vocabulary Card (memory_basic)',
    description: 'Trimmed vocabulary card (~5.6 KB) for memory_basic + general@1.0.0 without higher-tier learning/worker symbols.',
    mimeType: 'text/markdown',
    relativePath: 'brain/KIPVocabulary-basic.md'
  },
  {
    uri: 'kip://docs/vocabulary',
    name: 'KIP 2.0 Full Vocabulary Card',
    description: 'Complete single-line vocabulary card (~11 KB) generated from cognitive-memory@2.0.0 and general@1.0.0.',
    mimeType: 'text/markdown',
    relativePath: 'brain/KIPVocabulary.md'
  },
  {
    uri: 'kip://docs/recall-card',
    name: 'KIP 2.0 Direct Recall Card',
    description: 'Direct KQL recall patterns including BELIEF, BELIEF SLOT, Search Pattern, and deterministic entity briefing.',
    mimeType: 'text/markdown',
    relativePath: 'brain/KIPRecall.md'
  },
  {
    uri: 'kip://docs/formation-card',
    name: 'KIP 2.0 Direct Formation Card',
    description: 'Direct KML formation rules including ASSERT, three revision histories, and DEFINE discipline.',
    mimeType: 'text/markdown',
    relativePath: 'brain/KIPFormation.md'
  },
  {
    uri: 'kip://docs/syntax',
    name: 'KIP 2.0 Full Syntax Reference',
    description: 'Complete KQL/KML/META syntax card (load only for uncommon mutations, aggregates, or META operations).',
    mimeType: 'text/markdown',
    relativePath: 'KIPSyntax.md'
  }
] as const

export async function readResourceContent(
  uri: string,
  docsRoot: URL = new URL('../../../', import.meta.url),
  resources: readonly McpResourceEntry[] = DEFAULT_RESOURCES
): Promise<{ uri: string; mimeType: string; text: string } | null> {
  const entry = resources.find((r) => r.uri === uri)
  if (!entry) return null
  const text = await readFile(new URL(entry.relativePath, docsRoot), 'utf8')
  return {
    uri: entry.uri,
    mimeType: entry.mimeType,
    text
  }
}
