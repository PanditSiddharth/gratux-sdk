/**
 * Sends a file to a contributed WebView in base64 chunks.
 *
 * `window.webviewPostMessage` round-trips through `evaluateJavascript`, so a
 * single multi-megabyte message is both slow and fragile on Android. Chunks of
 * 256 KB keep each message small while the page reassembles them into a Blob
 * (video) or a Uint8Array (PDF/HTML).
 */
import type { Webview } from "@gratux/sdk";
import { bytesToBase64 } from "./base64";

export type TransferKind = "html" | "media" | "pdf";

export interface TransferInfo {
  /** Incremented for every load; the page ignores chunks from older loads. */
  loadId: number;
  name: string;
  mime: string;
  kind: TransferKind;
  size: number;
}

const CHUNK_SIZE = 256 * 1024;

export async function sendBytes(webview: Webview, info: TransferInfo, bytes: Uint8Array): Promise<void> {
  const base64 = bytesToBase64(bytes);
  const chunks = Math.max(1, Math.ceil(base64.length / CHUNK_SIZE));
  const delivered = await webview.postMessage({
    type: "transfer-start",
    loadId: info.loadId,
    name: info.name,
    mime: info.mime,
    kind: info.kind,
    size: info.size,
    chunks,
  });
  if (!delivered) throw new Error("The preview view is not open");

  for (let index = 0; index < chunks; index++) {
    const data = base64.slice(index * CHUNK_SIZE, (index + 1) * CHUNK_SIZE);
    const ok = await webview.postMessage({ type: "transfer-chunk", loadId: info.loadId, index, data });
    if (!ok) throw new Error("The preview view was closed while loading");
  }

  await webview.postMessage({ type: "transfer-end", loadId: info.loadId });
}

export function sendText(webview: Webview, info: TransferInfo, text: string): Promise<void> {
  return sendBytes(webview, info, new TextEncoder().encode(text));
}

/** Escape a string for HTML text/attribute contexts. */
export function escapeHtml(value: string): string {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Common dark IDE styling used by all three extension views. */
export const VIEW_CSS = `
  :root { color-scheme: dark; }
  * { box-sizing: border-box; }
  html, body { height: 100%; }
  body { margin: 0; background: #1e1e1e; color: #d4d4d4;
         font-family: -apple-system, Roboto, "Segoe UI", sans-serif; font-size: 13px; }
  button { background: #0e639c; color: #fff; border: 0; border-radius: 6px;
           padding: 7px 12px; font-size: 12px; font-weight: 500; }
  button:hover { background: #1177bb; }
  button:disabled { background: #3a3d41; color: #9a9a9a; }
  button.secondary { background: #3a3d41; }
  button.secondary:hover { background: #4a4d51; }
  .bar { display: flex; align-items: center; gap: 8px; padding: 8px 10px;
         background: #2d2d30; border-bottom: 1px solid #3c3c3c; flex-wrap: wrap; }
  .bar .title { flex: 1; min-width: 100px; font-size: 12px; font-weight: 600;
                white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .bar .meta { color: #9a9a9a; font-size: 10px; white-space: nowrap; }
  .status { color: #9a9a9a; font-size: 11px; padding: 10px 14px; }
  .status.error { color: #f48771; }
  .center { height: 100%; display: flex; align-items: center; justify-content: center;
            flex-direction: column; gap: 12px; text-align: center; padding: 24px; }
  .empty { color: #9a9a9a; max-width: 340px; line-height: 1.6; }
  .spinner { width: 26px; height: 26px; border: 3px solid #3c3c3c;
             border-top-color: #0e639c; border-radius: 50%; animation: spin .8s linear infinite; }
  @keyframes spin { to { transform: rotate(360deg); } }
`;
