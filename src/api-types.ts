/**
 * The public Gratux Native SDK contract (v1.0).
 *
 * These interfaces are what extension authors see. The implementations live in
 * the extension host (`runtime.ts`), which is injected by the app: an extension
 * never contains an SDK runtime copy. Build extensions as CommonJS and keep
 * `@gratux/sdk` external (the host provides it via `require`).
 */
import type {
  CancellationToken,
  Disposable,
  Event,
  LogOutputChannel,
  Memento,
  OutputChannel,
  Progress,
  ProgressOptions,
  Range,
  RangeLike,
  Selection,
  StatusBarAlignment,
  StatusBarItem,
  TextEdit,
  Uri,
} from "./types";
import type {
  CompletionContext,
  CompletionItem,
  CompletionList,
  Diagnostic,
  DocumentSymbol,
  Hover,
  Location,
  ProviderResult,
  TextDocument,
  TextDocumentChangeEvent,
  TextEditorState,
} from "./language-types";

export type {
  CancellationToken,
  Disposable,
  Event,
  LogOutputChannel,
  Memento,
  OutputChannel,
  Progress,
  ProgressOptions,
  Range,
  RangeLike,
  Selection,
  StatusBarAlignment,
  StatusBarItem,
  TextEdit,
  Uri,
} from "./types";

export type {
  CodeLens,
  CompletionContext,
  CompletionItem,
  CompletionList,
  Diagnostic,
  DiagnosticSeverity,
  DocumentSymbol,
  Hover,
  Location,
  ProviderResult,
  TextDocument,
  TextDocumentChangeEvent,
  TextEditorState,
  TextLine,
} from "./language-types";

export interface GratuxApi {
  readonly version: string;
  readonly commands: CommandsApi;
  readonly window: WindowApi;
  readonly workspace: WorkspaceApi;
  readonly fs: FileSystemApi;
  readonly editor: EditorApi;
  readonly languages: LanguagesApi;
  readonly lsp: LspApi;
  readonly terminal: TerminalApi;
  readonly network: NetworkApi;
  readonly storage: StorageApi;
  readonly config: ConfigApi;
  readonly android: AndroidApi;
  readonly ai: AiApi;
  /** Tools for AI apps connected to Gratux over MCP (Gratux 1.4.0+). */
  readonly mcp: McpApi;
  readonly env: EnvApi;
  readonly permissions: PermissionsApi;
}

// --------------------------------------------------------------------- mcp

export interface McpTool {
  /** 1-48 letters, digits, `_` or `-`. AI apps see it as `ext_<name>`. */
  name: string;
  description: string;
  /** JSON Schema of the arguments. Defaults to any object. */
  inputSchema?: Record<string, unknown>;
}

export interface McpApi {
  /**
   * Needs the `mcp.tools` permission. Register in `activate()` and use the
   * `onStartupFinished` activation event, so the tool is listed when an AI connects.
   * The user approves every call unless "Auto-approve MCP actions" is on.
   * A call has 60 seconds to answer.
   */
  registerTool(tool: McpTool, handler: (args: Record<string, unknown>) => unknown): Disposable;
}

// ---------------------------------------------------------------- commands

export interface CommandsApi {
  /**
   * Registers a command handler. The command also has to be listed in
   * `contributes.commands` to appear in the command palette before activation.
   */
  registerCommand(id: string, callback: (...args: unknown[]) => unknown, thisArg?: unknown): Disposable;
  executeCommand<T = unknown>(id: string, ...args: unknown[]): Promise<T>;
  getCommands(filterInternal?: boolean): Promise<string[]>;
  readonly onDidExecuteCommand: Event<{ id: string; args: unknown[] }>;
}

// ------------------------------------------------------------------ window

export type MessageSeverity = "info" | "warning" | "error";

export interface MessageOptions {
  modal?: boolean;
  detail?: string;
}

export interface StatusBarItemOptions {
  alignment?: StatusBarAlignment;
  priority?: number;
}

export interface QuickPickItem {
  label: string;
  description?: string;
  detail?: string;
  /** Value returned instead of the label. */
  value?: unknown;
  picked?: boolean;
}

