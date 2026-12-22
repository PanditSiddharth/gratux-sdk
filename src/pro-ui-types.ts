/**
 * Gratux Pro: native Android UI from JavaScript/TypeScript. `gratux.pro.ui.*`
 *
 * Build real Android screens (Jetpack Compose on the device) without writing Kotlin. No WebView is involved.
 *
 * Manifest:
 *     "permissions": ["pro.ui", "pro.android.permissions", "pro.ui.media", "pro.capture.camera", "pro.storage.picker"],
 *     "engines": { "gratux": "^1.0.0", "gratux-pro": "^1.0.0" }
 *
 *  - `pro.ui`                  screens, dialogs, toasts
 *  - `pro.android.permissions` `ui.requestPermissions()`: Android's real permission dialogs and settings pages
 *  - `pro.ui.media`            `Video` nodes and `ui.video(id)` (Media3)
 *  - `pro.capture.camera`      `CameraPreview` nodes and `ui.camera(id)` (CameraX)
 *  - `pro.storage.picker`      `ui.pickFile()`
 * Each one must be declared AND granted by the user. Android runtime permissions (camera, microphone, ...) are
 * never granted automatically: `requestPermissions` shows Android's own dialog.
 *
 * Anything else native: write a Kotlin engine script (`pro.engine.run`, permission `pro.engine.run`). It runs inside the
 * app, can use every Android API, open its own screens (`ctx.ui`) and register real Android Views that JS renders with
 * `ui.Custom(name, props)`.
 *
 * Handlers: pass a function to any `on*` prop. The screen re-renders after the handler finishes
 * (except `TextField.onChange` and `Slider.onChange`, so typing and dragging are never overwritten).
 * Call `screen.update()` for other state changes.
 */

/** Extension permission ids of the native UI. Keep in sync with ProNativeUi.kt. */
export const PRO_UI_PERMISSIONS = {
  ui: "pro.ui",
  media: "pro.ui.media",
  /** Needed for `ui.requestPermissions()`. */
  androidPermissions: "pro.android.permissions",
} as const;

export interface ProUiNode {
  readonly type: string;
  readonly id?: string;
  readonly props: Record<string, unknown>;
  readonly children: readonly ProUiNode[];
}

/** Anything accepted as a child: nodes, strings (become Text), arrays, and falsy values (skipped). */
export type ProUiChild = ProUiNode | string | number | false | null | undefined | readonly ProUiChild[];

/** Colors: `#RRGGBB`, `#AARRGGBB` or a name Android knows (`red`). Anything else is ignored. */
export type ProUiColor = string;

/** Names accepted by `Icon`, `IconButton`, `Fab` and `Button.icon`. Unknown names show an info icon. */
export type ProUiIconName =
  | "add" | "build" | "camera" | "check" | "close" | "code" | "delete" | "download" | "edit" | "email"
  | "favorite" | "folder" | "home" | "link" | "lock" | "menu" | "mic" | "more" | "notifications" | "pause"
  | "person" | "phone" | "play" | "refresh" | "save" | "search" | "settings" | "share" | "star" | "upload"
  | "video" | "visibility" | "warning";

export interface ProUiLayoutProps {
  id?: string;
  /** Hide the node without removing it from the tree (default true). */
  visible?: boolean;
  padding?: number;
  paddingHorizontal?: number;
  paddingVertical?: number;
  paddingStart?: number;
  paddingTop?: number;
  paddingEnd?: number;
  paddingBottom?: number;
  fillMaxWidth?: boolean;
  fillMaxHeight?: boolean;
  fillMaxSize?: boolean;
  /** Width, height and square size in dp. For text size use `Text.fontSize`. */
  width?: number;
  height?: number;
  size?: number;
  alpha?: number;
  background?: ProUiColor;
  /** Corner radius in dp, applied to the clip, background and border. */
  cornerRadius?: number;
  border?: { width?: number; color?: ProUiColor };
  /** Share of the remaining space inside a Row or Column. */
  weight?: number;
  /** Position inside a Box. */
  align?: "topStart" | "topCenter" | "topEnd" | "centerStart" | "center" | "centerEnd" | "bottomStart" | "bottomCenter" | "bottomEnd";
  /** Gap between children (dp). */
  spacing?: number;
  /** Turns any container into a button. */
  onClick?: () => void | Promise<void>;
}

