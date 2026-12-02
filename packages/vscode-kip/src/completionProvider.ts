import * as vscode from 'vscode'
import { checkBudget, KipSyntaxError } from '@ldclabs/kip-lang'
import {
  collectCompletions,
  completionContext,
  detectFunctionScope,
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

    const context = completionContext(document.lineAt(position).text, position.character)
    if (!context) return []
    const { inString, prefix, start, end } = context
    const replaceRange = new vscode.Range(position.line, start, position.line, end)

    const scope = detectFunctionScope(source, { line: position.line, column: position.character })
    return collectCompletions(source, prefix, inString, scope).map((entry) => {
      const item = new vscode.CompletionItem(entry.name, toCompletionKind(entry.category))
      item.detail = entry.detail
      item.documentation = new vscode.MarkdownString(entry.documentation)
      item.range = replaceRange
      return item
    })
  }
}
