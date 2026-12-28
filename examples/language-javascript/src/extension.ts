import {
  commands,
  editor,
  languages,
  lsp,
  window,
} from "@gratux/sdk";
import type {
  CompletionItem,
  Diagnostic,
  Disposable,
  TextDocument,
} from "@gratux/sdk";

/**
 * JavaScript / TypeScript language support.
 *
 * The extension owns the server lifecycle and exposes the editor-facing
 * providers. The actual LSP process is hosted by the native side (it needs a
 * real Node.js process), so every provider is a thin bridge:
 *
 *   editor -> extension provider -> lsp.complete/hover/definition -> native
 *   native LSP -> extension provider -> editor popup / diagnostics
 *
 * This keeps the extension in charge of when the server runs, while the
 * WebView sandbox never has to spawn a process itself.
 */

const SERVER_ID = "typescript";
// Keep in sync with `installCommand` in gratux.json.
const INSTALL_COMMAND =
  "npm install -g typescript@5.9.3 typescript-language-server@6.1.0";
const JS_TS = new Set(["js", "jsx", "ts", "tsx", "mjs", "cjs", "javascript", "typescript"]);
const SELECTOR = ["js", "jsx", "ts", "tsx", "mjs", "cjs", "javascript", "typescript"];

let serverRegistration: Disposable | undefined;
let diagnosticsTimer: ReturnType<typeof setTimeout> | undefined;
let activeServer = false;

/**
 * Latest full snapshot (with text) per document uri, taken from
 * `editor.documentChanged`. The `editor.activeChanged` event only carries
 * `{ path, languageId }`, and `editor.getActiveDocument()` needs the
 * `editor.read` permission this extension does not have, so this cache is the
 * only reliable source of text when the active file changes.
 */
const snapshots = new Map<string, DocumentLike>();

/** Per-uri request counter: only the newest diagnostics answer may be applied. */
const diagnosticsSeq = new Map<string, number>();

function isJsTs(languageId: string | undefined): boolean {
  return !!languageId && JS_TS.has(languageId);
}

type DocumentLike = TextDocument | {
  uri?: string;
  path?: string;
  languageId?: string;
  text?: string;
  version?: number;
};

function hasText(document: DocumentLike): boolean {
  if (typeof (document as TextDocument).getText === "function") return true;
  return typeof (document as { text?: unknown }).text === "string";
}

function documentText(document: DocumentLike): string {
  if (typeof (document as TextDocument).getText === "function") {
    return (document as TextDocument).getText();
  }
  return (document as { text?: string }).text ?? "";
}

function documentUri(document: DocumentLike): string {
  if (typeof (document as TextDocument).uri?.toString === "function") {
    return (document as TextDocument).uri.toString();
  }
  const raw = (document as { uri?: string }).uri ?? (document as { path?: string }).path ?? "";
  return raw.startsWith("file:") || raw.startsWith("content:") ? raw : `file://${raw}`;
}

function documentLanguage(document: DocumentLike | undefined): string {
  return document?.languageId ?? "";
}

function toCompletionItem(item: Record<string, unknown>): CompletionItem {
  const editStart = typeof item.editStart === "number" ? item.editStart : -1;
  const editEnd = typeof item.editEnd === "number" ? item.editEnd : -1;
  return {
    label: String(item.label ?? ""),
    kind: typeof item.kind === "number" ? item.kind : undefined,
    detail: typeof item.detail === "string" ? item.detail : undefined,
    insertText: typeof item.insertText === "string" ? item.insertText : undefined,
    // Absolute offsets are understood by the native editor and avoid a second
    // position conversion for every item.
    rangeStart: editStart >= 0 ? editStart : undefined,
    rangeEnd: editEnd >= 0 ? editEnd : undefined,
  } as CompletionItem;
}

/**
 * LSP severities are 1-based (1 Error, 2 Warning, 3 Information, 4 Hint) while
 * the Gratux SDK `DiagnosticSeverity` is 0-based (0 Error ... 3 Hint). Without
 * this conversion every LSP error was rendered as a warning in the editor.
 */
function toSdkDiagnostics(raw: unknown): Diagnostic[] {
  if (!Array.isArray(raw)) return [];
  const out: Diagnostic[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const item = entry as Record<string, unknown>;
    const lspSeverity = typeof item.severity === "number" ? item.severity : 1;
    const severity = Math.min(3, Math.max(0, lspSeverity - 1));
    const code = typeof item.code === "string" || typeof item.code === "number" ? item.code : undefined;
    out.push({
      range: item.range as Diagnostic["range"],
      message: String(item.message ?? ""),
      severity,
      source: typeof item.source === "string" ? item.source : "ts",
      code,
    });
  }
  return out;
}

async function startServer(): Promise<boolean> {
  if (activeServer) return true;
  const started = await lsp.start(SERVER_ID);
  activeServer = started;
  return started;
}

async function stopServer(): Promise<void> {
  if (!activeServer) return;
  activeServer = false;
  await lsp.stop(SERVER_ID);
}