export interface ProUiColumnProps extends ProUiLayoutProps {
  /** Make the column scroll. Use `List` for long lists. */
  scroll?: boolean;
  arrange?: "center" | "end" | "spaceBetween" | "spaceAround" | "spaceEvenly";
}

export interface ProUiRowProps extends ProUiLayoutProps {
  scroll?: boolean;
  arrange?: "center" | "end" | "spaceBetween" | "spaceAround" | "spaceEvenly";
  valign?: "top" | "center" | "bottom";
}

export interface ProUiCardProps extends ProUiLayoutProps {
  contentPadding?: number;
}

export interface ProUiGridProps extends ProUiLayoutProps {
  /** Number of columns, 1..8 (default 2). */
  columns?: number;
}

export interface ProUiTabsProps extends ProUiLayoutProps {
  /** Tab titles. The children are the pages, one per tab. */
  tabs: string[];
  selected?: number;
  onChange?: (index: number) => void | Promise<void>;
}

export interface ProUiTextProps extends ProUiLayoutProps {
  style?: "body" | "title" | "headline" | "caption";
  bold?: boolean;
  italic?: boolean;
  color?: ProUiColor;
  /** Font size in sp (4..200). */
  fontSize?: number;
  textAlign?: "center" | "end";
  maxLines?: number;
}

export interface ProUiButtonProps extends ProUiLayoutProps {
  variant?: "filled" | "outlined" | "text";
  enabled?: boolean;
  icon?: ProUiIconName;
}

export interface ProUiIconProps extends ProUiLayoutProps {
  /** Accessibility description. */
  alt?: string;
  color?: ProUiColor;
}

export interface ProUiFabProps extends ProUiLayoutProps {
  /** With a label the button is the extended kind. */
  label?: string;
  alt?: string;
}

export interface ProUiChipProps extends ProUiLayoutProps {
  /** Present (true or false): a toggle chip reporting through `onChange`. Absent: a plain action chip using `onClick`. */
  selected?: boolean;
  onChange?: (selected: boolean) => void | Promise<void>;
}

export interface ProUiTextFieldProps extends ProUiLayoutProps {
  /** Initial text. Typed text is kept natively; read it in `onChange`. */
  value?: string;
  label?: string;
  placeholder?: string;
  password?: boolean;
  keyboard?: "text" | "number" | "email" | "phone" | "uri";
  singleLine?: boolean;
  enabled?: boolean;
  onChange?: (value: string) => void | Promise<void>;
}

export interface ProUiToggleProps extends ProUiLayoutProps {
  checked?: boolean;
  label?: string;
  onChange?: (checked: boolean) => void | Promise<void>;
}

export interface ProUiSliderProps extends ProUiLayoutProps {
  value?: number;
  min?: number;
  max?: number;
  /** Number of stops between min and max (0..100). */
  steps?: number;
  label?: string;
  onChange?: (value: number) => void | Promise<void>;
}

export interface ProUiChoiceProps extends ProUiLayoutProps {
  /** At most 200 options. */
  options: string[];
  /** Index of the selected option. */
  selected?: number;
  label?: string;
  onChange?: (index: number) => void | Promise<void>;
}

export type ProUiCanvasCommand =
  | { op: "rect" | "oval"; x: number; y: number; w: number; h: number; color?: ProUiColor; stroke?: number }
  | { op: "roundRect"; x: number; y: number; w: number; h: number; r: number; color?: ProUiColor; stroke?: number }
  | { op: "circle"; x: number; y: number; r: number; color?: ProUiColor; stroke?: number }
  | { op: "line"; x: number; y: number; x2: number; y2: number; color?: ProUiColor; stroke?: number }
  | { op: "text"; x: number; y: number; text: string; size?: number; color?: ProUiColor };

export interface ProUiCanvasProps extends ProUiLayoutProps {
  /** Receives the tap position in dp. */
  onTap?: (point: { x: number; y: number }) => void | Promise<void>;
}

export interface ProUiVideoProps extends ProUiLayoutProps {
  /** Required: addresses the player for `ui.video(id)`. */
  id: string;
  /** `https://` link, a file from `ui.pickFile()`, or a file inside the Gratux Pro folder. Plain `http://` is refused. */
  uri: string;
  autoplay?: boolean;
  loop?: boolean;
  muted?: boolean;
  /** Show the Media3 controls (default true). */
  controls?: boolean;
}

