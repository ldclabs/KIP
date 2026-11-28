import * as vscode from 'vscode'
import { lookupHoverDoc } from './intelligence.js'

export class KipHoverProvider implements vscode.HoverProvider {
  provideHover(
    document: vscode.TextDocument,
    position: vscode.Position
  ): vscode.Hover | null {
    const range = document.getWordRangeAtPosition(position, /[?:]?[A-Za-z_][A-Za-z0-9_]*/)
    if (!range) return null
    const word = document.getText(range)
    if (word.startsWith('?') || word.startsWith(':')) return null
    const entry = lookupHoverDoc(word)
    if (!entry) return null
    const md = new vscode.MarkdownString()
    md.appendMarkdown(`**\`${entry.name}\`** — *${entry.detail}*\n\n${entry.documentation}`)
    return new vscode.Hover(md, range)
  }
}
