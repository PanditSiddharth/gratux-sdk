/**
 * Gratux Pro only API (`gratux.pro.*`).
 *
 * Available ONLY in the Gratux Pro app (sideloaded build, not the Play Store one). Every method needs the
 * matching `pro.*` permission, declared in the extension manifest AND granted by the user, and the
 * matching Android permission must be granted to the app (`pro perm allow <name>`).
 * Extensions that declare a `pro.*` permission are hidden from the Gratux (Play) marketplace listing.
 *
 * Manifest example:
 *     "permissions": ["pro.sms.read"],
 *     "engines": { "gratux": "^1.0.0", "gratux-pro": "^1.0.0" }
 */
import type { ProAccessApi } from "./pro-auto-types";

/** Extension permission ids that only exist in Gratux Pro. Keep in sync with ProCore.kt (ProPermissions). */
export const PRO_PERMISSIONS = {
  androidPermissions: "pro.android.permissions",
  smsRead: "pro.sms.read",
  smsSend: "pro.sms.send",
  smsEvents: "pro.sms.events",
  callsRead: "pro.calls.read",
  callsPlace: "pro.calls.place",
  contactsRead: "pro.contacts.read",
  contactsWrite: "pro.contacts.write",
  calendar: "pro.calendar",
  mediaRead: "pro.media.read",
  notificationsRead: "pro.notifications.read",
  notificationsReply: "pro.notifications.reply",
  appsInstall: "pro.apps.install",
  appsManage: "pro.apps.manage",
  deviceInfo: "pro.device.info",
  access: "pro.access",
  system: "pro.system",
  captureCamera: "pro.capture.camera",
  captureMicrophone: "pro.capture.microphone",
  captureScreen: "pro.capture.screen",
  captureHold: "pro.capture.hold",
  securityAdmin: "pro.security.admin",
  securityVpn: "pro.security.vpn",
  securityBiometric: "pro.security.biometric",
  hardware: "pro.hardware",
  storagePicker: "pro.storage.picker",
} as const;

export type ProPermissionId = (typeof PRO_PERMISSIONS)[keyof typeof PRO_PERMISSIONS];

export interface ProListOptions {
  /** Max rows (1-200, default 20). */
  limit?: number;
}

export interface ProSms {
  address: string;
  body: string;
  /** Epoch millis. */
  date: number;
  type: "inbox" | "sent" | "draft" | "other";
}

export interface ProCall {
  number: string;
  type: "incoming" | "outgoing" | "missed" | "rejected" | "other";
  /** Epoch millis. */
  date: number;
  durationSeconds: number;
}

export interface ProContact {
  name: string;
  number: string;
}

export interface ProNotification {
  package: string;
  title: string;
  text: string;
}

export interface ProAppInfo {
  package: string;
  label: string;
  system: boolean;
}

export interface ProDeviceInfo {
  edition: string;
  editionVersion: string;
  package: string;
  android: string;
  sdk: number;
  manufacturer: string;
  model: string;
  abis: string[];
}

export interface ProAndroidPermission {
  name: string;
  label: string;
  supported: boolean;
  granted: boolean;
  policy: "allow" | "deny" | "unset";
}

/** Result of actions that run a Pro command (`ok: true`, `output` is the command's text). */
export interface ProActionResult {
  ok: boolean;
  output: string;
}

/**
 * Selector for accessibility actions: `#n` (from tree), `id=<resource-id>`, `desc=<text>`, `class=<name>`,
 * `text=<text>` or plain text. Append `@N` to take the N-th match (0-based), e.g. `text=Save@1`.
 */
export type ProSelector = string;

export type ProMediaKind = "images" | "videos" | "audio";

export interface ProMediaOptions extends ProListOptions {
  /** Default "images". */
  kind?: ProMediaKind;
}