export interface QuickPickOptions {
  title?: string;
  placeHolder?: string;
  canPickMany?: boolean;
  ignoreFocusOut?: boolean;
}

export interface InputBoxOptions {
  title?: string;
  prompt?: string;
  placeHolder?: string;
  value?: string;
  password?: boolean;
  ignoreFocusOut?: boolean;
  validateInput?: (value: string) => string | undefined | null | Promise<string | undefined | null>;
}

export interface FormField {
  /** Key of this value in the result. */
  id: string;
  label: string;
  /** Default "text". */
  type?: "text" | "password" | "select" | "checkbox";
  value?: string | boolean;
  placeHolder?: string;
  /** Choices for "select". */
  options?: string[];
  /** A text or password field that must not be blank. */
  required?: boolean;
}

export interface FormOptions {
  title: string;
  message?: string;
  fields: FormField[];
  submitLabel?: string;
}

export interface WebviewOptions {
  enableScripts?: boolean;
  retainContextWhenHidden?: boolean;
}

export interface Webview {
  /** HTML rendered in the native WebView; a bridge script is injected automatically. */
  html: string;
  readonly options: WebviewOptions;
  postMessage(message: unknown): Promise<boolean>;
  readonly onDidReceiveMessage: Event<unknown>;
  /** Resolves a package-relative path or extension-local file path to a WebView URL. */
  asWebviewUri(path: string): Uri;
}

export interface WebviewView {
  readonly viewId: string;
  readonly title: string;
  readonly visible: boolean;
  readonly webview: Webview;
  show(preserveFocus?: boolean): void;
  readonly onDidChangeVisibility: Event<boolean>;
  readonly onDidDispose: Event<void>;
}

export interface WebviewViewProvider {
  resolveWebviewView(
    view: WebviewView,
    context: { subscriptions: Disposable[] },
    token: CancellationToken,
  ): void | Promise<void>;
}

export interface ExtensionDetails {
  /** Account or status lines; a row with a command is tappable. At most 20. */
  rows?: { label: string; value: string; command?: string }[];
  /** Buttons on the Installed card. At most 8. */
  actions?: { title: string; command: string }[];
}

export interface WindowApi {
  /** Shows this extension's own details on its Extensions > Installed card. Replaces earlier details. */
  setExtensionDetails(details: ExtensionDetails): Promise<void>;
  clearExtensionDetails(): Promise<void>;
  showInformationMessage(message: string, ...items: string[]): Promise<string | undefined>;
  showInformationMessage(message: string, options: MessageOptions, ...items: string[]): Promise<string | undefined>;
  showWarningMessage(message: string, ...items: string[]): Promise<string | undefined>;
  showWarningMessage(message: string, options: MessageOptions, ...items: string[]): Promise<string | undefined>;
  showErrorMessage(message: string, ...items: string[]): Promise<string | undefined>;
  showErrorMessage(message: string, options: MessageOptions, ...items: string[]): Promise<string | undefined>;
  showQuickPick(items: readonly QuickPickItem[], options?: QuickPickOptions): Promise<QuickPickItem | undefined>;
  showQuickPick(items: readonly string[], options?: QuickPickOptions): Promise<string | undefined>;
  showInputBox(options?: InputBoxOptions): Promise<string | undefined>;
  /** A native dialog with several fields. Resolves with undefined when cancelled. */
  showForm(options: FormOptions): Promise<Record<string, string | boolean> | undefined>;
  showCustomDialog(options: {
    title: string;
    message?: string;
    buttons?: string[];
  }): Promise<number>;
  createStatusBarItem(options?: StatusBarItemOptions): StatusBarItem;
  createOutputChannel(name: string): OutputChannel;
  createLogOutputChannel(name: string): LogOutputChannel;
  withProgress<T>(options: ProgressOptions, task: (progress: Progress<{ message?: string; increment?: number }>, token: CancellationToken) => Promise<T>): Promise<T>;
  registerWebviewViewProvider(viewId: string, provider: WebviewViewProvider): Disposable;
  /** Opens a contributed view (sidebar or panel) in the IDE. */
  showView(viewId: string): Promise<void>;
  /** Hides a contributed view without closing it. */
  hideView(viewId: string): Promise<void>;
  /** Closes a contributed view and disposes its WebView. */
  closeView(viewId: string): Promise<void>;
  readonly onDidChangeActiveWebviewView: Event<{ viewId: string } | undefined>;
}

