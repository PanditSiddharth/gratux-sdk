import { android, commands, editor, fs, window } from "@gratux/sdk";
import type { WebviewView, WebviewViewProvider } from "@gratux/sdk";
import { extensionOf, mimeFor } from "../../shared/mime";
import { basename, formatBytes } from "../../shared/paths";
import { sendBytes, VIEW_CSS } from "../../shared/transfer";

const EXTENSION_ID = "studic.mp4-player";
const VIEW_ID = "mp4Player";
/** Limit of the base64 compatibility fallback; normal playback streams from the document provider. */
const MAX_VIDEO_BYTES = 16 * 1024 * 1024;
const VIDEO_EXTENSIONS = new Set(["mp4", "m4v", "webm", "ogv", "mov", "3gp", "mkv"]);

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

/**
 * Workspace videos are streamed by the app straight from disk (HTTP range requests, any
 * size, seeking works): https://gratux.extension/<id>/__file__/<absolute path>.
 */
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

function renderPage(): string {
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<style>
${VIEW_CSS}
  .app { display: flex; flex-direction: column; height: 100%; }
  #stage { position: relative; flex: 1; min-height: 0; display: flex;
           align-items: center; justify-content: center; background: #000; }
  video { width: 100%; height: 100%; max-height: 100%; background: #000; display: none; }
  #overlay { position: absolute; inset: 0; display: flex; align-items: center;
             justify-content: center; flex-direction: column; gap: 12px;
             background: #101010; text-align: center; padding: 24px; }
  #overlay.hidden { display: none; }
  #overlay .empty { color: #9a9a9a; max-width: 340px; line-height: 1.6; }
  #overlay .sub { color: #858585; font-size: 11px; }
  #player-meta { color: #9a9a9a; font-size: 10px; }
</style>
</head>
<body>
<div class="app">
  <div class="bar">
    <div class="title" id="title">Video Player</div>
    <span class="meta" id="meta"></span>
    <button id="pick">Open…</button>
  </div>
  <div id="stage">
    <video id="player" controls playsinline preload="metadata"></video>
    <div id="overlay">
      <div class="spinner" id="spinner" style="display:none"></div>
      <div class="empty" id="message">Tap a video in the file explorer to play it here.<br>
        Or use the command palette → <strong>MP4: Open player</strong>.</div>
      <div class="sub" id="sub"></div>
    </div>
  </div>
</div>
<script>
(function () {
  var player = document.getElementById("player");
  var overlay = document.getElementById("overlay");
  var spinner = document.getElementById("spinner");
  var message = document.getElementById("message");
  var sub = document.getElementById("sub");
  var title = document.getElementById("title");
  var meta = document.getElementById("meta");
  var active = 0;
  var chunks = [];
  var received = 0;
  var objectUrl = null;
  var streaming = false;
  var compatibilityPlayback = false;
  var pictureWarned = false;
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
    player.style.display = "none";
    spinner.style.display = "none";
    message.textContent = text || "";
    sub.textContent = detail || "";
  }
  function showLoading(text) {
    overlay.classList.remove("hidden");
    player.style.display = "none";
    spinner.style.display = "block";
    message.textContent = text || "Loading…";
    sub.textContent = "";
  }
  function showPlayer() {
    overlay.classList.add("hidden");
    player.style.display = "block";
  }
  function release() {
    if (objectUrl) {
      URL.revokeObjectURL(objectUrl);
      objectUrl = null;
    }
  }
  function tryPlay() {
    var playPromise = player.play();
    if (playPromise && playPromise.catch) playPromise.catch(function () {});
  }

  window.addEventListener("message", function (event) {
    var data = event.data || {};
    if (data.type === "play-url") {
      // Streamed straight from disk by the app: any size, seeking works.
      active = data.loadId;
      release();
      streaming = true;
      compatibilityPlayback = false;
      pictureWarned = false;
      title.textContent = data.name || "Video Player";
      meta.textContent = data.size ? (data.size / 1024 / 1024).toFixed(2) + " MB" : "";
      showLoading("Opening " + (data.name || "video") + "…");
      player.src = data.url;
      player.load();
      return;
    }
    if (data.type === "transfer-start") {
      active = data.loadId;
      streaming = false;
      compatibilityPlayback = true;
      pictureWarned = false;
      chunks = new Array(data.chunks || 0);
      received = 0;
      title.textContent = data.name || "Video Player";
      meta.textContent = data.size ? (data.size / 1024 / 1024).toFixed(2) + " MB" : "";
      showLoading("Loading " + (data.name || "video") + "…");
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
      try {
        var bytes = base64ToBytes(chunks.join(""));
        release();
        var type = data.mime || "video/mp4";
        objectUrl = URL.createObjectURL(new Blob([bytes], { type: type }));
        player.src = objectUrl;
        showPlayer();
        tryPlay();
      } catch (error) {
        showOverlay("Could not create the video: " + error, "");
      }
      return;
    }
    if (data.type === "transfer-error") {
      if (data.loadId !== active) return;
      streaming = false;
      showOverlay(data.message || "Could not load the video.", "");
      return;
    }
    if (data.type === "reset") {
      release();
      streaming = false;
      compatibilityPlayback = false;
      pictureWarned = false;
      player.removeAttribute("src");
      player.load();
      title.textContent = "Video Player";
      meta.textContent = "";
      showOverlay("Open an MP4 video to play it here.", "");
    }
  });

  player.addEventListener("loadedmetadata", function () {
    var duration = player.duration;
    if (isFinite(duration) && duration > 0) {
      var minutes = Math.floor(duration / 60);
      var seconds = Math.floor(duration % 60);
      meta.textContent = (meta.textContent ? meta.textContent + " · " : "") +
        minutes + ":" + (seconds < 10 ? "0" : "") + seconds;
    }
    sub.textContent = "";
    if (streaming) tryPlay();
  });
  // The picture is composited by Android's WebView, which can lag behind the audio
  // start. Show the <video> on the media callbacks instead of guessing from play().
  player.addEventListener("loadeddata", function () {
    if (streaming && !pictureWarned) {
      showPlayer();
      tryPlay();
    }
  });
  player.addEventListener("playing", function () {
    if (streaming && !pictureWarned) showPlayer();
    if (streaming || compatibilityPlayback) setTimeout(checkPicture, 1200);
  });
  // Audio-only playback with a blank stage is usually an unsupported video codec, not
  // a hover/overlay problem. Say so instead of leaving the user with a black panel.
  function checkPicture() {
    if ((!streaming && !compatibilityPlayback) || pictureWarned) return;
    if (player.readyState >= 2 && player.videoWidth === 0) {
      pictureWarned = true;
      if (streaming) {
        player.pause();
        streaming = false;
        showLoading("Trying compatibility playback…");
        if (send({ type: "stream-failed", loadId: active })) return;
      }
      player.pause();
      if (compatibilityPlayback) {
        showOverlay(
          "This video has no decodable picture.",
          "This device's WebView cannot decode this video's picture codec. Try an H.264/AVC MP4.",
        );
      } else {
        showOverlay("Could not retry video playback.", "Reopen the video and try again.");
      }
    }
  }
  player.addEventListener("error", function () {
    if (streaming) {
      // Older app builds cannot stream: ask the extension to fall back to the byte transfer.
      streaming = false;
      showLoading("Switching to compatibility mode…");
      send({ type: "stream-failed", loadId: active });
      return;
    }
    var code = player.error ? player.error.code : 0;
    var reason = player.error && player.error.message ? player.error.message : "unsupported or damaged codec";
    showOverlay("The video could not be played (code " + code + ").", reason);
  });

  document.getElementById("pick").addEventListener("click", function () {
    send({ type: "pick" });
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

async function readVideo(source: Source): Promise<Uint8Array> {
  if (source.path) return fs.readFileBytes(source.path);
  if (source.uri) return android.readDocumentBytes(source.uri);
  throw new Error("No video selected");
}

/** Runs one delivery and reports failures to the panel and as a notification. */
async function guarded(view: WebviewView, token: number, work: () => Promise<void>): Promise<void> {
  if (delivering === token) return;
  delivering = token;
  try {
    await work();
  } catch (error) {
    if (token !== loadId) return;
    const message = error instanceof Error ? error.message : String(error);
    await view.webview.postMessage({ type: "transfer-error", loadId: token, message });
    void window.showErrorMessage(`MP4 Player: ${message}`);
  } finally {
    if (delivering === token) delivering = 0;
  }
}

/** Compatibility path: base64 chunks through the bridge, limited to 16 MB. */
async function deliverBytes(view: WebviewView, token: number, source: Source): Promise<void> {
  if (source.size > MAX_VIDEO_BYTES) {
    throw new Error(
      `${source.name} is ${formatBytes(source.size)}; this path can read at most ${formatBytes(MAX_VIDEO_BYTES)}. ` +
        "Update Gratux to play larger videos.",
    );
  }
  const bytes = await readVideo(source);
  if (token !== loadId) return;
  if (bytes.length > MAX_VIDEO_BYTES) {
    throw new Error(
      `${source.name} is ${formatBytes(bytes.length)}; this path can read at most ${formatBytes(MAX_VIDEO_BYTES)}. ` +
        "Update Gratux to play larger videos.",
    );
  }
  await sendBytes(view.webview, {
    loadId: token,
    name: source.name,
    mime: mimeFor(source.name),
    kind: "media",
    size: bytes.length,
  }, bytes);
}

async function deliver(view: WebviewView, token: number): Promise<void> {
  const source = currentSource;
  if (!source || token !== loadId) return;
  await guarded(view, token, async () => {
    const url = source.path
      ? streamUrl(source.path)
      : source.uri
        ? documentStreamUrl(source.uri)
        : null;
    if (url) {
      const sent = await view.webview.postMessage({
        type: "play-url",
        loadId: token,
        url,
        name: source.name,
        mime: mimeFor(source.name),
        size: source.size,
      });
      if (sent) return;
    }
    await deliverBytes(view, token, source);
  });
}

async function fallbackToBytes(view: WebviewView, token: number): Promise<void> {
  const source = currentSource;
  if (!source || token !== loadId) return;
  await guarded(view, token, async () => {
    if (!source.path && !source.uri) throw new Error("No video selected");
    if (source.size > MAX_VIDEO_BYTES) {
      throw new Error(
        `${source.name} could not be streamed. Its codec may be unsupported, or this Gratux version ` +
          `cannot stream files larger than ${formatBytes(MAX_VIDEO_BYTES)}.`,
      );
    }
    await deliverBytes(view, token, source);
  });
}

async function playSource(source: Source): Promise<void> {
  currentSource = source;
  const token = ++loadId;
  await window.showView(VIEW_ID);
  if (currentView && pageReady) void deliver(currentView, token);
}

// ------------------------------------------------------------------- picking

async function pickAndPlay(): Promise<void> {
  const documents = await android.pickDocument({ mimeType: "video/*" });
  const document = documents[0];
  if (!document) return;
  await playSource({ uri: document.uri, name: document.name, size: document.size });
}

/** Plays a file by path. The app calls this when a video is tapped in the file explorer. */
async function openPath(path: unknown): Promise<void> {
  if (typeof path !== "string" || !path) {
    await pickAndPlay();
    return;
  }
  let size = 0;
  size = (await fs.stat(path)).size;
  await playSource({ path, name: basename(path), size });
}

async function playActive(): Promise<void> {
  const document = editor.getActiveDocument();
  const path = document?.uri.fsPath ?? "";
  if (!path || !VIDEO_EXTENSIONS.has(extensionOf(path))) {
    await window.showWarningMessage("MP4 Player: tap a video in the file explorer, or use MP4: Open player.");
    return;
  }
  await openPath(path);
}

function runCommand(action: () => Promise<void>): void {
  void action().catch((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    void window.showErrorMessage(`MP4 Player: ${message}`);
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
          runCommand(pickAndPlay);
        } else if (message.type === "stream-failed") {
          runCommand(() => fallbackToBytes(view, Number(message.loadId)));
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
  commands.registerCommand("mp4Player.openFile", (path?: unknown) => runCommand(() => openPath(path)));
  commands.registerCommand("mp4Player.playActive", () => runCommand(playActive));
  commands.registerCommand("mp4Player.open", () => runCommand(pickAndPlay));
}

export function deactivate(): void {
  currentSource = undefined;
  currentView = undefined;
  pageReady = false;
}
