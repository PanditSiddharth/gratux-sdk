import { existsSync } from "node:fs";
import { join, resolve } from "node:path";

export function findGratuxAppAssets(sdkRoot) {
  const candidates = [
    resolve(sdkRoot, "..", "app", "src", "main", "assets"),
    resolve(sdkRoot, "..", "gratux", "app", "src", "main", "assets"),
  ];
  const assets = candidates.find((path) => existsSync(join(path, "extensions", "registry.json")));
  if (!assets) {
    throw new Error(
      "Could not locate Gratux app assets. Place gratux and gratux-sdk side by side, or put sdk inside the Gratux repository.",
    );
  }
  return assets;
}
