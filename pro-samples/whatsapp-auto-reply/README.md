# WhatsApp Auto Reply (Gratux Pro only)

Answers WhatsApp messages for you. It reads the WhatsApp notification and sends the reply through that
notification's own inline-reply action, exactly like typing into the reply box. No WhatsApp login, API or
web session is used, so nothing leaves your phone.

Because it declares `pro.*` permissions it is listed for Gratux Pro only. The Play edition refuses to install it.
This folder is outside `samples/` on purpose: the samples are bundled into the Play app.

## Features

- One default message, with `{name}` replaced by the contact's name.
- Keyword rules: a special reply when the incoming message contains a word.
- Cooldown per contact (default 30 minutes), so nobody is answered twice in a row and a reply can never loop.
- Active hours, for example `22:00-07:00`.
- A never-reply list.
- Group chats are never answered. Missed calls and other notifications without a reply box are skipped.
- WhatsApp and WhatsApp Business.
- Status bar item (click to turn on or off) and a log that lists who was answered, not what they wrote.

## Set up

1. Install Gratux Pro and this extension.
2. In a Gratux terminal:

   ```bash
   pro perm allow notifications.listen
   pro perm ext allow gratux-pro.whatsapp-auto-reply pro.notifications.read
   pro perm ext allow gratux-pro.whatsapp-auto-reply pro.notifications.reply
   pro perm ext allow gratux-pro.whatsapp-auto-reply pro.capture.hold
   ```

3. Command palette: **WhatsApp Auto Reply: Set message**, then **Turn on or off**.

It only reacts to messages that arrive after you turn it on. Keep WhatsApp notifications enabled and do not
open the chat: an open chat shows no notification. Battery optimisation for Gratux Pro should be off
(`pro perm allow battery`).

## How it works

| Step | API |
| --- | --- |
| Poll new notifications every 2.5 s | `pro.notifications.events` |
| Check it is a one-to-one chat with a reply box | `pro.notifications.show` |
| Send the reply | `pro.notifications.reply` |
| Keep Gratux Pro running (visible notification) | `pro.hold.start("datasync")`, renewed every 4 h |

## Permissions

| Permission | Why |
| --- | --- |
| `pro.notifications.read` | See incoming WhatsApp notifications |
| `pro.notifications.reply` | Send the reply |
| `pro.capture.hold` | Foreground service so Android does not stop Gratux Pro |
| `commands.register`, `ui.notifications`, `ui.statusbar` | Commands, messages, status bar |

## Build

```bash
cd gratux-sdk/pro-samples/whatsapp-auto-reply
npx tsc -p . --noEmit
npx esbuild src/extension.ts --bundle --format=cjs --platform=neutral \
  --target=es2020 --external:@gratux/sdk --outfile=dist/extension.js
node ../../scripts/validate-extension.mjs .
zip -r ../whatsapp-auto-reply.gxpkg gratux.json dist
```

Install from **Extensions → Install from file**, or submit the `.gxpkg` to the marketplace.

## Use it responsibly

An automatic reply speaks for you. Tell people it is automatic, keep the message short and neutral, and do not use it
to answer anything that needs a real decision.
