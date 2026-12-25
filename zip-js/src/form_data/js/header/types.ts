export interface FormOption {
  selected?: boolean;
  value?: unknown;
}
export interface FileListLike {
  length: number;
  [index: number]: unknown;
}
export interface FormOwnerDocument {
  URL?: string;
  baseURI?: string;
  characterSet?: string;
}
export interface FormControlLike {
  value?: unknown;
  checked?: boolean;
  disabled?: boolean;
  name?: string | null;
  type?: string | null;
  localName?: string | null;
  nodeName?: string | null;
  textContent?: string | null;
  nodeType?: number;
  parentNode?: FormControlLike | null;
  getAttribute?: (name: string) => unknown;
  form?: FormControlLike | null;
  files?: FileListLike | null;
  options?: FormOption[] | ArrayLike<FormOption> | null;
  selected?: boolean;
  elements?: ArrayLike<FormControlLike> | null;
  querySelectorAll?: (selector: string) => ArrayLike<FormControlLike> | null;
  contains?: (node: unknown) => boolean;
  id?: string;
  dispatchEvent?: (event: unknown) => boolean;
  ownerDocument?: FormOwnerDocument | null;
  acceptCharset?: string;
  enctype?: string;
  method?: string | null;
  target?: string | null;
}
export type FormEntry = [string, unknown];
export interface FormEntryIterator {
  next(): { done: boolean; value: FormEntry };
}
export interface FormDataLike {
  entries(): FormEntryIterator;
  get(name: string): unknown;
  append(name: unknown, value: unknown): void;
}
