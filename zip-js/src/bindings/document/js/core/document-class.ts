import { host as zipHost } from 'zip:host';
export function Document() {
  if (new.target === undefined) {
    throw new TypeError("Document is not constructible without 'new'");
  }
  return zipHost.__zipNewDocument();
}
