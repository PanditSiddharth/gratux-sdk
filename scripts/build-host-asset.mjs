/**
 * Builds `app/src/main/assets/extension-sdk.js` — the SDK runtime that the
 * extension host loads. Extensions never bundle this file: they require
 * `@gratux/sdk`, which the host resolves to a per-extension API object.
 */
import { build } from "esbuild";
import { statSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { findGratuxAppAssets } from "./lib/app-assets.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const outfile = resolve(findGratuxAppAssets(resolve(here, "..")), "extension-sdk.js");

await build({
  entryPoints: [resolve(here, "../src/host-entry.ts")],
  bundle: true,
  format: "iife",
  globalName: "GratuxSdk",
  platform: "neutral",
  target: ["es2020", "chrome80"],
  outfile,
  legalComments: "none",
  banner: {
    js: "/* Gratux Native SDK runtime — generated from sdk/src by scripts/build-host-asset.mjs. Do not edit. */",
  },
});

const size = statSync(outfile).size;
console.log(`extension-sdk.js written: ${outfile} (${(size / 1024).toFixed(1)} kB)`);