async function refreshDiagnostics(document: DocumentLike): Promise<void> {
  if (!isJsTs(documentLanguage(document))) return;
  const uri = documentUri(document);
  // Never sync the server with an empty body just because a snapshot has no
  // text (for example the activeChanged event): that wipes real diagnostics.
  if (!hasText(document)) {
    console.warn(`diagnostics skipped for ${uri}: no document text available yet`);
    return;
  }
  const seq = (diagnosticsSeq.get(uri) ?? 0) + 1;
  diagnosticsSeq.set(uri, seq);
  try {
    const raw = await lsp.diagnostics({
      language: documentLanguage(document),
      uri,
      text: documentText(document),
      line: 0,
      character: 0,
    });
    // A newer request for this document was started while this one waited for
    // the server; its answer is the one that matches the current text.
    if (diagnosticsSeq.get(uri) !== seq) return;
    const diagnostics = toSdkDiagnostics(raw);
    console.info(`diagnostics for ${uri}: ${diagnostics.length} item(s)`);
    languages.setDiagnostics(uri, diagnostics);
  } catch (error) {
    // A missing server is reported by startServer(); do not spam the log.
    const message = error instanceof Error ? error.message : String(error);
    console.warn(`diagnostics failed for ${uri}: ${message}`);
  }
}

function scheduleDiagnostics(document: DocumentLike): void {
  if (diagnosticsTimer) clearTimeout(diagnosticsTimer);
  diagnosticsTimer = setTimeout(() => {
    diagnosticsTimer = undefined;
    void refreshDiagnostics(document);
  }, 600);
}

export function activate(): void {
  serverRegistration = lsp.registerServer({
    id: SERVER_ID,
    label: "JavaScript / TypeScript",
    languages: ["js", "jsx", "ts", "tsx", "mjs", "cjs"],
    languageId: "typescript",
    command: "typescript-language-server",
    args: ["--stdio"],
    installCommand: INSTALL_COMMAND,
  });

  languages.registerCompletionItemProvider(
    SELECTOR,
    {
      async provideCompletionItems(document, position) {
        if (!isJsTs(document.languageId)) return [];
        if (!(await startServer())) return [];
        const items = await lsp.complete({
          language: document.languageId,
          uri: document.uri.toString(),
          text: documentText(document),
          line: position.line,
          character: position.character,
        });
        console.info(`completion for ${document.uri.toString()}: ${items.length} item(s)`);
        return items.map((item) => toCompletionItem(item as unknown as Record<string, unknown>));
      },
    },
    [".", "\"", "'", "/", "@", "<"],
  );

  languages.registerHoverProvider(SELECTOR, {
    async provideHover(document, position) {
      if (!isJsTs(document.languageId)) return undefined;
      if (!(await startServer())) return undefined;
      return lsp.hover({
        language: document.languageId,
        uri: document.uri.toString(),
        text: documentText(document),
        line: position.line,
        character: position.character,
      });
    },
  });

  languages.registerDefinitionProvider(SELECTOR, {
    async provideDefinition(document, position) {
      if (!isJsTs(document.languageId)) return [];
      if (!(await startServer())) return [];
      return lsp.definition({
        language: document.languageId,
        uri: document.uri.toString(),
        text: documentText(document),
        line: position.line,
        character: position.character,
      });
    },
  });

  commands.registerCommand("gratux.language-javascript.installServer", async () => {
    const installed = await lsp.install(SERVER_ID);
    if (installed) {
      activeServer = false;
      await startServer();
      void window.showInformationMessage("JavaScript / TypeScript language server installed.");
    } else {
      void window.showErrorMessage("Could not install the language server. Check the extension log.");
    }
  });

  editor.onDidChangeActiveDocument((document) => {
    // Native payload: { path, languageId } (no text). null when no file is open.
    const active = document as unknown as DocumentLike | null | undefined;
    if (active && isJsTs(documentLanguage(active))) {
      void startServer().then(() => {
        const known = snapshots.get(documentUri(active));
        if (known) {
          scheduleDiagnostics(known);
        } else if (hasText(active)) {
          scheduleDiagnostics(active);
        } else {
          console.info(`active ${documentUri(active)}: waiting for the first document snapshot`);
        }
      });
    } else {
      void stopServer();
    }
  });

  editor.onDidChangeDocument((event) => {
    // The native side emits a flat document snapshot; the SDK type also allows
    // { document, contentChanges } for compatibility.
    const snapshot = (event as unknown as { document?: DocumentLike })?.document ??
      (event as unknown as DocumentLike);
    if (isJsTs(documentLanguage(snapshot))) {
      snapshots.set(documentUri(snapshot), snapshot);
      void startServer();
      scheduleDiagnostics(snapshot);
    }
  });

  // editor.getActiveDocument() needs `editor.read`, which this extension does not
  // declare, so the first snapshot arrives with the first editor.documentChanged.
}

export function deactivate(): void {
  if (diagnosticsTimer) clearTimeout(diagnosticsTimer);
  diagnosticsTimer = undefined;
  snapshots.clear();
  diagnosticsSeq.clear();
  serverRegistration?.dispose();
  serverRegistration = undefined;
  void stopServer();
}
