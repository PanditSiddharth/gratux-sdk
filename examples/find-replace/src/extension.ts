import { commands, editor, fs, window, workspace } from "@gratux/sdk";
import type { WebviewView } from "@gratux/sdk";
import { findMatches, LINE_TOOLS, replaceText, type Match, type Query } from "./engine";
import { PAGE } from "./page";

const VIEW_ID = "findReplace";
const MAX_FILE_BYTES = 1024 * 1024;
const MAX_FILES = 3000;
const MAX_SHOWN = 200;
const SKIP = /(^|\/)(\.git|node_modules|build|dist|\.next|\.gradle|out)\//;
const BINARY = /\.(png|jpe?g|gif|webp|ico|pdf|zip|gz|apk|aab|jar|class|so|dex|mp[34]|woff2?|ttf|otf|gxpkg|keystore|jks|lock)$/i;

interface Request {
  type: string;
  query: Query;
  scope: "file" | "selection" | "project";
  filter: string;
  transform?: "upper" | "lower";
  tool?: string;
  path?: string;
  line?: number;
  column?: number;
}

interface Change {
  path: string;
  before: string;
  after: string;
}

interface Position {
  line: number;
  character: number;
}

let lastChanges: Change[] = [];

const activePath = (): string => editor.getActiveDocument()?.uri.fsPath ?? "";

function relative(path: string): string {
  const root = workspace.rootPath;
  return path.startsWith(`${root}/`) ? path.slice(root.length + 1) : path;
}

function offsetOf(text: string, position: Position): number {
  let offset = 0;
  for (let line = 0; line < position.line; line++) {
    const next = text.indexOf("\n", offset);
    if (next < 0) return text.length;
    offset = next + 1;
  }
  return Math.min(text.length, offset + position.character);
}

/** The part of the open document that the scope covers. */
function target(scope: Request["scope"], wholeLines = false): { full: string; start: number; end: number } {
  const full = editor.getText();
  const selection = editor.getSelection();
  let start = 0;
  let end = full.length;
  if (scope === "selection") {
    start = selection ? offsetOf(full, selection.start) : 0;
    end = selection ? offsetOf(full, selection.end) : 0;
    if (start === end) throw new Error("Select some text first");
    if (wholeLines) {
      start = full.lastIndexOf("\n", start - 1) + 1;
      const next = full.indexOf("\n", end - 1);
      end = next < 0 ? full.length : next;
    }
  }
  return { full, start, end };
}

/** Replaces the whole open document in one edit, so one editor undo brings it back. */
async function writeEditor(text: string): Promise<void> {
  const ok = await editor.replaceRange({ line: 0, character: 0 }, { line: 1_000_000_000, character: 0 }, text);
  if (!ok) throw new Error("The editor did not accept the change");
}

async function projectFiles(filter: string): Promise<string[]> {
  const wanted = filter.split(/[\s,]+/).filter(Boolean);
  const found = await workspace.findFiles("**/*", "**/node_modules/**", MAX_FILES);
  return found
    .filter((file) => !file.isDirectory && file.size <= MAX_FILE_BYTES)
    .map((file) => file.path)
    .filter((path) => {
      const name = relative(path);
      if (SKIP.test(name) || BINARY.test(name)) return false;
      return wanted.length === 0 || wanted.some((part) => (part.startsWith(".") ? name.endsWith(part) : name.includes(part)));
    });
}

async function readText(path: string): Promise<string | undefined> {
  if (path === activePath()) return editor.getText();
  try {
    const text = await fs.readFile(path);
    return text.includes("\u0000") ? undefined : text;
  } catch {
    return undefined;
  }
}

async function write(path: string, text: string): Promise<void> {
  // The open file goes through the editor, otherwise the editor would keep the old text.
  if (path === activePath()) {
    await writeEditor(text);
    await editor.save();
  } else {
    await fs.writeFile(path, text);
  }
}

