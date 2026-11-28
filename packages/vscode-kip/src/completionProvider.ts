import * as vscode from 'vscode'
import { checkBudget, KipSyntaxError } from '@ldclabs/kip-lang'
import {
  collectCompletions,
  completionContext,
  type SymbolCategory
} from './intelligence.js'

function toCompletionKind(category: SymbolCategory): vscode.CompletionItemKind {
  switch (category) {
    case 'keyword':
      return vscode.CompletionItemKind.Keyword
    case 'function':
    case 'aggregate':
      return vscode.CompletionItemKind.Function
    case 'concept_type':
      return vscode.CompletionItemKind.Class
    case 'predicate':
      return vscode.CompletionItemKind.Property
    case 'facet':
      return vscode.CompletionItemKind.Interface
    case 'structural_field':
      return vscode.CompletionItemKind.Field
    case 'variable':
    case 'parameter':
      return vscode.CompletionItemKind.Variable
  }
}

export class KipCompletionProvider implements vscode.CompletionItemProvider {
  provideCompletionItems(
    document: vscode.TextDocument,
    position: vscode.Position
  ): vscode.CompletionItem[] {
    const source = document.getText()
    try {
      checkBudget(source)
    } catch (err) {
      if (err instanceof KipSyntaxError) return []
      throw err
    }

    const linePrefix = document.lineAt(position).text.slice(0, position.character)
    const { inString, prefix } = completionContext(linePrefix)
    const replaceRange =
      prefix.length > 0
        ? new vscode.Range(
            position.line,
            position.character - prefix.length,
            position.line,
            position.character
          )
        : undefined

    return collectCompletions(source, prefix, inString).map((entry) => {
      const item = new vscode.CompletionItem(entry.name, toCompletionKind(entry.category))
      item.detail = entry.detail
      item.documentation = new vscode.MarkdownString(entry.documentation)
      if (replaceRange) item.range = replaceRange
      return item
    })
  }
}
