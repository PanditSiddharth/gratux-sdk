# WhatsApp Auto Reply (Gratux Pro only)

Answers WhatsApp messages for you through the notification's own reply box. No WhatsApp login, API or web session.

## Use it

1. Install the extension in a Gratux Pro build that has native UI (`pro.ui`).
2. Command palette: **WhatsApp Auto Reply: Open**.
3. **Home** tab: **Allow all permissions**, then switch **Reply automatically** on.

No terminal commands are needed.

| Tab | What you can do |
| --- | --- |
| Home | On/off, permission status, allow permissions |
| Replies | Default reply (`{name}` = contact), keyword rules, test without sending |
| Settings | WhatsApp / Business, gap between replies, active hours, never-reply list |
| Log | Who was answered and when (no message text) |

Group chats are never answered. An open chat shows no notification, so it is not answered either.

## Permissions

| Permission | Why |
| --- | --- |
| `pro.ui` | The native screen |
| `pro.android.permissions` | Open Android's permission screens from the GUI |
| `pro.notifications.read` / `.reply` | See messages and reply |
| `pro.capture.hold` | Foreground service (visible notification) so Android does not stop the app |
| `commands.register`, `ui.notifications` | Commands and the "needs Pro" warning |

Android: Notification access (required), post notifications and ignore battery optimisation (optional).

## Build

```bash
cd extensions
npm run typecheck && npm run build   # packages/gratux-pro.whatsapp-auto-reply-2.0.0.gxpkg
```

An automatic reply speaks for you: say that it is automatic and keep it short.