async function search(view: WebviewView, request: Request): Promise<void> {
  const files: { path: string; name: string; total: number; matches: Match[] }[] = [];
  let total = 0;
  let room = MAX_SHOWN;
  if (request.scope === "project") {
    for (const path of await projectFiles(request.filter)) {
      const text = await readText(path);
      if (text === undefined) continue;
      const result = findMatches(text, request.query, Math.min(room, 20));
      if (!result.total) continue;
      total += result.total;
      room -= result.shown.length;
      files.push({ path, name: relative(path), total: result.total, matches: result.shown });
      if (files.length >= 100) break;
    }
  } else {
    const { full, start, end } = target(request.scope);
    const result = findMatches(full.slice(start, end), request.query, MAX_SHOWN);
    total = result.total;
    const firstLine = full.slice(0, start).split("\n").length - 1;
    const firstColumn = start - (full.lastIndexOf("\n", start - 1) + 1);
    const matches = result.shown.map((match) => ({
      ...match,
      column: match.line === 1 ? match.column + firstColumn : match.column,
      line: match.line + firstLine,
    }));
    const path = activePath();
    if (total) files.push({ path, name: relative(path) || "Untitled", total, matches });
  }
  const limited = files.length >= 100 ? " (first 100 files)" : "";
  await view.webview.postMessage({
    type: "results",
    text: total ? `${total} matches in ${files.length} file(s)${limited}` : "No matches",
    files,
  });
}

async function replace(request: Request): Promise<string> {
  if (request.scope === "project") {
    const changes: Change[] = [];
    let count = 0;
    let failed = 0;
    for (const path of await projectFiles(request.filter)) {
      const before = await readText(path);
      if (before === undefined) continue;
      const result = replaceText(before, request.query, request.transform);
      if (result.text === before) continue;
      try {
        await write(path, result.text);
        changes.push({ path, before, after: result.text });
        count += result.count;
      } catch {
        failed++;
      }
    }
    lastChanges = changes;
    return `Replaced ${count} in ${changes.length} file(s)` + (failed ? `, ${failed} file(s) failed` : "");
  }
  const { full, start, end } = target(request.scope);
  const result = replaceText(full.slice(start, end), request.query, request.transform);
  const after = full.slice(0, start) + result.text + full.slice(end);
  if (after === full) return "Nothing to replace";
  await writeEditor(after);
  lastChanges = [{ path: activePath(), before: full, after }];
  return `Replaced ${result.count}`;
}

async function runTool(request: Request): Promise<string> {
  const tool = LINE_TOOLS[request.tool ?? ""];
  if (!tool) return "Unknown tool";
  const selection = editor.getSelection();
  const text = editor.getText();
  const selected = !!selection && offsetOf(text, selection.start) !== offsetOf(text, selection.end);
  const { full, start, end } = target(selected ? "selection" : "file", true);
  const part = full.slice(start, end);
  const trailing = part.endsWith("\n");
  const lines = (trailing ? part.slice(0, -1) : part).split("\n");
  const output = tool(lines).join("\n") + (trailing ? "\n" : "");
  if (output === part) return "Nothing to change";
  const after = full.slice(0, start) + output + full.slice(end);
  await writeEditor(after);
  lastChanges = [{ path: activePath(), before: full, after }];
  return selected ? "Done on the selected lines" : "Done on the whole file";
}

async function undo(): Promise<string> {
  if (!lastChanges.length) return "Nothing to undo";
  let restored = 0;
  let skipped = 0;
  for (const change of lastChanges) {
    // A file edited after the replace is left alone.
    if ((await readText(change.path)) === change.after) {
      await write(change.path, change.before);
      restored++;
    } else {
      skipped++;
    }
  }
  lastChanges = [];
  return `Restored ${restored} file(s)` + (skipped ? `, ${skipped} changed since and left alone` : "");
}

async function handle(view: WebviewView, request: Request): Promise<void> {
  const status = (text: string, clear = false) => view.webview.postMessage({ type: "status", text, clear });
  try {
    if (request.type === "open") {
      if (request.path) await workspace.openFile(request.path, { line: request.line, column: request.column });
    } else if (request.type === "search") {
      if (!request.query.find) await status("Type something to find", true);
      else await search(view, request);
    } else if (request.type === "replace") {
      if (!request.query.find) await status("Type something to find");
      else await status(await replace(request), true);
    } else if (request.type === "tool") {
      await status(await runTool(request), true);
    } else if (request.type === "undo") {
      await status(await undo(), true);
    }
  } catch (error) {
    await status(error instanceof Error ? error.message : String(error));
  }
}

export function activate(): void {
  window.registerWebviewViewProvider(VIEW_ID, {
    resolveWebviewView(view) {
      view.webview.onDidReceiveMessage((message: unknown) => void handle(view, message as Request));
      view.webview.html = PAGE;
    },
  });
  commands.registerCommand("findReplace.open", () => window.showView(VIEW_ID));

  // Lets the extension be pinned as a floating bubble.
  const item = window.createStatusBarItem({ priority: 90 });
  item.text = "$(search) Find";
  item.tooltip = "Find & Replace";
  item.command = "findReplace.open";
  item.show();
}

export function deactivate(): void {
  lastChanges = [];
}
