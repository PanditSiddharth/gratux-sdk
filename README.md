# Gratux Native SDK

TypeScript SDK for building **real** extensions for the Gratux Android IDE, backed by the
Android runtime with no simulated behaviour.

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

## Install

The SDK is published on npm as [`@gratux/sdk`](https://www.npmjs.com/package/@gratux/sdk).
Add it as a development dependency for types and tooling. Bundles must keep `@gratux/sdk`
**external**; the app injects the API at runtime.

```bash
npm install --save-dev @gratux/sdk esbuild
```

Templates: [`templates/basic`](templates/basic), [`templates/webview`](templates/webview).
Working samples: [`samples/`](samples).

## Working on this repository

| Script | Purpose |
| --- | --- |
| `npm run build` | compile TypeScript to `dist/` |
| `npm run build:host` | compile + build `extension-sdk.js` for the app |
| `npm run build:samples` | bundle and pack the samples into app assets |
| `npm run build:assets` | build SDK, host bundle and samples |
| `npm test` | node:test suite |
| `npm run typecheck:samples` | type-check sample sources |
| `npm run validate -- <dir>` | validate an unpacked extension |

The `publish.yml` workflow tests, builds and publishes to npm on pushes to `main` that change SDK
source, scripts, templates or package metadata. It skips a version that is already on npm, so bump
`package.json` and `package-lock.json` for each release. It uses npm Trusted Publishing (GitHub
Actions OIDC), configured on npmjs.com with organization or user `PanditSiddharth`, repository
`gratux-sdk`, workflow `publish.yml`, and no environment name.

The Kotlin side is the authority for manifests and permissions (`ExtensionManifest.kt`,
`Permissions.kt`, and `ProCore.kt` for Pro). The types in `src/` mirror it; keep them in sync.
