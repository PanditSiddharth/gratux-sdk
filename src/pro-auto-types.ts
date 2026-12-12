/**
 * Gratux Pro: automation side of the extension API.
 *
 *   gratux.pro.access.*     extra Accessibility actions (wait, find, long-press, drag, pinch, ...)
 *   gratux.pro.intent.*     links, deep links, settings pages and intents to other apps
 *   gratux.pro.shell.*      privileged shell through Shizuku (shell user, uid 2000)
 *   gratux.pro.companion.*  companion devices
 *
 * Same rules as the rest of `gratux.pro.*` (see pro-types.ts): Pro build only, the permission must be declared in the
 * manifest AND granted by the user, and Android's own permissions still apply.
 *
 * Manifest example:
 *     "permissions": ["pro.access", "pro.intent"],
 *     "engines": { "gratux": "^1.0.0", "gratux-pro": "^1.0.0" }
 *
 * Notes:
 *  - `pro.shell` is almost full control of the phone and needs Shizuku running. Declare it only for extensions the
 *    user fully trusts.
 *  - `pro.intent` never places phone calls (use `pro.calls.place`). Opening a screen does not press anything in it.
 *  - Screenshots and captures never take a path from an extension: files land in the Gratux Pro captures folder.
 */
import type { ProActionResult, ProSelector } from "./pro-types";

/** Extension permission ids of the automation side. Keep in sync with ProCore.kt (ProPermissions). */
export const PRO_AUTO_PERMISSIONS = {
  intent: "pro.intent",
  shell: "pro.shell",
} as const;

export type ProAutoPermissionId = (typeof PRO_AUTO_PERMISSIONS)[keyof typeof PRO_AUTO_PERMISSIONS];

/** Kinds accepted by `access.waitEvent`. */
export type ProAccessEventKind = "window" | "click" | "text" | "toast";

/** Everything under `gratux.pro.access`. Needs `pro.access` and the Gratux Pro Accessibility Service enabled by the user. */
export interface ProAccessApi {
  status(): Promise<ProActionResult>;
  /** Indented list of on-screen nodes: `#n`, class, label, id, bounds, flags (c l e s x f). */
  tree(): Promise<ProActionResult>;
  /** Same tree as a JSON array in `output`. */
  treeJson(): Promise<ProActionResult>;
  text(): Promise<ProActionResult>;
  /** Package of the foreground app. */
  app(): Promise<ProActionResult>;
  /** Visible windows (type, layer, active, focused, package, title). */
  windows(): Promise<ProActionResult>;

  // ---- find / wait. Selectors: `#n`, `id=x`, `desc=x`, `class=x`, `text=x` or plain text; add `@N` for the N-th match.
  /** Rows of every node matching the selector. */
  find(selector: ProSelector): Promise<ProActionResult>;
  /** `output` is "true" or "false". */
  exists(selector: ProSelector): Promise<ProActionResult>;
  /** Waits until the element is on screen. `secs` defaults to the host default. */
  wait(selector: ProSelector, secs?: number): Promise<ProActionResult>;
  /** Waits until the element is gone. */
  waitGone(selector: ProSelector, secs?: number): Promise<ProActionResult>;
  /** Waits until the given package is in the foreground. */
  waitApp(packageName: string, secs?: number): Promise<ProActionResult>;
  /** Waits for the next accessibility event (all kinds when `kind` is omitted). Events are kept in memory only. */
  waitEvent(kind?: ProAccessEventKind, secs?: number): Promise<ProActionResult>;
  /** Last window / click / text / toast events (memory only, up to 300). */
  events(n?: number): Promise<ProActionResult>;
  clearEvents(): Promise<ProActionResult>;

  // ---- element actions
  click(selector: ProSelector): Promise<ProActionResult>;
  type(selector: ProSelector, text: string): Promise<ProActionResult>;
  /** Use selector `focus` to type into the focused input field. */
  focus(selector: ProSelector): Promise<ProActionResult>;
  clear(selector: ProSelector): Promise<ProActionResult>;
  selectAll(selector: ProSelector): Promise<ProActionResult>;
  copy(selector: ProSelector): Promise<ProActionResult>;
  cut(selector: ProSelector): Promise<ProActionResult>;
  paste(selector: ProSelector): Promise<ProActionResult>;
  scrollTo(selector: ProSelector, direction?: "up" | "down"): Promise<ProActionResult>;
  /** Long-press an element. `ms` = hold time. */
  longPress(selector: ProSelector, ms?: number): Promise<ProActionResult>;

  // ---- gestures by coordinates
  tap(x: number, y: number): Promise<ProActionResult>;
  doubleTap(x: number, y: number): Promise<ProActionResult>;
  /** Long-press at a point. `ms` = hold time. */
  longPressAt(x: number, y: number, ms?: number): Promise<ProActionResult>;
  swipe(x1: number, y1: number, x2: number, y2: number, ms?: number): Promise<ProActionResult>;
  /** Press, hold, then drag. `ms` = duration of the drag. */
  drag(x1: number, y1: number, x2: number, y2: number, ms?: number): Promise<ProActionResult>;
  pinch(direction: "in" | "out"): Promise<ProActionResult>;
  scroll(direction: "up" | "down"): Promise<ProActionResult>;

