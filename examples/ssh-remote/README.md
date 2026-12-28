# SSH Remote

Work on a remote machine from Gratux, the way VS Code Remote-SSH feels.

## How it works

Gratux runs one local workspace and the SDK has no remote file-system provider, so the
extension **mirrors** the remote folder into a local workspace and keeps both sides in sync:

| Part | Implementation |
| --- | --- |
| File explorer, editor, search, preview | native, on the local mirror |
| Saves / new files / renames / deletes | pushed to the server right away (rsync / `rm` over SSH) |
| Remote changes | pulled every `sshRemote.pollSeconds` (default 20 s) and on app resume |
| Terminal | real `ssh -t`, starts in the remote project folder |
| Run file / command | runs in that remote terminal |
| Web preview | `ssh -O forward` + `gratux preview http://localhost:PORT` |
| Connection | one multiplexed SSH master (`ControlPersist`), key based login |

## First use

1. `sid install openssh rsync` (the extension offers to do this for you).
2. Command palette → **SSH: Connect to host…**, enter `user@host[:port]` and a remote folder.
3. If key login is not set up yet, a terminal opens: type the server password once.
4. Gratux opens the mirror folder as the workspace. The status bar shows `SSH ● user@host`.

Next time, **SSH: Connect to host…** lists your saved connections, or just reopen the
mirror folder (`~/gratux-remote/<user@host>/<path>`): it reconnects automatically.

## Commands

`SSH: Connect to host…`, `Open remote terminal`, `Run command on remote…`,
`Run active file on remote`, `Preview remote port…`, `Stop port forwards`, `Sync now`,
`Pull exact mirror`, `Show log`, `Disconnect`. The status bar item opens a menu.

## Settings

| Setting | Default | |
| --- | --- | --- |
| `sshRemote.exclude` | `.git/ node_modules/ __pycache__/ .venv/ venv/ .next/ target/ *.pyc .DS_Store` | never synced |
| `sshRemote.pollSeconds` | `20` | `0` disables auto pull |
| `sshRemote.maxFileSize` | `50m` | larger files are skipped |
| `sshRemote.autoPush` | `true` | push local changes automatically |

## Limits

- It is a sync mirror, not a virtual file system: excluded folders (for example
  `node_modules`) exist only on the server; use the remote terminal for them.
- Last write wins. Pulls never overwrite a newer local file (`rsync -u`).
- Remote folder names must not contain spaces or shell special characters.
- Key (or agent-less) login only; passwords are never stored.
- Large first syncs can take a while on mobile data; raise `maxFileSize`/excludes as needed.
