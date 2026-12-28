/**
 * WhatsApp Send: one message to one number, only when the user taps a button (now, or 10 seconds later).
 * Opens WhatsApp's click-to-chat link (which only fills the text box), then presses Send with the
 * Pro Accessibility service. No lists, loops or repeating schedules on purpose.
 */
import { commands, permissions, pro, window } from "@gratux/sdk";
import type { ExtensionContext } from "@gratux/sdk";

const DELAY_MS = 10_000;

export function activate(context: ExtensionContext): void {
  if (!pro || !pro.ui || !pro.intent || !pro.access) {
    void window.showWarningMessage("WhatsApp Send needs a Gratux Pro build with pro.ui, pro.intent and pro.access.");
    return;
  }
  const ui = pro.ui;

  let number = "91";
  let message = "";
  let business = false;
  let busy = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let status = "Ready";

  const allow = async (id: string): Promise<boolean> => permissions.check(id) || (await permissions.request(id));

  const step = async (text: string): Promise<void> => {
    status = text;
    await screen.update();
  };

  async function deliver(digits: string, text: string, app: string): Promise<void> {
    let at = "opening WhatsApp";
    try {
      await step("Sending...");
      await pro.intent.view(`https://wa.me/${digits}?text=${encodeURIComponent(text)}`, "--pkg", app);
      at = "waiting for WhatsApp (is Accessibility on? did Android block opening from background?)";
      await pro.access.waitApp(app, 15);
      at = "finding the Send button (is the number on WhatsApp?)";
      await pro.access.wait("id=send", 15);
      at = "tapping Send";
      await pro.access.click("id=send");
      await step("Send tapped. Check the chat for the tick.");
    } catch (error) {
      await step(`Failed while ${at}: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      busy = false;
    }
  }

  async function send(delayMs: number): Promise<void> {
    if (busy) return ui.toast("A message is already in progress");
    const digits = number.replace(/\D/g, "");
    const text = message.trim();
    if (digits.length < 11 || digits.length > 15) return ui.toast("Number with country code, e.g. 91XXXXXXXXXX");
    if (!text) return ui.toast("Type a message");
    const app = business ? "com.whatsapp.w4b" : "com.whatsapp";
    busy = true;
    try {
      // Ask everything now, while the screen is in front: a dialog 10 seconds later may never be seen.
      if (!(await allow("pro.intent")) || !(await allow("pro.access"))) {
        busy = false;
        return step("Extension permission denied");
      }
      if (!delayMs) return await deliver(digits, text, app);
      timer = setTimeout(() => {
        timer = undefined;
        void deliver(digits, text, app);
      }, delayMs);
      await step("Will send in 10 seconds. Keep the phone unlocked.");
    } catch (error) {
      busy = false;
      await step(`Failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  async function cancel(): Promise<void> {
    if (timer === undefined) return ui.toast("Nothing to cancel");
    clearTimeout(timer);
    timer = undefined;
    busy = false;
    await step("Cancelled");
  }

  const screen = ui.screen({
    id: "send",
    title: "WhatsApp Send",
    render: () =>
      ui.Column(
        { padding: 16, spacing: 12, fillMaxWidth: true, scroll: true },
        ui.TextField({ id: "number", value: number, label: "Number with country code", fillMaxWidth: true, onChange: (v) => { number = v; } }),
        ui.TextField({ id: "message", value: message, label: "Message", singleLine: false, fillMaxWidth: true, onChange: (v) => { message = v; } }),
        ui.Switch({ id: "business", label: "Use WhatsApp Business", checked: business, onChange: (on) => { business = on; } }),
        ui.Button("Send now", () => send(0), { icon: "share", fillMaxWidth: true }),
        ui.Button("Send after 10 seconds", () => send(DELAY_MS), { fillMaxWidth: true }),
        ui.Button("Cancel delayed send", () => cancel(), { variant: "outlined" }),
        ui.Button("Accessibility settings", async () => {
          if (await allow("pro.intent")) await pro.intent.settings("accessibility");
        }, { variant: "text" }),
        ui.Text(status),
      ),
  });

  context.subscriptions.push(
    commands.registerCommand("whatsappSend.open", async () => {
      if (!(await allow("pro.ui"))) return;
      await screen.show();
    }),
    { dispose: () => { if (timer !== undefined) clearTimeout(timer); } },
  );
}

export function deactivate(): void {}