export interface ProUiCameraProps extends ProUiLayoutProps {
  /** Required: addresses the camera for `ui.camera(id)`. */
  id: string;
  lens?: "back" | "front";
}

export interface ProUiScreenOptions {
  /** Unique per extension: letters, digits, `_ . -` (max 64). */
  id: string;
  title?: string;
  /** Returns the current UI. Called on `show()`, `update()` and after handlers. */
  render(): ProUiNode;
  /** The user closed the screen with the back button. */
  onClose?(): void;
}

export interface ProUiScreen {
  readonly id: string;
  /** Opens the screen (or brings it to the front). */
  show(): Promise<void>;
  /** Re-renders an open screen. */
  update(): Promise<void>;
  close(): Promise<void>;
}

export interface ProUiDialogOptions {
  title?: string;
  message?: string;
  /** Up to 3 buttons. Default `["OK"]`. */
  buttons?: string[];
  /** Show a text field; its text comes back as `value`. */
  input?: boolean;
  placeholder?: string;
  value?: string;
}

export interface ProUiPickOptions {
  /** MIME types, e.g. `["video/*"]`. Default any. */
  mimeTypes?: string[];
  multiple?: boolean;
}

export interface ProUiPickedFile {
  uri: string;
  name: string;
  size: number;
  mimeType: string;
}

/**
 * Names of the Gratux Pro permission catalog (same as `pro perm list` and `pro.permissions.list()`).
 * Runtime permissions show Android's permission dialog; "special access" names open the matching Android settings
 * or consent page. The user always decides.
 */
export type ProUiAndroidPermissionName =
  // runtime (system dialog)
  | "camera" | "microphone" | "location" | "location.background"
  | "contacts.read" | "contacts.write" | "calendar"
  | "sms.read" | "sms.send" | "sms.receive"
  | "phone.state" | "calls.place" | "calls.log"
  | "sensors.body" | "sensors.background" | "activity"
  | "bluetooth" | "uwb" | "nearby.wifi"
  | "media" | "media.partial" | "accounts" | "notifications.post"
  // special access (settings page or system consent)
  | "storage.all" | "overlay" | "write.settings" | "install.apps" | "alarms.exact" | "battery"
  | "notifications.listen" | "accessibility" | "usage.access" | "dnd" | "fullscreen" | "vpn" | "device.admin";

/** A catalog name, an older alias, or the full name of any dangerous `android.permission.*` that Gratux Pro declares. */
export type ProUiAndroidPermission =
  | ProUiAndroidPermissionName
  | "media.video" | "media.images" | "media.audio" | "notifications"
  | `android.permission.${string}`;

export interface ProUiVideoStatus {
  playing: boolean;
  positionMs: number;
  durationMs: number;
  /** Media3 Player.STATE_*: 1 idle, 2 buffering, 3 ready, 4 ended. */
  state: number;
}

export interface ProUiMediaEvent {
  event: "playing" | "state" | "error";
  value?: boolean | number;
  message?: string;
}

export interface ProUiVideoController {
  play(): Promise<ProUiVideoStatus>;
  pause(): Promise<ProUiVideoStatus>;
  seekTo(positionMs: number): Promise<ProUiVideoStatus>;
  /** 0..1 */
  setVolume(value: number): Promise<ProUiVideoStatus>;
  status(): Promise<ProUiVideoStatus>;
  onEvent(listener: (event: ProUiMediaEvent) => void): { dispose(): void };
}

export interface ProUiCameraController {
  /** Takes a photo. The file is saved in the extension's private capture folder of Gratux Pro. */
  capture(): Promise<{ path: string }>;
}

/** Everything under `gratux.pro.ui`. */
export interface ProUiApi {
  /** Low-level node factory: `h("Column", { spacing: 8 }, child1, child2)`. */
  h(type: string, props?: Record<string, unknown> | ProUiChild, ...children: ProUiChild[]): ProUiNode;

