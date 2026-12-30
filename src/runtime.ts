/**
 * Host-side SDK implementation.
 *
 * The app loads the compiled form of this file in the extension host and builds
 * one `GratuxApi` per extension over that extension's [HostBinding]. Extension
 * code receives this object through `require('gratux')`; it never runs this
 * file directly, which is why the npm entry point only exports types and
 * throwing stubs.
 */
import type {
  AiApi,
  AiProviderInfo,
  AiRequest,
  AiStreamHandle,
  AndroidApi,
  CodeAction,
  CodeActionProvider,
  CommandsApi,
  CompletionItem,
  CompletionItemProvider,
  CompletionList,
  ConfigApi,
  DefinitionProvider,
  Diagnostic,
  DiagnosticCollection,
  DocumentFormattingEditProvider,
  DocumentSelector,
  DocumentSymbolProvider,
  EnvApi,
  ExtensionContext,
  FileSystemApi,
  GratuxApi,
  Hover,
  HoverProvider,
  InputBoxOptions,
  LanguagesApi,
  LanguageServerSpec,
  LanguageServerStatus,
  Location,
  LspApi,
  McpApi,
  MessageOptions,
  NetworkApi,
  NetworkRequest,
  NetworkResponse,
  PermissionsApi,
  Progress,
  ProgressOptions,
  QuickPickItem,
  QuickPickOptions,
  ReferenceProvider,
  StatusBarAlignment,
  StatusBarItem,
  StatusBarItemOptions,
  StorageApi,
  Terminal,
  TerminalApi,
  TerminalOptions,
  TerminalProfile,
  TextDocument,
  TextEdit,
  Uri,
  WebSocketLike,
  WebviewView,
  WebviewViewProvider,
  WindowApi,
  WorkspaceApi,
  WorkspaceConfiguration,
  FileSystemWatcher,
} from "./api-types";
import type { CancellationToken, Disposable, Event, LogOutputChannel, Memento, OutputChannel } from "./types";
import {
  CancellationTokenSource,
  EventEmitter,
  Position,
  Range,
  Selection,
  StatusBarAlignment as Alignment,
  Uri as UriImpl,
  offsetAt,
  positionAt,
} from "./types";
import {
  buildDocument,
  invokeProvider,
  normaliseProviderResults,
  type DocumentSnapshot,
  type HostBinding,
} from "./host";

interface DocumentChangeEvent {
  readonly document: TextDocument;
  readonly contentChanges: { range: { start: { line: number; character: number }; end: { line: number; character: number } }; text: string }[];
}

export const SDK_VERSION = "2.3.0";

type Json = Record<string, unknown>;

function disposable(fn: () => void): Disposable {
  let done = false;
  return {
    dispose() {
      if (done) return;
      done = true;
      try {
        fn();
      } catch {
        /* ignore */
      }
    },
  };
}

function selectorToJson(selector: DocumentSelector | undefined): unknown {
  if (selector === undefined) return undefined;
  return selector;
}

