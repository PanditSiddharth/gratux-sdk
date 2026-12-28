/**
 * Ids of the commands built into the Gratux app. Run them with
 * `commands.executeCommand(id, ...args)`.
 *
 * This is a type only: the ids are plain strings at runtime, so nothing here is bundled.
 * Commands marked "(arg)" take one argument.
 */
export type BuiltinCommandId =
  // files and editor
  | "gratux.save"
  | "gratux.run"
  | "gratux.openFile" // (arg) absolute path
  | "gratux.toggleExplorer"
  | "gratux.setFontSize" // (arg) editor font size, 8-32
  | "gratux.setTheme" // (arg) ThemeContribution (see ThemeColors); no arg = default
  // terminal and preview
  | "gratux.newTerminal"
  | "gratux.toggleTerminal"
  | "gratux.togglePreview"
  | "gratux.openPreview" // (arg) optional address, e.g. "3000" or "https://..."
  | "gratux.setPreviewUrl" // (arg) address
  | "gratux.closePreview"
  // panels and menus
  | "gratux.showExtensions"
  | "gratux.showPackages"
  | "gratux.showGit"
  | "gratux.showLanguageServers"
  | "gratux.showMenu"
  | "gratux.toggleQuickBar"
  | "gratux.commandPalette"
  // AI
  | "gratux.ai.chat"
  | "gratux.ai.agent"
  // SSH
  | "gratux.sshConnect"
  | "gratux.sshMenu"
  | "gratux.sshDisconnect";
