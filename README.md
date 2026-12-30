# Gratux Native SDK

Write extensions for the Gratux Android IDE in TypeScript. An extension can add commands, show panels,
read and edit files, run terminal commands, add language support and use AI.

An extension is just two files in a zip (`.gxpkg`):

| File | What it is |
| --- | --- |
| `gratux.json` | the manifest: name, id and the permissions you need |
| `icon.png` | 96×96 picture, at most 32 KB; name it in `"icon"` |
| `dist/extension.js` | your code, bundled into one file |

## Your first extension

You need Node.js 22 or newer (in the Gratux terminal: `pkg install nodejs`).

**1. Make a folder**

```bash
mkdir -p my-first/src && cd my-first
npm init -y
npm install --save-dev @gratux/sdk
```

**2. Create `gratux.json`**

```json
{
  "schemaVersion": 1,
  "id": "yourname.hello",
  "name": "Hello",
  "version": "1.0.0",
  "publisher": "yourname",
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

**3. Create `src/extension.ts`**

```ts
import { commands, window } from "@gratux/sdk";

export function activate(): void {
  commands.registerCommand("hello.run", () =>
    window.showInformationMessage("Hello from my first extension!"),
  );
}
```

**4. Build**

```bash
npx gratux-build
```

**5. Install:** in Gratux open **Extensions → Install from file**, pick the `.gxpkg` file, then run
**Hello: Greet** from the command palette.

This checks your extension and creates `yourname.hello-1.0.0.gxpkg`.

## What to read next

- [`examples/`](examples): real extensions, with a table of which one to open for what.
- [`pro-examples/`](pro-examples): SMS, calls and screen control (Gratux Pro only).
- [`templates/basic`](templates/basic) and [`templates/webview`](templates/webview): empty starting points.

## Documentation

Everything is documented on the marketplace, in one place: **<https://gratux.studic.in/docs>**

| Page | What is in it |
| --- | --- |
| [SDK guide](https://gratux.studic.in/docs) | Quick start, manifest, permissions, packaging, publishing |
| [SDK reference](https://gratux.studic.in/docs/reference) | Manifest fields, API modules, built-in commands, limits, security model |
| [Preview panel](https://gratux.studic.in/docs/preview) | Test HTML, CSS and JS extensions |
| [Gratux Pro](https://gratux.studic.in/docs/pro) | `pro.*` permissions, Kotlin engine, updates |
| [Pro API](https://gratux.studic.in/docs/pro/api) | The `gratux.pro` extension API |
| [Commands](https://gratux.studic.in/docs/cli) | The `gratux` and `pro` terminal commands |
| [IDE guide](https://gratux.studic.in/docs/ide) | Quick bar, menu, Git, SSH |

## Working on this repository

| Script | Purpose |
| --- | --- |
| `npm run build` | compile TypeScript to `dist/` |
| `npm run build:host` | compile + build `extension-sdk.js` for the app |
| `npm run build:examples` | build, check and pack the examples into `packages/` |
| `npm run build:assets` | build SDK and host bundle |
| `npm test` | node:test suite |
| `npm run typecheck:examples` | type-check example sources |
| `npm run validate -- <dir>` | validate an unpacked extension |

The `publish.yml` workflow tests, builds and publishes to npm on pushes to `main` that change SDK
source, scripts, templates or package metadata. It skips a version that is already on npm, so bump
`package.json` and `package-lock.json` for each release. It uses npm Trusted Publishing (GitHub
Actions OIDC), configured on npmjs.com with organization or user `PanditSiddharth`, repository
`gratux-sdk`, workflow `publish.yml`, and no environment name.

The Kotlin side is the authority for manifests and permissions (`ExtensionManifest.kt`,
`Permissions.kt`, and `ProCore.kt` for Pro). The types in `src/` mirror it; keep them in sync.

## MCP tools (Gratux 1.4.0+, SDK 2.2)

Offer a tool to AI apps connected to Gratux over MCP. Add `"mcp.tools"` to `permissions`,
use `"activationEvents": ["onStartupFinished"]` and set `"engines": { "gratux": "^2.3.0" }` for `window.showForm` and `recipe` installs, "^2.2.0" for `mcp.registerTool`.

```ts
import { mcp, workspace } from "@gratux/sdk";

export function activate(): void {
  mcp.registerTool(
    { name: "project_root", description: "Name of the open project." },
    () => workspace.name,
  );
}
```

AI apps see the tool as `ext_project_root`. The user approves every call unless auto-approve is on,
and a call has 60 seconds to answer.
