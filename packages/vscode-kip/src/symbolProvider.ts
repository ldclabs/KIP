import * as vscode from 'vscode'
import { checkBudget, KipSyntaxError } from '@ldclabs/kip-lang'
import { extractOutlineSymbols, type OutlineSymbol } from './intelligence.js'

function toDocumentSymbol(sym: OutlineSymbol): vscode.DocumentSymbol {
  const range = new vscode.Range(
    new vscode.Position(sym.range.start.line, sym.range.start.column),
    new vscode.Position(sym.range.end.line, sym.range.end.column)
  )
  const docSym = new vscode.DocumentSymbol(
    sym.name,
    sym.detail,
    sym.children.length > 0 ? vscode.SymbolKind.Namespace : vscode.SymbolKind.Function,
    range,
    range
  )
  docSym.children = sym.children.map(toDocumentSymbol)
  return docSym
}

export class KipDocumentSymbolProvider implements vscode.DocumentSymbolProvider {
  provideDocumentSymbols(document: vscode.TextDocument): vscode.DocumentSymbol[] {
    const source = document.getText()
    try {
      checkBudget(source)
    } catch (err) {
      if (err instanceof KipSyntaxError) return []
      throw err
    }
    return extractOutlineSymbols(source).map(toDocumentSymbol)
  }
}
