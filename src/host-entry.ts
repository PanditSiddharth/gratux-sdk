/**
 * Host entry point.
 *
 * `extension-sdk.js` in the APK is built from this file. It contains the real
 * API implementation and helper functions the extension host shim needs; it is
 * not imported by extensions (they get a per-extension API object through
 * `require('gratux')`).
 */
export { createExtensionApi, SDK_VERSION } from "./runtime";
export type { ExtensionInternals } from "./runtime";
export { createState, invokeProvider, normaliseProviderResults, disposeAll, buildDocument } from "./host";
export type { HostBinding, NativeTransport, ExtensionState, ProviderRegistration } from "./host";
export { EventEmitter, CancellationTokenSource, Position, Range, Selection, Uri, StatusBarAlignment } from "./types";
export type * from "./api-types";
export type * from "./language-types";
export * from "./manifest";
