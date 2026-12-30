/**
 * Manifest contract for Gratux Native extensions.
 *
 * The authoritative validation happens in the Android runtime
 * (`ManifestParser.kt`); these types exist so extension authors get autocomplete
 * and compile-time checks, and so tooling can validate packages.
 */

export const MANIFEST_SCHEMA_VERSION = 1;

export type ExtensionType = "typescript" | "javascript" | "declarative";

export const PERMISSIONS = {
  editorRead: "editor.read",
  editorWrite: "editor.write",
  editorDecorations: "editor.decorations",
  terminalExecute: "terminal.execute",
  terminalRead: "terminal.read",
  filesystemRead: "filesystem.read",
  filesystemWrite: "filesystem.write",
  filesystemUnrestricted: "filesystem.unrestricted",
  workspaceRead: "workspace.read",
  workspaceWrite: "workspace.write",
  networkRequest: "network.request",
  networkWebSocket: "network.websocket",
  uiPanel: "ui.panel",
  uiSidebar: "ui.sidebar",
  uiStatusBar: "ui.statusbar",
  uiNotifications: "ui.notifications",
  androidNotifications: "android.notifications",
  androidDocuments: "android.documents",
  androidClipboard: "android.clipboard",
  androidShare: "android.share",
  androidOpenUrl: "android.openUrl",
  aiRequest: "ai.request",
  configWrite: "config.write",
  storageSecret: "storage.secret",
  commandsRegister: "commands.register",
  mcpTools: "mcp.tools",
  languagesRegister: "languages.register",
  lspRegister: "lsp.register",
} as const;

export type Permission = (typeof PERMISSIONS)[keyof typeof PERMISSIONS];

export type ActivationEvent =
  | "*"
  | "onStartupFinished"
  | `onCommand:${string}`
  | `onLanguage:${string}`
  | `onView:${string}`
  | `onTerminal:${string}`
  | `onFileSystem:${string}`
  | `workspaceContains:${string}`
  | "onDebug"
  | "onUri";

export interface CommandContribution {
  id: string;
  title: string;
  category?: string;
  enablement?: string;
  icon?: string;
}

export interface KeybindingContribution {
  key: string;
  command: string;
  when?: string;
}

export type MenuLocation =
  | "editor/title"
  | "editor/context"
  | "explorer/context"
  | "terminal/title"
  | "commandPalette";

export interface MenuContribution {
  command: string;
  location: MenuLocation;
  group?: string;
  when?: string;
}

export interface ViewContribution {
  id: string;
  title: string;
  location?: "sidebar" | "panel";
  icon?: string;
  /** Floating panel size in dp. The user can still resize it. */
  size?: { width?: number; height?: number; minWidth?: number; minHeight?: number };
}

export interface FileOpenerContribution {
  title: string;
  extensions: string[];
  command: string;
  priority?: number;
}

export interface LanguageContribution {
  id: string;
  extensions?: string[];
  aliases?: string[];
}

export interface LanguageServerContribution {
  id: string;
  label?: string;
  languages: string[];
  languageId: string;
  command: string;
  args?: string[];
  installCommand?: string;
}

export interface ConfigurationSchema {
  title?: string;
  properties: Record<
    string,
    {
      type: "string" | "number" | "boolean" | "array" | "object";
      default?: unknown;
      description?: string;
      enum?: unknown[];
    }
  >;
}

export interface SnippetContribution {
  language: string;
  prefix: string;
  body: string;
}

/** Theme colours, each written as `#rrggbb`. */
export interface ThemeColors {
  /** Editor, terminal and app background. A bright value makes Gratux treat the theme as light. */
  background: string;
  /** Main text colour. */
  foreground: string;
  /** Line number bar and secondary surfaces. */
  gutter: string;
  /** Current line highlight in the editor. */
  accent: string;
}

export interface ThemeContribution {
  name: string;
  colors: Partial<ThemeColors>;
}

export interface WorkbenchContribution {
  type: "android";
  title?: string;
  /** Script inside the package. The app calls it with `build <project> <task>` and `install-apk <dir>`. */
  script: string;
  /** Command that opens the extension's own tools screen. */
  toolsCommand?: string;
}

export interface Contributions {
  commands?: CommandContribution[];
  keybindings?: KeybindingContribution[];
  menus?: MenuContribution[];
  views?: ViewContribution[];
  fileOpeners?: FileOpenerContribution[];
  /** IDE modes of the app backed by a script of this extension. */
  workbench?: WorkbenchContribution[];
  languages?: LanguageContribution[];
  languageServers?: LanguageServerContribution[];
  configuration?: ConfigurationSchema;
  snippets?: SnippetContribution[];
  themes?: ThemeContribution[];
}

export interface GratuxManifest {
  schemaVersion?: number;
  id: string;
  name: string;
  description?: string;
  version: string;
  publisher?: string;
  license?: string;
  type?: ExtensionType;
  main?: string;
  engines?: { gratux?: string; [key: string]: string | undefined };
  permissions?: Permission[];
  activationEvents?: ActivationEvent[];
  dependencies?: string[];
  contributes?: Contributions;
  platform?: { os?: string[]; arch?: string[] };
  repository?: string;
  /**
   * The extension's picture: the path of a PNG, WebP or JPG inside the package (96×96, at most 32 KB),
   * for example "icon.png". Shown in the marketplace, the installed list and the quick bar.
   */
  icon?: string;
}

/** Authoring helper: keeps the literal type of the manifest. */
export function defineManifest<T extends GratuxManifest>(manifest: T): T {
  return manifest;
}
