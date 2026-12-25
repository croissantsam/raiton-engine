// Shared types of the SVG list bindings.

export interface ListItem {
  [key: string]: unknown;
  valueAsString?: string;
  value?: number;
  x?: number;
  y?: number;
}
export interface ListState {
  kind: string;
  object: Record<string, unknown>;
  element: Element | null;
  attr: string | null;
  readonly: boolean;
  lastRaw: string | null | undefined;
  items: ListItem[];
  indexCount: number;
  registered: boolean;
}
export interface ListKind {
  parse(raw: unknown, attr?: string): unknown[];
  constructor?: () => new (...args: unknown[]) => object;
  make?: (value: unknown) => ListItem;
  write?: (item: ListItem, value: unknown) => void;
  clone?: (item: ListItem) => ListItem;
  bind?: (item: ListItem, guard: (() => void) | null, changed: (() => void) | null) => void;
  format?: (item: ListItem) => string;
}
export interface TransformPart {
  type: number;
  angle: number;
  a: number;
  b: number;
  c: number;
  d: number;
  e: number;
  f: number;
}
