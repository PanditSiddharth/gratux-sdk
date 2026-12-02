import { window } from "@gratux/sdk";
import type { WebviewViewProvider } from "@gratux/sdk";

export function activate(): void {
  const provider: WebviewViewProvider = {
    resolveWebviewView(view) {
      view.webview.html = `<!doctype html>
<html>
<head><meta name="viewport" content="width=device-width, initial-scale=1">
<style>body{background:#1e1e1e;color:#d4d4d4;font-family:sans-serif;padding:16px}</style>
</head>
<body>
  <h2>Hello View</h2>
  <p id="out">Waiting for a message…</p>
  <button id="ping">Ping extension</button>
  <script>
    function send(message) {
      if (typeof acquireGratuxApi === "function") acquireGratuxApi().postMessage(message);
    }
    document.getElementById("ping").addEventListener("click", function () {
      send({ type: "ping" });
    });
    window.addEventListener("message", function (event) {
      if (event.data && event.data.type === "pong") {
        document.getElementById("out").textContent = event.data.text;
      }
    });
  </script>
</body>
</html>`;

      view.webview.onDidReceiveMessage(async (raw) => {
        const message = raw as { type?: string };
        if (message?.type === "ping") {
          await view.webview.postMessage({ type: "pong", text: "Hello from the extension!" });
          await window.showInformationMessage("Hello View: ping received.");
        }
      });
    },
  };

  window.registerWebviewViewProvider("helloView", provider);
}
