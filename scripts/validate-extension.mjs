/**
 * Validates an unpacked Gratux extension folder.
 *
 *   node scripts/validate-extension.mjs [path]
 *
 * Checks the manifest fields the Android runtime enforces (id, version,
 * publisher, SDK range, permissions, contributions) plus the entry file and
 * package layout. Exit code 1 means the package would be rejected on install.
 */
import { existsSync } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { join, resolve } from "node:path";

const KNOWN_PERMISSIONS = new Set([
  "editor.read",
  "editor.write",
  "editor.decorations",
  "terminal.execute",
  "terminal.read",
  "filesystem.read",
  "filesystem.write",
  "filesystem.unrestricted",
  "workspace.read",
  "workspace.write",
  "network.request",
  "network.websocket",
  "ui.panel",
  "ui.sidebar",
  "ui.statusbar",
  "ui.notifications",
  "android.notifications",
  "android.documents",
  "android.clipboard",
  "android.share",
  "android.openUrl",
  "ai.request",
  "config.write",
  "storage.secret",
  "commands.register",
  "languages.register",
  "lsp.register",
]);

const ID = /^[a-z0-9][a-z0-9-]*(\.[a-z0-9][a-z0-9-]*)+$/;
const SEMVER = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;
const SDK_RANGE = /^(\^|~|>=|<=|>|<)?\d+\.\d+\.\d+$|^\*$/;

const root = resolve(process.argv[2] ?? ".");
const manifestPath = join(root, "gratux.json");
const errors = [];
const warnings = [];

if (!existsSync(manifestPath)) {
  console.error(`✖ ${manifestPath} not found`);
  process.exit(1);
}

let manifest;
try {
  manifest = JSON.parse(await readFile(manifestPath, "utf8"));
} catch (error) {
  console.error(`✖ gratux.json is not valid JSON: ${error.message}`);
  process.exit(1);
}

if ((manifest.schemaVersion ?? 1) > 1) errors.push(`schemaVersion ${manifest.schemaVersion} is newer than supported`);
if (!ID.test(manifest.id ?? "")) errors.push("id must be publisher.name (lowercase letters, digits, '-' and '.')");
if (!manifest.name) errors.push("name is required");
if (!SEMVER.test(manifest.version ?? "")) errors.push("version must be semver (x.y.z)");
if (!manifest.publisher) errors.push("publisher is required");
if (!["typescript", "javascript", "declarative", undefined].includes(manifest.type)) {
  errors.push("type must be typescript, javascript or declarative");
}
if (!manifest.engines?.gratux) warnings.push("engines.gratux is missing; compatibility is not enforced");
else if (!SDK_RANGE.test(manifest.engines.gratux)) warnings.push(`engines.gratux '${manifest.engines.gratux}' is not a simple range`);
for (const permission of manifest.permissions ?? []) {
  if (!KNOWN_PERMISSIONS.has(permission)) errors.push(`unknown permission '${permission}'`);
}

const type = manifest.type ?? "typescript";
if (type !== "declarative") {
  const main = manifest.main ?? "dist/extension.js";
  if (main.includes("..")) errors.push("main must stay inside the extension folder");
  const entry = join(root, main);
  if (!existsSync(entry) || !(await stat(entry)).isFile()) errors.push(`entry point '${main}' is missing`);
}

const contributes = manifest.contributes ?? {};
const commandIds = new Set();
for (const [index, command] of (contributes.commands ?? []).entries()) {
  if (!command.id) errors.push(`contributes.commands[${index}].id is required`);
  else if (commandIds.has(command.id)) errors.push(`duplicate command id '${command.id}'`);
  else commandIds.add(command.id);
}
for (const [index, view] of (contributes.views ?? []).entries()) {
  if (!view.id) errors.push(`contributes.views[${index}].id is required`);
  if (!view.title) errors.push(`contributes.views[${index}].title is required`);
}
for (const [index, opener] of (contributes.fileOpeners ?? []).entries()) {
  if (!opener.command) errors.push(`contributes.fileOpeners[${index}].command is required`);
  else if (!commandIds.has(opener.command)) {
    errors.push(`contributes.fileOpeners[${index}] references undeclared command '${opener.command}'`);
  }
  if (!Array.isArray(opener.extensions) || opener.extensions.length === 0) {
    errors.push(`contributes.fileOpeners[${index}].extensions must contain a file extension`);
  } else if (opener.extensions.some((extension) => !/^[a-z0-9]+$/i.test(String(extension).trim().replace(/^\./, "")))) {
    errors.push(`contributes.fileOpeners[${index}].extensions contains an invalid extension`);
  }
}

if (errors.length === 0) {
  console.log(`✔ ${manifest.id} ${manifest.version} — ${manifest.name}`);
  console.log(`  type: ${type}, entry: ${manifest.main ?? "dist/extension.js"}`);
  console.log(`  permissions: ${(manifest.permissions ?? []).join(", ") || "none"}`);
  console.log(`  commands: ${(contributes.commands ?? []).length}, views: ${(contributes.views ?? []).length}`);
}
for (const warning of warnings) console.log(`  ! ${warning}`);
for (const error of errors) console.error(`  ✖ ${error}`);
process.exit(errors.length ? 1 : 0);