// --------------------------------------------------------------- workspace

export interface WorkspaceFolder {
  readonly uri: Uri;
  readonly name: string;
  readonly path: string;
}

export interface WorkspaceInfo {
  readonly root: string;
  readonly name: string;
  readonly folders: WorkspaceFolder[];
}

export interface WorkspaceConfiguration {
  get<T>(section: string, defaultValue?: T): T | undefined;
  has(section: string): boolean;
  update(section: string, value: unknown, target?: "global" | "workspace"): Promise<void>;
}

export interface FileSystemWatcher extends Disposable {
  readonly pattern: string;
  readonly onDidCreate: Event<{ path: string }>;
  readonly onDidChange: Event<{ path: string }>;
  readonly onDidDelete: Event<{ path: string }>;
}

export interface WorkspaceApi {
  readonly rootPath: string;
  readonly name: string;
  readonly rootUri: Uri;
  readonly folders: readonly WorkspaceFolder[];
  getInfo(): WorkspaceInfo;
  relativePath(path: string): string;
  findFiles(
    include: string,
    exclude?: string,
    maxResults?: number,
  ): Promise<{ path: string; size: number; modified: number; isDirectory: boolean }[]>;
  openFile(path: string, options?: { line?: number; column?: number; preview?: boolean }): Promise<void>;
  saveAll(): Promise<boolean>;
  watch(pattern?: string, options?: { recursive?: boolean }): FileSystemWatcher;
  getConfiguration(section?: string): WorkspaceConfiguration;
  readonly onDidChangeWorkspaceFolders: Event<{ root: string; name: string }>;
  readonly onDidCreateFiles: Event<{ path: string }>;
  readonly onDidChangeFiles: Event<{ path: string }>;
  readonly onDidDeleteFiles: Event<{ path: string }>;
}

// -------------------------------------------------------------------- fs

export interface FileStat {
  type: "file" | "directory" | "unknown";
  size: number;
  modified: number;
  path: string;
}

export interface FileSystemApi {
  readFile(path: string): Promise<string>;
  readFileBytes(path: string): Promise<Uint8Array>;
  readFileSync(path: string): string;
  writeFile(path: string, content: string): Promise<void>;
  writeFileSync(path: string, content: string): void;
  exists(path: string): boolean;
  stat(path: string): Promise<FileStat>;
  statSync(path: string): FileStat;
  readDirectory(path: string): Promise<{ name: string; path: string; type: "file" | "directory" }[]>;
  createDirectory(path: string): Promise<void>;
  delete(path: string, options?: { recursive?: boolean }): Promise<void>;
  rename(from: string, to: string): Promise<void>;
  copy(from: string, to: string): Promise<void>;
  /** Absolute path of a workspace-relative path, or undefined when it escapes the workspace. */
  resolveWorkspacePath(relative: string): string | undefined;
  readonly onDidChange: Event<{ path: string; type: "created" | "changed" | "deleted" }>;
}

// ----------------------------------------------------------------- editor

export interface EditorSelection {
  anchor: PositionLike;
  active: PositionLike;
  start: PositionLike;
  end: PositionLike;
}

export interface PositionLike {
  line: number;
  character: number;
}

export interface EditorApi {
  getActiveDocument(): TextDocument | undefined;
  getActiveEditorState(): TextEditorState | undefined;
  getText(): string;
  getSelection(): Selection | undefined;
  getSelections(): Selection[];
  insertText(text: string): Promise<boolean>;
  replaceSelection(text: string): Promise<boolean>;
  replaceRange(start: { line: number; character: number }, end: { line: number; character: number }, text: string): Promise<boolean>;
  applyEdits(edits: TextEdit[]): Promise<boolean>;
  setSelection(start: { line: number; character: number }, end?: { line: number; character: number }): Promise<boolean>;
  revealLine(line: number, column?: number): Promise<boolean>;
  save(): Promise<boolean>;
  openFile(path: string, options?: { line?: number; column?: number }): Promise<boolean>;
  find(query: string, options?: { caseSensitive?: boolean; limit?: number }): Promise<{ start: number; end: number; line: number; column: number }[]>;
  replaceAll(query: string, replacement: string, options?: { caseSensitive?: boolean }): Promise<number>;
  setDecorations(owner: string, decorations: { line: number; style?: "error" | "warning" | "info" | "highlight"; message?: string }[]): Promise<boolean>;
  clearDecorations(owner?: string): Promise<boolean>;
  readonly onDidChangeActiveDocument: Event<TextDocument | undefined>;
  readonly onDidChangeDocument: Event<TextDocumentChangeEvent>;
  readonly onDidChangeSelection: Event<{ selections: EditorSelection[] }>;
  readonly onDidSaveDocument: Event<{ path: string }>;
}

