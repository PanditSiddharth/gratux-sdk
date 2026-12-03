# Quick Runner

Runs the active file in a real Gratux terminal and mirrors the tail of the
terminal buffer into an output channel.

Supported: `.js`, `.mjs`, `.cjs` (node), `.py` (python), `.sh` (bash),
`.go` (go run), `.rb` (ruby).

- Creates a real `TermuxTerminalSession` PTY in the workspace root.
- Executes the command with `terminal.execute`; nothing is simulated.
- Polls `terminal.read` until the exit marker appears (60 s limit) and shows
  the last 120 lines in the **Runner** output channel.
- Shell-safe quoting for paths with spaces or quotes.

## Permissions

| Permission | Why |
| --- | --- |
| `editor.read` | Know which file is active |
| `terminal.execute` | Create the terminal and run the command |
| `terminal.read` | Read the live terminal buffer |
| `workspace.read` | Resolve the workspace root |
| `commands.register` | Contribute the two commands |
| `ui.notifications` | Progress and result messages |

## Build

```bash
cd gratux-sdk
npm run build:samples
```
