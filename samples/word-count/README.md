# Word Count

Live word, character and line statistics for the active document.

- Status bar entry updates as you type (real editor change events).
- `Word Count: Show statistics` in the command palette opens a summary.
- Nothing leaves the device: the extension only reads the active document.

## Permissions

| Permission | Why |
| --- | --- |
| `editor.read` | Count words in the active document |
| `commands.register` | Contribute the statistics command |
| `ui.statusbar` | Show the counter in the status bar |
| `ui.notifications` | Show the summary message |

## Build

```bash
cd gratux-sdk
npm run build:samples
```

The package is written to `app/src/main/assets/extensions/gratux-samples.word-count.gxpkg`
and listed in `registry.json`.
