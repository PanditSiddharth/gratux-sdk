/**
 * `@gratux/sdk` — public entry point for extension authors.
 *
 * At runtime the extension host injects the real implementation: build your
 * extension as CommonJS and keep `@gratux/sdk` external, e.g.
 *
 *     esbuild src/extension.ts --bundle --platform=node --format=cjs \
 *       --external:@gratux/sdk --outfile=dist/extension.js
 *
 * The `require('gratux')` and `require('@gratux/sdk')` calls then resolve to the
 * host-provided API object. If the SDK is accidentally bundled, the stubs below
 * throw a clear error instead of silently pretending to work.
 */
export * from "./api-types";
export * from "./language-types";
export * from "./manifest";
export * from "./builtin-commands";
export * from "./pro-types";
export * from "./pro-auto-types";
export * from "./pro-write-types";
export * from "./pro-engine-types";
export * from "./pro-ui-types";
export {
  EventEmitter,
  CancellationTokenSource,
  Position,
  Range,
  Selection,
  Uri,
  StatusBarAlignment,
  offsetAt,
  positionAt,
  dispose,
  disposeAll,
} from "./types";
export { SDK_VERSION } from "./runtime";

// Host-internal exports. Extensions do not need these; they are exported so the
// app can build `extension-sdk.js` from the same sources (`host-entry.ts`).
export { createExtensionApi } from "./runtime";

import type {
  AiApi,
  McpApi,
  AndroidApi,
  CommandsApi,
  ConfigApi,
  EditorApi,
  EnvApi,
  FileSystemApi,
  LanguagesApi,
  LspApi,
  NetworkApi,
  PermissionsApi,
  StorageApi,
  TerminalApi,
  WindowApi,
  WorkspaceApi,
} from "./api-types";
import type { ProApi } from "./pro-types";

function hostProvided<T>(name: string): T {
  const message =
    `[@gratux/sdk] '${name}' is provided by the Gratux extension host. ` +
    `Bundle extensions with '@gratux/sdk' marked as external so require('@gratux/sdk') ` +
    `resolves to the host API (see the Gratux extension guide).`;
  const target: unknown = {};
  return new Proxy(target as object, {
    get() {
      throw new Error(message);
    },
    apply() {
      throw new Error(message);
    },
  }) as T;
}

/** @deprecated Runtime value is injected by the host; use the injected API. */
export const commands: CommandsApi = hostProvided<CommandsApi>("commands");
export const window: WindowApi = hostProvided<WindowApi>("window");
export const workspace: WorkspaceApi = hostProvided<WorkspaceApi>("workspace");
export const fs: FileSystemApi = hostProvided<FileSystemApi>("fs");
export const editor: EditorApi = hostProvided<EditorApi>("editor");
export const languages: LanguagesApi = hostProvided<LanguagesApi>("languages");
export const lsp: LspApi = hostProvided<LspApi>("lsp");
export const terminal: TerminalApi = hostProvided<TerminalApi>("terminal");
export const network: NetworkApi = hostProvided<NetworkApi>("network");
export const storage: StorageApi = hostProvided<StorageApi>("storage");
export const config: ConfigApi = hostProvided<ConfigApi>("config");
export const android: AndroidApi = hostProvided<AndroidApi>("android");
export const ai: AiApi = hostProvided<AiApi>("ai");
export const mcp: McpApi = hostProvided<McpApi>("mcp");
export const env: EnvApi = hostProvided<EnvApi>("env");
export const permissions: PermissionsApi = hostProvided<PermissionsApi>("permissions");
/** Gratux Pro only. In the Play edition (Gratux) this is `undefined` on the injected API. */
export const pro: ProApi = hostProvided<ProApi>("pro");
