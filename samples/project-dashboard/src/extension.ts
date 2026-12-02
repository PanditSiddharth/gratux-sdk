/**
 * Project Dashboard — sample extension for the Gratux Native SDK.
 *
 * Demonstrates a contributed WebView view:
 *  - `registerWebviewViewProvider` with inline HTML,
 *  - two-way messages (`webview.onDidReceiveMessage` / `webview.postMessage`),
 *  - workspace/device APIs and a native clipboard call.
 *
 * The small `acquireGratuxApi()` bridge in the page is injected by the app, so
 * the HTML stays self-contained (no network access, no external assets).
 */
import { android, commands, env, window, workspace } from "@gratux/sdk";
import type { WebviewView, WebviewViewProvider } from "@gratux/sdk";

interface Summary {
  project: string;
  root: string;
  files: number;
  languages: { name: string; count: number }[];
  device: string;
  android: string;
  prefix: string;
}

async function summarise(): Promise<Summary> {
  const info = workspace.getInfo();
  const found = await workspace.findFiles("**/*", "", 2000);
  const counts = new Map<string, number>();
  let files = 0;
  for (const file of found) {
    if (file.isDirectory) continue;
    files++;
    const dot = file.path.lastIndexOf(".");
    const extension = dot >= 0 ? file.path.slice(dot + 1).toLowerCase() : "other";
    counts.set(extension, (counts.get(extension) ?? 0) + 1);
  }
  const languages = Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([name, count]) => ({ name, count }));
  const device = android.getDeviceInfo();
  return {
    project: info.name || "Workspace",
    root: info.root,
    files,
    languages,
    device: `${device.manufacturer} ${device.model}`,
    android: `Android ${device.androidVersion} (API ${device.sdk}, ${device.abi})`,
    prefix: env.prefix,
  };
}

function render(summary: Summary | null, error: string | null): string {
  const body = summary
    ? `
      <section class="card">
        <h2>${escapeHtml(summary.project)}</h2>
        <p class="muted">${escapeHtml(summary.root)}</p>
        <p><strong>${summary.files}</strong> files in the workspace</p>
      </section>
      <section class="card">
        <h3>Languages</h3>
        ${summary.languages
          .map(
            (language) =>
              `<div class="row"><span>.${escapeHtml(language.name)}</span><span class="badge">${language.count}</span></div>`,
          )
          .join("") || '<p class="muted">No files found.</p>'}
      </section>
      <section class="card">
        <h3>Device</h3>
        <div class="row"><span>Hardware</span><span class="muted">${escapeHtml(summary.device)}</span></div>
        <div class="row"><span>System</span><span class="muted">${escapeHtml(summary.android)}</span></div>
        <div class="row"><span>Prefix</span><span class="muted small">${escapeHtml(summary.prefix)}</span></div>
      </section>`
    : `<section class="card"><p class="error">${escapeHtml(error ?? "Loading…")}</p></section>`;

  return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
  :root { color-scheme: dark; }
  body { margin: 0; padding: 12px; font-family: -apple-system, Roboto, sans-serif;
         background: #1e1e1e; color: #d4d4d4; font-size: 13px; }
  h2 { margin: 0 0 4px; font-size: 16px; color: #ffffff; }
  h3 { margin: 0 0 8px; font-size: 12px; text-transform: uppercase; letter-spacing: .06em; color: #9cdcfe; }
  .card { background: #252526; border: 1px solid #333; border-radius: 10px; padding: 12px; margin-bottom: 10px; }
  .muted { color: #9a9a9a; }
  .small { font-size: 10px; word-break: break-all; }
  .error { color: #f48771; }
  .row { display: flex; justify-content: space-between; gap: 12px; padding: 3px 0; }
  .badge { background: #007acc; color: #fff; border-radius: 999px; padding: 0 8px; font-size: 11px; }
  button { background: #0e639c; color: #fff; border: 0; border-radius: 6px; padding: 8px 12px;
           font-size: 12px; margin-right: 6px; }
  button.secondary { background: #3a3d41; }
</style>
</head>
<body>
  ${body}
  <div>
    <button id="refresh">Refresh</button>
    <button id="copy" class="secondary">Copy summary</button>
  </div>
  <script>
    function api() {
      return typeof acquireGratuxApi === "function" ? acquireGratuxApi() : null;
    }
    function send(message) {
      var bridge = api();
      if (bridge) bridge.postMessage(message);
    }
    document.getElementById("refresh").addEventListener("click", function () {
      send({ type: "refresh" });
    });
    document.getElementById("copy").addEventListener("click", function () {
      send({ type: "copy", text: document.body.innerText });
    });
    window.__gratuxOnLoad = function () { send({ type: "ready" }); };
  </script>
</body>
</html>`;
}

function escapeHtml(value: string): string {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

async function refresh(view: WebviewView): Promise<void> {
  try {
    const summary = await summarise();
    view.webview.html = render(summary, null);
  } catch (error) {
    view.webview.html = render(null, `Could not read the workspace: ${(error as Error).message}`);
  }
}

export function activate(): void {
  const provider: WebviewViewProvider = {
    resolveWebviewView(view) {
      void refresh(view);
      view.webview.onDidReceiveMessage(async (raw: unknown) => {
        const message = (raw ?? {}) as { type?: string; text?: string };
        if (message.type === "ready" || message.type === "refresh") {
          await refresh(view);
        } else if (message.type === "copy") {
          const ok = await android.copyToClipboard(message.text ?? "");
          await window.showInformationMessage(ok ? "Dashboard copied to the clipboard." : "Clipboard is unavailable.");
        }
      });
    },
  };

  window.registerWebviewViewProvider("projectDashboard", provider);
  commands.registerCommand("projectDashboard.open", () => window.showView("projectDashboard"));
  commands.registerCommand("projectDashboard.refresh", async () => {
    await window.showView("projectDashboard");
    await window.showInformationMessage("Dashboard: refreshed.");
  });
}

export function deactivate(): void {
  // The platform unregisters views and disposes the context.
}
