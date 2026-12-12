/**
 * Gratux Pro: the write side of the extension API (`gratux.pro.files.*`).
 *
 * Same rules as the rest of `gratux.pro.*` (see pro-types.ts): Pro build only, the permission must be declared in the
 * manifest AND granted by the user, and Android's own permissions still apply.
 *
 * Source files must be regular files inside the Gratux Pro home (relative paths start there); anything else is rejected,
 * so an extension cannot push the app's private data outside. Destinations are documents/folders the user picked
 * (`pro.storage.*`) or the shared "Gratux Pro" media folders.
 *
 * Manifest example:
 *     "permissions": ["pro.storage.picker", "pro.files.write"]
 */
import type { ProActionResult } from "./pro-types";

/** Extension permission ids of the write side. Keep in sync with ProCore.kt (ProPermissions). */
export const PRO_WRITE_PERMISSIONS = {
  filesWrite: "pro.files.write",
  filesShare: "pro.files.share",
} as const;

export type ProWritePermissionId = (typeof PRO_WRITE_PERMISSIONS)[keyof typeof PRO_WRITE_PERMISSIONS];

export interface ProFilesApi {
  /** Needs `pro.files.write`. Overwrites the picked document (`uri` from `storage.pick` / `storage.create`) with the file. */
  write(path: string, uri: string): Promise<ProActionResult>;
  /** Needs `pro.files.write`. Creates the file inside a picked folder (`folderUri` from `storage.pickDir`). */
  put(path: string, folderUri: string, name?: string): Promise<ProActionResult>;
  /**
   * Needs `pro.files.write`. Saves the file to Pictures / Movies / Music under "Gratux Pro".
   * `kind` defaults to the file's type.
   */
  saveMedia(path: string, kind?: "images" | "videos" | "audio"): Promise<ProActionResult>;
  /** Needs `pro.files.share`. Opens the Android share sheet; the user picks the target app. */
  share(path: string, mime?: string): Promise<ProActionResult>;
  /** Needs `pro.files.share`. Opens the file in another app. */
  open(path: string, mime?: string): Promise<ProActionResult>;
}

declare module "./pro-types" {
  interface ProApi {
    files: ProFilesApi;
  }
}