function decodeBase64(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

/** Creates the API object handed to one extension. */
export interface ExtensionInternals {
  resolveWebviewView(viewId: string, payload: { title?: string; visible?: boolean }): void;
  deliverViewMessage(viewId: string, message: unknown): void;
  setViewVisibility(viewId: string, visible: boolean): void;
  disposeView(viewId: string): void;
}

export function createExtensionApi(binding: HostBinding): {
  api: GratuxApi;
  context: ExtensionContext;
  internal: ExtensionInternals;
} {
  const transport = binding.transport;
  const state = binding.state;

  const post = <T = unknown>(method: string, params: Json = {}): Promise<T> =>
    transport.post(method, params) as Promise<T>;
  const sync = <T = unknown>(method: string, params: Json = {}): T =>
    transport.callSync(method, params) as T;

  // ------------------------------------------------------------------ events

  const nativeEmitters = new Map<string, EventEmitter<unknown>>();
  const nativeTopics = new Set<string>();

  function nativeEvent<T>(topic: string): Event<T> {
    let emitter = nativeEmitters.get(topic);
    if (!emitter) {
      emitter = new EventEmitter<unknown>();
      nativeEmitters.set(topic, emitter);
      const bound = emitter;
      if (!nativeTopics.has(topic)) {
        nativeTopics.add(topic);
        if (!state.listeners[topic]) state.listeners[topic] = [];
        state.listeners[topic].push((payload) => bound.fire(payload));
      }
    }
    return emitter.event as Event<T>;
  }

  const onDidExecuteCommand = nativeEvent<{ id: string; args: unknown[] }>("commands.didExecute");

  // ------------------------------------------------------------- document

  function snapshot(): DocumentSnapshot | undefined {
    try {
      const raw = sync<DocumentSnapshot | null>("editor.getState");
      if (!raw) return undefined;
      state.document = raw;
      state.documentVersion = raw.version;
      return raw;
    } catch {
      return undefined;
    }
  }

  function documentFrom(snap: DocumentSnapshot): TextDocument {
    const payload = {
      uri: snap.uri,
      path: snap.path,
      languageId: snap.languageId,
      text: snap.text,
      version: snap.version,
      line: 0,
      character: 0,
      offset: 0,
    };
    const base = buildDocument(payload) as unknown as TextDocument & Record<string, unknown>;
    const doc = base as unknown as TextDocument;
    Object.defineProperty(base, "isDirty", { get: () => snap.dirty, enumerable: true });
    Object.defineProperty(base, "save", {
      value: async () => (await post<{ saved: boolean }>("editor.save")).saved,
      enumerable: false,
    });
    return doc;
  }

  function activeDocument(): TextDocument | undefined {
    const snap = snapshot();
    return snap ? documentFrom(snap) : undefined;
  }

  function currentSnapshot(): DocumentSnapshot {
    const snap = snapshot();
    if (!snap) {
      // An empty untitled document keeps editor APIs usable when no file is open.
      return {
        uri: "file:///gratux/untitled",
        path: "",
        languageId: "",
        text: "",
        version: 0,
        dirty: false,
        selections: [],
      };
    }
    return snap;
  }

  function selectionOf(snap: DocumentSnapshot, index = 0): Selection | undefined {
    const range = snap.selections[index];
    if (!range) return undefined;
    const text = snap.text;
    const start = Math.min(range.anchor, range.head);
    const end = Math.max(range.anchor, range.head);
    return new Selection(positionAt(text, range.anchor), positionAt(text, range.head));
  }

  function documentPayload(extra: Json = {}): Json {
    const snap = currentSnapshot();
    return {
      uri: snap.uri,
      path: snap.path,
      languageId: snap.languageId,
      text: snap.text,
      version: snap.version,
      dirty: snap.dirty,
      ...extra,
    };
  }

  // ------------------------------------------------------------- commands

  const commands: CommandsApi = {
    registerCommand(id, callback, thisArg) {
      if (!id) throw new Error("registerCommand: id is required");
      state.commands[id] = thisArg ? (callback as (...a: unknown[]) => unknown).bind(thisArg) : callback;
      void post("commands.register", { id });
      return disposable(() => {
        delete state.commands[id];
        void post("commands.unregister", { id });
      });
    },
    executeCommand<T = unknown>(id: string, ...args: unknown[]): Promise<T> {
      return post<T>("commands.execute", { id, args });
    },
    getCommands(): Promise<string[]> {
      return post<string[]>("commands.list");
    },
    onDidExecuteCommand,
  };

  // --------------------------------------------------------------- window

  function message(
    severity: "info" | "warning" | "error",
    messageText: string,
    optionsOrItem?: MessageOptions | string,
    ...rest: string[]
  ): Promise<string | undefined> {
    let options: MessageOptions = {};
    let items = rest;
    if (typeof optionsOrItem === "string") {
      items = [optionsOrItem, ...rest];
    } else if (optionsOrItem) {
      options = optionsOrItem;
    }
    return post<{ index: number }>("window.showMessage", {
      severity,
      message: messageText,
      detail: options.detail ?? "",
      modal: options.modal ?? false,
      items,
    }).then((result) => (result && result.index >= 0 ? items[result.index] : undefined));
  }

  const webviewViewEmitters = new Map<string, { message: EventEmitter<unknown>; visibility: EventEmitter<boolean>; dispose: EventEmitter<void> }>();

  function viewEmitters(viewId: string) {
    let entry = webviewViewEmitters.get(viewId);
    if (!entry) {
      entry = {
        message: new EventEmitter<unknown>(),
        visibility: new EventEmitter<boolean>(),
        dispose: new EventEmitter<void>(),
      };
      webviewViewEmitters.set(viewId, entry);
    }
    return entry;
  }

  const windowApi: WindowApi = {
    showInformationMessage: ((m: string, o?: MessageOptions | string, ...items: string[]) =>
      message("info", m, o, ...items)) as WindowApi["showInformationMessage"],
    showWarningMessage: ((m: string, o?: MessageOptions | string, ...items: string[]) =>
      message("warning", m, o, ...items)) as WindowApi["showWarningMessage"],
    showErrorMessage: ((m: string, o?: MessageOptions | string, ...items: string[]) =>
      message("error", m, o, ...items)) as WindowApi["showErrorMessage"],

    showQuickPick: (async (items: readonly (QuickPickItem | string)[], options?: QuickPickOptions) => {
      const normalised: QuickPickItem[] = items.map((item) =>
        typeof item === "string" ? { label: item } : item,
      );
      const result = await post<{ index?: number; indices?: number[] }>("window.showQuickPick", {
        title: options?.title ?? "",
        placeholder: options?.placeHolder ?? "",
        canPickMany: options?.canPickMany ?? false,
        items: normalised.map((item) => ({
          label: item.label,
          description: item.description ?? "",
          detail: item.detail ?? "",
          picked: item.picked ?? false,
        })),
      });
      if (!result) return undefined;
      if (options?.canPickMany && Array.isArray(result.indices)) {
        return result.indices.map((i) => normalised[i]).filter(Boolean) as QuickPickItem[];
      }
      if (typeof result.index === "number" && result.index >= 0) {
        const picked = normalised[result.index];
        return (picked?.value ?? picked) as QuickPickItem;
      }
      return undefined;
    }) as WindowApi["showQuickPick"],

    showInputBox: (options?: InputBoxOptions) =>
      post<{ value?: string }>("window.showInputBox", {
        title: options?.title ?? "",
        prompt: options?.prompt ?? "",
        placeHolder: options?.placeHolder ?? "",
        value: options?.value ?? "",
        password: options?.password ?? false,
      }).then((result) => result?.value),

    showForm: (options) =>
      post<{ values?: Record<string, string | boolean> | null }>("window.showForm", {
        title: options.title,
        message: options.message ?? "",
        submitLabel: options.submitLabel ?? "OK",
        fields: options.fields,
      }).then((result) => result?.values ?? undefined),

    showCustomDialog: (options) =>
      post<{ index: number }>("window.showDialog", {
        title: options.title,
        message: options.message ?? "",
        buttons: options.buttons ?? ["OK"],
      }).then((result) => (result?.index ?? 0)),

    createStatusBarItem(options?: StatusBarItemOptions) {
      const id = `status-${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
      let text = "";
      let tooltip: string | undefined;
      let commandId: string | undefined;
      let visible = false;
      const push = (show: boolean) => {
        void post("window.setStatusBarItem", {
          id,
          text,
          tooltip: tooltip ?? "",
          command: commandId ?? "",
          alignment: options?.alignment ?? Alignment.Left,
          priority: options?.priority ?? 0,
          visible: show,
        });
      };
      const item: StatusBarItem = {
        id,
        get text() {
          return text;
        },
        set text(value: string) {
          text = value ?? "";
          if (visible) push(true);
        },
        get tooltip() {
          return tooltip;
        },
        set tooltip(value: string | undefined) {
          tooltip = value;
          if (visible) push(true);
        },
        get command() {
          return commandId;
        },
        set command(value: string | undefined) {
          commandId = value;
          if (visible) push(true);
        },
        show() {
          visible = true;
          push(true);
        },
        hide() {
          visible = false;
          push(false);
        },
        dispose() {
          void post("window.disposeStatusBarItem", { id });
        },
      };
      state.statusItems[id] = {};
      return item;
    },

    createOutputChannel(name: string): OutputChannel {
      const id = `out-${name}`;
      if (!state.outputChannels[id]) state.outputChannels[id] = [];
      void post("window.createOutputChannel", { id, name });
      return {
        name,
        append(value: string) {
          state.outputChannels[id].push(value);
          void post("window.appendOutput", { id, text: value, name });
        },
        appendLine(value: string) {
          this.append(`${value}\n`);
        },
        clear() {
          state.outputChannels[id] = [];
          void post("window.clearOutput", { id });
        },
        show() {
          void post("window.showOutput", { id });
        },
        hide() {
          void post("window.hideOutput", { id });
        },
        dispose() {
          delete state.outputChannels[id];
          void post("window.disposeOutput", { id });
        },
      };
    },

    createLogOutputChannel(name: string): LogOutputChannel {
      const channel = this.createOutputChannel(name) as LogOutputChannel;
      const stamp = () => new Date().toISOString().substring(11, 23);
      const original = channel.appendLine.bind(channel);
      channel.appendLine = (value: string) => original(`[${stamp()}] ${value}`);
      channel.info = (m: string) => channel.appendLine(`INFO ${m}`);
      channel.warn = (m: string) => channel.appendLine(`WARN ${m}`);
      channel.error = (m: string | Error) => channel.appendLine(`ERROR ${m instanceof Error ? m.message : m}`);
      channel.debug = (m: string) => channel.appendLine(`DEBUG ${m}`);
      return channel;
    },

    async withProgress<T>(
      options: ProgressOptions,
      task: (progress: Progress<{ message?: string; increment?: number }>, token: CancellationToken) => Promise<T>,
    ): Promise<T> {
      const started = await post<{ id: string }>("window.progressStart", {
        title: options.title,
        cancellable: options.cancellable ?? false,
      });
      const id = started?.id ?? "";
      const cts = new CancellationTokenSource();
      const cancelListener = nativeEvent<{ id: string }>("window.progressCancelled")((event) => {
        if (event?.id === id) cts.cancel();
      });
      const progress: Progress<{ message?: string; increment?: number }> = {
        report(value) {
          void post("window.progressReport", { id, ...value });
        },
      };
      try {
        return await task(progress, cts.token);
      } finally {
        cancelListener.dispose();
        cts.dispose();
        void post("window.progressEnd", { id });
      }
    },

    registerWebviewViewProvider(viewId: string, provider: WebviewViewProvider): Disposable {
      state.webviewViews[viewId] = { provider };
      void post("window.registerWebviewViewProvider", { viewId });
      return disposable(() => {
        delete state.webviewViews[viewId];
        void post("window.unregisterWebviewViewProvider", { viewId });
      });
    },

    async setExtensionDetails(details): Promise<void> {
      await post("window.setDetails", { rows: details.rows ?? [], actions: details.actions ?? [] });
    },

    async clearExtensionDetails(): Promise<void> {
      await post("window.clearDetails");
    },

    async showView(viewId: string): Promise<void> {
      await post("window.showView", { viewId });
    },

    async hideView(viewId: string): Promise<void> {
      await post("window.hideView", { viewId });
    },

    async closeView(viewId: string): Promise<void> {
      await post("window.closeView", { viewId });
    },

    onDidChangeActiveWebviewView: nativeEvent<{ viewId: string } | undefined>("window.activeWebviewView"),
  };

  /** Called by the host shim when Kotlin opens a contributed view. */
  function resolveWebviewView(viewId: string, payload: { title?: string; visible?: boolean }): void {
    const registration = state.webviewViews[viewId];
    if (!registration) return;
    const emitters = viewEmitters(viewId);
    let html = "";
    const webview = {
      get html() {
        return html;
      },
      set html(value: string) {
        html = value ?? "";
        void post("window.webviewHtml", { viewId, html });
      },
      options: { enableScripts: true },
      postMessage: (message: unknown) =>
        post<{ delivered: boolean }>("window.webviewPostMessage", { viewId, message }).then(
          (result) => Boolean(result?.delivered),
        ),
      onDidReceiveMessage: emitters.message.event,
      asWebviewUri: (path: string) => {
        const extensionPath = String(binding.manifest.__extensionPath ?? "").replace(/[\\/]+$/, "");
        let relativePath = path;
        if (path.startsWith("file:")) relativePath = UriImpl.parse(path).fsPath;
        if (extensionPath && (relativePath === extensionPath || relativePath.startsWith(`${extensionPath}/`))) {
          relativePath = relativePath.slice(extensionPath.length);
        } else if (relativePath.startsWith("/")) {
          throw new Error("Webview resources must be inside the extension package");
        }
        const segments = relativePath.split(/[\\/]+/).filter((segment) => segment && segment !== ".");
        if (segments.some((segment) => segment === "..")) {
          throw new Error("Webview resource path cannot escape the extension package");
        }
        return UriImpl.parse(
          `https://gratux.extension/${encodeURIComponent(binding.extensionId)}/${segments.map(encodeURIComponent).join("/")}`,
        );
      },
    };
    const view: WebviewView = {
      viewId,
      title: payload.title ?? viewId,
      visible: payload.visible ?? true,
      webview,
      show() {
        void post("window.showView", { viewId });
      },
      onDidChangeVisibility: emitters.visibility.event,
      onDidDispose: emitters.dispose.event,
    };
    const subscriptions: Disposable[] = [];
    try {
      void Promise.resolve(
        state.webviewViews[viewId].provider.resolveWebviewView(view, { subscriptions }, {
          isCancellationRequested: false,
          onCancellationRequested: () => disposable(() => {}),
        }),
      ).catch((error: unknown) => {
        binding.log("error", `view provider ${viewId} failed: ${String(error)}`);
      });
    } catch (error) {
      binding.log("error", `view provider ${viewId} failed: ${String(error)}`);
    }
  }

  // ------------------------------------------------------------- workspace

  function workspaceInfo(): { root: string; name: string; folders: { path: string; name: string }[] } {
    try {
      return sync("workspace.info");
    } catch {
      return { root: "", name: "", folders: [] };
    }
  }

  function configuration(section = ""): WorkspaceConfiguration {
    return {
      get<T>(key: string, defaultValue?: T): T | undefined {
        const full = section ? `${section}.${key}` : key;
        try {
          const result = sync<{ value: unknown; found: boolean }>("config.get", { key: full });
          return (result?.found ? (result.value as T) : defaultValue) as T | undefined;
        } catch {
          return defaultValue;
        }
      },
      has(key: string): boolean {
        const full = section ? `${section}.${key}` : key;
        try {
          return Boolean(sync<{ found: boolean }>("config.get", { key: full })?.found);
        } catch {
          return false;
        }
      },
      async update(key: string, value: unknown, target = "workspace"): Promise<void> {
        const full = section ? `${section}.${key}` : key;
        await post("config.update", { key: full, value, target });
      },
    };
  }

  const workspace: WorkspaceApi = {
    get rootPath() {
      return workspaceInfo().root;
    },
    get name() {
      return workspaceInfo().name;
    },
    get rootUri() {
      return UriImpl.file(workspaceInfo().root);
    },
    get folders() {
      return workspaceInfo().folders.map((folder) => ({
        uri: UriImpl.file(folder.path),
        name: folder.name,
        path: folder.path,
      }));
    },
    getInfo() {
      const info = workspaceInfo();
      return {
        root: info.root,
        name: info.name,
        folders: info.folders.map((folder) => ({
          uri: UriImpl.file(folder.path),
          name: folder.name,
          path: folder.path,
        })),
      };
    },
    relativePath(path: string) {
      const root = workspaceInfo().root.replace(/\/+$/, "");
      if (root && path.startsWith(`${root}/`)) return path.substring(root.length + 1);
      return path;
    },
    findFiles(include, exclude, maxResults = 200) {
      return post("workspace.findFiles", { include, exclude: exclude ?? "", maxResults });
    },
    async openFile(path, options) {
      await post("workspace.openFile", {
        path,
        line: options?.line ?? 0,
        column: options?.column ?? 0,
        preview: options?.preview ?? true,
      });
    },
    async saveAll() {
      const result = await post<{ saved: boolean }>("workspace.saveAll");
      return Boolean(result?.saved);
    },
    watch(pattern = "**/*", options) {
      const unsubscribers: Disposable[] = [];
      const created = new EventEmitter<{ path: string }>();
      const changed = new EventEmitter<{ path: string }>();
      const deleted = new EventEmitter<{ path: string }>();
      let watchId = "";
      void post<{ id: string }>("workspace.watch", {
        pattern,
        recursive: options?.recursive ?? true,
      }).then((result) => {
        watchId = result?.id ?? "";
      });
      const entry = (topic: string, emitter: EventEmitter<{ path: string }>) => {
        unsubscribers.push(
          nativeEvent<{ watchId: string; path: string }>(topic)((event) => {
            if (!watchId || event?.watchId === watchId) emitter.fire({ path: event.path });
          }),
        );
      };
      entry("workspace.fileCreated", created);
      entry("workspace.fileChanged", changed);
      entry("workspace.fileDeleted", deleted);
      const watcher: FileSystemWatcher = {
        pattern,
        onDidCreate: created.event,
        onDidChange: changed.event,
        onDidDelete: deleted.event,
        dispose() {
          unsubscribers.forEach((d) => d.dispose());
          if (watchId) void post("workspace.unwatch", { id: watchId });
          created.dispose();
          changed.dispose();
          deleted.dispose();
        },
      };
      return watcher;
    },
    getConfiguration(section?: string) {
      return configuration(section);
    },
    onDidChangeWorkspaceFolders: nativeEvent<{ root: string; name: string }>("workspace.didChangeRoot"),
    onDidCreateFiles: nativeEvent<{ path: string }>("workspace.fileCreated"),
    onDidChangeFiles: nativeEvent<{ path: string }>("workspace.fileChanged"),
    onDidDeleteFiles: nativeEvent<{ path: string }>("workspace.fileDeleted"),
  };

  // ------------------------------------------------------------------- fs

  const fs: FileSystemApi = {
    readFile: (path) => post<string>("fs.readFile", { path }),
    readFileBytes: async (path) => decodeBase64(await post<string>("fs.readFileBytes", { path })),
    readFileSync: (path) => sync<string>("fs.readFileSync", { path }) ?? "",
    writeFile: async (path, content) => {
      await post("fs.writeFile", { path, content });
    },
    writeFileSync: (path, content) => {
      sync("fs.writeFileSync", { path, content });
    },
    exists: (path) => Boolean(sync<boolean>("fs.exists", { path })),
    stat: (path) => post("fs.stat", { path }) as Promise<ReturnType<FileSystemApi["statSync"]>>,
    statSync: (path) => sync("fs.stat", { path }) as ReturnType<FileSystemApi["statSync"]>,
    readDirectory: (path) => post("fs.readDirectory", { path }),
    createDirectory: async (path) => {
      await post("fs.createDirectory", { path });
    },
    delete: async (path, options) => {
      await post("fs.delete", { path, recursive: options?.recursive ?? true });
    },
    rename: async (from, to) => {
      await post("fs.rename", { from, to });
    },
    copy: async (from, to) => {
      await post("fs.copy", { from, to });
    },
    resolveWorkspacePath(relative) {
      const info = workspaceInfo();
      if (!info.root) return undefined;
      const parts: string[] = [];
      for (const segment of relative.split("/")) {
        if (!segment || segment === ".") continue;
        if (segment === "..") {
          if (!parts.length) return undefined;
          parts.pop();
        } else {
          parts.push(segment);
        }
      }
      const resolved = `${info.root.replace(/\/+$/, "")}/${parts.join("/")}`;
      return resolved.startsWith(info.root) ? resolved : undefined;
    },
    onDidChange: nativeEvent<{ path: string; type: "created" | "changed" | "deleted" }>("fs.didChange"),
  };

  // --------------------------------------------------------------- editor

  const editor: GratuxApi["editor"] = {
    getActiveDocument(): TextDocument | undefined {
      return activeDocument();
    },
    getActiveEditorState() {
      const snap = snapshot();
      if (!snap) return undefined;
      const doc = documentFrom(snap);
      const selections = snap.selections.map(
        (range) => new Selection(positionAt(snap.text, range.anchor), positionAt(snap.text, range.head)),
      );
      const primary = selections[0];
      if (!primary) return undefined;
      return {
        document: doc,
        selection: primary,
        selections,
        visibleRanges: [new Range(new Position(0, 0), positionAt(snap.text, snap.text.length))],
      };
    },
    getText() {
      return currentSnapshot().text;
    },
    getSelection() {
      return selectionOf(currentSnapshot());
    },
    getSelections() {
      const snap = currentSnapshot();
      return snap.selections.map(
        (range) => new Selection(positionAt(snap.text, range.anchor), positionAt(snap.text, range.head)),
      );
    },
    insertText: async (text) => (await post<{ ok: boolean }>("editor.insertText", { text })).ok,
    replaceSelection: async (text) => (await post<{ ok: boolean }>("editor.replaceSelection", { text })).ok,
    replaceRange: async (start, end, text) =>
      (await post<{ ok: boolean }>("editor.replaceRange", { start, end, text })).ok,
    applyEdits: async (edits) => (await post<{ ok: boolean }>("editor.applyEdits", { edits })).ok,
    setSelection: async (start, end) =>
      (await post<{ ok: boolean }>("editor.setSelection", { anchor: start, head: end ?? start })).ok,
    revealLine: async (line, column) => (await post<{ ok: boolean }>("editor.revealLine", { line, column: column ?? 1 })).ok,
    save: async () => (await post<{ saved: boolean }>("editor.save")).saved,
    openFile: async (path, options) =>
      (await post<{ ok: boolean }>("workspace.openFile", { path, line: options?.line ?? 0, column: options?.column ?? 0 })).ok,
    find: (query, options) => post("editor.find", { query, ...options }),
    replaceAll: (query, replacement, options) =>
      post<{ count: number }>("editor.replaceAll", { query, replacement, caseSensitive: options?.caseSensitive ?? false })
        .then((r) => r?.count ?? 0),
    setDecorations: async (owner, decorations) =>
      (await post<{ ok: boolean }>("editor.setDecorations", { owner, decorations })).ok,
    clearDecorations: async (owner) => (await post<{ ok: boolean }>("editor.clearDecorations", { owner })).ok,
    onDidChangeActiveDocument: nativeEvent("editor.activeChanged") as Event<TextDocument | undefined>,
    onDidChangeDocument: nativeEvent("editor.documentChanged") as Event<DocumentChangeEvent>,
    onDidChangeSelection: nativeEvent("editor.selectionChanged"),
    onDidSaveDocument: nativeEvent("editor.saved"),
  };

  // ------------------------------------------------------------ languages

  let providerSequence = 0;

  function registerProvider(
    type: string,
    selector: DocumentSelector | undefined,
    provider: unknown,
    triggerCharacters?: string[],
  ): Disposable {
    const id = ++providerSequence;
    if (!state.providers[type]) state.providers[type] = [];
    state.providers[type].push({ id, selector, provider, triggerCharacters });
    void post("languages.registerProvider", {
      id,
      type,
      selector: selectorToJson(selector),
      triggerCharacters: triggerCharacters ?? [],
    });
    return disposable(() => {
      const list = state.providers[type] ?? [];
      const index = list.findIndex((entry) => entry.id === id);
      if (index >= 0) list.splice(index, 1);
      void post("languages.unregisterProvider", { type, id });
    });
  }

  function makeCollection(name: string): DiagnosticCollection {
    const store: Record<string, Diagnostic[]> = {};
    return {
      name,
      set(uri, diagnostics) {
        store[uri] = diagnostics;
        void post("languages.setDiagnostics", { uri, diagnostics, owner: name });
      },
      get(uri) {
        return store[uri] ?? [];
      },
      delete(uri) {
        delete store[uri];
        void post("languages.setDiagnostics", { uri, diagnostics: [], owner: name });
      },
      clear() {
        for (const uri of Object.keys(store)) {
          void post("languages.setDiagnostics", { uri, diagnostics: [], owner: name });
        }
        for (const key of Object.keys(store)) delete store[key];
      },
      dispose() {
        this.clear();
      },
    };
  }

  const languages: LanguagesApi = {
    register(language) {
      void post("languages.registerLanguage", language);
      return disposable(() => {
        void post("languages.unregisterLanguage", { id: language.id });
      });
    },
    getLanguages: () => post<{ id: string; extensions: string[]; aliases: string[] }[]>("languages.list"),
    registerCompletionItemProvider: (selector, provider: CompletionItemProvider, triggerCharacters) =>
      registerProvider("completion", selector, provider, triggerCharacters),
    registerHoverProvider: (selector, provider: HoverProvider) => registerProvider("hover", selector, provider),
    registerDefinitionProvider: (selector, provider: DefinitionProvider) =>
      registerProvider("definition", selector, provider),
    registerReferenceProvider: (selector, provider: ReferenceProvider) =>
      registerProvider("references", selector, provider),
    registerDocumentFormattingEditProvider: (selector, provider: DocumentFormattingEditProvider) =>
      registerProvider("formatting", selector, provider),
    registerCodeActionProvider: (selector, provider: CodeActionProvider) =>
      registerProvider("codeActions", selector, provider),
    registerDocumentSymbolProvider: (selector, provider: DocumentSymbolProvider) =>
      registerProvider("symbols", selector, provider),
    createDiagnosticCollection: (name = "diagnostics") => makeCollection(name),
    setDiagnostics(uri, diagnostics) {
      void post("languages.setDiagnostics", { uri, diagnostics, owner: "extension" });
    },
    getDiagnostics: (uri) =>
      post<{ uri: string; diagnostics: Diagnostic[] }[]>("languages.getDiagnostics", uri ? { uri } : {}),
    // Diagnostic objects are plain JSON; the native side repaints line decorations.
    onDidChangeDiagnostics: nativeEvent("languages.diagnosticsChanged"),
  };

  // ------------------------------------------------------------------ lsp

  const lsp: LspApi = {
    registerServer(spec: LanguageServerSpec) {
      void post("lsp.registerServer", spec as unknown as Json);
      return disposable(() => {
        void post("lsp.unregisterServer", { id: spec.id });
      });
    },
    install: (id) => post<{ ok: boolean }>("lsp.install", { id }).then((r) => Boolean(r?.ok)),
    start: (id) => post<{ ok: boolean }>("lsp.start", { id }).then((r) => Boolean(r?.ok)),
    stop: (id) => post<{ ok: boolean }>("lsp.stop", { id }).then((r) => Boolean(r?.ok)),
    status: () => post<LanguageServerStatus[]>("lsp.status"),
    complete: (request) =>
      post<CompletionItem[]>("lsp.complete", request as unknown as Json).then((r) => r ?? []),
    hover: (request) =>
      post<Hover | null>("lsp.hover", request as unknown as Json).then((r) =>
        r && Object.keys(r).length ? r : undefined,
      ),
    definition: (request) =>
      post<Location[]>("lsp.definition", request as unknown as Json).then((r) => r ?? []),
    diagnostics: (request) =>
      post<Diagnostic[]>("lsp.diagnostics", request as unknown as Json).then((r) => r ?? []),
    onDidChangeStatus: nativeEvent("lsp.statusChanged"),
  };

  // ------------------------------------------------------------- terminal

  const terminalObjects = new Map<string, Terminal>();
  const terminalCloseEmitters = new Map<string, EventEmitter<{ exitCode: number | undefined }>>();
  const terminalDataEmitters = new Map<string, EventEmitter<string>>();
  const onDidWriteTerminalData = nativeEvent<{ id: string; data: string }>("terminal.data");
  onDidWriteTerminalData((event) => {
    const emitter = terminalDataEmitters.get(event.id);
    emitter?.fire(event.data);
  });
  const onDidCloseTerminal = nativeEvent<{ id: string; exitCode?: number }>("terminal.closed");
  onDidCloseTerminal((event) => {
    terminalCloseEmitters.get(event.id)?.fire({ exitCode: event.exitCode });
    terminalDataEmitters.delete(event.id);
    terminalCloseEmitters.delete(event.id);
    terminalObjects.delete(event.id);
  });

  function makeTerminal(info: { id: string; name: string; cwd: string; pid: number; shellPath?: string }): Terminal {
    if (!terminalDataEmitters.has(info.id)) terminalDataEmitters.set(info.id, new EventEmitter<string>());
    if (!terminalCloseEmitters.has(info.id)) terminalCloseEmitters.set(info.id, new EventEmitter());
    const dataEmitter = terminalDataEmitters.get(info.id)!;
    const closeEmitter = terminalCloseEmitters.get(info.id)!;
    const terminal: Terminal = {
      id: info.id,
      get name() {
        return info.name;
      },
      get cwd() {
        return info.cwd;
      },
      get shellPath() {
        return info.shellPath ?? "";
      },
      get pid() {
        return info.pid;
      },
      sendText: async (text, addNewline = true) =>
        (await post<{ ok: boolean }>("terminal.sendText", { id: info.id, text, addNewline })).ok,
      execute: async (command) => (await post<{ ok: boolean }>("terminal.execute", { id: info.id, command })).ok,
      read: () => post<string>("terminal.read", { id: info.id }),
      resize: async (cols, rows) =>
        (await post<{ ok: boolean }>("terminal.resize", { id: info.id, cols, rows })).ok,
      show: async () => {
        await post("terminal.show", { id: info.id });
      },
      close() {
        void post("terminal.close", { id: info.id });
      },
      onDidWriteData: dataEmitter.event,
      onDidClose: closeEmitter.event,
    };
    terminalObjects.set(info.id, terminal);
    return terminal;
  }

  const terminal: TerminalApi = {
    createTerminal(options?: TerminalOptions | string): Terminal {
      const opts: TerminalOptions = typeof options === "string" ? { name: options } : options ?? {};
      // The native id is returned synchronously so the Terminal object is usable at once.
      const created = sync<{ id: string; name: string; cwd: string; pid: number; shellPath: string }>(
        "terminal.create",
        {
          name: opts.name ?? "",
          cwd: opts.cwd ?? "",
          env: opts.env ?? {},
          showInPanel: opts.showInPanel ?? false,
        },
      );
      return makeTerminal(created);
    },
    getTerminal(id: string) {
      return terminalObjects.get(id);
    },
    get terminals(): readonly Terminal[] {
      return Array.from(terminalObjects.values());
    },
    list: () => post("terminal.list"),
    getProfiles: () => post<TerminalProfile[]>("terminal.getProfiles"),
    show: async (id?: string) => {
      await post("terminal.show", id ? { id } : {});
    },
    onDidOpenTerminal: nativeEvent("terminal.opened"),
    onDidCloseTerminal,
    onDidWriteTerminalData,
    get activeTerminal() {
      // The native side keeps track of the tab that is visible.
      const id = sync<{ id: string }>("terminal.active").id;
      return terminalObjects.get(id);
    },
  };

  // -------------------------------------------------------------- network

  const network: NetworkApi = {
    fetch: (request, token) => {
      const options: NetworkRequest = typeof request === "string" ? { url: request } : request;
      if (token?.isCancellationRequested) return Promise.reject(new Error("Request cancelled"));
      return post<NetworkResponse>("network.fetch", options as unknown as Json);
    },
    cancelAll: async () => {
      await post("network.cancelAll");
    },
    async createWebSocket(url, protocols) {
      // Permission check happens natively before the socket is created; the
      // WebSocket itself runs in the host's JS engine (real network, no shim).
      await post("network.authorizeWebSocket", { url });
      const open = new EventEmitter<void>();
      const message = new EventEmitter<string>();
      const error = new EventEmitter<{ message: string }>();
      const close = new EventEmitter<{ code: number; reason: string }>();
      const socket = new WebSocket(url, protocols);
      socket.onopen = () => open.fire();
      socket.onmessage = (event) => message.fire(typeof event.data === "string" ? event.data : String(event.data));
      socket.onerror = () => error.fire({ message: "WebSocket error" });
      socket.onclose = (event) => {
        close.fire({ code: event.code ?? 0, reason: event.reason ?? "" });
      };
      const wrapper: WebSocketLike = {
        url,
        send: (data: string) => socket.send(data),
        close: (code?: number, reason?: string) => socket.close(code, reason),
        onOpen: open.event,
        onMessage: message.event,
        onError: error.event,
        onClose: close.event,
        dispose: () => socket.close(),
      };
      return wrapper;
    },
    onDidCompleteRequest: nativeEvent("network.completed"),
  };

  // -------------------------------------------------------------- storage

  function localMemento(prefix: string): Memento {
    const cache: Record<string, unknown> = {};
    return {
      get<T>(key: string, defaultValue?: T): T | undefined {
        const full = `${prefix}${key}`;
        if (full in cache) return cache[full] as T;
        try {
          const result = sync<{ found: boolean; value: unknown }>("storage.get", { key: full });
          if (result?.found) {
            cache[full] = result.value;
            return result.value as T;
          }
        } catch {
          /* ignore */
        }
        return defaultValue;
      },
      update(key: string, value: unknown): Promise<void> {
        cache[`${prefix}${key}`] = value;
        return post("storage.set", { key: `${prefix}${key}`, value }).then(() => undefined);
      },
      keys(): readonly string[] {
        return Object.keys(cache).map((entry) => entry.substring(prefix.length));
      },
    };
  }

  const storage: StorageApi = {
    get<T>(key: string, defaultValue?: T): T | undefined {
      try {
        const result = sync<{ found: boolean; value: unknown }>("storage.get", { key });
        return (result?.found ? (result.value as T) : defaultValue) as T | undefined;
      } catch {
        return defaultValue;
      }
    },
    async set(key, value) {
      await post("storage.set", { key, value });
    },
    async delete(key) {
      await post("storage.delete", { key });
    },
    keys: () => sync<string[]>("storage.keys") ?? [],
    async clear() {
      await post("storage.clear");
    },
    secrets: {
      get: (key) => post<{ value?: string }>("storage.secretGet", { key }).then((r) => r?.value),
      set: async (key, value) => {
        await post("storage.secretSet", { key, value });
      },
      delete: async (key) => {
        await post("storage.secretDelete", { key });
      },
    },
    onDidChange: nativeEvent("storage.didChange"),
  };

  // --------------------------------------------------------------- config

  const config: ConfigApi = {
    get<T>(key: string, defaultValue?: T): T | undefined {
      return configuration().get<T>(key, defaultValue);
    },
    has: (key) => configuration().has(key),
    update: (key, value, target) => configuration().update(key, value, target),
    onDidChange: nativeEvent("config.didChange"),
    getConfiguration: (section) => configuration(section),
  };

  // -------------------------------------------------------------- android

  const android: AndroidApi = {
    showNotification: async (options) =>
      (await post<{ ok: boolean }>("android.showNotification", options)).ok,
    copyToClipboard: async (text) => (await post<{ ok: boolean }>("android.copyToClipboard", { text })).ok,
    readClipboard: () => post<string>("android.readClipboard"),
    share: async (options) => (await post<{ ok: boolean }>("android.share", options)).ok,
    openUrl: async (url) => (await post<{ ok: boolean }>("android.openUrl", { url })).ok,
    getDeviceInfo: () => sync("android.deviceInfo"),
    pickDocument: (options) => post("android.pickDocument", options ?? {}),
    readDocument: (uri) => post<string>("android.readDocument", { uri }),
    readDocumentBytes: async (uri) => decodeBase64(await post<string>("android.readDocumentBytes", { uri })),
    writeDocument: async (uri, content) =>
      (await post<{ ok: boolean }>("android.writeDocument", { uri, content })).ok,
    onDidChangeLifecycle: nativeEvent("android.lifecycle"),
  };

  // ------------------------------------------------------------------- ai

  const streamHandles = new Map<string, { chunks: EventEmitter<string>; done: EventEmitter<string>; error: EventEmitter<string> }>();

  function streamEmitters(requestId: string) {
    let entry = streamHandles.get(requestId);
    if (!entry) {
      entry = { chunks: new EventEmitter(), done: new EventEmitter(), error: new EventEmitter() };
      streamHandles.set(requestId, entry);
    }
    return entry;
  }

  nativeEvent<{ requestId: string; chunk: string }>("ai.chunk")((event) => {
    streamEmitters(event.requestId).chunks.fire(event.chunk);
  });
  nativeEvent<{ requestId: string; text: string }>("ai.done")((event) => {
    streamEmitters(event.requestId).done.fire(event.text);
  });
  nativeEvent<{ requestId: string; error: string }>("ai.error")((event) => {
    streamEmitters(event.requestId).error.fire(event.error);
  });

  const ai: AiApi = {
    getProviders: () => post<AiProviderInfo[]>("ai.providers"),
    request: (options) => post<{ text: string }>("ai.request", options as unknown as Json).then((r) => r.text),
    stream(options) {
      const requestId = options.requestId ?? `ai-${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
      const emitters = streamEmitters(requestId);
      if (options.onChunk) emitters.chunks.event(options.onChunk);
      if (options.onDone) emitters.done.event(options.onDone);
      if (options.onError) emitters.error.event(options.onError);
      const textPromise = new Promise<string>((resolve, reject) => {
        emitters.done.event((text) => resolve(text));
        emitters.error.event((error) => reject(new Error(error)));
      });
      void post("ai.stream", { ...options, requestId } as unknown as Json);
      const handle: AiStreamHandle = {
        requestId,
        text: textPromise,
        dispose: () => {
          void post("ai.cancel", { requestId });
        },
      };
      return handle;
    },
    cancel: (requestId) => post<{ ok: boolean }>("ai.cancel", { requestId }).then((r) => Boolean(r?.ok)),
    getModels: (provider) => post<string[]>("ai.models", provider ? { provider } : {}),
    onDidRegisterProvider: nativeEvent("ai.providerRegistered"),
  };

  // ------------------------------------------------------------------ mcp

  const mcp: McpApi = {
    registerTool(tool, handler) {
      // Kotlin runs the handler through the command channel under this id.
      const command = `mcp:${binding.extensionId}:ext_${tool.name}`;
      state.commands[command] = handler as (...a: unknown[]) => unknown;
      void post("mcp.registerTool", { ...tool } as unknown as Json);
      return disposable(() => {
        delete state.commands[command];
        void post("mcp.unregisterTool", { name: tool.name });
      });
    },
  };

  // ------------------------------------------------------------------ env

  let cachedEnv: (EnvApi & Json) | undefined;
  function envInfo(): EnvApi & Json {
    if (!cachedEnv) {
      try {
        cachedEnv = sync("env.info");
      } catch {
        cachedEnv = {} as EnvApi & Json;
      }
    }
    return cachedEnv!;
  }

  const env: EnvApi = {
    get appVersion() {
      return String((envInfo() as unknown as Json).appVersion ?? "");
    },
    get sdkVersion() {
      return String((envInfo() as unknown as Json).sdkVersion ?? SDK_VERSION);
    },
    get platform() {
      return String((envInfo() as unknown as Json).platform ?? "android");
    },
    get arch() {
      return String((envInfo() as unknown as Json).arch ?? "");
    },
    get prefix() {
      return String((envInfo() as unknown as Json).prefix ?? "");
    },
    get home() {
      return String((envInfo() as unknown as Json).home ?? "");
    },
    get workspace() {
      return String((envInfo() as unknown as Json).workspace ?? "");
    },
    get isTermuxInstalled() {
      return Boolean((envInfo() as unknown as Json).isTermuxInstalled);
    },
  };

  // ----------------------------------------------------------- permissions

  let granted: string[] | undefined;
  const onDidChangePermissions = nativeEvent<{ permission: string; granted: boolean }>("permissions.didChange");
  onDidChangePermissions(() => {
    granted = undefined;
  });
  const permissions: PermissionsApi = {
    check(permission: string): boolean {
      try {
        if (!granted) {
          const info = sync<{ granted: string[]; declared: string[] }>("permissions.list");
          granted = info?.granted ?? [];
        }
        return granted.includes(permission);
      } catch {
        return false;
      }
    },
    getGranted() {
      try {
        return sync<{ granted: string[] }>("permissions.list").granted ?? [];
      } catch {
        return [];
      }
    },
    getDeclared() {
      try {
        return sync<{ declared: string[] }>("permissions.list").declared ?? [];
      } catch {
        return [];
      }
    },
    async request(permission) {
      const result = await post<{ granted: boolean }>("permissions.request", { permission });
      return Boolean(result?.granted);
    },
    onDidChange: onDidChangePermissions,
  };

  const api: GratuxApi = {
    version: SDK_VERSION,
    commands,
    window: windowApi,
    workspace,
    fs,
    editor,
    languages,
    lsp,
    terminal,
    network,
    storage,
    config,
    android,
    ai,
    mcp,
    env,
    permissions,
  };

  // -------------------------------------------------------------- context

  const extensionPath = String((binding.manifest as Json).__extensionPath ?? "");
  const logChannel = windowApi.createLogOutputChannel(String((binding.manifest as Json).name ?? binding.extensionId));
  const globalState = localMemento("global.");
  const workspaceState = localMemento("workspace.");
  const context: ExtensionContext = {
    extensionId: binding.extensionId,
    extensionPath,
    extension: {
      id: binding.extensionId,
      packageJSON: binding.manifest,
      extensionUri: UriImpl.file(extensionPath),
    },
    subscriptions: [],
    globalState,
    workspaceState,
    storage: localMemento("state."),
    log: logChannel,
    asAbsolutePath(relativePath: string): string {
      return `${extensionPath.replace(/\/+$/, "")}/${relativePath.replace(/^\/+/, "")}`;
    },
  };

  const internal: ExtensionInternals = {
    resolveWebviewView,
    deliverViewMessage(viewId: string, message: unknown) {
      viewEmitters(viewId).message.fire(message);
    },
    setViewVisibility(viewId: string, visible: boolean) {
      viewEmitters(viewId).visibility.fire(visible);
    },
    disposeView(viewId: string) {
      const emitters = webviewViewEmitters.get(viewId);
      if (!emitters) return;
      emitters.dispose.fire();
      emitters.dispose.dispose();
      emitters.message.dispose();
      emitters.visibility.dispose();
      webviewViewEmitters.delete(viewId);
    },
  };

  return { api, context, internal };
}

export { invokeProvider, normaliseProviderResults, buildDocument };
export type { HostBinding, DocumentSnapshot, DocumentSelector, TextEdit, CodeAction, CompletionList, Uri };
