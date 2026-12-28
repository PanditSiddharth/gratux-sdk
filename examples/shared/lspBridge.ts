import { commands, editor, languages, lsp, window } from "@gratux/sdk";
import type { CompletionItem, Diagnostic, Disposable, TextDocument } from "@gratux/sdk";

/**
 * Shared bridge between the editor and a native language server (LSP).
 *
 * A declarative extension only *registers* a server; nothing asks it for suggestions. Editor
 * features (completion, hover, go to definition, diagnostics) need provider functions, which only
 * a code extension can register. `activateLspLanguage` registers all of them for one server, the
 * same way the JavaScript / TypeScript extension does. The native side runs the server (on the
 * phone, or on the SSH server when a remote folder is open).
 */
export interface LspLanguageOptions {
  /** Extension id; the install command is registered as `<extensionId>.installServer`. */
  extensionId: string;
  serverId: string;
  label: string;
  /** File extensions the server handles (no dot): ["py", "pyw"]. */
  extensions: string[];
  /** Language ids the editor may report: ["python"]. */
  languageIds: string[];
  /** The id sent to the server as languageId. */
  languageId: string;
  command: string;
  args?: string[];
  installCommand?: string;
  triggerCharacters?: string[];
  /** Diagnostics source shown next to messages when the server sends none. */
  diagnosticSource?: string;
}

type DocumentLike = TextDocument | {
  uri?: string;
  path?: string;
  languageId?: string;
  text?: string;
  version?: number;
};

export interface LspLanguageHandle {
  dispose(): void;
}

