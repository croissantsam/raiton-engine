// Canonical text of a selector, parsed and serialized by the engine.
//
// The host parser returns the CSSOM form of a valid selector list, or null
// when the selector is invalid. Without the host function the text is kept
// unchanged, so a host without the parser still works.

import { host as zipHost } from 'zip:host';

export function canonicalSelector(text: string): string | null {
  var parse = (zipHost as unknown as { __zipParseSelector?: (selector: string) => unknown })
    .__zipParseSelector;
  if (typeof parse !== 'function') return String(text);
  var result = parse(String(text));
  return typeof result === 'string' ? result : null;
}
