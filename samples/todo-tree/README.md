# TODO Tree

Scans the workspace for `TODO`, `FIXME`, `HACK`, `XXX` and `NOTE` comments and
lets you jump to any match.

- Uses `workspace.findFiles` + `fs.readFile` (real files under the workspace root).
- Skips `node_modules`, `.git`, `dist`, `build`, `.gradle`, `.next` and `vendor`.
- Shows progress while scanning and caps files at 500 / 300 matches.
- Selecting a match opens the file at the exact line and column.

## Permissions

| Permission | Why |
| --- | --- |
| `workspace.read` | Enumerate and open workspace files |
| `filesystem.read` | Read file contents |
| `commands.register` | Contribute the scan command |
| `ui.notifications` | Progress, quick pick and messages |

## Build

```bash
cd gratux-sdk
npm run build:samples
```
