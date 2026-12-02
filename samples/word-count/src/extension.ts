/**
 * Word Count — sample extension for the Gratux Native SDK.
 *
 * Demonstrates:
 *  - a status bar item that follows the active document,
 *  - editor change events,
 *  - a command with a contributed title and a notification.
 */
import { commands, editor, window } from "@gratux/sdk";

interface DocumentStats {
  words: number;
  characters: number;
  charactersNoSpaces: number;
  lines: number;
}

const WORD_PATTERN = /[\p{L}\p{N}_'-]+/gu;

function statistics(text: string): DocumentStats {
  const words = text.match(WORD_PATTERN)?.length ?? 0;
  return {
    words,
    characters: text.length,
    charactersNoSpaces: text.replace(/\s/gu, "").length,
    lines: text.length === 0 ? 0 : text.split("\n").length,
  };
}

export function activate(): void {
  const status = window.createStatusBarItem({ priority: 100 });
  status.text = "$(note) Words: –";
  status.tooltip = "Word Count — click for details";
  status.command = "wordCount.show";
  status.show();

  let latest: DocumentStats = { words: 0, characters: 0, charactersNoSpaces: 0, lines: 0 };

  function refresh(): void {
    const text = editor.getText();
    latest = statistics(text);
    status.text = `$(note) ${latest.words} words · ${latest.lines} lines`;
    status.tooltip =
      `${latest.characters} characters\n` +
      `${latest.charactersNoSpaces} without spaces\n` +
      `${latest.lines} lines`;
  }

  commands.registerCommand("wordCount.show", async () => {
    refresh();
    const document = editor.getActiveDocument();
    const name = document ? document.fileName.split("/").pop() : "Untitled";
    await window.showInformationMessage(
      `${name}: ${latest.words} words, ${latest.lines} lines, ` +
        `${latest.characters} characters (${latest.charactersNoSpaces} without spaces).`,
    );
  });

  editor.onDidChangeDocument(() => refresh());
  editor.onDidChangeActiveDocument(() => refresh());
  refresh();
}

export function deactivate(): void {
  // The host disposes the extension context; nothing else to clean up here.
}
