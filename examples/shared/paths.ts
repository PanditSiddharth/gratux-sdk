/** Small POSIX-ish path helpers; extension paths are Android absolute paths. */

export function dirname(path: string): string {
  const normalized = path.replace(/\\/g, "/");
  const slash = normalized.lastIndexOf("/");
  if (slash < 0) return "";
  if (slash === 0) return "/";
  return normalized.slice(0, slash);
}

export function basename(path: string): string {
  const normalized = path.replace(/\\/g, "/").replace(/\/+$/, "");
  const slash = normalized.lastIndexOf("/");
  return slash >= 0 ? normalized.slice(slash + 1) : normalized;
}

/** Resolve `.` and `..` without touching the filesystem. */
export function normalizePath(path: string): string {
  const normalized = path.replace(/\\/g, "/");
  const absolute = normalized.startsWith("/");
  const parts: string[] = [];
  for (const part of normalized.split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") {
      if (parts.length) parts.pop();
      continue;
    }
    parts.push(part);
  }
  return (absolute ? "/" : "") + parts.join("/");
}

export function joinPath(base: string, relative: string): string {
  return normalizePath(`${base.replace(/\/+$/, "")}/${relative}`);
}

export function isInside(root: string, path: string): boolean {
  const cleanRoot = normalizePath(root).replace(/\/+$/, "");
  const cleanPath = normalizePath(path);
  return cleanPath === cleanRoot || cleanPath.startsWith(`${cleanRoot}/`);
}

/** Path shown in the UI: relative to the workspace root when possible. */
export function displayPath(root: string, path: string): string {
  const cleanRoot = normalizePath(root).replace(/\/+$/, "");
  const cleanPath = normalizePath(path);
  if (cleanPath === cleanRoot) return basename(cleanRoot);
  if (cleanPath.startsWith(`${cleanRoot}/`)) return cleanPath.slice(cleanRoot.length + 1);
  return cleanPath;
}

export function formatBytes(size: number): string {
  if (!Number.isFinite(size) || size < 0) return "";
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / (1024 * 1024)).toFixed(2)} MB`;
}
