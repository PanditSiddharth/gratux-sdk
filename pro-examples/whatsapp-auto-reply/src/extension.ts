/**
 * WhatsApp Auto Reply: a Gratux Pro only extension with a native Android screen (gratux.pro.ui).
 *
 * Watches WhatsApp notifications (gratux.pro.notifications) and answers them through the notification's own
 * inline-reply action. No WhatsApp account, API or web session is involved.
 *
 * Everything is done in the GUI: permissions, health check, on/off, message, keyword rules, hours, gap,
 * ignore list, log. Nothing is added to the IDE status bar.
 */
import { ai, commands, permissions, pro, window } from "@gratux/sdk";
import type { ExtensionContext, ProUiNode } from "@gratux/sdk";

const aiStoppers = new Set<() => void>();
function stopAllAi(): void {
  for (const stop of [...aiStoppers]) stop();
}
async function streamAi(options: Parameters<typeof ai.request>[0]): Promise<string> {
  const handle = ai.stream({ ...options, onChunk: () => {} });
  let stop = (): void => {};
  try {
    return await new Promise<string>((resolve, reject) => {
      stop = () => { void ai.cancel(handle.requestId); reject(new Error("Stopped by you")); };
      aiStoppers.add(stop);
      handle.text.then(resolve, reject);
    });
  } finally {
    aiStoppers.delete(stop);
  }
}

const POLL_MS = 2500;
const HOLD_RENEW_MS = 4 * 60 * 60 * 1000; // the hold service stops by itself after 5 hours
const MAX_LOG = 100;
const COOLDOWNS = [1 / 6, 1, 5, 15, 30, 60, 180, 720, 1440];

/** Extension permissions asked from the GUI. */
const EXT_PERMISSIONS: { id: string; label: string }[] = [
  { id: "pro.android.permissions", label: "Open Android permission screens" },
  { id: "pro.notifications.read", label: "Read notifications" },
  { id: "pro.notifications.reply", label: "Reply to notifications" },
  { id: "pro.capture.hold", label: "Keep running in background" },
  { id: "ai.request", label: "Use Gratux AI for replies" },
];

type AndroidName = "notifications.listen" | "notifications.post" | "battery";
const ANDROID_PERMISSIONS: { name: AndroidName; label: string; required: boolean }[] = [
  { name: "notifications.listen", label: "Notification access", required: true },
  { name: "notifications.post", label: "Show the background notification", required: false },
  { name: "battery", label: "Ignore battery optimisation", required: false },
];

interface Rule {
  match: string;
  reply: string;
}

interface Settings {
  ai: boolean;
  aiPrompt: string;
  aiProvider: string;
  enabled: boolean;
  message: string;
  rules: Rule[];
  cooldownMinutes: number;
  ignored: string[];
  /** "HH:MM-HH:MM" in device time, or "" for always. May cross midnight. */
  hours: string;
  personal: boolean;
  business: boolean;
}

