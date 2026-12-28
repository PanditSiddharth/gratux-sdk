import { commands, window, type ExtensionContext, type ThemeColors } from "@gratux/sdk";

interface Theme {
  name: string;
  colors: ThemeColors;
}

const BUILT_IN: Theme[] = [
  { name: "Midnight Blue", colors: { background: "#0f172a", foreground: "#e2e8f0", gutter: "#0b1222", accent: "#1e293b" } },
  { name: "Forest", colors: { background: "#14231c", foreground: "#d7e8dc", gutter: "#101c16", accent: "#1f362a" } },
  { name: "Plum", colors: { background: "#231a2e", foreground: "#eadcf5", gutter: "#1b1424", accent: "#352847" } },
  { name: "Paper Light", colors: { background: "#fafafa", foreground: "#1f2328", gutter: "#eeeeee", accent: "#e4ecf7" } },
  { name: "GitHub Light", colors: { background: "#ffffff", foreground: "#1f2328", gutter: "#f6f8fa", accent: "#ddf4ff" } },
  { name: "Catppuccin Latte", colors: { background: "#eff1f5", foreground: "#4c4f69", gutter: "#e6e9ef", accent: "#dce0e8" } },
  { name: "AMOLED Black", colors: { background: "#000000", foreground: "#e6e6e6", gutter: "#000000", accent: "#161616" } },
];

const FIELDS: [keyof ThemeColors, string][] = [
  ["background", "Background colour"],
  ["foreground", "Text colour"],
  ["gutter", "Line number bar colour"],
  ["accent", "Current line colour"],
];

const KEY = "customThemes";

export function activate(context: ExtensionContext): void {
  const custom = (): Theme[] => context.globalState.get<Theme[]>(KEY, []) ?? [];

  async function apply(theme: Theme | null): Promise<void> {
    try {
      const done = await commands.executeCommand("gratux.setTheme", theme);
      if (done === false) throw new Error("rejected");
      await window.showInformationMessage(theme ? `Theme applied: ${theme.name}` : "Default theme restored");
    } catch {
      await window.showErrorMessage("Could not apply the theme. Update Gratux to the latest version.");
    }
  }

  async function choose(): Promise<void> {
    const items = [
      ...BUILT_IN.map((theme) => ({ label: theme.name, description: "Included" })),
      ...custom().map((theme) => ({ label: theme.name, description: "Custom" })),
    ];
    const picked = await window.showQuickPick(items, { title: "Choose a theme" });
    const theme = [...BUILT_IN, ...custom()].find((item) => item.name === picked?.label);
    if (theme) await apply(theme);
  }

  /** Asks until the answer is a #rrggbb colour; undefined when the user cancels. */
  async function askColor(title: string, start: string): Promise<string | undefined> {
    let value = start;
    for (;;) {
      const answer = await window.showInputBox({ title, prompt: "Hex colour such as #1e1e1e", value });
      if (answer === undefined) return undefined;
      value = answer.trim();
      if (/^#[0-9a-fA-F]{6}$/.test(value)) return value.toLowerCase();
      await window.showErrorMessage("Type # followed by 6 characters (0-9, a-f).");
    }
  }

  async function create(): Promise<void> {
    const name = (await window.showInputBox({ title: "Name your theme", placeHolder: "My theme" }))?.trim();
    if (!name) return;
    if (BUILT_IN.some((theme) => theme.name === name)) {
      await window.showErrorMessage("That name belongs to an included theme. Pick another name.");
      return;
    }

    // Editing an existing custom theme starts from its own colours, otherwise from a chosen theme.
    let start = custom().find((theme) => theme.name === name)?.colors;
    if (!start) {
      const base = await window.showQuickPick(
        BUILT_IN.map((theme) => theme.name),
        { title: "Start from which theme?" },
      );
      start = BUILT_IN.find((theme) => theme.name === base)?.colors;
      if (!start) return;
    }

    const colors: ThemeColors = { ...start };
    for (const [key, label] of FIELDS) {
      const color = await askColor(label, colors[key]);
      if (!color) return;
      colors[key] = color;
    }

    const theme: Theme = { name, colors };
    await context.globalState.update(KEY, [...custom().filter((item) => item.name !== name), theme]);
    await apply(theme);
  }

  async function remove(): Promise<void> {
    if (custom().length === 0) {
      await window.showInformationMessage("You have no custom themes yet.");
      return;
    }
    const picked = await window.showQuickPick(
      custom().map((theme) => theme.name),
      { title: "Delete which custom theme?" },
    );
    if (!picked) return;
    await context.globalState.update(KEY, custom().filter((theme) => theme.name !== picked));
    await window.showInformationMessage(`Deleted ${picked}. Choose another theme if it was in use.`);
  }

  context.subscriptions.push(
    commands.registerCommand("themes.choose", choose),
    commands.registerCommand("themes.create", create),
    commands.registerCommand("themes.delete", remove),
    commands.registerCommand("themes.reset", () => apply(null)),
  );
}
