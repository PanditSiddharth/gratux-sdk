import { commands, window } from "@gratux/sdk";

export function activate(): void {
  commands.registerCommand("helloGratux.run", () =>
    window.showInformationMessage("Hello from a Gratux extension!"),
  );
}
