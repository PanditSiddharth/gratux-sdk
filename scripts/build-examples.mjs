/**
 * Builds the example extensions in `examples/` (Gratux) and `pro-examples/` (Gratux Pro).
 *
 *   npm run build:examples                 # all of them
 *   npm run build:examples -- word-count   # one folder
 *
 * Each example gets `dist/extension.js`, is checked with validate-extension.mjs and is packed
 * into `packages/<id>-<version>.gxpkg`. Nothing is written into the app.
 */
import { build } from "esbuild";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createZip } from "./lib/zip.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const output = join(root, "packages");
const only = process.argv[2];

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

/** The PDF Reader ships PDF.js inside its package; it comes from node_modules, not from git. */
async function pdfJsEntries() {
  const pdfjs = join(root, "node_modules", "pdfjs-dist");
  const entries = [];
  const add = async (source, name) => entries.push({ name, data: await readFile(source) });
  await add(join(pdfjs, "build", "pdf.min.js"), "assets/pdf.min.js");
  await add(join(pdfjs, "build", "pdf.worker.min.js"), "assets/pdf.worker.min.js");
  await add(join(pdfjs, "LICENSE"), "PDFJS-LICENSE");
  for (const folder of ["cmaps", "standard_fonts"]) {
    for (const file of await files(join(pdfjs, folder))) {
      await add(file, `assets/${folder}/${relative(join(pdfjs, folder), file)}`);
    }
  }
  return entries;
}

async function buildExample(directory) {
  const manifest = JSON.parse(await readFile(join(directory, "gratux.json"), "utf8"));
  await build({
    entryPoints: [join(directory, "src", "extension.ts")],
    bundle: true,
    outfile: join(directory, "dist", "extension.js"),
    format: "cjs",
    platform: "neutral",
    target: "es2020",
    external: ["@gratux/sdk", "gratux"],
    legalComments: "none",
  });
  execFileSync(process.execPath, [join(root, "scripts", "validate-extension.mjs"), directory], {
    stdio: ["ignore", "ignore", "inherit"],
  });

  const names = ["gratux.json", "dist/extension.js", "README.md", "LICENSE"];
  const paths = names.map((name) => join(directory, name)).filter((path) => existsSync(path));
  paths.push(...(await files(join(directory, "assets"))));
  const entries = [];
  for (const path of paths) entries.push({ name: relative(directory, path), data: await readFile(path) });
  if (manifest.id === "studic.pdf-reader") entries.push(...(await pdfJsEntries()));

  await writeFile(join(output, `${manifest.id}-${manifest.version}.gxpkg`), createZip(entries));
  console.log(`packed ${manifest.id} ${manifest.version}`);
}

await mkdir(output, { recursive: true });
let count = 0;
for (const group of ["examples", "pro-examples"]) {
  for (const name of (await readdir(join(root, group))).sort()) {
    const directory = join(root, group, name);
    if (!existsSync(join(directory, "gratux.json")) || (only && only !== name)) continue;
    await buildExample(directory);
    count++;
  }
}
if (count === 0) throw new Error(`No example named '${only}'`);
console.log(`${count} package(s) in packages/`);
