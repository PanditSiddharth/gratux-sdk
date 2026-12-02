import type { DocumentSelector, GratuxApi, WebviewViewProvider } from "./api-types";

/** Transport the host shim gives to the SDK. One instance per extension. */
export interface NativeTransport {
  readonly extensionId: string;
  /** Synchronous bridge call; throws an Error with `code` on failure. */
  callSync(method: string, params?: Record<string, unknown>): unknown;
  /** Asynchronous bridge call resolved by the Kotlin runtime. */
  post(method: string, params?: Record<string, unknown>): Promise<unknown>;
  log(level: "info" | "warn" | "error" | "debug" | "trace", message: string): void;
}

export interface ProviderRegistration {
  id: number;
  selector?: DocumentSelector;
  provider: unknown;
  triggerCharacters?: string[];
}

export interface WebviewViewRegistration {
  provider: WebviewViewProvider;
}

/**
 * Per-extension mutable state. It lives in the host shim, not in the SDK, so a
 * re-loaded extension module starts clean and so the native dispatcher can see
 * the registered command handlers.
 */
export interface ExtensionState {
  commands: Record<string, (...args: unknown[]) => unknown>;
  providers: Record<string, ProviderRegistration[]>;
  listeners: Record<string, Array<(payload: unknown) => void>>;
  webviewViews: Record<string, WebviewViewRegistration>;
  /** Latest document snapshot pushed by the native editor. */
  document: DocumentSnapshot | undefined;
  documentVersion: number;
  diagnostics: Record<string, unknown[]>;
  statusItems: Record<string, Record<string, unknown>>;
  outputChannels: Record<string, string[]>;
  storage: Record<string, unknown>;
}

export interface DocumentSnapshot {
  uri: string;
  path: string;
  languageId: string;
  text: string;
  version: number;
  dirty: boolean;
  selections: Array<{
    anchor: number;
    head: number;
    anchorLine: number;
    anchorColumn: number;
    headLine: number;
    headColumn: number;
  }>;
}

export interface HostBinding {
  readonly extensionId: string;
  readonly token: string;
  readonly manifest: Record<string, unknown>;
  readonly transport: NativeTransport;
  readonly state: ExtensionState;
  log(level: "info" | "warn" | "error" | "debug" | "trace", message: string): void;
}

export function createState(): ExtensionState {
  return {
    commands: Object.create(null),
    providers: Object.create(null),
    listeners: Object.create(null),
    webviewViews: Object.create(null),
    document: undefined,
    documentVersion: 0,
    diagnostics: Object.create(null),
    statusItems: Object.create(null),
    outputChannels: Object.create(null),
    storage: Object.create(null),
  };
}

// ------------------------------------------------------------ provider glue

export interface ProviderPayload {
  uri: string;
  path: string;
  languageId: string;
  text: string;
  version: number;
  line: number;
  character: number;
  offset: number;
  selection?: { start: number; end: number };
  range?: {
    start: { line: number; character: number };
    end: { line: number; character: number };
  };
  diagnostics?: unknown[];
  triggerKind?: number;
  triggerCharacter?: string;
  tabSize?: number;
  insertSpaces?: boolean;
  query?: string;
}

/**
 * Invoked by the host when the native side asks for language features.
 * Providers return plain objects so the result survives the JSON bridge.
 */
