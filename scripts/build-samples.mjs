/**
 * Builds the bundled sample extensions.
 *
 * For every folder in `samples/`:
 *   1. bundles `src/extension.ts` with esbuild (the SDK stays external),
 *   2. packs `gratux.json` + `dist/extension.js` (+ README/LICENSE) into a
 *      `.gxpkg` zip,
 *   3. writes the package to `app/src/main/assets/extensions/`,
 *   4. records its SHA-256 in `app/src/main/assets/extensions/registry.json`.
 *
 * Run with `npm run build:assets` from `sdk/`.
 */
import { build } from "esbuild";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createZip } from "./lib/zip.mjs";
import { findGratuxAppAssets } from "./lib/app-assets.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const sdkRoot = resolve(here, "..");
const samplesRoot = join(sdkRoot, "samples");
const appAssets = join(findGratuxAppAssets(sdkRoot), "extensions");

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

const ID_PATTERN = /^[a-z0-9][a-z0-9-]*(\.[a-z0-9][a-z0-9-]*)+$/;
const VERSION_PATTERN = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;

function validate(manifest, folder) {
  const problems = [];
  if (!ID_PATTERN.test(manifest.id ?? "")) problems.push(`id '${manifest.id}' is not publisher.name`);
  if (!manifest.name) problems.push("name is required");
  if (!VERSION_PATTERN.test(manifest.version ?? "")) problems.push(`version '${manifest.version}' is not semver`);
  if (!manifest.publisher) problems.push("publisher is required");
  if (!manifest.main) problems.push("main is required for code extensions");
  if (!manifest.engines?.gratux) problems.push("engines.gratux is missing");
  for (const permission of manifest.permissions ?? []) {
    if (!KNOWN_PERMISSIONS.has(permission)) problems.push(`unknown permission '${permission}'`);
  }
  if (problems.length) {
    throw new Error(`${folder}: ${problems.join("; ")}`);
  }
}

async function buildSample(folder) {
  const directory = join(samplesRoot, folder);
  const manifestPath = join(directory, "gratux.json");
  if (!existsSync(manifestPath)) return null;
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  validate(manifest, folder);

  const result = await build({
    entryPoints: [join(directory, "src", "extension.ts")],
    bundle: true,
    write: false,
    format: "cjs",
    platform: "neutral",
    target: "es2020",
    external: ["@gratux/sdk", "gratux"],
    legalComments: "none",
  });
  const code = result.outputFiles[0].contents;

  const entries = [
    { name: "gratux.json", data: Buffer.from(JSON.stringify(manifest, null, 2) + "\n") },
    { name: "dist/extension.js", data: Buffer.from(code) },
  ];
  const readme = join(directory, "README.md");
  if (existsSync(readme)) entries.push({ name: "README.md", data: await readFile(readme) });
  const license = join(directory, "LICENSE");
  if (existsSync(license)) entries.push({ name: "LICENSE", data: await readFile(license) });

  const zip = createZip(entries);
  const hash = `sha256:${createHash("sha256").update(zip).digest("hex")}`;
  const packageName = `${manifest.id}.gxpkg`;
  await mkdir(appAssets, { recursive: true });
  await writeFile(join(appAssets, packageName), zip);

  const description = await readLongDescription(directory, manifest);
  return {
    id: manifest.id,
    name: manifest.name,
    description: manifest.description ?? "",
    longDescription: description,
    version: manifest.version,
    publisher: manifest.publisher ?? manifest.id.split(".")[0],
    type: manifest.type ?? "typescript",
    sdk: manifest.engines?.gratux ?? "*",
    categories: manifest.categories ?? [],
    permissions: manifest.permissions ?? [],
    verified: true,
    repository: manifest.repository ?? "",
    releases: [
      {
        version: manifest.version,
        package: `asset:extensions/${packageName}`,
        hash,
        date: new Date().toISOString().slice(0, 10),
        notes: manifest.description ?? "",
      },
    ],
  };
}

async function readLongDescription(directory, manifest) {
  if (typeof manifest.longDescription === "string" && manifest.longDescription.trim()) {
    return manifest.longDescription.trim();
  }
  const readme = join(directory, "README.md");
  if (!existsSync(readme)) return manifest.description ?? "";
  const text = await readFile(readme, "utf8");
  return text
    .split("\n")
    .filter((line) => !line.startsWith("#") && !line.startsWith(">") && !line.startsWith("```"))
    .join(" ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 700);
}

const folders = (await readdir(samplesRoot, { withFileTypes: true }))
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
  .sort();

const extensions = [];
for (const folder of folders) {
  const entry = await buildSample(folder);
  if (!entry) continue;
  extensions.push(entry);
  console.log(`packed ${entry.id} ${entry.version} (${entry.releases[0].hash.slice(0, 19)}…)`);
}

extensions.sort((a, b) => a.name.localeCompare(b.name));
await writeFile(
  join(appAssets, "registry.json"),
  JSON.stringify({ schemaVersion: 1, generatedAt: new Date().toISOString(), extensions }, null, 2) + "\n",
);
console.log(`registry.json: ${extensions.length} extensions → ${appAssets}`);