// --------------------------------------------------------------- languages

export type DocumentSelector =
  | string
  | { language?: string; scheme?: string; pattern?: string }
  | readonly (string | { language?: string; scheme?: string; pattern?: string })[];

export interface CompletionItemProvider {
  provideCompletionItems(
    document: TextDocument,
    position: { line: number; character: number },
    token: CancellationToken,
    context: CompletionContext,
  ): ProviderResult<CompletionItem[] | CompletionList>;
}

export interface HoverProvider {
  provideHover(document: TextDocument, position: { line: number; character: number }, token: CancellationToken): ProviderResult<Hover>;
}

export interface DefinitionProvider {
  provideDefinition(document: TextDocument, position: { line: number; character: number }, token: CancellationToken): ProviderResult<Location | Location[]>;
}

export interface ReferenceProvider {
  provideReferences(document: TextDocument, position: { line: number; character: number }, token: CancellationToken): ProviderResult<Location[]>;
}

export interface DocumentFormattingEditProvider {
  provideDocumentFormattingEdits(document: TextDocument, options: { tabSize: number; insertSpaces: boolean }, token: CancellationToken): ProviderResult<TextEdit[]>;
}

export interface CodeActionProvider {
  provideCodeActions(document: TextDocument, range: RangeLike, context: { diagnostics: Diagnostic[] }, token: CancellationToken): ProviderResult<CodeAction[]>;
}

export interface DocumentSymbolProvider {
  provideDocumentSymbols(document: TextDocument, token: CancellationToken): ProviderResult<DocumentSymbol[]>;
}

export interface CodeAction {
  title: string;
  kind?: string;
  edit?: { edits: TextEdit[] };
  command?: { id: string; title?: string; arguments?: unknown[] };
}

export interface DiagnosticCollection extends Disposable {
  readonly name: string;
  set(uri: string, diagnostics: Diagnostic[]): void;
  get(uri: string): readonly Diagnostic[];
  delete(uri: string): void;
  clear(): void;
}

export interface LanguagesApi {
  register(language: { id: string; extensions?: string[]; aliases?: string[] }): Disposable;
  getLanguages(): Promise<{ id: string; extensions: string[]; aliases: string[] }[]>;
  registerCompletionItemProvider(selector: DocumentSelector, provider: CompletionItemProvider, triggerCharacters?: string[]): Disposable;
  registerHoverProvider(selector: DocumentSelector, provider: HoverProvider): Disposable;
  registerDefinitionProvider(selector: DocumentSelector, provider: DefinitionProvider): Disposable;
  registerReferenceProvider(selector: DocumentSelector, provider: ReferenceProvider): Disposable;
  registerDocumentFormattingEditProvider(selector: DocumentSelector, provider: DocumentFormattingEditProvider): Disposable;
  registerCodeActionProvider(selector: DocumentSelector, provider: CodeActionProvider): Disposable;
  registerDocumentSymbolProvider(selector: DocumentSelector, provider: DocumentSymbolProvider): Disposable;
  createDiagnosticCollection(name?: string): DiagnosticCollection;
  setDiagnostics(uri: string, diagnostics: Diagnostic[]): void;
  getDiagnostics(uri?: string): Promise<{ uri: string; diagnostics: Diagnostic[] }[]>;
  readonly onDidChangeDiagnostics: Event<{ uri: string; diagnostics: Diagnostic[] }[]>;
}

// -------------------------------------------------------------------- lsp

