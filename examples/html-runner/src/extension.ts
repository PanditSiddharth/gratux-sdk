import { android, commands, editor, fs, window, workspace } from "@gratux/sdk";
import type { QuickPickItem, WebviewView, WebviewViewProvider } from "@gratux/sdk";
import { bytesToBase64 } from "../../shared/base64";
import { extensionOf, mimeFor } from "../../shared/mime";
import { basename, dirname, displayPath, formatBytes, isInside, joinPath } from "../../shared/paths";
import { sendText, VIEW_CSS } from "../../shared/transfer";

const VIEW_ID = "htmlRunner";
const MAX_INLINE_BYTES = 6 * 1024 * 1024;

interface Source {
  /** Absolute workspace path, when the file comes from the workspace. */
  path?: string;
  /** SAF URI, when the file comes from the device picker. */
  uri?: string;
  name: string;
  size: number;
}

interface Budget {
  used: number;
}

let currentView: WebviewView | undefined;
let pageReady = false;
let currentSource: Source | undefined;
let loadId = 0;
let delivering = 0;

// ---------------------------------------------------------------- page shell

function renderPage(): string {
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<style>
${VIEW_CSS}
  .app { display: flex; flex-direction: column; height: 100%; }
  #stage { position: relative; flex: 1; min-height: 0; background: #ffffff; }
  #frame { width: 100%; height: 100%; border: 0; background: #ffffff; display: none; }
  #overlay { position: absolute; inset: 0; display: flex; align-items: center;
             justify-content: center; flex-direction: column; gap: 12px;
             background: #1e1e1e; text-align: center; padding: 24px; }
  #overlay.hidden { display: none; }
  #overlay .empty { color: #9a9a9a; max-width: 340px; line-height: 1.6; }
  #overlay .sub { color: #858585; font-size: 11px; }
</style>
</head>
<body>
<div class="app">
  <div class="bar">
    <div class="title" id="title">HTML Preview</div>
    <span class="meta" id="meta"></span>
    <button class="secondary" id="reload">Reload</button>
    <button id="pick">Open…</button>
  </div>
  <div id="stage">
    <iframe id="frame" title="HTML preview"
      sandbox="allow-scripts allow-forms allow-modals allow-popups allow-downloads allow-pointer-lock allow-presentation"></iframe>
    <div id="overlay">
      <div class="spinner" id="spinner" style="display:none"></div>
      <div class="empty" id="message">Open an HTML file to see it here.<br>
        Command palette → <strong>HTML: Open preview</strong>.</div>
      <div class="sub" id="sub"></div>
    </div>
  </div>
</div>
<script>
(function () {
  var frame = document.getElementById("frame");
  var overlay = document.getElementById("overlay");
  var spinner = document.getElementById("spinner");
  var message = document.getElementById("message");
  var sub = document.getElementById("sub");
  var title = document.getElementById("title");
  var meta = document.getElementById("meta");
  var active = 0;
  var chunks = [];
  var received = 0;
  var finished = false;

  function bridge() {
    return typeof acquireGratuxApi === "function" ? acquireGratuxApi() : null;
  }
  function send(payload) {
    var api = bridge();
    if (!api) return false;
    try {
      api.postMessage(payload);
      return true;
    } catch (error) {
      return false;
    }
  }
  function base64ToBytes(base64) {
    var binary = atob(base64);
    var bytes = new Uint8Array(binary.length);
    for (var i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  }
  function showOverlay(text, detail) {
    overlay.classList.remove("hidden");
    frame.style.display = "none";
    spinner.style.display = "none";
    message.textContent = text || "";
    sub.textContent = detail || "";
  }
  function showLoading(text) {
    overlay.classList.remove("hidden");
    frame.style.display = "none";
    spinner.style.display = "block";
    message.textContent = text || "Loading…";
    sub.textContent = "";
  }
  function showFrame() {
    overlay.classList.add("hidden");
    frame.style.display = "block";
  }

  window.addEventListener("message", function (event) {
    var data = event.data || {};
    if (data.type === "transfer-start") {
      active = data.loadId;
      chunks = new Array(data.chunks || 0);
      received = 0;
      finished = false;
      title.textContent = data.name || "HTML Preview";
      meta.textContent = data.size ? (data.size / 1024).toFixed(1) + " KB" : "";
      showLoading("Rendering " + (data.name || "page") + "…");
      return;
    }
    if (data.type === "transfer-chunk") {
      if (data.loadId !== active) return;
      chunks[data.index] = data.data;
      received++;
      sub.textContent = "Loaded " + received + " / " + chunks.length + " chunks";
      return;
    }
    if (data.type === "transfer-end") {
      if (data.loadId !== active) return;
      finished = true;
      try {
        var bytes = base64ToBytes(chunks.join(""));
        var html = new TextDecoder("utf-8").decode(bytes);
        frame.srcdoc = html;
        showFrame();
        sub.textContent = "";
      } catch (error) {
        showOverlay("Could not decode the page: " + error, "");
      }
      return;
    }
    if (data.type === "transfer-error") {
      if (data.loadId !== active) return;
      showOverlay(data.message || "Could not load the page.", "");
    }
  });

  frame.addEventListener("load", function () {
    if (finished) {
      showFrame();
      sub.textContent = "";
    }
  });

  document.getElementById("pick").addEventListener("click", function () {
    send({ type: "pick" });
  });
  document.getElementById("reload").addEventListener("click", function () {
    send({ type: "reload" });
  });

  var announced = false;
  window.__gratuxOnLoad = function () {
    if (announced) return;
    // Do not mark the page as announced until the bridge really accepted the message:
    // the old code set the flag even when acquireGratuxApi was still undefined, so the
    // extension never received the ready message and never delivered the file.
    if (!send({ type: "ready" })) return;
    announced = true;
  };
  setTimeout(function () {
    if (typeof window.__gratuxOnLoad === "function") window.__gratuxOnLoad();
  }, 300);
  setTimeout(function () {
    if (typeof window.__gratuxOnLoad === "function") window.__gratuxOnLoad();
  }, 1500);
})();
</script>
</body>
</html>`;
}

// ------------------------------------------------------------ asset inlining

function allow(budget: Budget, bytes: number): boolean {
  if (budget.used + bytes > MAX_INLINE_BYTES) return false;
  budget.used += bytes;
  return true;
}

async function readBytes(path: string): Promise<Uint8Array | undefined> {
  try {
    return await fs.readFileBytes(path);
  } catch {
    return undefined;
  }
}

function dataUrl(mime: string, bytes: Uint8Array): string {
  return `data:${mime};base64,${bytesToBase64(bytes)}`;
}

async function replaceAsync(
  input: string,
  regex: RegExp,
  replacer: (match: string, ...groups: string[]) => Promise<string>,
): Promise<string> {
  const matches = Array.from(input.matchAll(regex));
  if (!matches.length) return input;
  const replaced = await Promise.all(
    matches.map((match) => replacer(match[0], ...match.slice(1).map((value) => value ?? ""))),
  );
  let output = "";
  let cursor = 0;
  matches.forEach((match, index) => {
    output += input.slice(cursor, match.index ?? cursor);
    output += replaced[index];
    cursor = (match.index ?? 0) + match[0].length;
  });
  return output + input.slice(cursor);
}

function resolveLocal(reference: string, fromFile: string, root: string): string | undefined {
  const trimmed = reference.trim();
  if (!trimmed || /^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(trimmed)) return undefined;
  let clean = trimmed.split("#")[0].split("?")[0];
  try {
    clean = decodeURIComponent(clean);
  } catch {
    // Keep the original when the reference is not valid percent-encoding.
  }
  if (!clean) return undefined;
  const base = clean.startsWith("/") ? root : dirname(fromFile);
  const resolved = joinPath(base, clean.replace(/^\/+/, ""));
  return isInside(root, resolved) ? resolved : undefined;
}

async function inlineCssUrls(
  css: string,
  cssPath: string,
  root: string,
  budget: Budget,
): Promise<string> {
  return replaceAsync(css, /url\(\s*(["']?)([^"')]+)\1\s*\)/gi, async (whole, _quote, reference) => {
    if (!reference) return whole;
    const local = resolveLocal(reference, cssPath, root);
    if (!local) return whole;
    const bytes = await readBytes(local);
    if (!bytes || !allow(budget, bytes.length)) return whole;
    return `url("${dataUrl(mimeFor(local), bytes)}")`;
  });
}

async function inlineTag(
  tag: string,
  htmlPath: string,
  root: string,
  budget: Budget,
): Promise<string> {
  const name = /^<\s*([a-z0-9]+)/i.exec(tag)?.[1]?.toLowerCase() ?? "";
  return replaceAsync(tag, /\s(src|href|poster)\s*=\s*(["'])(.*?)\2/gi, async (whole, _space, attr, _quote, reference) => {
    if (!reference) return whole;
    const local = resolveLocal(reference, htmlPath, root);
    if (!local) return whole;

    if (name === "link" && attr.toLowerCase() === "href") {
      if (!/\brel\s*=\s*["'][^"']*stylesheet/i.test(tag)) return whole;
      if (extensionOf(local) !== "css") return whole;
      const bytes = await readBytes(local);
      if (!bytes || !allow(budget, bytes.length)) return whole;
      const css = new TextDecoder("utf-8").decode(bytes);
      const rewritten = await inlineCssUrls(css, local, root, budget);
      const encoded = new TextEncoder().encode(rewritten);
      return `${_space}${attr}="${dataUrl("text/css", encoded)}"`;
    }

    const bytes = await readBytes(local);
    if (!bytes || !allow(budget, bytes.length)) return whole;
    const mime = name === "script" ? "text/javascript" : mimeFor(local);
    return `${_space}${attr}="${dataUrl(mime, bytes)}"`;
  });
}

async function inlineDocument(path: string, root: string, source: string): Promise<string> {
  const budget: Budget = { used: 0 };
  let html = source;

  html = await replaceAsync(
    html,
    /<style\b[^>]*>[\s\S]*?<\/style>/gi,
    async (block) => {
      const open = block.indexOf(">") + 1;
      const close = block.lastIndexOf("</style");
      if (open <= 0 || close < open) return block;
      const rewritten = await inlineCssUrls(block.slice(open, close), path, root, budget);
      return block.slice(0, open) + rewritten + block.slice(close);
    },
  );

  html = await replaceAsync(
    html,
    /<(?:img|script|link|source|video|audio|iframe|embed|input|track)\b[^>]*>/gi,
    (tag) => inlineTag(tag, path, root, budget),
  );

  return html;
}

// ------------------------------------------------------------------ loading

async function readText(source: Source): Promise<string> {
  if (source.path) return fs.readFile(source.path);
  if (source.uri) return android.readDocument(source.uri);
  throw new Error("No HTML file selected");
}

function newLoadId(): number {
  loadId += 1;
  return loadId;
}

async function deliver(view: WebviewView, token: number): Promise<void> {
  const source = currentSource;
  if (!source || token !== loadId || delivering === token) return;
  delivering = token;
  try {
    const text = await readText(source);
    if (token !== loadId) return;
    const html = source.path
      ? await inlineDocument(source.path, workspace.rootPath, text)
      : text;
    if (token !== loadId) return;
    const bytes = new TextEncoder().encode(html);
    await sendText(
      view.webview,
      { loadId: token, name: source.name, mime: "text/html", kind: "html", size: bytes.length },
      html,
    );
  } catch (error) {
    if (token !== loadId) return;
    const message = error instanceof Error ? error.message : String(error);
    await view.webview.postMessage({ type: "transfer-error", loadId: token, message });
    void window.showErrorMessage(`HTML Runner: ${message}`);
  } finally {
    if (delivering === token) delivering = 0;
  }
}

async function runSource(source: Source): Promise<void> {
  currentSource = source;
  const token = newLoadId();
  await window.showView(VIEW_ID);
  if (currentView && pageReady) void deliver(currentView, token);
}

async function openPath(path: unknown): Promise<void> {
  if (typeof path !== "string" || !path) {
    await pickAndRun();
    return;
  }
  await runSource({ path, name: basename(path), size: 0 });
}

// ------------------------------------------------------------------- picking

async function workspaceHtmlFiles(): Promise<{ path: string; size: number }[]> {
  const [html, htm] = await Promise.all([
    workspace.findFiles("**/*.html", "", 300),
    workspace.findFiles("**/*.htm", "", 300),
  ]);
  const seen = new Set<string>();
  const files: { path: string; size: number }[] = [];
  for (const file of [...html, ...htm]) {
    if (seen.has(file.path)) continue;
    seen.add(file.path);
    files.push({ path: file.path, size: file.size });
  }
  return files.sort((a, b) => a.path.localeCompare(b.path));
}

async function pickAndRun(): Promise<void> {
  const files = await workspaceHtmlFiles();
  const items: QuickPickItem[] = [
    { label: "$(device-mobile) Choose HTML file from device…", value: "__device__" },
    ...files.map((file) => ({
      label: `$(file-code) ${displayPath(workspace.rootPath, file.path)}`,
      description: formatBytes(file.size),
      value: file.path,
    })),
  ];
  const picked = await window.showQuickPick(items, {
    title: "HTML Runner",
    placeHolder: "Pick an HTML file to preview",
  });
  if (!picked) return;
  // showQuickPick returns item.value (a string) when it is set, not the item.
  const value = typeof (picked as unknown) === "string" ? (picked as unknown as string) : picked.value;
  if (value === "__device__") {
    const documents = await android.pickDocument({ mimeType: "text/html" });
    const document = documents[0];
    if (!document) return;
    await runSource({ uri: document.uri, name: document.name, size: document.size });
    return;
  }
  if (typeof value === "string" && value) {
    const known = files.find((file) => file.path === value);
    await runSource({ path: value, name: basename(value), size: known?.size ?? 0 });
  }
}

async function runActive(): Promise<void> {
  const document = editor.getActiveDocument();
  const path = document?.uri.fsPath ?? "";
  if (!path || !/\.html?$/i.test(path)) {
    await window.showWarningMessage("Html Runner: open an .html or .htm file first, or use HTML: Open preview.");
    return;
  }
  let size = 0;
  try {
    size = (await fs.stat(path)).size;
  } catch {
    // The editor already has the file; the size is only used for display.
  }
  await runSource({ path, name: basename(path), size });
}

// -------------------------------------------------------------------- activate

export function activate(): void {
  const provider: WebviewViewProvider = {
    resolveWebviewView(view) {
      currentView = view;
      pageReady = false;
      view.webview.onDidReceiveMessage(async (raw: unknown) => {
        const message = (raw ?? {}) as { type?: string };
        if (message.type === "ready") {
          pageReady = true;
          if (currentSource) void deliver(view, loadId);
        } else if (message.type === "pick") {
          await pickAndRun();
        } else if (message.type === "reload") {
          if (currentSource) {
            const token = newLoadId();
            void deliver(view, token);
          } else {
            await pickAndRun();
          }
        }
      });
      view.webview.html = renderPage();
      view.onDidDispose(() => {
        if (currentView === view) {
          currentView = undefined;
          pageReady = false;
        }
      });
    },
  };

  window.registerWebviewViewProvider(VIEW_ID, provider);
  commands.registerCommand("htmlRunner.openFile", (path?: unknown) => openPath(path));
  commands.registerCommand("htmlRunner.runActive", () => runActive());
  commands.registerCommand("htmlRunner.pick", () => pickAndRun());
  commands.registerCommand("htmlRunner.reload", async () => {
    if (!currentSource) {
      await pickAndRun();
      return;
    }
    await window.showView(VIEW_ID);
    const token = newLoadId();
    if (currentView && pageReady) void deliver(currentView, token);
  });
}

export function deactivate(): void {
  currentSource = undefined;
  currentView = undefined;
  pageReady = false;
}
