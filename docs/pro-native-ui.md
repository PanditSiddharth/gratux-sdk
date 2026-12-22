# Gratux Pro: Native UI (`gratux.pro.ui`)

Build real Android screens from TypeScript, and go further with Kotlin. **Gratux Pro only** (the Play edition has no `pro` object). No WebView is used or needed.

```ts
import { commands, pro } from "@gratux/sdk";
const ui = pro.ui;

const home = ui.screen({
  id: "home",
  title: "Hello",
  render: () => ui.Column({ padding: 16, spacing: 8 }, ui.Text("Hi"), ui.Button("Tap", () => ui.toast("Tapped"))),
});
await home.show();
```

Full working example: `pro-samples/native-video-player` (screen, Media3 video, file picker, CameraX, camera permission).

## Manifest

```json
"permissions": ["pro.ui", "pro.android.permissions", "pro.ui.media", "pro.storage.picker", "pro.capture.camera"],
"engines": { "gratux": "^1.0.0", "gratux-pro": "^1.0.0" }
```

| Permission | Allows |
|---|---|
| `pro.ui` | screens, dialogs, toasts |
| `pro.android.permissions` | `ui.requestPermissions()` (Android's real dialogs and settings pages) |
| `pro.ui.media` | `Video` nodes, `ui.video(id)` (Media3) |
| `pro.storage.picker` | `ui.pickFile()` |
| `pro.capture.camera` | `CameraPreview`, `ui.camera(id)` (CameraX) |
| `pro.engine.run` | run Kotlin engine scripts (see below) |

All are "dangerous": never auto-granted, the user confirms on first use. `pro perm ext deny <ext> <perm>` still blocks them.

## Android permissions

`ui.requestPermissions([...])` shows the **real** Android permission dialog (or the matching Android settings / consent page). The app never grants anything by itself; the user answers Android's own prompt.

- Every name of the Pro catalog works (`pro perm list`, `pro.permissions.list()`):
  - runtime: `camera microphone location location.background contacts.read contacts.write calendar sms.read sms.send sms.receive phone.state calls.place calls.log sensors.body sensors.background activity bluetooth uwb nearby.wifi media media.partial accounts notifications.post`
  - special access: `storage.all overlay write.settings install.apps alarms.exact battery notifications.listen accessibility usage.access dnd fullscreen vpn device.admin`
- The full name of any **dangerous** `android.permission.*` that the Pro manifest declares also works.
- Older names `media.video`, `media.images`, `media.audio` (= `media`) and `notifications` (= `notifications.post`) are still accepted.
- Result: `{ [name]: granted }`. `false` also when `pro perm deny <name>` blocks it or the Android version does not have it.
- Android only shows a dialog for permissions declared in the app's manifest. Pro declares all of them (`probuilder/manifest/pro-permissions.xml`, `patches/05-manifest-extra.mjs`). A new Android permission needs one manifest line and a rebuild.

## API summary (types: `src/pro-ui-types.ts`)

- Nodes: `Column Row Box Card List Grid Tabs Spacer Divider Text Button IconButton Fab Icon Chip TextField Switch Checkbox Slider Dropdown RadioGroup Image Progress Canvas Video CameraPreview Custom`, plus `h(type, props, ...children)`.
- Style props on every node: size, padding, background, border, cornerRadius, alpha, weight, align, `onClick`.
- Screens: `ui.screen({ id, title, render, onClose })` returns `{ show, update, close }`; `ui.navigate(id)`, `ui.back()`.
- Services: `toast`, `dialog`, `confirm`, `prompt`, `pickFile`, `requestPermissions`, `video(id)`, `camera(id)`.
- Events: pass a function to an `on*` prop. After it finishes the screen re-renders (not for `TextField.onChange` and `Slider.onChange`).
- `Canvas` draws shapes and text from JS commands. `Custom` renders anything written in Kotlin (next section).

## Anything native: the Kotlin engine

A Kotlin engine script (`pro.engine.run`, or `gratux engine run`) runs inside the Gratux Pro process, so it can call every Android API the app can call. Since API v3 it can also draw native UI:

```kotlin
import android.content.Context
import android.view.View
import android.widget.TextClock

// A real Android View, usable from JS as ui.Custom("Clock") and from screen trees below.
ui.registerView("Clock", object : ProViewFactory {
    override fun create(context: Context, propsJson: String, emitter: ProEmitter): View =
        TextClock(context).apply { textSize = 32f }
})

ui.setListener(object : ProUiListener {
    override fun onEvent(kind: String, json: String) {
        if (json.contains("\"handler\":\"ask\"")) {
            val ok = requestAndroidPermissions("camera", "location") // real system dialogs
            toast(if (ok) "granted" else "not granted")
        }
    }
})

ui.show("home", "Hello", """
  {"type":"Column","props":{"padding":16,"spacing":12},"children":[
    {"type":"Custom","props":{"name":"Clock"}},
    {"type":"Button","props":{"label":"Ask for camera and location","onClick":"ask"}}
  ]}""")
```

`ctx.ui` (`ProEngineUi`): `show / update / close` (JSON trees, same format as JS), `setListener`, `registerView / unregisterView`, `dialog`. `ProViewFactory.create` may return any View or ViewGroup, including your own class with custom drawing; `emitter.emit("onChange", "42")` fires the handler named in the node's props. A JS extension can ship such a script, run it with `pro.engine.run`, and then use `ui.Custom("Clock", props)`.

Compose components (`ProNativeComponents.register`) are still possible in app Kotlin code. Engine scripts cannot see Compose, which is why they register classic Views.

## How it works

```
extension JS --post("pro.ui.show")--> ExtensionHost (token -> extension id) --> RuntimeDispatcher
   --> RuntimePermissionGate (declared + granted) --> ProApi (pro policy) --> ProNativeUi.handle
ProNativeUi: validates tree, updates Compose state --> ProNativeUiHost renders (wraps MainScreen)
user taps --> ProNativeUi.emitHandler --> host.emit("pro.ui.ev.<secret>") --> handler in JS
engine script: ctx.ui.show --> ProNativeUi.engineShow (same validator, stack, renderer); events --> ProUiListener
```

It reuses the existing Promise bridge, permission gate and extension lifecycle; nothing parallel was added.
Files: `probuilder/overlay/.../ui/{ProNativeUi,ProNativeUiHost,ProUiValidator}.kt`, `.../engine/{ProEngineApi,ProEngineUiImpl}.kt`, `probuilder/sdk-js/pro-ui-runtime.js`, `probuilder/patches/{05-manifest-extra,70-native-ui,71-engine-ui}.mjs`.

## Security model

- Identity comes from the runtime token, never from JS. Screens, URI grants, players and cameras are keyed by extension id (engine scripts: `engine:<script>`).
- Events use a random per-session topic, so another extension cannot listen in.
- Trees are validated before rendering: known node types only, max 512 KB / 3000 nodes / depth 40, 8 screens per owner.
- Media/Image URIs: `https://` (Video only), `content://` only if the user picked that file with `ui.pickFile`, `file://` only inside the Gratux Pro folder. `http://` and other schemes are refused. Engine scripts may use any `content://` URI (they already run arbitrary code in the app).
- Android permissions: one consent (`pro.android.permissions`), then Android's own dialog decides; `pro perm deny` blocks a name app-wide, `pro perm ext deny` per extension.
- Every screen and dialog shows its owner id, so it cannot pose as the IDE.
- Engine scripts need the user's approval for the exact source (SHA-256 consent) before they run.
- Lifecycle: deactivate, reload or stop closes all screens/dialogs/pickers, releases players and cameras. Players pause when the app stops.
- Threading: bridge calls run on IO; Compose state is snapshot-safe; ExoPlayer/CameraX calls hop to the main thread.

## Build and test

```bash
node --test "probuilder/tests/*.test.mjs"    # JS runtime
./probuilder/probuilder.sh verify            # patch anchors
./probuilder/probuilder.sh build             # Pro APK (adds Media3 + CameraX, Pro only)
cd gratux-sdk && npm test && npm run typecheck:samples
```

## Limits

- Android permissions that are not declared in the manifest cannot be requested; Health Connect (`android.permission.health.*`) additionally needs a rationale activity and is not set up.
- `List` needs a bounded height. `Image` is local only (no remote image loader dependency).
- Typed `TextField` text lives natively; `value` is the initial text.
- Screens fill the window over the IDE; they are not yet sidebar or panel views.
- Back button pops the top native screen. Only `pro.ui` extensions that are active can draw.
- `READ_MEDIA_*` constants only exist on Android 13+; on older versions they resolve to denied.