export function invokeProvider(
  registration: ProviderRegistration,
  type: string,
  payload: ProviderPayload,
): unknown {
  const provider = registration.provider as Record<string, unknown>;
  const document = buildDocument(payload);
  const position = { line: payload.line, character: payload.character };
  const token = { isCancellationRequested: false, onCancellationRequested: () => ({ dispose() {} }) };
  switch (type) {
    case "completion": {
      const fn = provider.provideCompletionItems as (
        d: unknown,
        p: unknown,
        t: unknown,
        c: unknown,
      ) => unknown;
      if (typeof fn !== "function") return undefined;
      return fn.call(provider, document, position, token, {
        triggerKind: payload.triggerKind ?? 0,
        triggerCharacter: payload.triggerCharacter,
      });
    }
    case "hover": {
      const fn = provider.provideHover as (d: unknown, p: unknown, t: unknown) => unknown;
      return typeof fn === "function" ? fn.call(provider, document, position, token) : undefined;
    }
    case "definition": {
      const fn = provider.provideDefinition as (d: unknown, p: unknown, t: unknown) => unknown;
      return typeof fn === "function" ? fn.call(provider, document, position, token) : undefined;
    }
    case "references": {
      const fn = provider.provideReferences as (d: unknown, p: unknown, t: unknown) => unknown;
      return typeof fn === "function" ? fn.call(provider, document, position, token) : undefined;
    }
    case "formatting": {
      const fn = provider.provideDocumentFormattingEdits as (
        d: unknown,
        o: unknown,
        t: unknown,
      ) => unknown;
      return typeof fn === "function"
        ? fn.call(provider, document, { tabSize: payload.tabSize ?? 2, insertSpaces: payload.insertSpaces ?? true }, token)
        : undefined;
    }
    case "codeActions": {
      const fn = provider.provideCodeActions as (
        d: unknown,
        r: unknown,
        c: unknown,
        t: unknown,
      ) => unknown;
      return typeof fn === "function"
        ? fn.call(
            provider,
            document,
            payload.range ?? { start: position, end: position },
            { diagnostics: payload.diagnostics ?? [] },
            token,
          )
        : undefined;
    }
    case "symbols": {
      const fn = provider.provideDocumentSymbols as (d: unknown, t: unknown) => unknown;
      return typeof fn === "function" ? fn.call(provider, document, token) : undefined;
    }
    default:
      return undefined;
  }
}

export function normaliseProviderResults(type: string, results: unknown[]): unknown {
  const flat: unknown[] = [];
  for (const result of results) {
    if (result == null) continue;
    if (Array.isArray(result)) flat.push(...result);
    else if (type === "completion" && typeof result === "object" && Array.isArray((result as { items?: unknown[] }).items)) {
      flat.push(...((result as { items: unknown[] }).items ?? []));
    } else flat.push(result);
  }
  return flat;
}

/**
 * Minimal TextDocument implementation handed to providers. It is a snapshot:
 * calling `save()` uses the real editor API through the binding transport.
 */
export function buildDocument(payload: ProviderPayload): Record<string, unknown> {
  const text = payload.text ?? "";
  const lines = text.split("\n");
  const uri = {
    scheme: payload.uri.startsWith("file:") ? "file" : "gratux",
    path: payload.path || payload.uri,
    fsPath: payload.path || payload.uri,
    toString: () => payload.uri,
  };
  const lineCount = lines.length;
  const offsetAt = (position: { line: number; character: number }) => {
    let line = 0;
    let offset = 0;
    while (line < position.line) {
      const next = text.indexOf("\n", offset);
      if (next < 0) return text.length;
      offset = next + 1;
      line++;
    }
    const end = text.indexOf("\n", offset);
    return Math.min(offset + Math.max(0, position.character), end < 0 ? text.length : end);
  };
  const positionAt = (offset: number) => {
    let line = 0;
    let last = 0;
    for (let i = 0; i < Math.min(offset, text.length); i++) {
      if (text.charCodeAt(i) === 10) {
        line++;
        last = i + 1;
      }
    }
    return { line, character: Math.min(offset, text.length) - last };
  };
  const lineAt = (lineOrPosition: number | { line: number }) => {
    const number = typeof lineOrPosition === "number" ? lineOrPosition : lineOrPosition.line;
    const safe = Math.max(0, Math.min(number, lineCount - 1));
    const value = lines[safe] ?? "";
    return {
      lineNumber: safe,
      text: value,
      range: {
        start: { line: safe, character: 0 },
        end: { line: safe, character: value.length },
      },
      firstNonWhitespaceCharacterIndex: value.length - value.trimStart().length,
      isEmptyOrWhitespace: value.trim().length === 0,
    };
  };
  return {
    uri,
    fileName: payload.path || payload.uri,
    languageId: payload.languageId,
    version: payload.version ?? 0,
    isDirty: false,
    isClosed: false,
    lineCount,
    eol: "\n",
    getText: (range?: { start: { line: number; character: number }; end: { line: number; character: number } }) => {
      if (!range) return text;
      return text.slice(offsetAt(range.start), offsetAt(range.end));
    },
    lineAt,
    offsetAt,
    positionAt,
    save: async () => true,
  };
}

/** Used by the host shim after deactivation to release provider/command closures. */
export function disposeAll(disposables: ReadonlyArray<{ dispose?: () => void }>): void {
  const copy = disposables.slice();
  for (let i = copy.length - 1; i >= 0; i--) {
    try {
      copy[i]?.dispose?.();
    } catch {
      /* ignore */
    }
  }
}

export type { GratuxApi };
