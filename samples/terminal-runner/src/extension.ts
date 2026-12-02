/**
 * Quick Runner — sample extension for the Gratux Native SDK.
 *
 * Demonstrates driving a real terminal session (Termux PTY, no simulated
 * output): create a terminal, run the active file, poll the live buffer until
 * the command finishes, and mirror the tail into an output channel.
 */
import { commands, editor, terminal, window, workspace } from "@gratux/sdk";

const DONE = "__GRATUX_RUNNER_DONE__";

function shellQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

function commandFor(path: string): string | undefined {
  const lower = path.toLowerCase();
  if (lower.endsWith(".js") || lower.endsWith(".mjs") || lower.endsWith(".cjs")) return `node ${shellQuote(path)}`;
  if (lower.endsWith(".py")) return `python ${shellQuote(path)}`;
  if (lower.endsWith(".sh")) return `bash ${shellQuote(path)}`;
  if (lower.endsWith(".go")) return `go run ${shellQuote(path)}`;
  if (lower.endsWith(".rb")) return `ruby ${shellQuote(path)}`;
  return undefined;
}

function stripAnsi(text: string): string {
  return text.replace(/\u001b\[[0-9;?]*[ -/]*[@-~]/g, "");
}

function tail(text: string, lines: number): string {
  const parts = stripAnsi(text).split("\n").filter((line, index, all) => line.length > 0 || index < all.length - 1);
  return parts.slice(Math.max(0, parts.length - lines)).join("\n");
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function runActiveFile(): Promise<void> {
  const document = editor.getActiveDocument();
  if (!document) {
    await window.showWarningMessage("Runner: open a file first.");
    return;
  }
  const path = document.uri.fsPath;
  const command = commandFor(path);
  if (!command) {
    await window.showWarningMessage("Runner: no run command for this file type (.js, .py, .sh, .go, .rb).");
    return;
  }

  const output = window.createOutputChannel("Runner");
  output.clear();
  output.appendLine(`$ ${command}`);
  output.show(true);

  const session = terminal.createTerminal({
    name: "Runner",
    cwd: workspace.rootPath,
    showInPanel: true,
  });
  await session.execute(`${command} ; echo "${DONE} $?"`);

  const started = Date.now();
  let buffer = "";
  while (Date.now() - started < 60_000) {
    await sleep(300);
    try {
      buffer = await session.read();
    } catch {
      break;
    }
    if (buffer.includes(DONE)) break;
  }

  const cleaned = tail(buffer, 120);
  output.appendLine(cleaned || "(no output)");
  const status = /__GRATUX_RUNNER_DONE__\s+0/.test(buffer) ? "finished with exit code 0" : "finished (check output for the exit code)";
  await window.showInformationMessage(`Runner: ${path.split("/").pop()} ${status}.`);
}

export function activate(): void {
  commands.registerCommand("quickRunner.run", runActiveFile);
  commands.registerCommand("quickRunner.runSelection", async () => {
    const session = terminal.createTerminal({ name: "Runner", cwd: workspace.rootPath, showInPanel: true });
    await session.show();
    await window.showInformationMessage("Runner: terminal opened in the workspace root.");
  });
}

export function deactivate(): void {
  // Terminals created by the extension stay open; the user owns them.
}
