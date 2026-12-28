# MP4 Player

Play MP4 and other video files inside Gratux without leaving the IDE.

## Commands

| Command | What it does |
| --- | --- |
| `MP4: Play file` | Plays a video tapped in the file explorer |
| `MP4: Play active file` | Plays the active `.mp4`, `.m4v`, `.webm` or `.ogv` document |
| `MP4: Open player` | Pick a video from the workspace or from device storage |
| `MP4: Reload video` | Re-reads the current video |

The **Video Player** panel also has Open and Reload buttons. It uses the native
HTML5 video element, so Android's fullscreen, seek, volume and playback-speed
controls are available.

## How it works

- Workspace and Android document-provider videos stream with HTTP Range requests, so playback
  and seeking do not require loading the entire video into memory.
- Video data stays on the device.

## Permissions

| Permission | Why |
| --- | --- |
| `editor.read` | Read the active file path |
| `workspace.read` | List video files |
| `filesystem.read` | Read the selected video |
| `ui.sidebar`, `ui.panel` | Register and render the player view |
| `ui.notifications` | Errors and quick picks |
| `commands.register` | Contribute the three commands |
| `android.documents` | Pick a video from device storage |
