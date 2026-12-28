import { android, commands, editor, fs, permissions, window } from "@gratux/sdk";
import type { WebviewView, WebviewViewProvider } from "@gratux/sdk";
import { extensionOf } from "../../shared/mime";
import { basename, formatBytes } from "../../shared/paths";
import { sendBytes, VIEW_CSS } from "../../shared/transfer";

const VIEW_ID = "pdfReader";
const EXTENSION_ID = "studic.pdf-reader";
const MAX_PDF_BYTES = 16 * 1024 * 1024;

interface Source {
  path?: string;
  uri?: string;
  name: string;
  size: number;
}

let currentView: WebviewView | undefined;
let pageReady = false;
let currentSource: Source | undefined;
let loadId = 0;
let delivering = 0;

function streamUrl(path: string): string {
  const encoded = path
    .split("/")
    .filter((segment) => segment.length > 0)
    .map(encodeURIComponent)
    .join("/");
  return `https://gratux.extension/${EXTENSION_ID}/__file__/${encoded}`;
}

function documentStreamUrl(uri: string): string {
  return `https://gratux.extension/${EXTENSION_ID}/__document__?uri=${encodeURIComponent(uri)}`;
}

// ---------------------------------------------------------------- page shell

function renderPage(view: WebviewView): string {
  const scriptUrl = view.webview.asWebviewUri("assets/pdf.min.js").toString();
  const workerUrl = view.webview.asWebviewUri("assets/pdf.worker.min.js").toString();
  const cmapUrl = `${view.webview.asWebviewUri("assets/cmaps").toString()}/`;
  const fontsUrl = `${view.webview.asWebviewUri("assets/standard_fonts").toString()}/`;

  return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<style>
${VIEW_CSS}
  .app { display: flex; flex-direction: column; height: 100%; }
  #stage { position: relative; flex: 1; min-height: 0; background: #141414; overflow: auto; }
  #pages { min-height: 100%; display: flex; align-items: flex-start; justify-content: center;
           padding: 12px; }
  #page { background: #fff; box-shadow: 0 2px 18px rgba(0,0,0,.55); display: none; }
  #overlay { position: absolute; inset: 0; display: flex; align-items: center;
             justify-content: center; flex-direction: column; gap: 12px;
             background: #141414; text-align: center; padding: 24px; }
  #overlay.hidden { display: none; }
  #overlay .empty { color: #9a9a9a; max-width: 340px; line-height: 1.6; }
  #overlay .sub { color: #858585; font-size: 11px; }
  .toolbar { display: flex; align-items: center; gap: 6px; padding: 6px 10px;
             background: #252526; border-bottom: 1px solid #3c3c3c; flex-wrap: wrap; }
  .toolbar button { padding: 5px 9px; min-width: 30px; }
  .toolbar .spacer { flex: 1; }
  .toolbar .pagebox { display: flex; align-items: center; gap: 4px; color: #9a9a9a; font-size: 11px; }
  .toolbar input { width: 44px; background: #1e1e1e; color: #d4d4d4; border: 1px solid #3c3c3c;
                   border-radius: 4px; padding: 4px; text-align: center; font-size: 11px; }
</style>
</head>
<body>
<div class="app">
  <div class="bar">
    <div class="title" id="title">PDF Reader</div>
    <span class="meta" id="meta"></span>
    <button class="secondary" id="reload">Reload</button>
    <button id="pick">Open…</button>
  </div>
  <div class="toolbar">
    <button class="secondary" id="prev" title="Previous page">‹</button>
    <div class="pagebox">
      <input id="pageInput" value="1" inputmode="numeric" aria-label="Page number">
      <span id="pageCount">/ 0</span>
    </div>
    <button class="secondary" id="next" title="Next page">›</button>
    <div class="spacer"></div>
    <button class="secondary" id="zoomOut" title="Zoom out">−</button>
    <button class="secondary" id="fit" title="Fit width">Fit</button>
    <button class="secondary" id="zoomIn" title="Zoom in">+</button>
    <span class="meta" id="zoomLabel">100%</span>
  </div>
  <div id="stage">
    <div id="pages"><canvas id="page"></canvas></div>
    <div id="overlay">
      <div class="spinner" id="spinner" style="display:none"></div>
      <div class="empty" id="message">Open a PDF to read it here.<br>
        Command palette → <strong>PDF: Open reader</strong>.</div>
      <div class="sub" id="sub"></div>
    </div>
  </div>
</div>
<script src="${scriptUrl}"></script>
<script>
(function () {
  var PDFJS = window.pdfjsLib;
  var scriptUrl = ${JSON.stringify(scriptUrl)};
  var workerUrl = ${JSON.stringify(workerUrl)};
  var cmapUrl = ${JSON.stringify(cmapUrl)};
  var fontsUrl = ${JSON.stringify(fontsUrl)};
  var canvas = document.getElementById("page");
  var stage = document.getElementById("stage");
  var overlay = document.getElementById("overlay");
  var spinner = document.getElementById("spinner");
  var message = document.getElementById("message");
  var sub = document.getElementById("sub");
  var title = document.getElementById("title");
  var meta = document.getElementById("meta");
  var pageInput = document.getElementById("pageInput");
  var pageCount = document.getElementById("pageCount");
  var zoomLabel = document.getElementById("zoomLabel");
  var prev = document.getElementById("prev");
  var next = document.getElementById("next");

  var active = 0;
  var chunks = [];
  var received = 0;
  var pdf = null;
  var currentPage = 1;
  var zoom = 1;
  var renderTask = null;
  var renderQueued = false;
  var streamFallbackRequested = false;

  if (PDFJS) PDFJS.GlobalWorkerOptions.workerSrc = workerUrl;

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
    spinner.style.display = "none";
    message.textContent = text || "";
    sub.textContent = detail || "";
  }
  function showLoading(text) {
    overlay.classList.remove("hidden");
    spinner.style.display = "block";
    message.textContent = text || "Loading…";
    sub.textContent = "";
  }
  function hideOverlay() {
    overlay.classList.add("hidden");
    sub.textContent = "";
  }
  function setBusy() {
    pageInput.disabled = !pdf;
    prev.disabled = !pdf || currentPage <= 1;
    next.disabled = !pdf || currentPage >= pdf.numPages;
  }
  function updateZoomLabel() {
    zoomLabel.textContent = Math.round(zoom * 100) + "%";
  }

  async function renderPage(number) {
    if (!pdf) return;
    var target = Math.max(1, Math.min(pdf.numPages, Number(number) || 1));
    currentPage = target;
    pageInput.value = String(target);
    setBusy();
    if (renderTask) {
      try { renderTask.cancel(); } catch (error) {}
      renderTask = null;
    }
    canvas.style.display = "none";
    try {
      var pdfPage = await pdf.getPage(target);
      var unscaled = pdfPage.getViewport({ scale: 1 });
      var available = Math.max(120, stage.clientWidth - 32);
      var scale = (available / unscaled.width) * zoom;
      var viewport = pdfPage.getViewport({ scale: scale });
      var ratio = window.devicePixelRatio || 1;
      canvas.width = Math.floor(viewport.width * ratio);
      canvas.height = Math.floor(viewport.height * ratio);
      canvas.style.width = Math.floor(viewport.width) + "px";
      canvas.style.height = Math.floor(viewport.height) + "px";
      var context = canvas.getContext("2d", { alpha: false });
      context.setTransform(1, 0, 0, 1, 0, 0);
      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      renderTask = pdfPage.render({ canvasContext: context, viewport: viewport });
      await renderTask.promise;
      renderTask = null;
      canvas.style.display = "block";
      hideOverlay();
      stage.scrollTop = 0;
    } catch (error) {
      if (error && (error.name === "RenderingCancelledException" || String(error).indexOf("cancelled") >= 0)) return;
      showOverlay("Could not render this page.", String(error && error.message ? error.message : error));
    }
  }

  function queueRender() {
    if (renderQueued) return;
    renderQueued = true;
    requestAnimationFrame(function () {
      renderQueued = false;
      if (pdf) void renderPage(currentPage);
    });
  }

  async function openDocument(data, isUrl) {
    if (!PDFJS) {
      showOverlay("PDF.js did not load from the extension package.", "Reinstall the extension and try again.");
      return;
    }
    try {
      showLoading("Reading document…");
      if (pdf) {
        try { pdf.destroy(); } catch (error) {}
        pdf = null;
      }
      var source = {
        cMapUrl: cmapUrl,
        cMapPacked: true,
        standardFontDataUrl: fontsUrl,
        isEvalSupported: false,
      };
      if (isUrl) source.url = data;
      else source.data = data;
      var task = PDFJS.getDocument(source);
      task.onProgress = function (progress) {
        if (progress && progress.total) {
          var percent = Math.round((progress.loaded / progress.total) * 100);
          sub.textContent = percent + "%";
        }
      };
      pdf = await task.promise;
      pageCount.textContent = "/ " + pdf.numPages;
      currentPage = 1;
      zoom = 1;
      updateZoomLabel();
      setBusy();
      await renderPage(1);
    } catch (error) {
      pdf = null;
      setBusy();
      if (isUrl && !streamFallbackRequested) {
        streamFallbackRequested = true;
        if (send({ type: "stream-failed", loadId: active })) {
          showLoading("Retrying without file streaming…");
          return;
        }
      }
      showOverlay("This PDF could not be opened.", String(error && error.message ? error.message : error));
    }
  }

  window.addEventListener("message", function (event) {
    var data = event.data || {};
    if (data.type === "transfer-start") {
      active = data.loadId;
      chunks = new Array(data.chunks || 0);
      received = 0;
      title.textContent = data.name || "PDF Reader";
      meta.textContent = data.size ? (data.size / 1024 / 1024).toFixed(2) + " MB" : "";
      showLoading("Loading " + (data.name || "document") + "…");
      return;
    }
    if (data.type === "transfer-chunk") {
      if (data.loadId !== active) return;
      chunks[data.index] = data.data;
      received++;
      sub.textContent = "Received " + received + " / " + chunks.length;
      return;
    }
    if (data.type === "transfer-end") {
      if (data.loadId !== active) return;
      try {
        openDocument(base64ToBytes(chunks.join("")), false);
      } catch (error) {
        showOverlay("Could not decode the PDF.", String(error));
      }
      return;
    }
    if (data.type === "read-url") {
      active = data.loadId;
      streamFallbackRequested = false;
      title.textContent = data.name || "PDF Reader";
      meta.textContent = data.size ? (data.size / 1024 / 1024).toFixed(2) + " MB" : "";
      showLoading("Loading " + (data.name || "document") + "…");
      openDocument(data.url, true);
      return;
    }
    if (data.type === "transfer-error") {
      if (data.loadId !== active) return;
      showOverlay(data.message || "Could not load the PDF.", "");
    }
  });

  prev.addEventListener("click", function () { if (pdf) renderPage(currentPage - 1); });
  next.addEventListener("click", function () { if (pdf) renderPage(currentPage + 1); });
  document.getElementById("zoomOut").addEventListener("click", function () {
    zoom = Math.max(0.5, Math.round((zoom - 0.25) * 100) / 100);
    updateZoomLabel();
    queueRender();
  });
  document.getElementById("zoomIn").addEventListener("click", function () {
    zoom = Math.min(4, Math.round((zoom + 0.25) * 100) / 100);
    updateZoomLabel();
    queueRender();
  });
  document.getElementById("fit").addEventListener("click", function () {
    zoom = 1;
    updateZoomLabel();
    if (pdf) renderPage(currentPage);
  });
  pageInput.addEventListener("change", function () {
    if (pdf) renderPage(Number(pageInput.value));
  });
  pageInput.addEventListener("keydown", function (event) {
    if (event.key === "Enter") {
      event.preventDefault();
      pageInput.blur();
      if (pdf) renderPage(Number(pageInput.value));
    }
  });
  document.addEventListener("keydown", function (event) {
    if (!pdf || event.target === pageInput) return;
    if (event.key === "ArrowLeft" || event.key === "PageUp") {
      event.preventDefault();
      renderPage(currentPage - 1);
    } else if (event.key === "ArrowRight" || event.key === "PageDown") {
      event.preventDefault();
      renderPage(currentPage + 1);
    }
  });
  window.addEventListener("resize", function () {
    if (pdf) queueRender();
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

// ------------------------------------------------------------------ loading

async function readPdf(source: Source): Promise<Uint8Array> {
  if (source.path) return fs.readFileBytes(source.path);
  if (source.uri) return android.readDocumentBytes(source.uri);
  throw new Error("No PDF selected");
}

async function deliver(view: WebviewView, token: number): Promise<void> {
  const source = currentSource;
  if (!source || token !== loadId || delivering === token) return;
  delivering = token;
  try {
    const url = source.path
      ? streamUrl(source.path)
      : source.uri
        ? documentStreamUrl(source.uri)
        : null;
    if (url) {
      const sent = await view.webview.postMessage({
        type: "read-url",
        loadId: token,
        url,
        name: source.name,
        size: source.size,
      });
      if (sent) return;
    }
    if (source.size > MAX_PDF_BYTES) {
      throw new Error(
        `${source.name} is ${formatBytes(source.size)}; the SDK can read at most ${formatBytes(MAX_PDF_BYTES)} at once.`,
      );
    }
    const bytes = await readPdf(source);
    if (token !== loadId) return;
    if (bytes.length > MAX_PDF_BYTES) {
      throw new Error(
        `${source.name} is ${formatBytes(bytes.length)}; the SDK can read at most ${formatBytes(MAX_PDF_BYTES)} at once.`,
      );
    }
    await sendBytes(view.webview, {
      loadId: token,
      name: source.name,
      mime: "application/pdf",
      kind: "pdf",
      size: bytes.length,
    }, bytes);
  } catch (error) {
    if (token !== loadId) return;
    const message = error instanceof Error ? error.message : String(error);
    await view.webview.postMessage({ type: "transfer-error", loadId: token, message });
    void window.showErrorMessage(`PDF Reader: ${message}`);
  } finally {
    if (delivering === token) delivering = 0;
  }
}

async function fallbackToBytes(view: WebviewView, token: number): Promise<void> {
  const source = currentSource;
  if (!source || token !== loadId) return;
  if (delivering === token) return;
  delivering = token;
  try {
    if (!source.path && !source.uri) throw new Error("No PDF selected");
    if (source.size > MAX_PDF_BYTES) {
      throw new Error(
        `${source.name} could not be streamed. Compatibility loading is limited to ${formatBytes(MAX_PDF_BYTES)}.`,
      );
    }
    const bytes = await readPdf(source);
    if (token !== loadId) return;
    if (bytes.length > MAX_PDF_BYTES) {
      throw new Error(
        `${source.name} is ${formatBytes(bytes.length)}; compatibility loading is limited to ${formatBytes(MAX_PDF_BYTES)}.`,
      );
    }
    await sendBytes(view.webview, {
      loadId: token,
      name: source.name,
      mime: "application/pdf",
      kind: "pdf",
      size: bytes.length,
    }, bytes);
  } catch (error) {
    if (token !== loadId) return;
    const message = error instanceof Error ? error.message : String(error);
    await view.webview.postMessage({ type: "transfer-error", loadId: token, message });
    void window.showErrorMessage(`PDF Reader: ${message}`);
  } finally {
    if (delivering === token) delivering = 0;
  }
}

async function readSource(source: Source): Promise<void> {
  const permission = source.path ? "filesystem.read" : "android.documents";
  if (!(await permissions.request(permission))) {
    throw new Error(`The '${permission}' permission was not granted.`);
  }
  currentSource = source;
  const token = ++loadId;
  await window.showView(VIEW_ID);
  if (currentView && pageReady) void deliver(currentView, token);
}

async function openPath(path: unknown): Promise<void> {
  if (typeof path !== "string" || !path) {
    await pickFromDevice();
    return;
  }
  await readSource({ path, name: basename(path), size: 0 });
}

// ------------------------------------------------------------------- picking

async function pickFromDevice(): Promise<void> {
  const documents = await android.pickDocument({ mimeType: "application/pdf" });
  const document = documents[0];
  if (!document) return;
  await readSource({ uri: document.uri, name: document.name, size: document.size });
}

async function readActive(): Promise<void> {
  const document = editor.getActiveDocument();
  const path = document?.uri.fsPath ?? "";
  if (!path || extensionOf(path) !== "pdf") {
    await window.showWarningMessage("PDF Reader: open a .pdf file first, or use PDF: Open reader.");
    return;
  }
  await readSource({ path, name: basename(path), size: 0 });
}

function runCommand(action: () => Promise<void>): void {
  void action().catch((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    void window.showErrorMessage(`PDF Reader: ${message}`);
  });
}

// -------------------------------------------------------------------- activate

export function activate(): void {
  const provider: WebviewViewProvider = {
    resolveWebviewView(view) {
      currentView = view;
      pageReady = false;
      view.webview.onDidReceiveMessage(async (raw: unknown) => {
        const message = (raw ?? {}) as { type?: string; loadId?: number };
        if (message.type === "ready") {
          pageReady = true;
          if (currentSource) void deliver(view, loadId);
        } else if (message.type === "pick") {
          runCommand(pickFromDevice);
        } else if (message.type === "reload") {
          if (currentSource) {
            const token = ++loadId;
            void deliver(view, token);
          } else {
            runCommand(pickFromDevice);
          }
        } else if (message.type === "stream-failed") {
          await fallbackToBytes(view, Number(message.loadId));
        }
      });
      view.webview.html = renderPage(view);
      view.onDidDispose(() => {
        if (currentView === view) {
          currentView = undefined;
          pageReady = false;
        }
      });
    },
  };

  window.registerWebviewViewProvider(VIEW_ID, provider);
  commands.registerCommand("pdfReader.openFile", (path?: unknown) => runCommand(() => openPath(path)));
  commands.registerCommand("pdfReader.readActive", () => runCommand(readActive));
  commands.registerCommand("pdfReader.open", () => runCommand(pickFromDevice));
  commands.registerCommand("pdfReader.reload", () => runCommand(async () => {
    if (!currentSource) {
      await pickFromDevice();
      return;
    }
    await window.showView(VIEW_ID);
    const token = ++loadId;
    if (currentView && pageReady) void deliver(currentView, token);
  }));
}

export function deactivate(): void {
  currentSource = undefined;
  currentView = undefined;
  pageReady = false;
}
