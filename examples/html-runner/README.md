# HTML Runner

Run HTML, CSS and JavaScript from the Gratux workspace in a sandboxed preview.

## Commands

| Command | What it does |
| --- | --- |
| `HTML: Run file` | Opens a tapped `.html` / `.htm` file in the preview |
| `HTML: Run active file` | Renders the active `.html` / `.htm` editor document |
| `HTML: Open preview` | Pick an HTML file from the workspace or from device storage |
| `HTML: Reload preview` | Re-reads the current file and its local assets |

The **HTML Preview** panel also has Open and Reload buttons.

## How it works

- The page is rendered in an iframe with `sandbox="allow-scripts …"` and **without**
  `allow-same-origin`, so page scripts cannot reach the extension bridge or the IDE.
- Relative local references (`img src`, `link href` stylesheets, `script src`,
  `video/audio/source src`, `poster`, `input src`, `<style>`/CSS `url(...)`) are read
  with `fs.readFileBytes` and embedded as data URLs. The total inlined asset budget
  is 6 MB per run.
- Absolute `http(s)` resources load normally when the user grants `network.request`.
- SAF files chosen through Android's picker are rendered directly; relative assets
  are not available for those because there is no workspace path.

## Permissions

| Permission | Why |
| --- | --- |
| `editor.read` | Read the active file path |
| `workspace.read` | List `.html` / `.htm` files |
| `filesystem.read` | Read the HTML file and local assets |
| `ui.sidebar`, `ui.panel` | Register and render the preview view |
| `ui.notifications` | Errors and quick picks |
| `commands.register` | Contribute the three commands |
| `network.request` | Allow remote images/scripts/styles in the preview |
| `android.documents` | Pick an HTML file from device storage |