  // layouts
  Column(props?: ProUiColumnProps | ProUiChild, ...children: ProUiChild[]): ProUiNode;
  Row(props?: ProUiRowProps | ProUiChild, ...children: ProUiChild[]): ProUiNode;
  Box(props?: ProUiLayoutProps | ProUiChild, ...children: ProUiChild[]): ProUiNode;
  Card(props?: ProUiCardProps | ProUiChild, ...children: ProUiChild[]): ProUiNode;
  /** Lazy vertical list; give it a bounded height (`weight` or `fillMaxSize`). */
  List(props?: ProUiLayoutProps | ProUiChild, ...children: ProUiChild[]): ProUiNode;
  /** Lazy grid; give it a bounded height. */
  Grid(props?: ProUiGridProps | ProUiChild, ...children: ProUiChild[]): ProUiNode;
  /** Tab row; the children are the pages, one per tab. */
  Tabs(props: ProUiTabsProps, ...pages: ProUiChild[]): ProUiNode;
  Spacer(props?: { height?: number; width?: number }): ProUiNode;
  Divider(props?: ProUiLayoutProps): ProUiNode;

  // content and input
  Text(text: string | number, props?: ProUiTextProps): ProUiNode;
  Button(label: string, onClick?: () => void | Promise<void>, props?: ProUiButtonProps): ProUiNode;
  IconButton(icon: ProUiIconName, onClick?: () => void | Promise<void>, props?: ProUiIconProps & { enabled?: boolean }): ProUiNode;
  /** Floating action button. */
  Fab(icon: ProUiIconName, onClick?: () => void | Promise<void>, props?: ProUiFabProps): ProUiNode;
  Icon(name: ProUiIconName, props?: ProUiIconProps): ProUiNode;
  Chip(label: string, props?: ProUiChipProps): ProUiNode;
  TextField(props: ProUiTextFieldProps): ProUiNode;
  Switch(props: ProUiToggleProps): ProUiNode;
  Checkbox(props: ProUiToggleProps): ProUiNode;
  Slider(props: ProUiSliderProps): ProUiNode;
  Dropdown(props: ProUiChoiceProps): ProUiNode;
  RadioGroup(props: ProUiChoiceProps): ProUiNode;
  /** Local images only: a file you picked or one inside the Gratux Pro folder. */
  Image(uri: string, props?: ProUiLayoutProps & { alt?: string }): ProUiNode;
  /** `value` 0..1, or omit for a spinner. */
  Progress(value?: number, props?: ProUiLayoutProps): ProUiNode;
  /** Immediate-mode drawing (at most 2000 commands). Default size 200x200 dp. */
  Canvas(props: ProUiCanvasProps | undefined, commands: ProUiCanvasCommand[]): ProUiNode;
  Video(props: ProUiVideoProps): ProUiNode;
  CameraPreview(props: ProUiCameraProps): ProUiNode;
  /**
   * Any native component written in Kotlin: a Compose component registered with
   * `ProNativeComponents.register(name, ...)`, or a real Android View that a Kotlin engine script registered with
   * `ctx.ui.registerView(name, factory)`. Props are passed to it as JSON; an `on*` function prop fires when the
   * component emits that event.
   */
  Custom(name: string, props?: Record<string, unknown>, ...children: ProUiChild[]): ProUiNode;

  // screens and navigation
  screen(options: ProUiScreenOptions): ProUiScreen;
  /** Brings one of your open screens to the front. */
  navigate(screenId: string): Promise<void>;
  /** Closes your top screen (like the back button). */
  back(): Promise<void>;

  // dialogs and services
  toast(message: string): Promise<void>;
  dialog(options: ProUiDialogOptions): Promise<{ button: number; value?: string }>;
  confirm(title: string, message?: string, okLabel?: string, cancelLabel?: string): Promise<boolean>;
  /** Resolves with the text, or `undefined` when cancelled. */
  prompt(title: string, options?: { message?: string; placeholder?: string; value?: string }): Promise<string | undefined>;
  /** Android file picker. Resolves with `[]` when the user cancels. Needs `pro.storage.picker`. */
  pickFile(options?: ProUiPickOptions): Promise<ProUiPickedFile[]>;
  /**
   * Shows Android's real permission dialogs and settings pages. Resolves with `{ name: granted }`.
   * Nothing is granted automatically. Needs `pro.android.permissions`; the user can still block a name with
   * `pro perm deny <name>`.
   */
  requestPermissions(names: ProUiAndroidPermission[]): Promise<Record<string, boolean>>;
  /** Controller for a `Video` node that is on screen. Needs `pro.ui.media`. */
  video(viewId: string): ProUiVideoController;
  /** Controller for a `CameraPreview` node that is on screen. Needs `pro.capture.camera` + Android camera permission. */
  camera(viewId: string): ProUiCameraController;
}

declare module "./pro-types" {
  interface ProApi {
    ui: ProUiApi;
  }
}