export interface LanguageServerSpec {
  id: string;
  label?: string;
  languages: string[];
  languageId?: string;
  /** Executable inside the Gratux prefix (e.g. "typescript-language-server"). */
  command: string;
  args?: string[];
  installCommand?: string;
}

export interface LanguageServerStatus {
  id: string;
  label: string;
  installed: boolean;
  running: boolean;
}

export interface LspRequest {
  /** File extension or language id, e.g. "js" or "typescript". */
  language: string;
  /** LSP document URI, normally `document.uri.toString()`. */
  uri: string;
  /** Full document text. */
  text: string;
  /** Zero-based line. */
  line: number;
  /** Zero-based UTF-16 character offset. */
  character: number;
}

export interface LspApi {
  registerServer(spec: LanguageServerSpec): Disposable;
  /** Runs the server's installCommand and returns true on success. */
  install(id: string): Promise<boolean>;
  start(id: string): Promise<boolean>;
  stop(id: string): Promise<boolean>;
  status(): Promise<LanguageServerStatus[]>;
  /** Completion items from the language server for the document at the position. */
  complete(request: LspRequest): Promise<CompletionItem[]>;
  /** Hover text, or undefined when the server has nothing to show. */
  hover(request: LspRequest): Promise<Hover | undefined>;
  /** Definition locations. */
  definition(request: LspRequest): Promise<Location[]>;
  /** Diagnostics published by the server for the document. */
  diagnostics(request: LspRequest): Promise<Diagnostic[]>;
  readonly onDidChangeStatus: Event<LanguageServerStatus[]>;
}

// ---------------------------------------------------------------- terminal

export interface TerminalOptions {
  name?: string;
  cwd?: string;
  env?: Record<string, string>;
  /** Do not add the terminal to the visible tab strip (default true adds it). */
  showInPanel?: boolean;
}

export interface Terminal {
  readonly id: string;
  readonly name: string;
  readonly cwd: string;
  readonly shellPath: string;
  readonly pid: number;
  sendText(text: string, addNewline?: boolean): Promise<boolean>;
  execute(command: string): Promise<boolean>;
  read(): Promise<string>;
  resize(cols: number, rows: number): Promise<boolean>;
  show(preserveFocus?: boolean): Promise<void>;
  close(): void;
  readonly onDidWriteData: Event<string>;
  readonly onDidClose: Event<{ exitCode: number | undefined }>;
}

export interface TerminalProfile {
  shellPath: string;
  name: string;
  environment: Record<string, string>;
  cwd: string;
}

export interface TerminalApi {
  createTerminal(options?: TerminalOptions | string): Terminal;
  getTerminal(id: string): Terminal | undefined;
  get terminals(): readonly Terminal[];
  list(): Promise<{ id: string; name: string; cwd: string; pid: number }[]>;
  getProfiles(): Promise<TerminalProfile[]>;
  show(id?: string): Promise<void>;
  readonly onDidOpenTerminal: Event<{ id: string; name: string }>;
  readonly onDidCloseTerminal: Event<{ id: string }>;
  readonly onDidWriteTerminalData: Event<{ id: string; data: string }>;
  readonly activeTerminal: Terminal | undefined;
}

// ----------------------------------------------------------------- network

export interface NetworkRequest {
  url: string;
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE" | "HEAD";
  headers?: Record<string, string>;
  body?: string;
  timeoutMs?: number;
}

export interface NetworkResponse {
  url: string;
  status: number;
  statusText: string;
  headers: Record<string, string>;
  text: string;
  ok: boolean;
}

export interface WebSocketLike extends Disposable {
  readonly url: string;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  readonly onOpen: Event<void>;
  readonly onMessage: Event<string>;
  readonly onError: Event<{ message: string }>;
  readonly onClose: Event<{ code: number; reason: string }>;
}

export interface NetworkApi {
  fetch(request: string | NetworkRequest, token?: CancellationToken): Promise<NetworkResponse>;
  cancelAll(): Promise<void>;
  createWebSocket(url: string, protocols?: string[]): Promise<WebSocketLike>;
  readonly onDidCompleteRequest: Event<{ url: string; status: number }>;
}

// ---------------------------------------------------------------- storage

