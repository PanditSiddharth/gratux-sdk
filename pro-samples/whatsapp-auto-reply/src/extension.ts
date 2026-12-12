/**
 * WhatsApp Auto Reply: a Gratux Pro only extension.
 *
 * Watches WhatsApp notifications (gratux.pro.notifications) and answers them through the notification's own
 * inline-reply action. No WhatsApp account, API or web session is involved: it does what you would do by typing
 * into the notification's reply box.
 *
 * Needs (manifest + your consent): pro.notifications.read, pro.notifications.reply, pro.capture.hold.
 * Needs (Android): Notification access  ->  pro perm allow notifications.listen
 */
import { commands, pro, window } from "@gratux/sdk";
import type { ExtensionContext, OutputChannel, StatusBarItem } from "@gratux/sdk";

const WHATSAPP_PACKAGES = new Set(["com.whatsapp", "com.whatsapp.w4b"]);
const POLL_MS = 2500;
const FOREGROUND_RENEW_MS = 4 * 60 * 60 * 1000; // the hold service stops by itself after 5 hours

interface Rule {
  /** Case-insensitive text that must appear in the incoming message. */
  match: string;
  reply: string;
}

interface Settings {
  enabled: boolean;
  message: string;
  rules: Rule[];
  cooldownMinutes: number;
  ignored: string[];
  /** "HH:MM-HH:MM" in device time, or "" for always. May cross midnight (22:00-07:00). */
  hours: string;
}

const DEFAULTS: Settings = {
  enabled: false,
  message: "Hi {name}, I am not available right now. I will reply as soon as I can.",
  rules: [],
  cooldownMinutes: 30,
  ignored: [],
  hours: "",
};

