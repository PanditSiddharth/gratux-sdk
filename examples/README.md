# Examples

Real extensions you can read, build and copy. Start at the top: each step adds one new idea.

## Which one should I open?

| I want to... | Open | Key APIs |
| --- | --- | --- |
| Change the editor colours | [themes](themes) | `commands`, `globalState` |
| Show something about the current file | [word-count](word-count) | `editor`, status item |
| Read and change files, build a panel | [find-replace](find-replace) | `editor`, `fs`, WebView |
| Preview a web page | [html-runner](html-runner) | WebView, file openers |
| Open a video or a PDF | [mp4-player](mp4-player), [pdf-reader](pdf-reader) | binary files, documents |
| Run commands on another machine | [ssh-remote](ssh-remote) | `terminal` |
| Add language support (completion, errors) | [language-python](language-python) (shortest), [language-javascript](language-javascript) | `lsp`, `languages` |

The other `language-*` folders follow the same pattern as `language-python`: CSS, C/C++, Go, HTML, JSON,
Lua, Rust, Shell and YAML. [`shared/`](shared) holds code that several examples use.

Phone features (SMS, calls, screen control) are in [`../pro-examples`](../pro-examples). They need Gratux Pro.

## Build

From the SDK root (on a computer or in the Gratux terminal):

```bash
npm ci
npm run build                         # once
npm run build:examples -- word-count  # one example
npm run build:examples                # all of them
```

The `.gxpkg` files are written to `packages/`. In Gratux open **Extensions → Install from file**.

## Make it yours

1. Copy a folder. If its code imports `../../shared/...`, copy `shared/` too and fix the path.
2. In `gratux.json` change `id`, `name` and `publisher` to your own.
3. Keep only the `permissions` you use.