export function activateLspLanguage(o: LspLanguageOptions): LspLanguageHandle {
  const selector = Array.from(new Set([...o.extensions, ...o.languageIds, o.languageId].map((s) => s.toLowerCase())));
  const selected = new Set(selector);
  const disposables: Disposable[] = [];
  const snapshots = new Map<string, DocumentLike>();
  const diagnosticsSeq = new Map<string, number>();
  let diagnosticsTimer: ReturnType<typeof setTimeout> | undefined;
  let activeServer = false;
  let starting: Promise<boolean> | undefined;
  let installAsked = false;

  const matches = (id: string | undefined): boolean => !!id && selected.has(id.toLowerCase());
  const lang = (d: DocumentLike | undefined): string => d?.languageId ?? "";
  const hasText = (d: DocumentLike): boolean =>
    typeof (d as TextDocument).getText === "function" || typeof (d as { text?: unknown }).text === "string";
  const textOf = (d: DocumentLike): string =>
    typeof (d as TextDocument).getText === "function" ? (d as TextDocument).getText() : ((d as { text?: string }).text ?? "");
  const uriOf = (d: DocumentLike): string => {
    if (typeof (d as TextDocument).uri?.toString === "function") return (d as TextDocument).uri.toString();
    const raw = (d as { uri?: string }).uri ?? (d as { path?: string }).path ?? "";
    return raw.startsWith("file:") || raw.startsWith("content:") ? raw : `file://${raw}`;
  };

  /** Starts the server once; concurrent callers share the same attempt. */
  async function startServer(): Promise<boolean> {
    if (activeServer) return true;
    if (!starting) {
      starting = lsp.start(o.serverId).then(
        (ok) => {
          activeServer = ok;
          starting = undefined;
          if (!ok) void offerInstall();
          return ok;
        },
        () => {
          starting = undefined;
          return false;
        },
      );
    }
    return starting;
  }

  /** Asks once per session instead of failing silently when the server is not installed. */
  async function offerInstall(): Promise<void> {
    if (installAsked || !o.installCommand) return;
    installAsked = true;
    try {
      const choice = await window.showInformationMessage(
        `${o.label} language server is not available. Install it to get suggestions and diagnostics?`,
        "Install",
      );
      if (choice === "Install") await installServer();
    } catch {
      /* the message is optional */
    }
  }

  async function installServer(): Promise<void> {
    const ok = await lsp.install(o.serverId);
    if (ok) {
      activeServer = false;
      installAsked = false;
      await startServer();
      void window.showInformationMessage(`${o.label} language server installed.`);
    } else {
      void window.showErrorMessage(`Could not install the ${o.label} language server. Check the extension log.`);
    }
  }

  async function stopServer(): Promise<void> {
    if (!activeServer) return;
    activeServer = false;
    await lsp.stop(o.serverId);
  }

  function toCompletionItem(item: Record<string, unknown>): CompletionItem {
    const start = typeof item.editStart === "number" ? item.editStart : -1;
    const end = typeof item.editEnd === "number" ? item.editEnd : -1;
    return {
      label: String(item.label ?? ""),
      kind: typeof item.kind === "number" ? item.kind : undefined,
      detail: typeof item.detail === "string" ? item.detail : undefined,
      insertText: typeof item.insertText === "string" ? item.insertText : undefined,
      rangeStart: start >= 0 ? start : undefined,
      rangeEnd: end >= 0 ? end : undefined,
    } as CompletionItem;
  }

  /** LSP severities are 1-based, the SDK's are 0-based. */
  function toSdkDiagnostics(raw: unknown): Diagnostic[] {
    if (!Array.isArray(raw)) return [];
    const out: Diagnostic[] = [];
    for (const entry of raw) {
      if (!entry || typeof entry !== "object") continue;
      const item = entry as Record<string, unknown>;
      const sev = typeof item.severity === "number" ? item.severity : 1;
      const code = typeof item.code === "string" || typeof item.code === "number" ? item.code : undefined;
      out.push({
        range: item.range as Diagnostic["range"],
        message: String(item.message ?? ""),
        severity: Math.min(3, Math.max(0, sev - 1)),
        source: typeof item.source === "string" ? item.source : (o.diagnosticSource ?? o.serverId),
        code,
      });
    }
    return out;
  }

  async function refreshDiagnostics(document: DocumentLike): Promise<void> {
    if (!matches(lang(document)) || !hasText(document)) return;
    const uri = uriOf(document);
    const seq = (diagnosticsSeq.get(uri) ?? 0) + 1;
    diagnosticsSeq.set(uri, seq);
    try {
      const raw = await lsp.diagnostics({
        language: lang(document),
        uri,
        text: textOf(document),
        line: 0,
        character: 0,
      });
      if (diagnosticsSeq.get(uri) !== seq) return; // a newer request owns the answer
      languages.setDiagnostics(uri, toSdkDiagnostics(raw));
    } catch (error) {
      console.warn(`${o.serverId}: diagnostics failed for ${uri}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  function scheduleDiagnostics(document: DocumentLike): void {
    if (diagnosticsTimer) clearTimeout(diagnosticsTimer);
    diagnosticsTimer = setTimeout(() => {
      diagnosticsTimer = undefined;
      void refreshDiagnostics(document);
    }, 600);
  }

  const request = (document: TextDocument, line: number, character: number) => ({
    language: document.languageId,
    uri: document.uri.toString(),
    text: textOf(document),
    line,
    character,
  });

  disposables.push(
    lsp.registerServer({
      id: o.serverId,
      label: o.label,
      languages: o.extensions,
      languageId: o.languageId,
      command: o.command,
      args: o.args ?? [],
      installCommand: o.installCommand,
    }),
  );

  disposables.push(
    languages.registerCompletionItemProvider(
      selector,
      {
        async provideCompletionItems(document, position) {
          if (!matches(document.languageId) || !(await startServer())) return [];
          const items = await lsp.complete(request(document, position.line, position.character));
          return items.map((item) => toCompletionItem(item as unknown as Record<string, unknown>));
        },
      },
      o.triggerCharacters ?? ["."],
    ),
  );

  disposables.push(
    languages.registerHoverProvider(selector, {
      async provideHover(document, position) {
        if (!matches(document.languageId) || !(await startServer())) return undefined;
        return lsp.hover(request(document, position.line, position.character));
      },
    }),
  );

  disposables.push(
    languages.registerDefinitionProvider(selector, {
      async provideDefinition(document, position) {
        if (!matches(document.languageId) || !(await startServer())) return [];
        return lsp.definition(request(document, position.line, position.character));
      },
    }),
  );

  disposables.push(commands.registerCommand(`${o.extensionId}.installServer`, installServer));

  disposables.push(
    editor.onDidChangeActiveDocument((document) => {
      const active = document as unknown as DocumentLike | null | undefined;
      if (active && matches(lang(active))) {
        void startServer().then(() => {
          const known = snapshots.get(uriOf(active));
          if (known) scheduleDiagnostics(known);
          else if (hasText(active)) scheduleDiagnostics(active);
        });
      } else {
        void stopServer();
      }
    }),
  );

  disposables.push(
    editor.onDidChangeDocument((event) => {
      const snapshot = (event as unknown as { document?: DocumentLike })?.document ?? (event as unknown as DocumentLike);
      if (matches(lang(snapshot))) {
        snapshots.set(uriOf(snapshot), snapshot);
        void startServer();
        scheduleDiagnostics(snapshot);
      }
    }),
  );

  return {
    dispose() {
      if (diagnosticsTimer) clearTimeout(diagnosticsTimer);
      diagnosticsTimer = undefined;
      snapshots.clear();
      diagnosticsSeq.clear();
      for (const d of disposables.splice(0)) {
        try { d.dispose(); } catch { /* ignore */ }
      }
      void stopServer();
    },
  };
}
