#!/usr/bin/env node
/**
 * `gratux-build`: turns an extension folder into an installable `.gxpkg`.
 *
 *   npx gratux-build [folder]
 *
 * Bundles src/extension.ts (or .js) into the manifest's `main`, checks the folder with
 * validate-extension.mjs and writes <id>-<version>.gxpkg next to gratux.json.
 */
import { build } from "esbuild";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { readFile, readdir, writeFile } from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createZip } from "./lib/zip.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(process.argv[2] ?? ".");

function fail(message) {
  console.error(`✖ ${message}`);
  process.exit(1);
}

async function files(directory) {
  if (!existsSync(directory)) return [];
  const found = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) found.push(...(await files(path)));
    else found.push(path);
  }
  return found;
}

if (!existsSync(join(root, "gratux.json"))) fail(`No gratux.json in ${root}`);
const manifest = JSON.parse(await readFile(join(root, "gratux.json"), "utf8"));
const main = manifest.main ?? "dist/extension.js";

if (manifest.type !== "declarative") {
  const source = ["src/extension.ts", "src/extension.js"].map((name) => join(root, name)).find((path) => existsSync(path));
  if (!source) fail("No src/extension.ts (or src/extension.js) found");
  await build({
    entryPoints: [source],
    bundle: true,
    outfile: join(root, main),
    format: "cjs",
    platform: "neutral",
    target: "es2020",
    external: ["@gratux/sdk", "gratux"],
    legalComments: "none",
    logLevel: "warning",
  }).catch(() => process.exit(1));
}

try {
  execFileSync(process.execPath, [join(here, "validate-extension.mjs"), root], { stdio: "inherit" });
} catch {
  process.exit(1);
}

const paths = ["gratux.json", "README.md", "LICENSE"].map((name) => join(root, name)).filter((path) => existsSync(path));
if (manifest.type !== "declarative") paths.push(join(root, main));
paths.push(...(await files(join(root, "assets"))));
const entries = [];
for (const path of paths) entries.push({ name: relative(root, path), data: await readFile(path) });

const packageName = `${manifest.id}-${manifest.version}.gxpkg`;
await writeFile(join(root, packageName), createZip(entries));
console.log(`\nReady: ${packageName}`);
