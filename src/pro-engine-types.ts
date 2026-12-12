/**
 * Gratux Pro Kotlin engine: shared constants, types and small helpers.
 *
 * The engine runs Kotlin scripts inside the Gratux Pro app (Gratux Pro only, never the Play edition).
 * The Kotlin side is the authority (probuilder/overlay/.../com/gtxpro/engine/*.kt). Everything here is a
 * mirror for tools, validators and documentation, so keep it in sync with `ProEngineApi.VERSION`.
 *
 * A script is Kotlin text. It runs with the privileges of the app, after the user approved that exact
 * source (SHA-256) in a dialog. Extensions do NOT start engine scripts; the user does, with the
 * `pro engine ...` CLI or by enabling an engine module.
 */

/**
 * Extension permission ids of the engine. Keep in sync with ProCore.kt (ProPermissions).
 * They are declared by the app, but no `gratux.pro.*` method uses them yet: the engine is started by the user.
 */
export const PRO_ENGINE_PERMISSIONS = {
  engineRun: "pro.engine.run",
  engineManage: "pro.engine.manage",
} as const;

export type ProEnginePermissionId = (typeof PRO_ENGINE_PERMISSIONS)[keyof typeof PRO_ENGINE_PERMISSIONS];

/** Must equal `ProEngineApi.VERSION` in ProEngineApi.kt. */
export const ENGINE_API_VERSION = 2;

export const ENGINE_DEFAULT_TIMEOUT_SECONDS = 120;
export const ENGINE_MAX_TIMEOUT_SECONDS = 900;
export const ENGINE_MAX_SOURCE_BYTES = 256 * 1024;

/** Module folder names (`pro engine modules install <folder>` uses module.json `name`). */
export const ENGINE_MODULE_NAME_PATTERN = /^[a-z0-9][a-z0-9-]{0,40}$/;

/** Same detection as the engine: a class that implements ProScript means "class mode". */
const CLASS_MODE =
  /^\s*(?:(?:public|internal|open|final)\s+)*class\s+(\w+)[^{\n]*:\s*[^{\n]*\bProScript\b/m;

export type EngineScriptMode = "class" | "body";

/** What the engine will do with a source: run your class, or wrap your statements in a class. */
export function detectEngineScriptMode(source: string): EngineScriptMode {
  return CLASS_MODE.test(source.replace(/\r\n/g, "\n")) ? "class" : "body";
}

/** Quick pre-check before sending a source to the engine. Returns problems, empty when fine. */
export function checkEngineSource(source: string): string[] {
  const problems: string[] = [];
  if (!source.trim()) problems.push("the script is empty");
  const bytes = new TextEncoder().encode(source).length;
  if (bytes > ENGINE_MAX_SOURCE_BYTES) {
    problems.push(`the script is larger than ${ENGINE_MAX_SOURCE_BYTES / 1024} KB`);
  }
  return problems;
}

/** `module.json` of an engine module (folder with module.json and one Kotlin entry file). */
export interface ProEngineModuleManifest {
  /** Lowercase letters, digits and "-", at most 41 characters. */
  name: string;
  version?: string;
  description?: string;
  /** Kotlin entry file inside the module folder, for example "main.kt". */
  entry: string;
}

/** Pre-check of a parsed module.json. The app validates again when the module is installed. */
export function validateEngineModuleManifest(value: unknown): string[] {
  const errors: string[] = [];
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return ["module.json must be a JSON object"];
  }
  const m = value as Record<string, unknown>;
  if (typeof m.name !== "string" || !ENGINE_MODULE_NAME_PATTERN.test(m.name)) {
    errors.push('"name" must match ^[a-z0-9][a-z0-9-]{0,40}$');
  }
  if (typeof m.entry !== "string" || !m.entry.endsWith(".kt")) {
    errors.push('"entry" must be the name of a .kt file');
  } else if (m.entry.startsWith("/") || m.entry.split(/[\\/]/).includes("..")) {
    errors.push('"entry" must stay inside the module folder');
  }
  for (const key of ["version", "description"] as const) {
    if (m[key] !== undefined && typeof m[key] !== "string") errors.push(`"${key}" must be a string`);
  }
  return errors;
}

/** Result of `ctx.sh(...)` inside a script. */
export interface ProEngineShResult {
  exitCode: number;
  stdout: string;
  stderr: string;
  ok: boolean;
}

/** What the user decides in the consent dialog. */
export type ProEngineConsentChoice = "run-once" | "always-allow-exact-script" | "deny";

/** Members of `ProEngineContext` (the implicit receiver in body mode). Kotlin names, for documentation. */
export const ENGINE_CONTEXT_MEMBERS: readonly { name: string; description: string }[] = [
  { name: "context: Context", description: "Application context of Gratux Pro; any Android API the app may use." },
  { name: "scriptName: String", description: "File name of the script, or \"inline\"." },
  { name: "args: List<String>", description: "Command line arguments after the file name." },
  { name: "dataDir: File", description: "Private folder of this script; survives between runs." },
  { name: "home: File", description: "Home folder of the Gratux Linux environment." },
  { name: "log(message: Any?)", description: "Add a line to the output printed by `pro engine run`." },
  { name: "toast(message: String)", description: "Show an Android toast." },
  { name: "runOnUiThread(block: Runnable)", description: "Run something on the main thread (asynchronous)." },
  { name: "startActivity(intent: Intent)", description: "Start an activity (NEW_TASK is added)." },
  { name: "sh(command: String): ShResult", description: "Run bash in the Gratux Linux environment, 60 s limit." },
  { name: "sh(command: String, timeoutSeconds: Int): ShResult", description: "Same, with your own limit." },
  { name: "cli(vararg args: String): String", description: "Run a Pro CLI command, for example cli(\"device\"). Throws on failure." },
  { name: "requestAndroidPermissions(vararg names: String): Boolean", description: "Ask Android for permissions by Pro name; true when all are granted." },
];

/** The `pro engine ...` command line. */
export const ENGINE_CLI_COMMANDS: readonly { usage: string; description: string }[] = [
  { usage: "pro engine status", description: "Toolchain, cache, trusted scripts, modules." },
  { usage: "pro engine run <file.kt> [args...]", description: "Compile (cached) and run a Kotlin script." },
  { usage: "pro engine eval '<kotlin code>'", description: "Run a snippet." },
  { usage: "pro engine compile <file.kt>", description: "Compile only; nothing runs and no approval is needed." },
  { usage: "pro engine example", description: "Copy the example scripts to ~/engine-examples." },
  { usage: "pro engine trust list", description: "Scripts you chose \"Always allow\" for." },
  { usage: "pro engine trust revoke <sha-prefix|all>", description: "Take an approval back." },
  { usage: "pro engine modules list", description: "Installed engine modules." },
  { usage: "pro engine modules install <folder>", description: "Install a folder with module.json and a Kotlin entry file." },
  { usage: "pro engine modules run <name> [args...]", description: "Run a module's entry file." },
  { usage: "pro engine modules enable <name>", description: "Start it on every app launch (needs \"Always allow\" first)." },
  { usage: "pro engine modules disable <name>", description: "Stop starting it at launch." },
  { usage: "pro engine modules remove <name>", description: "Delete the module." },
  { usage: "pro engine clean", description: "Delete compiled scripts and the API jar." },
  { usage: "gratux-engine-setup", description: "One time: install JDK, Kotlin compiler, dexer (and android.jar if not bundled)." },
];
