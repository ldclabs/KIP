import * as vscode from 'vscode'
import { checkBudget, KipSyntaxError } from '@ldclabs/kip-lang'
import { computeQuickFixes } from './intelligence.js'

export class KipCodeActionProvider implements vscode.CodeActionProvider {
  static readonly providedCodeActionKinds = [vscode.CodeActionKind.QuickFix]

  provideCodeActions(
    document: vscode.TextDocument,
    _range: vscode.Range,
    context: vscode.CodeActionContext
  ): vscode.CodeAction[] {
    const targets = context.diagnostics.filter(d => d.source === 'kip' && d.code === 'KIP_2103')
    if (!targets.length) return []
    const source = document.getText()
    try {
      checkBudget(source)
    } catch (err) {
      if (err instanceof KipSyntaxError) return []
      throw err
    }
    const starts = targets.map(({ range }) => ({ line: range.start.line, column: range.start.character }))
    return computeQuickFixes(source, starts).map((fix) => {
      const action = new vscode.CodeAction(fix.title, vscode.CodeActionKind.QuickFix)
      const edit = new vscode.WorkspaceEdit()
      const { start, end } = fix.range
      edit.replace(document.uri, new vscode.Range(start.line, start.column, end.line, end.column), fix.text)
      action.edit = edit
      action.isPreferred = true
      return action
    })
  }
}