export interface StorageApi {
  get<T>(key: string, defaultValue?: T): T | undefined;
  set(key: string, value: unknown): Promise<void>;
  delete(key: string): Promise<void>;
  keys(): string[];
  clear(): Promise<void>;
  readonly secrets: {
    get(key: string): Promise<string | undefined>;
    set(key: string, value: string): Promise<void>;
    delete(key: string): Promise<void>;
  };
  readonly onDidChange: Event<{ key: string; value: unknown }>;
}

// ----------------------------------------------------------------- config

export interface ConfigApi {
  get<T>(key: string, defaultValue?: T): T | undefined;
  has(key: string): boolean;
  update(key: string, value: unknown, target?: "global" | "workspace"): Promise<void>;
  readonly onDidChange: Event<{ key: string; value: unknown; scope: "global" | "workspace" }>;
  getConfiguration(section?: string): WorkspaceConfiguration;
}

// ---------------------------------------------------------------- android

export interface DeviceInfo {
  manufacturer: string;
  model: string;
  androidVersion: string;
  sdk: number;
  abi: string;
  appVersion: string;
  packageName: string;
}

export interface PickedDocument {
  uri: string;
  name: string;
  size: number;
  mimeType: string;
}

export interface AndroidApi {
  showNotification(options: { title: string; body?: string; id?: number }): Promise<boolean>;
  copyToClipboard(text: string): Promise<boolean>;
  readClipboard(): Promise<string>;
  share(options: { text?: string; subject?: string; url?: string }): Promise<boolean>;
  openUrl(url: string): Promise<boolean>;
  getDeviceInfo(): DeviceInfo;
  pickDocument(options?: { mimeType?: string; multiple?: boolean }): Promise<PickedDocument[]>;
  readDocument(uri: string): Promise<string>;
  readDocumentBytes(uri: string): Promise<Uint8Array>;
  writeDocument(uri: string, content: string): Promise<boolean>;
  readonly onDidChangeLifecycle: Event<{ state: "foreground" | "background" }>;
}

// --------------------------------------------------------------------- ai

export interface AiProviderInfo {
  id: string;
  label: string;
  configured: boolean;
  protocol: string;
}

export interface AiRequest {
  provider?: string;
  model?: string;
  system?: string;
  messages: { role: "user" | "assistant" | "system"; content: string }[];
  maxTokens?: number;
  temperature?: number;
  requestId?: string;
}

export interface AiStreamHandle extends Disposable {
  readonly requestId: string;
  readonly text: Promise<string>;
}

export interface AiApi {
  getProviders(): Promise<AiProviderInfo[]>;
  request(options: AiRequest): Promise<string>;
  stream(options: AiRequest & { onChunk: (chunk: string) => void; onDone?: (text: string) => void; onError?: (error: string) => void }): AiStreamHandle;
  cancel(requestId: string): Promise<boolean>;
  getModels(provider?: string): Promise<string[]>;
  readonly onDidRegisterProvider: Event<AiProviderInfo>;
}

// -------------------------------------------------------------------- env

export interface EnvApi {
  readonly appVersion: string;
  readonly sdkVersion: string;
  readonly platform: string;
  readonly arch: string;
  readonly prefix: string;
  readonly home: string;
  readonly workspace: string;
  readonly isTermuxInstalled: boolean;
}

// ------------------------------------------------------------ permissions

export interface PermissionsApi {
  check(permission: string): boolean;
  getGranted(): string[];
  getDeclared(): string[];
  /** Requests a declared permission from the user; approved choices are remembered. */
  request(permission: string): Promise<boolean>;
  readonly onDidChange: Event<{ permission: string; granted: boolean }>;
}

/** The object passed to `activate(context)`. */
export interface ExtensionContext {
  readonly extensionId: string;
  readonly extensionPath: string;
  readonly extension: {
    readonly id: string;
    readonly packageJSON: Record<string, unknown>;
    readonly extensionUri: Uri;
  };
  readonly subscriptions: Disposable[];
  readonly globalState: Memento;
  readonly workspaceState: Memento;
  readonly storage: Memento;
  readonly log: LogOutputChannel;
  asAbsolutePath(relativePath: string): string;
}
