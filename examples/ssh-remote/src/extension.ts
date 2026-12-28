/**
 * SSH Remote for Gratux.
 *
 * The Gratux SDK has no remote FileSystemProvider and runs a single local
 * workspace, so this extension mirrors the remote folder into a local
 * workspace and keeps both sides in sync with rsync over a multiplexed SSH
 * connection. Everything native (explorer, editor, search, preview) keeps
 * working on the mirror, the terminal and port forwards go straight to the
 * server.
 *
 * Shell work (ssh, rsync) runs in a hidden Gratux terminal. Jobs are queued,
 * wrapped in begin/end markers and read back from the terminal transcript.
 *
 * The extension sandbox has no raw TCP sockets, so the SSH protocol itself is
 * provided by the `openssh` and `rsync` packages of the Gratux prefix.
 */
import { android, commands, config, editor, fs, permissions, storage, terminal, window, workspace } from "@gratux/sdk";
import type { Disposable, ExtensionContext, OutputChannel, StatusBarItem, Terminal } from "@gratux/sdk";

const MARKER = ".gratux-ssh.json";
const ALWAYS_EXCLUDED = [".gratux/"];
const DEFAULT_EXCLUDES = [".git/", "node_modules/", "__pycache__/", ".venv/", "venv/", ".next/", "target/", "*.pyc", ".DS_Store"];
const MAX_LINE = 3000; // a PTY line holds at most 4096 bytes; stay well below
const REQUIRED_PERMISSIONS = ["terminal.execute", "terminal.read", "filesystem.read", "workspace.read"];

interface Profile {
  user: string;
  host: string;
  port: number;
  remote: string; // absolute remote folder
}

interface Session {
  profile: Profile;
  root: string; // local mirror = workspace root
  gen: number;
}

interface RunResult {
  code: number;
  out: string;
  count: number;
}

let out: OutputChannel | undefined;
let status: StatusBarItem | undefined;
let session: Session | undefined;
let generation = 0;
let bg: Terminal | undefined;
let remoteTerm: Terminal | undefined;
let chain: Promise<unknown> = Promise.resolve();
let seq = 0;
const sid = Date.now().toString(36);

const pendingPush = new Set<string>();
const pendingDelete = new Set<string>();
const sessionSubs: Disposable[] = [];
const forwards = new Map<number, number>(); // local port -> remote port
let flushTimer: ReturnType<typeof setTimeout> | undefined;
let flushing = false;
let suppressUntil = 0;
let paused = false;
let cycles = 0;

// ------------------------------------------------------------------ helpers