export interface ProApi {
  readonly edition: "pro";
  sms: {
    /** Needs `pro.sms.read`. */
    list(options?: ProListOptions): Promise<ProSms[]>;
    /** Needs `pro.sms.send`. */
    send(number: string, text: string): Promise<ProActionResult>;
    /** Needs `pro.sms.events` and the `sms.receive` Android permission. Messages that arrived since the app started (memory only). */
    events(options?: ProListOptions): Promise<ProActionResult>;
  };
  calls: {
    /** Needs `pro.calls.read`. */
    list(options?: ProListOptions): Promise<ProCall[]>;
    /** Needs `pro.calls.place`. */
    dial(number: string): Promise<ProActionResult>;
  };
  contacts: {
    /** Needs `pro.contacts.read`. */
    list(options?: ProListOptions): Promise<ProContact[]>;
    /** Needs `pro.contacts.read`. Name contains `query`. */
    search(query: string): Promise<ProActionResult>;
    /** Needs `pro.contacts.write`. */
    add(name: string, number: string): Promise<ProActionResult>;
    /** Needs `pro.contacts.write`. Deletes every contact with exactly this name. */
    delete(name: string): Promise<ProActionResult>;
  };
  /** Needs `pro.calendar` and the Android calendar permission. */
  calendar: {
    list(): Promise<ProActionResult>;
    events(days?: number): Promise<ProActionResult>;
    /** `start` = "yyyy-MM-dd HH:mm" in the device time zone. */
    add(options: { title: string; start: string; minutes?: number; calendarId?: number }): Promise<ProActionResult>;
    delete(eventId: number): Promise<ProActionResult>;
  };
  /** Needs `pro.media.read` and the Android media permission. */
  media: {
    list(options?: ProMediaOptions): Promise<ProActionResult>;
    /** Copies the item into the Gratux Pro captures folder. `output` says where ("saved <path>"). */
    export(options: { id: number; kind: ProMediaKind }): Promise<ProActionResult>;
  };
  notifications: {
    /** Needs `pro.notifications.read` and Notification access enabled in Android settings. */
    list(options?: ProListOptions): Promise<ProNotification[]>;
    /** Needs `pro.notifications.read`. `key` = list number or notification key. */
    show(key: string | number): Promise<ProActionResult>;
    /** Needs `pro.notifications.read`. Recent posted/removed events. */
    events(options?: ProListOptions): Promise<ProActionResult>;
    /** Needs `pro.notifications.reply`. Only works for notifications exposing an inline-reply action. */
    reply(key: string | number, text: string): Promise<ProActionResult>;
    /** Needs `pro.notifications.reply`. Fires the n-th action (1-based) of a notification. */
    click(key: string | number, action?: number): Promise<ProActionResult>;
    /** Needs `pro.notifications.reply`. */
    dismiss(key: string | number): Promise<ProActionResult>;
  };
  /**
   * Needs `pro.access` and the Gratux Pro Accessibility Service enabled by the user in Android settings
   * (on a sideloaded Android 13+ app also "Allow restricted settings" in App info).
   * Android blocks secure screens (banking, password fields, FLAG_SECURE) from screenshots and content reads.
   * Methods are defined in pro-auto-types.ts (`ProAccessApi`).
   */
  access: ProAccessApi;
  /** Needs `pro.system`; individual calls also need their own Android permission / special access. */
  system: {
    usage(...args: string[]): Promise<ProActionResult>;
    clipboard(...args: string[]): Promise<ProActionResult>;
    vibrate(ms?: number): Promise<ProActionResult>;
    torch(on: boolean): Promise<ProActionResult>;
    location(...args: string[]): Promise<ProActionResult>;
    battery(): Promise<ProActionResult>;
    wifi(...args: string[]): Promise<ProActionResult>;
    bluetooth(...args: string[]): Promise<ProActionResult>;
    sensors(...args: string[]): Promise<ProActionResult>;
    volume(...args: string[]): Promise<ProActionResult>;
    brightness(...args: string[]): Promise<ProActionResult>;
    dnd(mode: "off" | "on" | "priority" | "alarms"): Promise<ProActionResult>;
  };
  /**
   * Camera, microphone and screen capture. The user sees an ongoing notification while a capture runs, and Android
   * asks for consent on every screen capture. Files are always written to the Gratux Pro captures folder
   * (`output` says "saved <path>"); an extension cannot choose the location.
   */
  camera: {
    /** Needs `pro.capture.camera`. */
    list(): Promise<ProActionResult>;
    /** Needs `pro.capture.camera` and the `camera` Android permission. */
    photo(options?: { front?: boolean }): Promise<ProActionResult>;
  };
  mic: {
    /** Needs `pro.capture.microphone` and the `microphone` Android permission. 1-600 seconds (default 5). */
    record(options?: { seconds?: number }): Promise<ProActionResult>;
  };
  screen: {
    /** Needs `pro.capture.screen`. The system consent dialog appears every time. */
    shot(): Promise<ProActionResult>;
    /** 1-300 seconds (default 5), no audio. */
    record(options?: { seconds?: number }): Promise<ProActionResult>;
  };
  /** Needs `pro.capture.hold`. A visible foreground service that keeps the app process alive (auto-stops after 5 hours). */
  hold: {
    start(type: "datasync" | "location" | "connected"): Promise<ProActionResult>;
    stop(): Promise<ProActionResult>;
    status(): Promise<ProActionResult>;
  };
  /** Needs `pro.security.admin`. Turning device admin on or off is a user action (`pro admin enable|disable`). */
  admin: {
    status(): Promise<ProActionResult>;
    /** Locks the screen. Cannot wipe data or change passwords. */
    lock(): Promise<ProActionResult>;
  };
  /** Needs `pro.security.vpn` and the VPN consent given by the user (`pro perm allow vpn`). */
  vpn: {
    status(): Promise<ProActionResult>;
    /** `packages` is required: the apps that lose network access. */
    block(packages: string[]): Promise<ProActionResult>;
    stop(): Promise<ProActionResult>;
  };
  /** Needs `pro.security.biometric`. */
  biometric: {
    status(): Promise<ProActionResult>;
    /** Shows the fingerprint / face / screen-lock prompt. Resolves when the user succeeds, rejects otherwise. */
    auth(options?: { reason?: string }): Promise<ProActionResult>;
  };
  /** Needs `pro.hardware`; calls also need their own Android permission. */
  hardware: {
    /** BLE scan. 1-30 seconds (default 8). */
    bleScan(options?: { seconds?: number }): Promise<ProActionResult>;
    /** Connects, lists the GATT services and disconnects. */
    bleConnect(address: string): Promise<ProActionResult>;
    /** Advertises the device name for up to 3 minutes. */
    bleAdvertiseStart(): Promise<ProActionResult>;
    bleAdvertiseStop(): Promise<ProActionResult>;
    wifiScan(): Promise<ProActionResult>;
    nfcStatus(): Promise<ProActionResult>;
    usbList(): Promise<ProActionResult>;
    usbAccessories(): Promise<ProActionResult>;
    usbInfo(name: string): Promise<ProActionResult>;
    /** Shows the system USB permission dialog. */
    usbRequest(name: string): Promise<ProActionResult>;
    /** Keeps the CPU awake for 1-3600 seconds (default 600). */
    wakelockAcquire(options?: { seconds?: number }): Promise<ProActionResult>;
    wakelockRelease(): Promise<ProActionResult>;
    wakelockStatus(): Promise<ProActionResult>;
  };
  /** Needs `pro.storage.picker`. The user chooses in the system picker; the extension only gets what was chosen. */
  storage: {
    pick(options?: { mime?: string }): Promise<ProActionResult>;
    pickDir(): Promise<ProActionResult>;
    create(name: string, options?: { mime?: string }): Promise<ProActionResult>;
    grants(): Promise<ProActionResult>;
    list(folderUri: string): Promise<ProActionResult>;
    /** Copies the document into the Gratux Pro captures folder. */
    read(uri: string): Promise<ProActionResult>;
    release(uri: string): Promise<ProActionResult>;
  };
  apps: {
    /** Needs `pro.apps.manage`. */
    list(options?: { all?: boolean }): Promise<ProAppInfo[]>;
    info(packageName: string): Promise<ProActionResult>;
    launch(packageName: string): Promise<ProActionResult>;
    /** Opens the system uninstall dialog (the user confirms). */
    uninstall(packageName: string): Promise<ProActionResult>;
    /** Needs `pro.apps.install`. The system installer asks the user to confirm. */
    install(apkPath: string): Promise<ProActionResult>;
  };
  device: {
    /** Needs `pro.device.info`. */
    info(): Promise<ProDeviceInfo>;
  };
  permissions: {
    /** Needs `pro.android.permissions`. */
    list(): Promise<ProAndroidPermission[]>;
    /** Shows the Android permission dialogs / settings pages (user decides). */
    request(names: string[]): Promise<ProActionResult>;
  };
}