const DEFAULTS: Settings = {
  ai: false,
  aiPrompt: "Politely say that I am busy and will reply soon. Ask what the message is about.",
  aiProvider: "",
  enabled: false,
  message: "Hi {name}, I am not available right now. I will reply as soon as I can.",
  rules: [],
  cooldownMinutes: 30,
  ignored: [],
  hours: "",
  personal: true,
  business: true,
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

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function parseEvents(output: string): NotificationEvent[] {
  const events: NotificationEvent[] = [];
  for (const line of output.replace(/\n(?=\|\d+\t)/g, "\u0001").split("\n")) {
    const f = line.split("\t");
    if (f.length < 5) continue;
    const time = Number(f[0]);
    if (!Number.isFinite(time)) continue;
    events.push({ time, key: f[1].replace(/\u0001/g, "\n"), pkg: f[2], title: f[3], text: f.slice(4).join(" ") });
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

/** "Ravi (2 messages)" -> "Ravi", so the gap and ignore list see one contact. */
function contactName(title: string): string {
  return title.replace(/\s*\(\d+\s+[^)]*\)\s*$/, "").trim();
}

function withinHours(hours: string, now: Date): boolean {
  const m = /^(\d{1,2}):(\d{2})-(\d{1,2}):(\d{2})$/.exec(hours);
  if (!m) return true;
  const start = Number(m[1]) * 60 + Number(m[2]);
  const end = Number(m[3]) * 60 + Number(m[4]);
  const t = now.getHours() * 60 + now.getMinutes();
  return start <= end ? t >= start && t < end : t >= start || t < end;
}

const isTime = (v: string): boolean => /^([01]?\d|2[0-3]):[0-5]\d$/.test(v);

export function activate(context: ExtensionContext): void {
  if (!pro || !pro.ui) {
    void window.showWarningMessage("WhatsApp Auto Reply needs a Gratux Pro build with native UI (pro.ui).");
    return;
  }
  const ui = pro.ui;

  const stored = context.globalState.get<Partial<Settings>>("settings", {}) ?? {};
  let settings: Settings = { ...DEFAULTS, ...stored };
  let history: string[] = context.globalState.get<string[]>("log", []) ?? [];

  // ---- screen state
  let tab = 0;
  let rev = 0; // part of the input ids: bumping it makes the native fields show the new values
  let message = settings.message;
  let keyword = "";
  let keywordReply = "";
  let ignoreDraft = "";
  let testDraft = "";
  let testResult = "";
  let [from, to] = settings.hours ? settings.hours.split("-") : ["22:00", "07:00"];
  let android: Partial<Record<AndroidName, boolean>> = {};
  let lastError = "";

  // ---- health (shown on the Home tab)
  let listenerWorks: boolean | undefined;
  let holdState = "not started";
  let lastCheck = 0;
  let longestPause = 0;
  let lastMessage = "No WhatsApp notification seen yet";

  // ---- engine state
  let lastSeen = Date.now();
  const lastReply = new Map<string, number>();
  let batch: NotificationEvent[] = [];
  const shown = new Map<string, string>(); // memory only, so reposts are not logged twice
  let running = true;
  let failures = 0;
  let holdStarted = 0;

  const persist = async (patch: Partial<Settings>): Promise<void> => {
    settings = { ...settings, ...patch };
    await context.globalState.update("settings", settings);
  };

  /** Refreshes the screen for background changes, but never while the user may be typing. */
  const refreshIfIdle = (): void => {
    if (tab === 0 || tab === 3) void home.update();
  };

  async function log(line: string): Promise<void> {
    history = [`${new Date().toLocaleString()}  ${line}`, ...history].slice(0, MAX_LOG);
    await context.globalState.update("log", history);
    refreshIfIdle();
  }

  /** What happened to the latest message: shown on Home and kept in the log. */
  async function outcome(contact: string, result: string): Promise<void> {
    lastMessage = `${new Date().toLocaleTimeString()}  ${contact}: ${result}`;
    await log(`${contact}: ${result}`);
  }

  async function refreshAndroid(): Promise<void> {
    if (!permissions.check("pro.android.permissions")) return;
    try {
      const list = await pro.permissions.list();
      android = {};
      for (const p of list) {
        const known = ANDROID_PERMISSIONS.find((a) => a.name === p.name);
        // Not supported on this Android version = nothing to ask.
        if (known) android[known.name] = p.granted || !p.supported;
      }
    } catch (error) {
      lastError = errorText(error);
    }
  }

  /** Permission granted does not mean Android connected the listener: ask it for something. */
  async function checkListener(): Promise<void> {
    listenerWorks = undefined;
    if (!permissions.check("pro.notifications.read") || android["notifications.listen"] !== true) return;
    try {
      const list = await pro.notifications.list({ limit: 5 });
      listenerWorks = list.length > 0;
    } catch (error) {
      listenerWorks = false;
      lastError = errorText(error);
    }
  }

  async function refreshHealth(): Promise<void> {
    lastError = "";
    await refreshAndroid();
    await checkListener();
  }

  const isReady = (): boolean =>
    permissions.check("pro.notifications.read") &&
    permissions.check("pro.notifications.reply") &&
    android["notifications.listen"] === true;

  async function grantAll(): Promise<void> {
    lastError = "";
    for (const p of EXT_PERMISSIONS) {
      if (!permissions.check(p.id)) await permissions.request(p.id);
    }
    await refreshAndroid();
    for (const p of ANDROID_PERMISSIONS) {
      if (android[p.name] === true) continue;
      try {
        await ui.requestPermissions([p.name]);
      } catch (error) {
        lastError = `${p.label}: ${errorText(error)}`;
      }
    }
    await refreshAndroid();
    await checkListener();
    await ui.toast(isReady() ? "All required permissions are on" : "Some permissions are still off");
  }

  async function setEnabled(on: boolean): Promise<void> {
    rev += 1;
    if (on) {
      await refreshHealth();
      if (!isReady()) {
        await ui.toast("First allow the required permissions");
        return;
      }
      lastSeen = Date.now();
      lastCheck = 0;
      longestPause = 0;
      failures = 0;
    }
    await persist({ enabled: on });
    if (!on) {
      holdStarted = 0;
      holdState = "stopped";
      try {
        await pro.hold.stop();
      } catch {
        /* already stopped */
      }
    }
    await log(on ? "turned on" : "turned off");
  }

  // ------------------------------------------------------------------ replying

  function pickReply(contact: string, incoming: string): string {
    const lower = incoming.toLowerCase();
    const rule = settings.rules.find((r) => lower.includes(r.match.toLowerCase()));
    return (rule ? rule.reply : settings.message).replace(/\{name\}/g, () => contact);
  }

  const chats = new Map<string, { role: "user" | "assistant"; content: string }[]>(); // memory only
  let promptDraft = settings.aiPrompt;
  let providers: { id: string; label: string }[] = [];

  async function askAi(contact: string, incoming: string, prompt: string): Promise<string> {
    const answer = await Promise.race([
      streamAi({
        provider: settings.aiProvider || undefined,
        system:
          "You answer WhatsApp messages for the phone owner. The contact is " + contact + ". " +
          "Owner's instructions: " + prompt + " " +
          "Reply in the language of the message, short. Say you are an automatic assistant if asked. " +
          "Do not invent facts, promise payments or share private details unless the instructions give them.",
        messages: [...(chats.get(contact) ?? []), { role: "user", content: incoming }],
        maxTokens: 300,
      }),
      sleep(45_000).then(() => ""),
    ]);
    const text = answer.trim().slice(0, 700);
    if (!text) throw new Error("no answer from AI");
    return text;
  }

  async function aiReply(contact: string, incoming: string): Promise<string> {
    const lower = incoming.toLowerCase();
    const hasRule = settings.rules.some((r) => lower.includes(r.match.toLowerCase()));
    if (!settings.ai || hasRule || !permissions.check("ai.request")) return pickReply(contact, incoming);
    try {
      const text = await askAi(contact, incoming, settings.aiPrompt);
      const turn = [{ role: "user" as const, content: incoming }, { role: "assistant" as const, content: text }];
      chats.set(contact, [...(chats.get(contact) ?? []), ...turn].slice(-6));
      return text;
    } catch (error) {
      if (errorText(error) === "Stopped by you") throw error;
      await log("AI failed, sending the default reply: " + errorText(error));
      return pickReply(contact, incoming);
    }
  }

  async function loadProviders(): Promise<void> {
    try {
      providers = (await ai.getProviders()).filter((p) => p.configured);
    } catch (error) {
      lastError = errorText(error);
    }
  }

  async function handle(e: NotificationEvent): Promise<void> {
    if (isSummary(e)) return;
    const contact = contactName(e.title);
    if (!contact) return;
    if (shown.get(contact) !== e.text) {
      shown.set(contact, e.text);
      await log(`message from ${contact}`);
    }
    if (settings.ignored.some((n) => n.toLowerCase() === contact.toLowerCase())) {
      return outcome(contact, "skipped, on the never-reply list");
    }
    if (!withinHours(settings.hours, new Date())) return outcome(contact, `skipped, outside ${settings.hours}`);

    const since = Date.now() - (lastReply.get(contact) ?? 0);
    if (since < settings.cooldownMinutes * 60_000) {
      // WhatsApp reposts the notification right after our reply: not worth a log line.
      if (since > 15_000) await outcome(contact, `skipped, waiting for the ${Math.round(settings.cooldownMinutes * 60)} sec gap`);
      return;
    }

    const others = batch.filter((o) => o.pkg === e.pkg && contactName(o.title) === contact).map((o) => o.key);
    let key = e.key;
    let detail = "";
    for (const candidate of new Set([e.key, ...others.reverse()])) {
      try {
        const found = (await pro.notifications.show(candidate)).output;
        if (!detail || /\(reply\)/.test(found)) { key = candidate; detail = found; }
        if (/\(reply\)/.test(found)) break;
      } catch {
        /* that notification is gone */
      }
    }
    if (/^conversation=/m.test(detail)) return outcome(contact, "skipped, looks like a group chat");
    if (!/\(reply\)/.test(detail)) return outcome(contact, "skipped, the notification has no reply button");

    // Set before sending: the repost must not trigger another reply.
    lastReply.set(contact, Date.now());
    try {
      await pro.notifications.reply(key, await aiReply(contact, e.text));
      await outcome(contact, "replied");
    } catch (error) {
      lastReply.delete(contact);
      await outcome(contact, `reply failed: ${errorText(error)}`);
    }
  }

  async function keepAlive(): Promise<void> {
    if (!permissions.check("pro.capture.hold")) {
      holdState = "permission off";
      return;
    }
    if (holdStarted && Date.now() - holdStarted < HOLD_RENEW_MS) return;
    holdStarted = Date.now(); // also on failure: do not retry every poll
    try {
      await pro.hold.start("datasync");
      holdState = "running";
    } catch (error) {
      holdState = "failed";
      await log(`background service did not start: ${errorText(error)}`);
    }
  }

  async function poll(): Promise<void> {
    const now = Date.now();
    if (lastCheck) longestPause = Math.max(longestPause, now - lastCheck);
    lastCheck = now;

    const result = await pro.notifications.events({ limit: 60 });
    const wanted = new Set<string>();
    if (settings.personal) wanted.add("com.whatsapp");
    if (settings.business) wanted.add("com.whatsapp.w4b");
    batch = parseEvents(result.output).filter((e) => wanted.has(e.pkg));
    const fresh = batch.filter((e) => e.time > lastSeen);
    if (fresh.length === 0) return;
    listenerWorks = true;
    lastSeen = Math.max(lastSeen, ...fresh.map((e) => e.time));
    const newest = new Map<string, NotificationEvent>();
    for (const e of fresh) newest.set(contactName(e.title), e);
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
        if (failures === 3) {
          lastError = errorText(error);
          await log(`cannot read notifications: ${lastError}`);
        }
        await sleep(Math.min(30_000, failures * 5_000));
      }
    }
  }

  // ------------------------------------------------------------------ screen

  const page = (...children: (ProUiNode | null | ProUiNode[])[]): ProUiNode =>
    ui.Column({ padding: 16, spacing: 12, fillMaxWidth: true, scroll: true }, ...children);

  const card = (...children: (ProUiNode | null | ProUiNode[])[]): ProUiNode =>
    ui.Card({ fillMaxWidth: true, contentPadding: 14, spacing: 8 }, ...children);

  const statusRow = (label: string, on: boolean | undefined): ProUiNode =>
    ui.Row(
      { spacing: 8, fillMaxWidth: true },
      ui.Icon(on ? "check" : "warning", { color: on ? "#2E7D32" : "#C62828" }),
      ui.Text(label),
    );

  function healthCard(): ProUiNode {
    const ago = lastCheck ? `${Math.round((Date.now() - lastCheck) / 1000)} s ago` : "not yet";
    return card(
      ui.Text("Is it working?", { style: "title" }),
      statusRow(listenerWorks ? "Notification listener is connected" : "Notification listener not confirmed", listenerWorks),
      listenerWorks === false
        ? ui.Text("Turn Notification access for Gratux Pro off and on again, then tap Refresh.", { style: "caption" })
        : null,
      statusRow(`Background service: ${holdState}`, holdState === "running"),
      ui.Text(`Last check: ${ago}. Longest pause between checks: ${Math.round(longestPause / 1000)} s.`, { style: "caption" }),
      ui.Text(lastMessage),
      ui.Button("Reset reply gap (for testing)", () => {
        lastReply.clear();
      }, { variant: "outlined" }),
      ui.Text("Keep Gratux Pro in recent apps. If you swipe it away, replies stop.", { style: "caption" }),
    );
  }

  function homePage(): ProUiNode {
    const ready = isReady();
    return page(
      card(
        ui.Text(settings.enabled ? "Auto reply is ON" : "Auto reply is OFF", { style: "title" }),
        ui.Switch({
          id: `enabled-${rev}`,
          label: "Reply automatically",
          checked: settings.enabled,
          onChange: (on) => setEnabled(on),
        }),
        lastError ? ui.Text(lastError, { style: "caption", color: "#C62828" }) : null,
        ui.Button("Refresh", () => refreshHealth(), { variant: "text", icon: "refresh" }),
      ),
      healthCard(),
      card(
        ui.Text("Permissions", { style: "title" }),
        EXT_PERMISSIONS.map((p) => statusRow(p.label, permissions.check(p.id))),
        ANDROID_PERMISSIONS.map((p) => statusRow(p.required ? p.label : `${p.label} (optional)`, android[p.name])),
        ui.Button(ready ? "Check / allow again" : "Allow all permissions", () => grantAll(), { icon: "lock", fillMaxWidth: true }),
        ui.Text("If Notification access is greyed out: App info > menu > Allow restricted settings.", { style: "caption" }),
      ),
    );
  }

  function repliesPage(): ProUiNode {
    return page(
      card(
        ui.Text("Gratux AI", { style: "title" }),
        ui.Button("Stop AI", () => stopAllAi(), { variant: "outlined" }),
        ui.Switch({ id: "ai", label: "Reply with Gratux AI", checked: settings.ai, onChange: async (on) => {
          if (on && !permissions.check("ai.request") && !(await permissions.request("ai.request"))) return;
          if (on) await loadProviders();
          await persist({ ai: on });
        } }),
        ui.Dropdown({
          id: "ai-provider",
          options: ["App default", ...providers.map((p) => p.label)],
          selected: providers.findIndex((p) => p.id === settings.aiProvider) + 1,
          onChange: (i) => persist({ aiProvider: i ? providers[i - 1].id : "" }),
        }),
        ui.Button("Load AI providers", () => loadProviders(), { variant: "text" }),
        ui.TextField({ id: "ai-prompt", value: promptDraft, label: "What should AI tell people?", singleLine: false, fillMaxWidth: true, onChange: (v) => { promptDraft = v; } }),
        ui.Button("Save prompt", async () => {
          if (!promptDraft.trim()) return ui.toast("Prompt cannot be empty");
          await persist({ aiPrompt: promptDraft.trim() });
          chats.clear();
          await ui.toast("Saved");
        }, { icon: "save" }),
        ui.Button("Test AI with the test message below", async () => {
          if (!permissions.check("ai.request") && !(await permissions.request("ai.request"))) return;
          try {
            testResult = await askAi("Ravi", testDraft || "Hello", promptDraft);
          } catch (error) {
            testResult = "AI error: " + errorText(error);
          }
        }, { variant: "outlined" }),
      ),
      card(
        ui.Text("Default reply", { style: "title" }),
        ui.TextField({
          id: `message-${rev}`,
          value: message,
          label: "{name} = contact name",
          singleLine: false,
          fillMaxWidth: true,
          onChange: (v) => { message = v; },
        }),
        ui.Button("Save reply", async () => {
          if (!message.trim()) return ui.toast("Reply cannot be empty");
          await persist({ message: message.trim() });
          await ui.toast("Saved");
        }, { icon: "save" }),
      ),
      card(
        ui.Text("Keyword rules", { style: "title" }),
        settings.rules.length === 0 ? ui.Text("No rules yet", { style: "caption" }) : null,
        settings.rules.map((rule, index) =>
          ui.Row(
            { fillMaxWidth: true, spacing: 8 },
            ui.Box({ weight: 1 }, ui.Text(`"${rule.match}" → ${rule.reply}`)),
            ui.IconButton("delete", async () => {
              await persist({ rules: settings.rules.filter((_, i) => i !== index) });
            }, { alt: `Delete rule ${rule.match}` }),
          ),
        ),
        ui.TextField({ id: `kw-${rev}`, value: keyword, label: "If message contains", fillMaxWidth: true, onChange: (v) => { keyword = v; } }),
        ui.TextField({ id: `kwr-${rev}`, value: keywordReply, label: "Then reply", fillMaxWidth: true, onChange: (v) => { keywordReply = v; } }),
        ui.Button("Add rule", async () => {
          if (!keyword.trim() || !keywordReply.trim()) return ui.toast("Fill both boxes");
          await persist({ rules: [...settings.rules, { match: keyword.trim(), reply: keywordReply.trim() }] });
          keyword = "";
          keywordReply = "";
          rev += 1;
        }, { icon: "add" }),
      ),
      card(
        ui.Text("Test (nothing is sent)", { style: "title" }),
        ui.TextField({ id: `test-${rev}`, value: testDraft, label: "Incoming message", fillMaxWidth: true, onChange: (v) => { testDraft = v; } }),
        ui.Button("Show reply", () => { testResult = pickReply("Ravi", testDraft); }, { variant: "outlined" }),
        testResult ? ui.Text(testResult) : null,
      ),
    );
  }

  function settingsPage(): ProUiNode {
    const choices = COOLDOWNS.includes(settings.cooldownMinutes)
      ? COOLDOWNS
      : [...COOLDOWNS, settings.cooldownMinutes].sort((a, b) => a - b);
    return page(
      card(
        ui.Text("Apps", { style: "title" }),
        ui.Switch({ id: "personal", label: "WhatsApp", checked: settings.personal, onChange: (on) => persist({ personal: on }) }),
        ui.Switch({ id: "business", label: "WhatsApp Business", checked: settings.business, onChange: (on) => persist({ business: on }) }),
        ui.Text("Group chats are never answered.", { style: "caption" }),
      ),
      card(
        ui.Text("Gap between replies to one contact", { style: "title" }),
        ui.Dropdown({
          id: "cooldown",
          options: choices.map((m) => (m < 1 ? "10 sec" : m < 60 ? `${m} min` : `${m / 60} hour`)),
          selected: choices.indexOf(settings.cooldownMinutes),
          onChange: (i) => persist({ cooldownMinutes: choices[i] }),
        }),
      ),
      card(
        ui.Text("Active hours", { style: "title" }),
        ui.Text(settings.hours ? `Replies only ${settings.hours}` : "Replies at any time", { style: "caption" }),
        ui.Row(
          { spacing: 8, fillMaxWidth: true },
          ui.TextField({ id: `from-${rev}`, value: from, label: "From (HH:MM)", weight: 1, onChange: (v) => { from = v; } }),
          ui.TextField({ id: `to-${rev}`, value: to, label: "To (HH:MM)", weight: 1, onChange: (v) => { to = v; } }),
        ),
        ui.Row(
          { spacing: 8 },
          ui.Button("Save hours", async () => {
            if (!isTime(from.trim()) || !isTime(to.trim())) return ui.toast("Use 24 hour time, like 22:00");
            await persist({ hours: `${from.trim()}-${to.trim()}` });
          }),
          ui.Button("Any time", () => persist({ hours: "" }), { variant: "outlined" }),
        ),
      ),
      card(
        ui.Text("Never reply to", { style: "title" }),
        settings.ignored.map((name, index) =>
          ui.Row(
            { fillMaxWidth: true, spacing: 8 },
            ui.Box({ weight: 1 }, ui.Text(name)),
            ui.IconButton("close", () => persist({ ignored: settings.ignored.filter((_, i) => i !== index) }), { alt: `Remove ${name}` }),
          ),
        ),
        ui.TextField({ id: `ignore-${rev}`, value: ignoreDraft, label: "Contact name as WhatsApp shows it", fillMaxWidth: true, onChange: (v) => { ignoreDraft = v; } }),
        ui.Button("Add contact", async () => {
          if (!ignoreDraft.trim()) return;
          await persist({ ignored: [...settings.ignored, ignoreDraft.trim()] });
          ignoreDraft = "";
          rev += 1;
        }, { icon: "add" }),
      ),
    );
  }

  function logPage(): ProUiNode {
    return page(
      ui.Text("Only names, times and results are kept, never message text.", { style: "caption" }),
      ui.Button("Clear log", async () => {
        history = [];
        await context.globalState.update("log", history);
      }, { variant: "outlined", icon: "delete" }),
      history.length === 0 ? ui.Text("Nothing yet") : history.map((line) => ui.Text(line, { style: "caption" })),
    );
  }

  const home = ui.screen({
    id: "home",
    title: "WhatsApp Auto Reply",
    render: () =>
      ui.Tabs(
        {
          tabs: ["Home", "Replies", "Settings", "Log"],
          selected: tab,
          fillMaxSize: true,
          onChange: (i) => { tab = i; },
        },
        homePage(),
        repliesPage(),
        settingsPage(),
        logPage(),
      ),
  });

  context.subscriptions.push(
    commands.registerCommand("whatsappAutoReply.open", async () => {
      if (!permissions.check("pro.ui") && !(await permissions.request("pro.ui"))) return;
      await refreshHealth();
      await home.show();
    }),
    commands.registerCommand("whatsappAutoReply.toggle", async () => {
      if (!permissions.check("pro.ui") && !(await permissions.request("pro.ui"))) return;
      await setEnabled(!settings.enabled);
      await ui.toast(`Auto reply is ${settings.enabled ? "ON" : "OFF"}`);
      await home.update();
    }),
    { dispose: () => { running = false; } },
  );

  void loop();
}

export function deactivate(): void {
  // The host disposes context.subscriptions and closes the native screen.
}
