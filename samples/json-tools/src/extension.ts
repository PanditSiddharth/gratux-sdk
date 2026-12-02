/**
 * JSON Tools — sample extension for the Gratux Native SDK.
 *
 * Demonstrates reading the active document, computing a replacement and
 * applying it through `editor.applyEdits` (which goes through the real
 * CodeMirror document, so undo/redo keeps working).
 */
import { commands, editor, window } from "@gratux/sdk";

function sortValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortValue);
  if (value && typeof value === "object") {
    const source = value as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(source).sort((a, b) => a.localeCompare(b))) {
      sorted[key] = sortValue(source[key]);
    }
    return sorted;
  }
  return value;
}

function replacementFor(mode: "format" | "minify" | "sort"): string | undefined {
  const text = editor.getText();
  if (!text.trim()) return undefined;

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    void window.showErrorMessage(`JSON Tools: invalid JSON — ${(error as Error).message}`);
    return undefined;
  }

  if (mode === "minify") return JSON.stringify(parsed);
  if (mode === "sort") return `${JSON.stringify(sortValue(parsed), null, 2)}\n`;
  const indent = /^\t/m.test(text) ? "\t" : 2;
  return `${JSON.stringify(parsed, null, indent)}\n`;
}

async function apply(mode: "format" | "minify" | "sort"): Promise<void> {
  const document = editor.getActiveDocument();
  if (!document) {
    await window.showWarningMessage("JSON Tools: open a file first.");
    return;
  }
  const next = replacementFor(mode);
  if (next === undefined) return;
  if (next === document.getText()) {
    await window.showInformationMessage("JSON Tools: nothing to change.");
    return;
  }

  const lastLine = document.lineCount - 1;
  const endCharacter = document.lineAt(lastLine).text.length;
  const ok = await editor.applyEdits([
    {
      range: { start: { line: 0, character: 0 }, end: { line: lastLine, character: endCharacter } },
      newText: next,
    },
  ]);
  if (!ok) {
    await window.showErrorMessage("JSON Tools: the editor rejected the edit.");
    return;
  }
  await window.showInformationMessage(
    mode === "minify" ? "JSON minified." : mode === "sort" ? "JSON keys sorted." : "JSON formatted.",
  );
}

export function activate(): void {
  commands.registerCommand("jsonTools.format", () => apply("format"));
  commands.registerCommand("jsonTools.minify", () => apply("minify"));
  commands.registerCommand("jsonTools.sortKeys", () => apply("sort"));
}

export function deactivate(): void {
  // The platform disposes commands registered through the context.
}