interface NotificationEvent {
  time: number;
  key: string;
  pkg: string;
  title: string;
  text: string;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parseEvents(output: string): NotificationEvent[] {
  const events: NotificationEvent[] = [];
  for (const line of output.split("\n")) {
    const f = line.split("\t");
    if (f.length < 5) continue;
    const time = Number(f[0]);
    if (!Number.isFinite(time)) continue;
    events.push({ time, key: f[1], pkg: f[2], title: f[3], text: f.slice(4).join(" ") });
  }
  return events.sort((a, b) => a.time - b.time);
}

/** WhatsApp also posts one summary notification ("3 new messages"). It cannot be replied to. */
function isSummary(e: NotificationEvent): boolean {
  return (
    e.title.trim().toLowerCase() === "whatsapp" ||
    /^\d+\s+(new\s+)?messages?\b/i.test(e.text) ||
    /\bmessages?\s+from\s+\d+\s+chats?\b/i.test(e.text)
  );
}

function minutesOfDay(date: Date): number {
  return date.getHours() * 60 + date.getMinutes();
}

function withinHours(hours: string, now: Date): boolean {
  const m = /^(\d{1,2}):(\d{2})-(\d{1,2}):(\d{2})$/.exec(hours.trim());
  if (!m) return true;
  const start = Number(m[1]) * 60 + Number(m[2]);
  const end = Number(m[3]) * 60 + Number(m[4]);
  const t = minutesOfDay(now);
  return start <= end ? t >= start && t < end : t >= start || t < end;
}

export function activate(context: ExtensionContext): void {
  const out: OutputChannel = window.createOutputChannel("WhatsApp Auto Reply");
  const status: StatusBarItem = window.createStatusBarItem({ priority: 90 });
  status.command = "whatsappAutoReply.toggle";
  context.subscriptions.push(out, status);

  const load = (): Settings => {
    const stored = context.globalState.get<Partial<Settings>>("settings", {}) ?? {};
    return { ...DEFAULTS, ...stored, rules: stored.rules ?? [], ignored: stored.ignored ?? [] };
  };
  let settings = load();
  const save = async (patch: Partial<Settings>): Promise<void> => {
    settings = { ...settings, ...patch };
    await context.globalState.update("settings", settings);
    render();
  };

  function render(): void {
    status.text = settings.enabled ? "$(comment) WA auto-reply: ON" : "$(comment) WA auto-reply: OFF";
    status.tooltip = "WhatsApp Auto Reply. Click to turn it " + (settings.enabled ? "off" : "on");
    status.show();
  }

  if (!pro) {
    status.text = "$(comment) WA auto-reply: needs Pro";
    status.show();
    void window.showWarningMessage("WhatsApp Auto Reply needs Gratux Pro.");
    return;
  }

  const startedAt = Date.now();
  let lastSeen = startedAt;
  const lastReply = new Map<string, number>();
  let running = true;
  let failures = 0;
  let lastWarning = 0;
  let holdStarted = 0;

  const log = (line: string): void => out.appendLine(`${new Date().toLocaleTimeString()}  ${line}`);

  async function warnOnce(message: string): Promise<void> {
    const now = Date.now();
    if (now - lastWarning < 10 * 60 * 1000) return;
    lastWarning = now;
    await window.showWarningMessage(message);
  }

  async function keepAlive(): Promise<void> {
    if (!settings.enabled) return;
    if (holdStarted && Date.now() - holdStarted < FOREGROUND_RENEW_MS) return;
    try {
      await pro.hold.start("datasync");
      holdStarted = Date.now();
    } catch (error) {
      // Not fatal: replies still work while Gratux Pro is running.
      log(`could not start the background service: ${(error as Error).message}`);
    }
  }

  function pickReply(contact: string, incoming: string): string {
    const lower = incoming.toLowerCase();
    const rule = settings.rules.find((r) => r.match.trim() !== "" && lower.includes(r.match.trim().toLowerCase()));
    return (rule ? rule.reply : settings.message).replace(/\{name\}/g, contact);
  }

  async function handle(e: NotificationEvent): Promise<void> {
    if (isSummary(e)) return;
    const contact = e.title.trim();
    if (!contact) return;
    if (settings.ignored.some((n) => n.toLowerCase() === contact.toLowerCase())) return;
    if (!withinHours(settings.hours, new Date())) return;

    const last = lastReply.get(contact) ?? 0;
    if (Date.now() - last < settings.cooldownMinutes * 60 * 1000) return;

    // `show` tells whether the chat is a group and whether the notification has a reply action.
    const detail = await pro.notifications.show(e.key);
    const text = detail.output;
    if (/^conversation=/m.test(text)) return; // group chat: never auto-reply
    if (!/\(reply\)/.test(text)) return; // not a message (missed call, status...)

    const reply = pickReply(contact, e.text);
    // Set before sending: the reply makes WhatsApp repost the notification, which must not trigger another reply.
    lastReply.set(contact, Date.now());
    try {
      await pro.notifications.reply(e.key, reply);
      log(`replied to ${contact}`);
    } catch (error) {
      lastReply.delete(contact);
      log(`reply to ${contact} failed: ${(error as Error).message}`);
    }
  }

  async function poll(): Promise<void> {
    const result = await pro.notifications.events({ limit: 60 });
    const fresh = parseEvents(result.output).filter((e) => WHATSAPP_PACKAGES.has(e.pkg) && e.time > lastSeen);
    if (fresh.length === 0) return;
    lastSeen = Math.max(lastSeen, ...fresh.map((e) => e.time));
    // One reply per contact per poll, using the newest message.
    const newest = new Map<string, NotificationEvent>();
    for (const e of fresh) newest.set(e.title.trim(), e);
    for (const e of newest.values()) await handle(e);
  }

  async function loop(): Promise<void> {
    while (running) {
      await sleep(POLL_MS);
      if (!settings.enabled) continue;
      try {
        await keepAlive();
        await poll();
        failures = 0;
      } catch (error) {
        failures += 1;
        const message = (error as Error).message ?? String(error);
        log(`error: ${message}`);
        if (failures === 3) {
          await warnOnce(
            "WhatsApp Auto Reply cannot read notifications. In a Gratux terminal run: pro perm allow notifications.listen " +
              "and pro perm ext allow " + context.extensionId + " pro.notifications.read (and pro.notifications.reply).",
          );
        }
        await sleep(Math.min(30_000, failures * 5_000));
      }
    }
  }

  context.subscriptions.push(
    commands.registerCommand("whatsappAutoReply.toggle", async () => {
      await save({ enabled: !settings.enabled });
      if (!settings.enabled) {
        holdStarted = 0;
        try { await pro.hold.stop(); } catch { /* already stopped */ }
      } else {
        lastSeen = Date.now();
      }
      log(settings.enabled ? "turned on" : "turned off");
      await window.showInformationMessage(`WhatsApp auto-reply is ${settings.enabled ? "ON" : "OFF"}.`);
    }),
    commands.registerCommand("whatsappAutoReply.setMessage", async () => {
      const value = await window.showInputBox({
        title: "Auto-reply message",
        prompt: "Use {name} for the contact's name.",
        value: settings.message,
        ignoreFocusOut: true,
      });
      if (value !== undefined && value.trim() !== "") await save({ message: value.trim() });
    }),
    commands.registerCommand("whatsappAutoReply.addRule", async () => {
      const match = await window.showInputBox({ title: "Keyword", prompt: "Reply with a special message when the incoming message contains:" });
      if (!match || !match.trim()) return;
      const reply = await window.showInputBox({ title: "Reply for \"" + match.trim() + "\"", prompt: "Use {name} for the contact's name." });
      if (!reply || !reply.trim()) return;
      await save({ rules: [...settings.rules, { match: match.trim(), reply: reply.trim() }] });
      await window.showInformationMessage(`Rule added (${settings.rules.length} in total).`);
    }),
    commands.registerCommand("whatsappAutoReply.clearRules", async () => {
      await save({ rules: [] });
      await window.showInformationMessage("All keyword rules removed.");
    }),
    commands.registerCommand("whatsappAutoReply.setCooldown", async () => {
      const value = await window.showInputBox({
        title: "Minutes between replies to the same contact",
        value: String(settings.cooldownMinutes),
        validateInput: (v) => (/^\d{1,4}$/.test(v.trim()) && Number(v) >= 1 ? undefined : "Enter a whole number of minutes, 1 or more"),
      });
      if (value !== undefined) await save({ cooldownMinutes: Number(value.trim()) });
    }),
    commands.registerCommand("whatsappAutoReply.setHours", async () => {
      const value = await window.showInputBox({
        title: "Active hours",
        prompt: "HH:MM-HH:MM, for example 22:00-07:00. Leave empty to reply at any time.",
        value: settings.hours,
        validateInput: (v) => (v.trim() === "" || /^\d{1,2}:\d{2}-\d{1,2}:\d{2}$/.test(v.trim()) ? undefined : "Use HH:MM-HH:MM"),
      });
      if (value !== undefined) await save({ hours: value.trim() });
    }),
    commands.registerCommand("whatsappAutoReply.ignoreContact", async () => {
      const value = await window.showInputBox({ title: "Never auto-reply to", prompt: "Contact name exactly as WhatsApp shows it." });
      if (value && value.trim()) await save({ ignored: [...settings.ignored, value.trim()] });
    }),
    commands.registerCommand("whatsappAutoReply.showLog", () => out.show(true)),
    { dispose: () => { running = false; } },
  );

  render();
  log("ready (off until you turn it on)");
  void loop();
}

export function deactivate(): void {
  // The host disposes everything registered in context.subscriptions.
}
