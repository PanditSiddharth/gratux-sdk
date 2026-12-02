/**
 * TODO Tree — sample extension for the Gratux Native SDK.
 *
 * Demonstrates:
 *  - `workspace.findFiles` to enumerate the workspace,
 *  - `fs.readFile` for real file content,
 *  - progress reporting,
 *  - a quick pick that opens the selected match in the editor.
 */
import { commands, fs, window, workspace } from "@gratux/sdk";

interface TodoMatch {
  path: string;
  relative: string;
  line: number;
  column: number;
  tag: string;
  text: string;
}

const TAGS = /\b(TODO|FIXME|HACK|XXX|NOTE)\b[:\s-]*(.*)/i;
const MAX_FILES = 500;
const MAX_FILE_BYTES = 256 * 1024;
const SKIP_DIRS = ["node_modules", ".git", "dist", "build", ".gradle", ".next", "vendor"];

function shouldSkip(path: string): boolean {
  return SKIP_DIRS.some((dir) => path.includes(`/${dir}/`));
}

async function collect(progress: { report(value: { message?: string }): void }): Promise<TodoMatch[]> {
  const files = await workspace.findFiles("**/*", "", MAX_FILES);
  const matches: TodoMatch[] = [];
  let scanned = 0;

  for (const file of files) {
    if (file.isDirectory || shouldSkip(file.path)) continue;
    if (file.size > MAX_FILE_BYTES) continue;
    scanned++;
    if (scanned % 25 === 0) {
      progress.report({
        message: `${matches.length} matches in ${scanned} files (${file.path.split("/").pop()})`,
      });
    }
    let content: string;
    try {
      content = await fs.readFile(file.path);
    } catch {
      continue; // binary or unreadable file
    }
    const lines = content.split("\n");
    for (let index = 0; index < lines.length; index++) {
      const line = lines[index];
      const found = TAGS.exec(line);
      if (!found) continue;
      matches.push({
        path: file.path,
        relative: workspace.relativePath(file.path),
        line: index + 1,
        column: (found.index ?? 0) + 1,
        tag: found[1].toUpperCase(),
        text: (found[2] ?? "").trim(),
      });
      if (matches.length >= 300) return matches;
    }
  }
  return matches;
}

export function activate(): void {
  commands.registerCommand("todoTree.scan", async () => {
    const matches = await window.withProgress(
      { title: "Scanning workspace for TODOs", cancellable: false },
      async (progress) => collect(progress),
    );

    if (matches.length === 0) {
      await window.showInformationMessage("TODO Tree: no TODO/FIXME comments found.");
      return;
    }

    const byLabel = new Map<string, TodoMatch>();
    const items = matches.map((match) => {
      const label = `${match.tag}  ${match.relative}:${match.line} — ${match.text || "(no description)"}`;
      byLabel.set(label, match);
      return {
        label,
        description: `${match.relative}:${match.line}`,
        detail: match.path,
      };
    });

    const picked = await window.showQuickPick(items, {
      title: `TODO Tree — ${matches.length} matches`,
      placeHolder: "Select a match to open it",
    });
    if (!picked) return;

    const resolved = byLabel.get(picked.label);
    if (!resolved) return;
    await workspace.openFile(resolved.path, { line: resolved.line, column: resolved.column });
  });
}

export function deactivate(): void {
  // Nothing to release: the platform disposes commands and subscriptions.
}
