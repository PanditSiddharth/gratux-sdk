# Gratux Pro examples

These work only in **Gratux Pro**. Plain Gratux has no `pro` object.
Start with [quick-call](quick-call); [whatsapp-auto-reply](whatsapp-auto-reply) is the most complete one.

| Folder | What it does |
| --- | --- |
| [ai-daily-brief](ai-daily-brief) | AI summarises recent missed calls and SMS. OTP messages are not sent to AI. |
| [auto-tapper](auto-tapper) | Taps a button by its text inside one app only, for example Skip. |
| [find-my-phone](find-my-phone) | Send your secret word by SMS to this phone: it vibrates and blinks the torch. |
| [missed-call-sms](missed-call-sms) | Sends an SMS to a mobile number whose call you missed. Once per number per hour. |
| [phone-agent](phone-agent) | Tell the AI a task; it opens apps, taps and fills fields using Accessibility. Asks before risky actions. |
| [quick-call](quick-call) | Calls the latest missed number, or the number you type. |
| [screen-explainer](screen-explainer) | Tap the button, open any app within 5 seconds, then come back. AI explains that screen. Do not use on banking or password screens. |
| [sleep-mode](sleep-mode) | Turns Do Not Disturb on and off at your times (24 hour HH:MM). |
| [sms-ai-reply](sms-ai-reply) | AI answers SMS from mobile numbers as your prompt says. OTP messages are skipped. Once per number per 10 minutes. SMS charges apply. |
| [sms-alert](sms-alert) | Vibrates strongly when an SMS contains one of your words. |
| [sms-scheduler](sms-scheduler) | Sends one SMS at the time you set (24 hour HH:MM), then forgets the time. |
| [whatsapp-auto-reply](whatsapp-auto-reply) | Answers WhatsApp messages with your own reply, keyword rules, active hours and a per-contact gap, all from a native screen. |
| [whatsapp-send](whatsapp-send) | Sends one WhatsApp message to a number you type, now or after 10 seconds. |

Several of these read or send messages, make calls or control the screen. Test them on your own phone,
and tell your users what the extension does.

Build from the SDK root: `npm run build:examples -- quick-call`. API list: <https://gratux.studic.in/docs/pro/api>.