  // ---- system actions
  back(): Promise<ProActionResult>;
  home(): Promise<ProActionResult>;
  recents(): Promise<ProActionResult>;
  notifications(): Promise<ProActionResult>;
  quickSettings(): Promise<ProActionResult>;
  lock(): Promise<ProActionResult>;
  power(): Promise<ProActionResult>;
  /** Toggles split-screen. */
  split(): Promise<ProActionResult>;
  /** System screenshot action (the OS saves it). */
  systemShot(): Promise<ProActionResult>;
  /**
   * Screenshot through the Accessibility Service (Android 11+). The file always lands in the Gratux Pro captures
   * folder; `output` says "saved <path>". Secure screens (banking, password fields, FLAG_SECURE) are blocked by Android.
   */
  screenshot(): Promise<ProActionResult>;
}

/** Everything under `gratux.pro.intent`. Needs `pro.intent`. Phone calls are excluded. */
export interface ProIntentApi {
  /** Opens a link, deep link or `content://` URI (ACTION_VIEW). `args` = extra CLI options, e.g. ["--pkg", "com.example"]. */
  view(uri: string, ...args: string[]): Promise<ProActionResult>;
  /** ACTION_SENDTO (mailto:, smsto:). The target app shows its compose screen; nothing is sent. */
  sendTo(uri: string, ...args: string[]): Promise<ProActionResult>;
  /** Share text. `packageName` limits the target app. */
  send(text: string, packageName?: string): Promise<ProActionResult>;
  /** Opens an Android settings page by name (e.g. "wifi", "bluetooth", "accessibility"). */
  settings(name: string, packageName?: string): Promise<ProActionResult>;
  /** Starts an activity with an explicit action. `args` = extras / options accepted by `pro intent start`. */
  start(action: string, ...args: string[]): Promise<ProActionResult>;
  broadcast(action: string, ...args: string[]): Promise<ProActionResult>;
  /** Lists the apps that can handle the intent. */
  resolve(action: string, ...args: string[]): Promise<ProActionResult>;
}

export type ProShellSwitch = "wifi" | "data" | "bluetooth" | "nfc" | "airplane" | "location" | "rotate" | "stayawake";
export type ProAppOpsMode = "allow" | "deny" | "ignore" | "default" | "foreground";

/**
 * Everything under `gratux.pro.shell`. Needs `pro.shell` and Shizuku running (`pro priv setup` once).
 * Runs with shell-user rights (uid 2000): grants permissions without a dialog, switches Wi-Fi / data / Bluetooth /
 * airplane, silent install and uninstall, system-wide input, logcat and more.
 */
export interface ProShellApi {
  /** "shell ready: ..." when Shizuku is running and allowed for Gratux Pro. */
  status(): Promise<ProActionResult>;
  /** Runs one command in the privileged shell (30 s limit). */
  run(command: string): Promise<ProActionResult>;
  /** Grants every Pro-relevant permission and special access of the app. */
  allowAll(): Promise<ProActionResult>;
  /** Grants WRITE_SECURE_SETTINGS, READ_LOGS and DUMP to Gratux Pro. */
  selfGrant(): Promise<ProActionResult>;
  /** Turns on the Gratux Pro Accessibility Service without opening Settings. */
  enableAccess(): Promise<ProActionResult>;
  grant(permission: string, packageName?: string): Promise<ProActionResult>;
  revoke(permission: string, packageName?: string): Promise<ProActionResult>;
  appops(packageName: string, op: string, mode: ProAppOpsMode): Promise<ProActionResult>;
  toggle(name: ProShellSwitch, on: boolean): Promise<ProActionResult>;
  input: {
    tap(x: number, y: number): Promise<ProActionResult>;
    longPress(x: number, y: number): Promise<ProActionResult>;
    swipe(x1: number, y1: number, x2: number, y2: number, ms?: number): Promise<ProActionResult>;
    text(text: string): Promise<ProActionResult>;
    /** Android KEYCODE name or number, e.g. "KEYCODE_HOME". */
    key(keycode: string): Promise<ProActionResult>;
  };
  /** Real screen capture. The file always lands in the Gratux Pro captures folder; `output` says "saved <path>". */
  screencap(): Promise<ProActionResult>;
  /** Last `n` log lines (1-1000, default 100). */
  logcat(n?: number): Promise<ProActionResult>;
  dumpsys(service: string): Promise<ProActionResult>;
  /** Silent install. The APK must be readable by the shell user (shared storage or /data/local/tmp). */
  install(apkPath: string): Promise<ProActionResult>;
  uninstall(packageName: string): Promise<ProActionResult>;
  forceStop(packageName: string): Promise<ProActionResult>;
  /** Clears the app's data. */
  clear(packageName: string): Promise<ProActionResult>;
  disable(packageName: string): Promise<ProActionResult>;
  enable(packageName: string): Promise<ProActionResult>;
}

/** Everything under `gratux.pro.companion`. Needs `pro.hardware`. */
export interface ProCompanionApi {
  list(): Promise<ProActionResult>;
  associate(...args: string[]): Promise<ProActionResult>;
  remove(...args: string[]): Promise<ProActionResult>;
}

declare module "./pro-types" {
  interface ProApi {
    intent: ProIntentApi;
    shell: ProShellApi;
    companion: ProCompanionApi;
  }
}