function q(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

function strip(text: string): string {
  return text.replace(/\u001b\[[0-9;?]*[ -/]*[@-~]/g, "").replace(/\r/g, "");
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function log(message: string): void {
  out?.appendLine(`[${new Date().toISOString().substring(11, 19)}] ${message}`);
}

function target(p: Profile): string {
  return `${p.user}@${p.host}`;
}

function sshOpts(p: Profile, batch: boolean): string {
  const opts = [
    `-p ${p.port}`,
    "-o ControlMaster=auto",
    "-o ControlPath=~/.ssh/gx-%C",
    "-o ControlPersist=15m",
    "-o ServerAliveInterval=15",
    "-o ServerAliveCountMax=3",
    "-o ConnectTimeout=10",
    "-o StrictHostKeyChecking=accept-new",
  ];
  if (batch) opts.push("-o BatchMode=yes");
  return opts.join(" ");
}

/** `cd` argument for a remote path that may start with ~. */
function remoteCd(path: string): string {
  if (path === "~") return "~";
  if (path.startsWith("~/")) return `~/${q(path.slice(2))}`;
  return q(path);
}

function excludes(): string[] {
  const value = config.get<string[]>("sshRemote.exclude");
  return Array.isArray(value) ? value : DEFAULT_EXCLUDES;
}

function isExcluded(rel: string): boolean {
  const segments = rel.split("/");
  for (const raw of [...ALWAYS_EXCLUDED, ...excludes()]) {
    const pattern = raw.replace(/^\//, "");
    if (!pattern) continue;
    if (pattern.endsWith("/")) {
      if (segments.includes(pattern.slice(0, -1))) return true;
    } else if (pattern.startsWith("*.")) {
      if (rel.endsWith(pattern.slice(1))) return true;
    } else if (segments.includes(pattern)) {
      return true;
    }
  }
  return false;
}

function rsyncBase(p: Profile, extraExcludes: string[] = []): string {
  const max = config.get<string>("sshRemote.maxFileSize") || "50m";
  const list = [...ALWAYS_EXCLUDED, ...excludes(), ...extraExcludes].map((e) => `--exclude=${q(e)}`);
  list.push(`--exclude=${q(`/${MARKER}`)}`);
  return `rsync -zi --max-size=${q(max)} ${list.join(" ")} -e ${q(`ssh ${sshOpts(p, true)}`)}`;
}

function safeRel(rel: string): boolean {
  return rel.length > 0 && !rel.startsWith("/") && !rel.split("/").some((s) => s === ".." || s === "");
}

// ------------------------------------------------------------- permissions

function hasPermissions(): boolean {
  return REQUIRED_PERMISSIONS.every((name) => permissions.check(name));
}

/** Sensitive permissions are not granted at install; ask for them before any sync API is used. */
async function ensurePermissions(): Promise<boolean> {
  for (const name of REQUIRED_PERMISSIONS) {
    if (permissions.check(name)) continue;
    const granted = await permissions.request(name);
    if (!granted) {
      await window.showErrorMessage(`SSH Remote needs the “${name}” permission. Allow it in the extension permissions and try again.`);
      return false;
    }
  }
  return true;
}

// ------------------------------------------------------- background shell

async function ensureBackground(): Promise<Terminal> {
  if (bg) return bg;
  const t = terminal.createTerminal({ name: "ssh-remote (background)", showInPanel: false });
  bg = t;
  t.onDidClose(() => {
    if (bg === t) bg = undefined;
  });
  await t.execute("set +H; export PS1='' PS2=''; mkdir -p ~/.ssh; chmod 700 ~/.ssh 2>/dev/null; clear");
  await sleep(400);
  return t;
}

async function runNow(cmd: string, timeoutMs: number): Promise<RunResult> {
  const t = await ensureBackground();
  const id = `${sid}${++seq}`;
  const wrapped =
    `OUT=$( { ${cmd} ; } 2>&1 ); RC=$?; N=$(printf '%s\\n' "$OUT" | grep -c .); ` +
    `printf '__GXS_B_%s__\\n%s\\n__GXS_E_%s_%s_%s__\\n' ${id} "$(printf '%s\\n' "$OUT" | tail -n 40)" ${id} "$RC" "$N"`;
  if (wrapped.length > 3900) throw new Error("command too long for the terminal");
  await t.execute(wrapped);
  const re = new RegExp(`__GXS_B_${id}__\\n([\\s\\S]*?)\\n?__GXS_E_${id}_(\\d+)_(\\d+)__`);
  const started = Date.now();
  for (;;) {
    await sleep(250);
    let buffer = "";
    try {
      buffer = strip(await t.read());
    } catch {
      throw new Error("background terminal closed");
    }
    const m = re.exec(buffer);
    if (m) return { code: Number(m[2]), count: Number(m[3]), out: m[1].trim() };
    if (Date.now() - started > timeoutMs) {
      await t.sendText("\u0003", false);
      await sleep(400);
      await t.sendText("\u0003", false);
      return { code: 124, count: 0, out: "timed out" };
    }
  }
}

/** Runs a shell command in the hidden terminal; jobs never overlap. */
function sh(cmd: string, timeoutMs = 120_000): Promise<RunResult> {
  const job = chain.then(() => runNow(cmd, timeoutMs));
  chain = job.catch(() => undefined);
  return job;
}

// ------------------------------------------------------------------ status

function setStatus(state: "idle" | "sync" | "error", detail = ""): void {
  if (!status) return;
  if (!session) {
    status.hide();
    return;
  }
  const p = session.profile;
  const icon = state === "sync" ? "⟳" : state === "error" ? "⚠" : "●";
  status.text = `SSH ${icon} ${p.user}@${p.host}`;
  status.tooltip = `${target(p)}:${p.port}  ${p.remote}${detail ? `\n${detail}` : ""}`;
  status.command = "sshRemote.menu";
  status.show();
}

// -------------------------------------------------------------------- sync

async function pull(mode: "update" | "mirror"): Promise<boolean> {
  const s = session;
  if (!s) return false;
  const p = s.profile;
  const protect = mode === "update" ? [...pendingDelete].filter(safeRel).map((r) => `/${r}`) : [];
  const flags = mode === "mirror" ? "-rltp --delete" : "-rltpu";
  const cmd = `${rsyncBase(p, protect)} ${flags} ${q(`${target(p)}:${p.remote}/`)} ${q(`${s.root}/`)}`;
  const res = await sh(cmd, 30 * 60_000);
  suppressUntil = Date.now() + 4000;
  if (res.code === 0 || res.code === 23 || res.code === 24) {
    if (res.count > 0) log(`pull: ${res.count} change(s)`);
    if (res.code !== 0) log(`pull: partial transfer (code ${res.code})\n${res.out}`);
    return true;
  }
  log(`pull failed (code ${res.code})\n${res.out}`);
  return false;
}

async function pushAll(): Promise<boolean> {
  const s = session;
  if (!s) return false;
  const p = s.profile;
  const cmd = `${rsyncBase(p)} -rltu ${q(`${s.root}/`)} ${q(`${target(p)}:${p.remote}/`)}`;
  const res = await sh(cmd, 30 * 60_000);
  if (res.code === 0 || res.code === 23 || res.code === 24) {
    if (res.count > 0) log(`push: ${res.count} change(s)`);
    return true;
  }
  log(`push failed (code ${res.code})\n${res.out}`);
  return false;
}

async function pushPaths(rels: string[]): Promise<boolean> {
  const s = session;
  if (!s || rels.length === 0) return true;
  const p = s.profile;
  const base = rsyncBase(p);
  const dest = q(`${target(p)}:${p.remote}/`);
  const parts = rels.filter(safeRel).map((r) => `${base} -rltR ${q(`./${r}`)} ${dest} || rc=$?`);
  let ok = true;
  let chunk: string[] = [];
  let size = 0;
  const run = async (): Promise<void> => {
    if (chunk.length === 0) return;
    const cmd = `cd ${q(s.root)} && rc=0; ${chunk.join("; ")}; exit $rc`;
    const res = await sh(cmd, 10 * 60_000);
    if (!(res.code === 0 || res.code === 23 || res.code === 24)) {
      ok = false;
      log(`push failed (code ${res.code})\n${res.out}`);
    }
    chunk = [];
    size = 0;
  };
  for (const part of parts) {
    if (size + part.length > MAX_LINE) await run();
    chunk.push(part);
    size += part.length + 2;
  }
  await run();
  return ok;
}

async function deletePaths(rels: string[]): Promise<boolean> {
  const s = session;
  if (!s || rels.length === 0) return true;
  const p = s.profile;
  const clean = rels.filter(safeRel);
  let ok = true;
  let chunk: string[] = [];
  let size = 0;
  const run = async (): Promise<void> => {
    if (chunk.length === 0) return;
    const remoteCmd = chunk.join("; ");
    const res = await sh(`ssh ${sshOpts(p, true)} ${target(p)} ${q(remoteCmd)}`, 120_000);
    if (res.code !== 0) {
      ok = false;
      log(`remote delete failed (code ${res.code})\n${res.out}`);
    }
    chunk = [];
    size = 0;
  };
  for (const rel of clean) {
    const part = `rm -rf -- ${q(`${p.remote}/${rel}`)}`;
    if (size + part.length > MAX_LINE) await run();
    chunk.push(part);
    size += part.length + 2;
  }
  await run();
  return ok;
}

async function flush(): Promise<void> {
  const s = session;
  if (!s || flushing) return;
  flushing = true;
  try {
    if (pendingDelete.size > 0) {
      const batch = [...pendingDelete];
      pendingDelete.clear();
      let go = true;
      if (batch.length > 20) {
        const choice = await window.showWarningMessage(
          `Delete ${batch.length} items on ${target(s.profile)}?`,
          { modal: true, detail: batch.slice(0, 8).join("\n") },
          "Delete on server",
        );
        go = choice === "Delete on server";
        if (!go) log(`skipped remote delete of ${batch.length} items (not confirmed)`);
      }
      if (go && !(await deletePaths(batch))) {
        batch.forEach((r) => pendingDelete.add(r));
        setStatus("error", "remote delete failed, will retry");
      }
    }
    if (pendingPush.size > 0) {
      const all = [...pendingPush];
      pendingPush.clear();
      const batch = all.filter((r) => fs.exists(`${s.root}/${r}`));
      if (batch.length > 0 && !(await pushPaths(batch))) {
        batch.forEach((r) => pendingPush.add(r));
        setStatus("error", "push failed, will retry");
      } else if (batch.length > 0) {
        log(`pushed ${batch.length} path(s)`);
        setStatus("idle");
      }
    }
  } catch (error) {
    log(`flush error: ${String(error)}`);
    setStatus("error", String(error));
  } finally {
    flushing = false;
  }
}

function scheduleFlush(): void {
  if (flushTimer) clearTimeout(flushTimer);
  flushTimer = setTimeout(() => {
    flushTimer = undefined;
    void flush();
  }, 700);
}

function relOf(path: string): string | undefined {
  if (!session) return undefined;
  const root = session.root.replace(/\/+$/, "");
  if (!path.startsWith(`${root}/`)) return undefined;
  const rel = path.slice(root.length + 1);
  if (!safeRel(rel) || rel === MARKER || isExcluded(rel)) return undefined;
  return rel;
}

function onLocalChange(kind: "change" | "delete", path: string, fromSave = false): void {
  if (!session) return;
  if (!fromSave && Date.now() < suppressUntil) return;
  if (config.get<boolean>("sshRemote.autoPush", true) === false) return;
  const rel = relOf(path);
  if (!rel) return;
  if (kind === "delete") {
    pendingPush.delete(rel);
    pendingDelete.add(rel);
  } else {
    pendingDelete.delete(rel);
    pendingPush.add(rel);
  }
  scheduleFlush();
}

async function cycle(): Promise<void> {
  if (!session) return;
  setStatus("sync");
  await flush();
  const ok = await pull("update");
  cycles++;
  const pushed = cycles % 3 === 0 ? await pushAll() : true;
  setStatus(ok && pushed ? "idle" : "error", ok && pushed ? "" : "offline or sync error, see SSH log");
}

async function pollLoop(gen: number): Promise<void> {
  while (session && session.gen === gen) {
    const seconds = Number(config.get<number>("sshRemote.pollSeconds", 20)) || 0;
    await sleep((seconds > 0 ? Math.max(5, seconds) : 30) * 1000);
    if (!session || session.gen !== gen) return;
    if (seconds <= 0 || paused) continue;
    try {
      await cycle();
    } catch (error) {
      log(`poll error: ${String(error)}`);
      setStatus("error", String(error));
    }
  }
}

// ----------------------------------------------------------------- session

function stopSession(closeMaster: boolean): void {
  const s = session;
  session = undefined;
  generation++;
  while (sessionSubs.length) sessionSubs.pop()?.dispose();
  pendingPush.clear();
  pendingDelete.clear();
  if (flushTimer) clearTimeout(flushTimer);
  flushTimer = undefined;
  setStatus("idle");
  if (s && closeMaster && hasPermissions()) {
    void sh(`ssh ${sshOpts(s.profile, true)} -O exit ${target(s.profile)}`, 15_000).catch(() => undefined);
  }
}

async function startSession(profile: Profile, root: string): Promise<void> {
  if (session && session.root === root && session.profile.remote === profile.remote) return;
  stopSession(false);
  const gen = ++generation;
  session = { profile, root, gen };
  log(`session: ${target(profile)}:${profile.port} ${profile.remote} -> ${root}`);
  setStatus("sync", "initial sync…");

  const watcher = workspace.watch("**/*");
  sessionSubs.push(
    watcher,
    watcher.onDidCreate((e) => onLocalChange("change", e.path)),
    watcher.onDidChange((e) => onLocalChange("change", e.path)),
    watcher.onDidDelete((e) => onLocalChange("delete", e.path)),
    editor.onDidSaveDocument((e) => onLocalChange("change", e.path, true)),
    android.onDidChangeLifecycle((e) => {
      paused = e.state === "background";
      if (!paused && session) void cycle();
    }),
  );

  let ok = false;
  try {
    ok = await window.withProgress({ title: `SSH: syncing ${profile.host}…` }, () => pull("update"));
  } catch (error) {
    log(`initial sync error: ${String(error)}`);
  }
  if (!session || session.gen !== gen) return;
  setStatus(ok ? "idle" : "error", ok ? "" : "initial sync failed, see SSH log");
  if (!ok) void window.showWarningMessage("SSH: initial sync failed. Open “SSH: Show log” for details.");
  void pollLoop(gen);
}

/** Starts a session when the current workspace is a mirror created by this extension. */
function detectMirror(): void {
  // Without the permissions every sync API would throw; wait until a command asked for them.
  if (!hasPermissions()) return;
  const root = workspace.rootPath;
  if (!root) {
    if (session) stopSession(false);
    return;
  }
  const file = `${root.replace(/\/+$/, "")}/${MARKER}`;
  try {
    if (!fs.exists(file)) {
      if (session) stopSession(false);
      return;
    }
    const data = JSON.parse(fs.readFileSync(file)) as Partial<Profile>;
    if (!data.user || !data.host || !data.remote || !data.remote.startsWith("/")) throw new Error("invalid marker");
    const profile: Profile = { user: data.user, host: data.host, port: Number(data.port) || 22, remote: data.remote };
    void startSession(profile, root.replace(/\/+$/, ""));
  } catch (error) {
    log(`could not read ${MARKER}: ${String(error)}`);
  }
}

// ----------------------------------------------------------------- connect

async function waitForUser(message: string, ok: string): Promise<boolean> {
  const choice = await window.showInformationMessage(message, ok, "Cancel");
  return choice === ok;
}

async function ensureTools(): Promise<boolean> {
  const check = () => sh("command -v ssh >/dev/null && command -v rsync >/dev/null", 20_000);
  if ((await check()).code === 0) return true;
  void window.showInformationMessage("Installing openssh and rsync (needed for SSH). Confirm any prompt in the terminal.");
  const t = terminal.createTerminal({ name: "Install ssh tools", showInPanel: true });
  await t.execute("sid install openssh rsync");
  await t.show();
  if (!(await waitForUser("Tap Done when the installation has finished.", "Done"))) return false;
  if ((await check()).code === 0) return true;
  await window.showErrorMessage("ssh or rsync is still missing. Run in a terminal: sid install openssh rsync");
  return false;
}

async function ensureAuth(p: Profile): Promise<boolean> {
  const test = () => sh(`ssh ${sshOpts(p, true)} ${target(p)} true`, 30_000);
  let result = await test();
  if (result.code === 0) return true;
  log(`key login failed (code ${result.code}): ${result.out}`);
  const go = await waitForUser(
    `Key login is not set up for ${target(p)}. A terminal will create a key and copy it to the server; you type the server password once.`,
    "Open terminal",
  );
  if (!go) return false;
  const t = terminal.createTerminal({ name: "SSH key setup", showInPanel: true });
  const command =
    "[ -f ~/.ssh/id_ed25519 ] || ssh-keygen -t ed25519 -N '' -f ~/.ssh/id_ed25519; " +
    `cat ~/.ssh/id_ed25519.pub | ssh -p ${p.port} -o StrictHostKeyChecking=accept-new ${target(p)} ` +
    `'umask 077; mkdir -p ~/.ssh; cat >> ~/.ssh/authorized_keys' && echo KEY-INSTALLED`;
  await t.execute(command);
  await t.show();
  if (!(await waitForUser("Enter the password in the terminal. When it prints KEY-INSTALLED, tap Done.", "Done"))) return false;
  result = await test();
  if (result.code === 0) return true;
  await window.showErrorMessage(`Still cannot log in with a key.\n${result.out}`);
  return false;
}

function parseTarget(input: string): Profile | undefined {
  const m = /^([A-Za-z0-9._-]+)@([A-Za-z0-9.-]+)(?::(\d{1,5}))?$/.exec(input.trim());
  if (!m) return undefined;
  return { user: m[1], host: m[2], port: m[3] ? Number(m[3]) : 22, remote: "~" };
}

async function connectFlow(): Promise<void> {
  const saved = storage.get<Profile[]>("profiles", []) ?? [];
  let profile: Profile | undefined;

  if (saved.length > 0) {
    const items = [
      ...saved.map((p) => ({ label: `${target(p)}`, description: `:${p.port}  ${p.remote}`, value: p as unknown })),
      { label: "New connection…", value: "new" as unknown },
    ];
    const pick = (await window.showQuickPick(items, { title: "SSH: choose connection" })) as unknown as Profile | "new" | undefined;
    if (!pick) return;
    if (pick !== "new") profile = pick;
  }

  if (!profile) {
    const input = await window.showInputBox({
      title: "SSH host",
      prompt: "user@host or user@host:port",
      placeHolder: "ubuntu@192.168.1.10",
    });
    if (!input) return;
    const parsed = parseTarget(input);
    if (!parsed) {
      await window.showErrorMessage("Use the form user@host or user@host:port");
      return;
    }
    const folder = await window.showInputBox({
      title: "Remote folder",
      prompt: "Folder to open (absolute path or ~/project)",
      value: "~",
    });
    if (!folder) return;
    const remote = folder.trim().replace(/\/+$/, "") || "/";
    if (remote === "/" || !/^[A-Za-z0-9_@%+=:,./~-]+$/.test(remote)) {
      await window.showErrorMessage("Pick a project folder (not /) without spaces or special characters.");
      return;
    }
    profile = { ...parsed, remote };
  }

  if (!(await ensureTools())) return;
  if (!(await ensureAuth(profile))) return;

  const resolved = await sh(`ssh ${sshOpts(profile, true)} ${target(profile)} ${q(`cd ${remoteCd(profile.remote)} && pwd`)}`, 30_000);
  const absolute = resolved.out.split("\n").pop()?.trim() ?? "";
  if (resolved.code !== 0 || !absolute.startsWith("/") || absolute === "/") {
    await window.showErrorMessage(`Cannot open ${profile.remote} on ${target(profile)}.\n${resolved.out}`);
    return;
  }
  if (!/^[A-Za-z0-9_@%+=:,./-]+$/.test(absolute)) {
    await window.showErrorMessage(`The remote path “${absolute}” contains spaces or special characters, which are not supported.`);
    return;
  }
  profile = { ...profile, remote: absolute };

  const hostSlug = `${profile.user}@${profile.host}${profile.port !== 22 ? `-${profile.port}` : ""}`;
  const pathSlug = absolute.replace(/^\/+/, "").replace(/[^\w.-]+/g, "_") || "root";
  const json = JSON.stringify({ v: 1, user: profile.user, host: profile.host, port: profile.port, remote: profile.remote });
  const made = await sh(
    `M="$HOME/gratux-remote/${hostSlug}/${pathSlug}"; mkdir -p "$M" && printf '%s' ${q(json)} > "$M/${MARKER}" && printf '%s\\n' "$M"`,
    20_000,
  );
  const mirror = made.out.split("\n").pop()?.trim() ?? "";
  if (made.code !== 0 || !mirror.startsWith("/")) {
    await window.showErrorMessage(`Could not create the local mirror folder.\n${made.out}`);
    return;
  }

  const key = (p: Profile) => `${p.user}@${p.host}:${p.port}${p.remote}`;
  const current = profile;
  const profiles = [current, ...saved.filter((p) => key(p) !== key(current))].slice(0, 15);
  await storage.set("profiles", profiles);

  log(`opening mirror ${mirror}`);
  void window.showInformationMessage(`Opening ${target(profile)}:${absolute} …`);
  await sh(`code ${q(mirror)}`, 30_000);
  // Normally the workspace switch triggers detectMirror(); this is a fallback hint.
  await sleep(6000);
  if (workspace.rootPath.replace(/\/+$/, "") !== mirror) {
    await window.showInformationMessage(`If the folder did not open, run:  code ${mirror}`);
  } else {
    detectMirror();
  }
}

// ---------------------------------------------------------------- commands

function requireSession(): Session | undefined {
  if (!session) {
    void window.showWarningMessage("SSH: not connected. Run “SSH: Connect to host…” first.");
    return undefined;
  }
  return session;
}

function openRemoteTerminal(): Terminal | undefined {
  const s = requireSession();
  if (!s) return undefined;
  if (!remoteTerm) {
    const p = s.profile;
    const t = terminal.createTerminal({ name: `SSH ${p.host}`, cwd: s.root, showInPanel: true });
    remoteTerm = t;
    t.onDidClose(() => {
      if (remoteTerm === t) remoteTerm = undefined;
    });
    const remoteCmd = `cd ${q(p.remote)} && exec "\${SHELL:-bash}" -l`;
    void t.execute(`ssh -t ${sshOpts(p, false)} ${target(p)} ${q(remoteCmd)}`);
  }
  void remoteTerm.show();
  return remoteTerm;
}

async function runCommand(preset?: string): Promise<void> {
  if (!requireSession()) return;
  const command =
    preset ?? (await window.showInputBox({ title: "Run on remote", prompt: "Command (runs in the remote project folder)", placeHolder: "npm run dev" }));
  if (!command) return;
  await flush();
  const t = openRemoteTerminal();
  if (!t) return;
  await sleep(1200);
  await t.sendText(command, true);
}

function commandForFile(rel: string): string | undefined {
  const lower = rel.toLowerCase();
  const file = q(rel);
  if (/\.(m|c)?js$/.test(lower)) return `node ${file}`;
  if (lower.endsWith(".ts")) return `npx tsx ${file}`;
  if (lower.endsWith(".py")) return `python3 ${file}`;
  if (lower.endsWith(".sh")) return `bash ${file}`;
  if (lower.endsWith(".go")) return `go run ${file}`;
  if (lower.endsWith(".rb")) return `ruby ${file}`;
  if (lower.endsWith(".php")) return `php ${file}`;
  return undefined;
}

async function runActiveFile(): Promise<void> {
  const s = requireSession();
  if (!s) return;
  const doc = editor.getActiveDocument();
  if (!doc) {
    await window.showWarningMessage("SSH: open a file first.");
    return;
  }
  const rel = relOf(doc.uri.fsPath);
  const command = rel ? commandForFile(rel) : undefined;
  if (!rel || !command) {
    await window.showWarningMessage("SSH: no run command for this file type (js, ts, py, sh, go, rb, php).");
    return;
  }
  if (doc.isDirty) await window.showWarningMessage("The file has unsaved changes. Save it first; the saved version is what runs on the server.");
  pendingPush.add(rel);
  await runCommand(command);
}

const PORTS_CMD =
  "(ss -ltn 2>/dev/null || netstat -ltn 2>/dev/null) | awk 'NR>1{print $4}' | sed 's/.*://' | sort -un | tr '\\n' ' '";

async function forwardPort(): Promise<void> {
  const s = requireSession();
  if (!s) return;
  const p = s.profile;
  const detected = await sh(`ssh ${sshOpts(p, true)} ${target(p)} ${q(PORTS_CMD)}`, 30_000);
  const ports = detected.code === 0
    ? detected.out.split(/\s+/).map(Number).filter((n) => Number.isInteger(n) && n >= 1024 && n <= 65535)
    : [];
  const items = [...ports.map((n) => ({ label: String(n), description: "listening on the server" })), { label: "Enter port manually…" }];
  const pick = await window.showQuickPick(items, { title: "Remote port to preview" });
  if (!pick) return;
  let text = pick.label;
  if (text.startsWith("Enter")) {
    const typed = await window.showInputBox({ title: "Remote port", placeHolder: "3000" });
    if (!typed) return;
    text = typed.trim();
  }
  const remotePort = Number(text);
  if (!Number.isInteger(remotePort) || remotePort < 1 || remotePort > 65535) {
    await window.showErrorMessage("Invalid port.");
    return;
  }
  await sh(`ssh ${sshOpts(p, true)} ${target(p)} true`, 30_000); // make sure the master connection is up
  const candidates = [remotePort, remotePort + 10000].filter((n) => n <= 65535);
  for (const local of candidates) {
    const res = await sh(`ssh ${sshOpts(p, true)} -O forward -L ${local}:127.0.0.1:${remotePort} ${target(p)}`, 30_000);
    if (res.code !== 0) {
      log(`forward ${local}->${remotePort} failed: ${res.out}`);
      continue;
    }
    forwards.set(local, remotePort);
    await sh(`gratux preview http://localhost:${local}`, 20_000);
    void window.showInformationMessage(`Remote :${remotePort} is available at http://localhost:${local}`);
    return;
  }
  await window.showErrorMessage(`Could not forward port ${remotePort}. See SSH log.`);
}

async function cancelForwards(): Promise<void> {
  const s = session;
  if (!s || forwards.size === 0) {
    void window.showInformationMessage("SSH: no active port forwards.");
    return;
  }
  for (const [local, remote] of [...forwards]) {
    await sh(`ssh ${sshOpts(s.profile, true)} -O cancel -L ${local}:127.0.0.1:${remote} ${target(s.profile)}`, 20_000);
    forwards.delete(local);
  }
  void window.showInformationMessage("SSH: port forwards stopped.");
}

async function syncNow(): Promise<void> {
  if (!requireSession()) return;
  try {
    await window.withProgress({ title: "SSH: syncing…" }, () => cycle());
    void window.showInformationMessage("SSH: sync finished.");
  } catch (error) {
    void window.showErrorMessage(`SSH: sync failed: ${String(error)}`);
  }
}

async function pullMirror(): Promise<void> {
  const s = requireSession();
  if (!s) return;
  const choice = await window.showWarningMessage(
    "Make the local folder an exact copy of the server folder?",
    { modal: true, detail: "Local files that do not exist on the server (except excluded ones) will be deleted." },
    "Pull exact mirror",
  );
  if (choice !== "Pull exact mirror") return;
  setStatus("sync");
  const ok = await window.withProgress({ title: "SSH: mirroring…" }, () => pull("mirror"));
  setStatus(ok ? "idle" : "error");
}

async function menu(): Promise<void> {
  const items: { label: string; command: string }[] = session
    ? [
        { label: "Open remote terminal", command: "sshRemote.terminal" },
        { label: "Run command on remote…", command: "sshRemote.runCommand" },
        { label: "Run active file on remote", command: "sshRemote.runFile" },
        { label: "Preview remote port…", command: "sshRemote.forwardPort" },
        { label: "Sync now", command: "sshRemote.pull" },
        { label: "Stop port forwards", command: "sshRemote.cancelForwards" },
        { label: "Show log", command: "sshRemote.log" },
        { label: "Disconnect", command: "sshRemote.disconnect" },
      ]
    : [{ label: "Connect to host…", command: "sshRemote.connect" }];
  const pick = await window.showQuickPick(items, { title: session ? `SSH: ${target(session.profile)}` : "SSH Remote" });
  if (!pick) return;
  const chosen = items.find((i) => i.label === pick.label);
  if (chosen) await commands.executeCommand(chosen.command);
}

// -------------------------------------------------------------- lifecycle

export function activate(context: ExtensionContext): void {
  out = window.createOutputChannel("SSH Remote");
  status = window.createStatusBarItem();

  const reg = (id: string, fn: (...args: unknown[]) => unknown) => context.subscriptions.push(commands.registerCommand(id, fn));
  /** Every command that touches terminals or files first makes sure the permissions are granted. */
  const guard = (fn: () => Promise<void> | void) => async () => {
    try {
      if (!(await ensurePermissions())) return;
      detectMirror(); // picks up a mirror workspace that was opened before the permissions existed
      await fn();
    } catch (error) {
      log(`error: ${String(error)}`);
      await window.showErrorMessage(`SSH: ${String(error)}`);
    }
  };

  reg("sshRemote.connect", guard(connectFlow));
  reg("sshRemote.menu", guard(menu));
  reg("sshRemote.terminal", guard(() => void openRemoteTerminal()));
  reg("sshRemote.runCommand", guard(() => runCommand()));
  reg("sshRemote.runFile", guard(runActiveFile));
  reg("sshRemote.forwardPort", guard(forwardPort));
  reg("sshRemote.cancelForwards", guard(cancelForwards));
  reg("sshRemote.pull", guard(syncNow));
  reg("sshRemote.pullMirror", guard(pullMirror));
  reg("sshRemote.log", () => out?.show());
  reg("sshRemote.disconnect", () => {
    if (!session) return;
    stopSession(true);
    void window.showInformationMessage("SSH: disconnected. The local mirror folder stays on the device.");
  });

  context.subscriptions.push(workspace.onDidChangeWorkspaceFolders(() => detectMirror()));
  detectMirror();
}

export function deactivate(): void {
  stopSession(true);
}
