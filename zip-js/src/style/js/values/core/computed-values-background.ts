import { namedColorToRgb, normalizeColor } from './normalize-color';

export function computedBackgroundColor(raw: string): string | null {
  var normalized = normalizeColor(raw);
  if (normalized === null) return null;
  var named = namedColorToRgb(normalized);
  if (named !== null) return named;
  if (normalized === 'transparent') return 'rgba(0, 0, 0, 0)';
  return normalized;
}

export function backgroundShorthandImage(raw: unknown): string {
  var text = String(raw);
  var depth = 0;
  var head = text;
  for (var i = 0; i < text.length; i++) {
    var ch = text.charAt(i);
    if (ch === '(') depth += 1;
    else if (ch === ')') depth -= 1;
    else if (ch === ',' && depth === 0) {
      head = text.slice(0, i);
      break;
    }
  }
  var match = /url\(\s*(['"]?)([^'")]*)\1\s*\)/i.exec(head);
  if (match !== null) return match[0];
  if (/gradient\s*\(/i.test(head)) {
    var gradient = /([a-z-]*gradient\s*\([^)]*\))/i.exec(head);
    if (gradient !== null) return gradient[1]!;
  }
  return 'none';
}
// The color of a `background` shorthand value, or null when it has none.
