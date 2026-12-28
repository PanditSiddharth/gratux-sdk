import type { Diagnostic } from "@gratux/sdk";

/**
 * LSP severities are 1-based (1 Error, 2 Warning, 3 Information, 4 Hint) while
 * the Gratux SDK `DiagnosticSeverity` is 0-based (0 Error ... 3 Hint). Without
 * this conversion every LSP error was rendered as a warning in the editor.
 */
export function toSdkDiagnostics(raw: unknown): Diagnostic[] {
  if (!Array.isArray(raw)) return [];
  const out: Diagnostic[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const item = entry as Record<string, unknown>;
    const lspSeverity = typeof item.severity === "number" ? item.severity : 1;
    const severity = Math.min(3, Math.max(0, lspSeverity - 1));
    const code = typeof item.code === "string" || typeof item.code === "number" ? item.code : undefined;
    out.push({
      range: item.range as Diagnostic["range"],
      message: String(item.message ?? ""),
      severity,
      source: typeof item.source === "string" ? item.source : "ts",
      code,
    });
  }
  return out;
}
