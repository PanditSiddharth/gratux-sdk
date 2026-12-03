# Gratux Native SDK

TypeScript SDK for building **real** extensions for the Gratux Android IDE: commands,
status bar items, WebView views, editor edits, terminals, language features, files,
network, storage, Android APIs and AI — all backed by the Android runtime, with no
simulated behaviour.

**Links:** [Gratux Marketplace](https://gratux.studic.in) · [SDK documentation](https://gratux.studic.in/docs)

> The SDK is published on npm as [`@gratux/sdk`](https://www.npmjs.com/package/@gratux/sdk).
> Add it as a development dependency for types and tooling. Extension bundles must keep
> `@gratux/sdk` **external**; the app injects the API at runtime via
> `require("@gratux/sdk")`.

## Quick start

```bash
npm install
npm run build        # compile the SDK (dist/)
npm test             # node:test suite
```

Create `gratux.json` and `src/extension.ts`:

```json
{
  "schemaVersion": 1,
  "id": "acme.hello",
  "name": "Hello",
  "version": "0.1.0",
  "publisher": "acme",
  "type": "typescript",
  "main": "dist/extension.js",
  "engines": { "gratux": "^1.0.0" },
  "permissions": ["commands.register", "ui.notifications"],
  "activationEvents": ["onCommand:hello.run"],
  "contributes": {
    "commands": [{ "id": "hello.run", "title": "Hello: Greet" }]
  }
}
```

```ts
import { commands, window } from "@gratux/sdk";

export function activate(): void {
  commands.registerCommand("hello.run", () =>
    window.showInformationMessage("Hello from Gratux!"),
  );
}
```

Bundle and validate:

```bash
npx esbuild src/extension.ts --bundle --format=cjs --platform=neutral \
  --target=es2020 --external:@gratux/sdk --outfile=dist/extension.js
node /path/to/gratux-sdk/scripts/validate-extension.mjs .
```

Install the SDK in an extension project for TypeScript declarations and editor
autocomplete:

```bash
npm install --save-dev @gratux/sdk esbuild
```

Pack a `.gxpkg` (zip with `gratux.json` and `dist/extension.js` at the root) and
install it from **Extensions → Install from file**, or drop it into
`gratux/app/src/main/assets/extensions/` and add a registry entry.

Templates: [`templates/basic`](templates/basic), [`templates/webview`](templates/webview).
Working samples: [`samples/`](samples) — Word Count, TODO Tree, JSON Tools, Quick Runner,
Project Dashboard.

## Manifest

| Field | Required | Notes |
| --- | --- | --- |
| `schemaVersion` | no | `1` (current) |
| `id` | yes | `publisher.name`, lowercase, digits, `-`, `.` |
| `name`, `version`, `publisher` | yes | `version` is semver |
| `description`, `license`, `repository`, `icon` | no | registry/UI metadata |
| `type` | no | `typescript` (default), `javascript`, `declarative` |
| `main` | code | defaults to `dist/extension.js`, must stay inside the package |
| `engines.gratux` | recommended | range checked against `1.0.0` (`*`, `^`, `~`, `>=`, `<=`, `>`, `<`) |
| `permissions` | no | see the table in `src/manifest.ts`; every call is checked |
| `activationEvents` | no | `onStartupFinished`, `onCommand:…`, `onLanguage:…`, `onView:…`, `*` |
| `contributes` | no | commands, keybindings, menus, views, languages, languageServers, configuration, snippets, themes |
| `platform.arch` | no | restrict to `aarch64`, `arm`, `x86_64`, `i686` |

The authoritative validation lives in the Android app
(`ExtensionManifest.kt`); the SDK types mirror it for editor autocomplete.

## API surface

| Module | What works |
| --- | --- |
| `commands` | register/unregister, execute contributed and built-in commands, list, onDidExecuteCommand |
| `window` | status bar items, messages, quick picks, input boxes, custom dialogs, progress, output/log channels, WebView views with package assets and `showView` |
| `workspace` | root/folders, `findFiles`, `relativePath`, `openFile`, `saveAll`, watchers (creation/change/deletion events), configuration |
| `fs` | text and binary reads, write/exists/stat/list/create/delete/rename/copy — sandboxed to the workspace |
| `editor` | active document snapshot, selection, insert/replace/applyEdits, setSelection, reveal, save, find, replaceAll, line decorations, document/selection/save events |
| `languages` | register languages and completion/hover/definition/reference/formatting/code-action/symbol providers, diagnostics |
| `lsp` | register/start/stop language servers installed in the prefix, status |
| `terminal` | real PTY sessions: create, show, sendText, execute, read, resize, close, list, profiles, events |
| `network` | `fetch` (native HTTP), `cancelAll`, `createWebSocket` |
| `storage` | per-extension key/value, secrets encrypted with an Android Keystore key |
| `config` | global/workspace settings, update, change events |
| `android` | notifications, clipboard, share, open URL, device info, document picker, text/binary document reads, lifecycle events |
| `ai` | providers, models, one-shot requests, real streaming with cancellation |
| `env` | app/SDK version, arch, prefix, home, workspace |
| `permissions` | check/granted/declared |

## Packaging and registry

- Package format: ZIP renamed `.gxpkg`, manifest at the root (or one wrapper folder).
- The installer verifies SHA-256, blocks zip-slip, validates the manifest, checks
  `platform.arch`, installs atomically and rolls back on failure.
- Bundled catalogue: `app/src/main/assets/extensions/registry.json` with
  `asset:extensions/<id>.gxpkg` locations. The listing is read through
  `ExtensionRegistryProvider`, so a remote marketplace can replace it without
  touching the installer or UI.
- `npm run build:assets` rebuilds the host bundle + all samples + `registry.json`.

## Limits and unsupported features (v1)

- Single-document editor: no tabs/groups/splits, so no multi-document editing APIs.
- Decorations are line-level CSS classes (error/warning/info/highlight), not
  inline widgets/hover cards; multi-cursor writes are not exposed.
- `editor.find` is programmatic; there is no interactive find/replace UI.
- Language provider registration is stored and used for diagnostics; completion,
  hover, definition, reference, formatting, code action and symbol dispatch to the
  editor UI is **not wired yet** (planned with the LSP bridge in the next milestone).
- LSP servers must be executables installed in the Gratux prefix; extensions cannot
  host their own LSP transport or semantic-token provider.
- WebSocket support is real but the host shares one JS sandbox: extensions are
  isolated by token + permission checks, not by V8 isolates.
- WebView views render in an expandable panel. Package-local JS/CSS/images load through
  `webview.asWebviewUri`; remote page/resource loads require the `network.request`
  permission. HTML video supports native fullscreen playback. Browser and PDF-reader
  extensions can be built as WebView apps (PDF.js can be bundled as an extension asset).
  `fs.readFileBytes` and `android.readDocumentBytes` return `Uint8Array` data for binary
  formats; one native binary read is limited to 16 MB to bound memory use.
- No VS Code / VSIX / Open VSX compatibility; the manifest and API are Gratux-native.

## Security model

- Each extension gets a random per-session token; Kotlin resolves the token to the
  extension id, so a page cannot impersonate another extension.
- Every bridge call goes through `PERMISSIONS` (`method → permission`); both
  declared and user-granted permissions are required. Dangerous permissions are
  revocable per extension.
- Packages are never executed during install; the hash is computed on the actual
  received bytes.
- Secrets are encrypted with an AES/GCM key stored in the Android Keystore.
- This is still in-process JavaScript: a hostile extension with `filesystem.unrestricted`,
  `terminal.execute` or `network.request` can do what those permissions allow. Install
  extensions you trust; permissions are the security boundary.

See [`../docs/EXTENSION_PLATFORM.md`](../docs/EXTENSION_PLATFORM.md) for the full
architecture, lifecycle and roadmap.

## Publishing to npm

The `publish.yml` GitHub Actions workflow tests and builds the SDK on pushes to
`main` that change SDK source, build scripts, templates, or package metadata. It
publishes a version only when that version is not already on npm; bump
`package.json` and `package-lock.json` for each release. The workflow uses npm
Trusted Publishing with GitHub Actions OIDC and does not need an npm token.

Configure the package's **Trusted Publisher** settings on npmjs.com:

| Field | Value |
| --- | --- |
| Publisher | GitHub Actions |
| Organization or user | `PanditSiddharth` |
| Repository | `gratux-sdk` |
| Workflow filename | `publish.yml` |
| Environment name | Leave blank |
| Allowed action | Enable direct `npm publish` |

The workflow also supports manual runs from the GitHub Actions tab. Re-running
without a version bump safely skips a version that has already been published.

## Scripts

| Script | Purpose |
| --- | --- |
| `npm run build` | compile TypeScript to `dist/` |
| `npm run build:host` | compile + build `extension-sdk.js` for the app |
| `npm run build:samples` | bundle and pack the five samples into app assets |
| `npm run build:assets` | build SDK, host bundle and samples |
| `npm test` | node:test suite |
| `npm run typecheck:samples` | type-check sample sources |
| `npm run validate -- <dir>` | validate an unpacked extension |
