import * as vscode from 'vscode'
import { checkBudget, diagnose, KipSyntaxError } from '@ldclabs/kip-lang'
import { computeQuickFixes } from './intelligence.js'

export class KipCodeActionProvider implements vscode.CodeActionProvider {
  static readonly providedCodeActionKinds = [vscode.CodeActionKind.QuickFix]

  provideCodeActions(
    document: vscode.TextDocument,
    range: vscode.Range
  ): vscode.CodeAction[] {
    const source = document.getText()
    try {
      checkBudget(source)
    } catch (err) {
      if (err instanceof KipSyntaxError) return []
      throw err
    }
    const diags = diagnose(source).filter((d) => {
      const dRange = new vscode.Range(
        new vscode.Position(d.range.start.line, d.range.start.column),
        new vscode.Position(d.range.end.line, d.range.end.column)
      )
      return dRange.intersection(range) !== undefined
    })

    return computeQuickFixes(source, diags).map((fix) => {
      const action = new vscode.CodeAction(fix.title, vscode.CodeActionKind.QuickFix)
      const edit = new vscode.WorkspaceEdit()
      edit.insert(document.uri, new vscode.Position(fix.line, fix.column), fix.insertText)
      action.edit = edit
      action.isPreferred = true
      return action
    })
  }
}
