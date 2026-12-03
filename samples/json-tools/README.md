# JSON Tools

Format, minify and sort the JSON document that is open in the editor.

- Edits go through `editor.applyEdits`, so CodeMirror's undo history stays valid.
- Formatting keeps tabs when the document already uses tabs.
- Invalid JSON is reported with the parser message instead of a half-edit.

## Commands

| Command | Effect |
| --- | --- |
| `JSON: Format document` | Pretty-print with 2 spaces (or tabs) |
| `JSON: Minify document` | Remove all insignificant whitespace |
| `JSON: Sort keys` | Recursively sort object keys |

## Permissions

`editor.read`, `editor.write`, `commands.register`, `ui.notifications`.

## Build

```bash
cd gratux-sdk
npm run build:samples
```
