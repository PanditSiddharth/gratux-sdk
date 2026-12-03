# Project Dashboard

A contributed WebView view (`contributes.views`) showing project and device
statistics inside the IDE.

- Workspace name, root, file count and top file extensions.
- Device model, Android version, ABI and the Gratux prefix.
- Two-way messaging: the page sends `ready`, `refresh` and `copy`; the extension
  re-renders the HTML and calls the native clipboard.
- The page is fully offline: inline CSS/JS, no external requests.

Open it from the command palette: **View: Project Dashboard**, or run
`Dashboard: Open`.

## Permissions

| Permission | Why |
| --- | --- |
| `workspace.read` | Enumerate workspace files |
| `android.clipboard` | Copy the summary |
| `ui.sidebar` | Register the WebView view provider |
| `ui.panel` | Set HTML and post messages |
| `commands.register` | Contribute the open/refresh commands |
| `ui.notifications` | Clipboard feedback |

## Build

```bash
cd gratux-sdk
npm run build:samples
```
