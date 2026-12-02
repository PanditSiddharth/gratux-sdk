/**
 * Core primitives shared by every Gratux SDK module.
 *
 * Everything here is plain TypeScript with no runtime dependency, so the SDK can
 * be bundled into an extension with esbuild without pulling Node.js polyfills.
 */

export interface Disposable {
  dispose(): void;
}

export function dispose(disposable: Disposable | undefined | null): void {
  if (!disposable) return;
  try {
    disposable.dispose();
  } catch {
    /* disposal must never break the caller */
  }
}

export function disposeAll(disposables: readonly Disposable[]): void {
  const copy = disposables.slice();
  for (let i = copy.length - 1; i >= 0; i--) dispose(copy[i]);
}

export interface Event<T> {
  (listener: (event: T) => void, thisArg?: unknown, disposables?: Disposable[]): Disposable;
}

/** Minimal event emitter; the same shape the API returns everywhere. */
export class EventEmitter<T> implements Disposable {
  private listeners: Array<(event: T) => void> = [];

  readonly event: Event<T> = (listener, thisArg, disposables) => {
    const bound = thisArg ? listener.bind(thisArg) : listener;
    this.listeners.push(bound);
    const disposable: Disposable = {
      dispose: () => {
        const index = this.listeners.indexOf(bound);
        if (index >= 0) this.listeners.splice(index, 1);
      },
    };
    disposables?.push(disposable);
    return disposable;
  };

  fire(event: T): void {
    for (const listener of this.listeners.slice()) {
      try {
        listener(event);
      } catch (error) {
        // An extension event handler must not break other subscribers.
        console.error("Gratux event handler failed", error);
      }
    }
  }

  dispose(): void {
    this.listeners = [];
  }
}

export class CancellationTokenSource implements Disposable {
  private readonly emitter = new EventEmitter<void>();
  private cancelled = false;

  readonly token: CancellationToken = {
    isCancellationRequested: false,
    onCancellationRequested: this.emitter.event,
  };

  cancel(): void {
    if (this.cancelled) return;
    this.cancelled = true;
    (this.token as { isCancellationRequested: boolean }).isCancellationRequested = true;
    this.emitter.fire();
  }

  dispose(): void {
    this.emitter.dispose();
  }
}

export interface CancellationToken {
  readonly isCancellationRequested: boolean;
  readonly onCancellationRequested: Event<void>;
}

export class Position {
  constructor(readonly line: number, readonly character: number) {}

  with(line?: number, character?: number): Position {
    return new Position(line ?? this.line, character ?? this.character);
  }

  isBefore(other: Position): boolean {
    return this.line < other.line || (this.line === other.line && this.character < other.character);
  }

  toJSON(): { line: number; character: number } {
    return { line: this.line, character: this.character };
  }

  static from(value: { line: number; character: number } | Position): Position {
    return value instanceof Position ? value : new Position(value.line, value.character);
  }
}

export class Range {
  constructor(readonly start: Position, readonly end: Position) {}

  get isEmpty(): boolean {
    return this.start.line === this.end.line && this.start.character === this.end.character;
  }

  toJSON(): { start: { line: number; character: number }; end: { line: number; character: number } } {
    return { start: this.start.toJSON(), end: this.end.toJSON() };
  }

  static from(value: RangeLike): Range {
    if (value instanceof Range) return value;
    return new Range(Position.from(value.start), Position.from(value.end));
  }
}

export interface RangeLike {
  start: { line: number; character: number };
  end: { line: number; character: number };
}

export class Selection extends Range {
  constructor(
    readonly anchor: Position,
    readonly active: Position,
  ) {
    super(
      anchor.isBefore(active) ? anchor : active,
      anchor.isBefore(active) ? active : anchor,
    );
  }
}

export interface UriComponents {
  scheme: string;
  path: string;
  authority?: string;
  query?: string;
  fragment?: string;
}

/** Small URI helper; the native side works with absolute paths and content URIs. */
export class Uri {
  private constructor(private readonly value: string) {}

  static file(path: string): Uri {
    return new Uri(path.startsWith("file:") ? path : `file://${encodeURI(path)}`);
  }

  static parse(value: string): Uri {
    return new Uri(value);
  }

  static joinPath(base: Uri, ...segments: string[]): Uri {
    const joined = [base.value.replace(/\/+$/, ""), ...segments.map((s) => s.replace(/^\/+|\/+$/g, ""))]
      .filter(Boolean)
      .join("/");
    return new Uri(joined);
  }

  get scheme(): string {
    const match = /^([a-zA-Z][a-zA-Z0-9+.-]*):/.exec(this.value);
    return match ? match[1].toLowerCase() : "file";
  }

  get path(): string {
    if (this.scheme === "file") {
      try {
        return decodeURI(this.value.replace(/^file:\/\//, ""));
      } catch {
        return this.value.replace(/^file:\/\//, "");
      }
    }
    return this.value;
  }

  get fsPath(): string {
    return this.path;
  }

  toString(): string {
    return this.value;
  }

  with(change: Partial<UriComponents>): Uri {
    if (change.path !== undefined) {
      return this.scheme === "file" ? Uri.file(change.path) : new Uri(`${this.scheme}:${change.path}`);
    }
    return new Uri(this.value);
  }
}

export interface TextEdit {
  range: RangeLike;
  newText: string;
}

/** Convert a (line, character) position into a document offset. */
export function offsetAt(text: string, position: { line: number; character: number }): number {
  let line = 0;
  let offset = 0;
  while (line < position.line) {
    const next = text.indexOf("\n", offset);
    if (next < 0) return text.length;
    offset = next + 1;
    line++;
  }
  const lineEnd = text.indexOf("\n", offset);
  const max = lineEnd < 0 ? text.length : lineEnd;
  return Math.min(offset + Math.max(0, position.character), max);
}

export function positionAt(text: string, offset: number): Position {
  let line = 0;
  let lastLineStart = 0;
  const max = Math.max(0, Math.min(offset, text.length));
  for (let i = 0; i < max; i++) {
    if (text.charCodeAt(i) === 10) {
      line++;
      lastLineStart = i + 1;
    }
  }
  return new Position(line, max - lastLineStart);
}

export enum StatusBarAlignment {
  Left = 0,
  Right = 1,
}

export interface StatusBarItem extends Disposable {
  id: string;
  text: string;
  tooltip: string | undefined;
  command: string | undefined;
  show(): void;
  hide(): void;
}

export interface OutputChannel extends Disposable {
  readonly name: string;
  append(value: string): void;
  appendLine(value: string): void;
  clear(): void;
  show(preserveFocus?: boolean): void;
  hide(): void;
}

export interface LogOutputChannel extends OutputChannel {
  info(message: string): void;
  warn(message: string): void;
  error(message: string | Error): void;
  debug(message: string): void;
}

export interface ProgressOptions {
  title: string;
  cancellable?: boolean;
}

export interface Progress<T> {
  report(value: T): void;
}

export interface Memento {
  get<T>(key: string, defaultValue?: T): T | undefined;
  update(key: string, value: unknown): Promise<void>;
  keys(): readonly string[];
}
