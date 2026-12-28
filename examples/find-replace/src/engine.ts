/** Pure text logic for Find & Replace (no SDK calls). */

export interface Query {
  find: string;
  replace: string;
  regex: boolean;
  matchCase: boolean;
  wholeWord: boolean;
  preserveCase: boolean;
}

export interface Match {
  line: number;
  column: number;
  before: string;
  text: string;
  after: string;
  next: string;
}

export function buildPattern(query: Query): RegExp {
  let source = query.regex ? query.find : query.find.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  let flags = query.matchCase ? "gm" : "gim";
  if (query.wholeWord) {
    source = `(?<![\\p{L}\\p{N}_])(?:${source})(?![\\p{L}\\p{N}_])`;
    flags += "u";
  }
  return new RegExp(source, flags);
}

function keepCase(found: string, value: string): string {
  if (!value || found.toLowerCase() === found.toUpperCase()) return value;
  if (found === found.toUpperCase()) return value.toUpperCase();
  if (found === found.toLowerCase()) return value.toLowerCase();
  if (found.charAt(0) === found.charAt(0).toUpperCase()) return value.charAt(0).toUpperCase() + value.slice(1);
  return value;
}

/** In regex mode the replacement understands $1, $&, $$, \n and \t. */
function expand(query: Query, match: string[]): string {
  let value = query.replace;
  if (query.regex) {
    value = value
      .replace(/\\n/g, "\n")
      .replace(/\\t/g, "\t")
      .replace(/\$(\$|&|\d{1,2})/g, (_whole, key: string) => {
        if (key === "$") return "$";
        if (key === "&") return match[0] ?? "";
        return match[Number(key)] ?? "";
      });
  }
  return query.preserveCase ? keepCase(match[0] ?? "", value) : value;
}

export function replaceText(text: string, query: Query, transform?: "upper" | "lower"): { text: string; count: number } {
  let count = 0;
  let output = "";
  let cursor = 0;
  for (const match of text.matchAll(buildPattern(query))) {
    const found = match[0];
    const start = match.index ?? 0;
    const value =
      transform === "upper" ? found.toUpperCase()
      : transform === "lower" ? found.toLowerCase()
      : expand(query, Array.from(match));
    output += text.slice(cursor, start) + value;
    cursor = start + found.length;
    count++;
  }
  return { text: output + text.slice(cursor), count };
}

export function findMatches(text: string, query: Query, limit: number): { total: number; shown: Match[] } {
  let total = 0;
  const shown: Match[] = [];
  let line = 1;
  let lineStart = 0;
  for (const match of text.matchAll(buildPattern(query))) {
    total++;
    if (shown.length >= limit) continue;
    const start = match.index ?? 0;
    for (let at = text.indexOf("\n", lineStart); at >= 0 && at < start; at = text.indexOf("\n", lineStart)) {
      line++;
      lineStart = at + 1;
    }
    let lineEnd = text.indexOf("\n", start);
    if (lineEnd < 0) lineEnd = text.length;
    const found = match[0];
    shown.push({
      line,
      column: start - lineStart + 1,
      before: text.slice(Math.max(lineStart, start - 30), start),
      text: found.slice(0, 80),
      after: text.slice(start + found.length, Math.max(start + found.length, Math.min(lineEnd, start + found.length + 40))),
      next: expand(query, Array.from(match)).slice(0, 80),
    });
  }
  return { total, shown };
}

export const LINE_TOOLS: Record<string, (lines: string[]) => string[]> = {
  trim: (lines) => lines.map((line) => line.replace(/[ \t]+$/, "")),
  noBlank: (lines) => lines.filter((line) => line.trim() !== ""),
  oneBlank: (lines) => lines.filter((line, i) => line.trim() !== "" || i === 0 || (lines[i - 1] ?? "").trim() !== ""),
  tabs: (lines) => lines.map((line) => line.replace(/\t/g, "  ")),
  sort: (lines) => [...lines].sort((a, b) => a.localeCompare(b)),
  unique: (lines) => Array.from(new Set(lines)),
  reverse: (lines) => [...lines].reverse(),
};
