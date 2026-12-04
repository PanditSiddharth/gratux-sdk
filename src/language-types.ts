import type { CancellationToken, Event, Range, RangeLike, Selection, TextEdit, Uri } from "./types";

export interface TextLine {
  readonly lineNumber: number;
  readonly text: string;
  readonly range: Range;
  readonly firstNonWhitespaceCharacterIndex: number;
  readonly isEmptyOrWhitespace: boolean;
}

export interface TextDocument {
  readonly uri: Uri;
  readonly fileName: string;
  readonly languageId: string;
  readonly version: number;
  readonly isDirty: boolean;
  readonly isClosed: boolean;
  readonly lineCount: number;
  readonly eol: "\n" | "\r\n";
  getText(range?: RangeLike): string;
  lineAt(lineOrPosition: number | { line: number; character: number }): TextLine;
  offsetAt(position: { line: number; character: number }): number;
  positionAt(offset: number): { line: number; character: number };
  save(): Promise<boolean>;
}

export interface TextEditorState {
  readonly document: TextDocument;
  readonly selection: Selection;
  readonly selections: Selection[];
  readonly visibleRanges: Range[];
}

export interface TextDocumentChangeEvent {
  readonly document: TextDocument;
  readonly contentChanges: { range: RangeLike; text: string }[];
}

export interface CompletionContext {
  readonly triggerKind: 0 | 1 | 2;
  readonly triggerCharacter?: string;
}

export enum CompletionItemKind {
  Text = 0,
  Method = 1,
  Function = 2,
  Constructor = 3,
  Field = 4,
  Variable = 5,
  Class = 6,
  Interface = 7,
  Module = 8,
  Property = 9,
  Unit = 10,
  Value = 11,
  Enum = 12,
  Keyword = 13,
  Snippet = 14,
  Color = 15,
  File = 16,
  Reference = 17,
  Folder = 18,
  EnumMember = 19,
  Constant = 20,
  Struct = 21,
  Event = 22,
  Operator = 23,
  TypeParameter = 24,
}

export interface CompletionItem {
  label: string;
  kind?: CompletionItemKind | number;
  detail?: string;
  documentation?: string | { kind: "plaintext" | "markdown"; value: string };
  insertText?: string;
  filterText?: string;
  sortText?: string;
  range?: RangeLike;
  /** Absolute document offsets understood by the native editor. */
  rangeStart?: number;
  rangeEnd?: number;
  additionalTextEdits?: TextEdit[];
}

export interface CompletionList {
  isIncomplete?: boolean;
  items: CompletionItem[];
}

export interface Hover {
  contents: string | { kind: "plaintext" | "markdown"; value: string } | Array<string | { kind: "plaintext" | "markdown"; value: string }>;
  range?: RangeLike;
}

export interface Location {
  uri: string;
  range: RangeLike;
}

export enum DiagnosticSeverity {
  Error = 0,
  Warning = 1,
  Information = 2,
  Hint = 3,
}

export interface Diagnostic {
  range: RangeLike;
  message: string;
  severity?: DiagnosticSeverity | number;
  source?: string;
  code?: string | number;
}

export interface DocumentSymbol {
  name: string;
  detail?: string;
  kind: number;
  range: RangeLike;
  selectionRange?: RangeLike;
  children?: DocumentSymbol[];
}

export type ProviderResult<T> = T | undefined | null | Promise<T | undefined | null>;

export interface CodeLens {
  range: RangeLike;
  title: string;
  command?: string;
}
