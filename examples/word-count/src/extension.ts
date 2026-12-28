/**
 * Word Count: keeps live counts in its status item. Gratux offers each value (split at the
 * middle dot) in the "Bubble shows" setting, next to the icon, so the user picks what the
 * floating bubble displays. No commands and no popups.
 */
import { editor, window } from "@gratux/sdk";

const WORD_PATTERN = /[\p{L}\p{N}_'-]+/gu;

export function activate(): void {
  const status = window.createStatusBarItem({ priority: 100 });

  function refresh(): void {
    const text = editor.getText();
    const words = text.match(WORD_PATTERN)?.length ?? 0;
    const lines = text.length === 0 ? 0 : text.split("\n").length;
    const noSpaces = text.replace(/\s/gu, "").length;
    status.text = `$(note) ${words} words · ${lines} lines · ${text.length} chars · ${noSpaces} no-space`;
    status.tooltip = "Current file";
  }

  editor.onDidChangeDocument(() => refresh());
  editor.onDidChangeActiveDocument(() => refresh());
  refresh();
  status.show();
}

export function deactivate(): void {
  // The host disposes the extension context; nothing else to clean up here.
}
