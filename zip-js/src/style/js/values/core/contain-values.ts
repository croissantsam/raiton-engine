// Parsing, canonical serialization and computed value of the `contain`
// property.

export function prepareContainValue(text: string): string | null {
  var trimmed = text.trim();
  if (trimmed === '') return null;
  var rawTokens = trimmed.split(/\s+/);
  var tokens: string[] = [];
  for (var index = 0; index < rawTokens.length; index++) {
    var lower = rawTokens[index]!.toLowerCase();
    if (lower === '') return null;
    tokens.push(lower);
  }
  if (tokens.length === 1) {
    var single = tokens[0]!;
    if (single === 'none' || single === 'strict' || single === 'content') return single;
  }
  var size = false;
  var inlineSize = false;
  var layout = false;
  var style = false;
  var paint = false;
  for (var tokenIndex = 0; tokenIndex < tokens.length; tokenIndex++) {
    var token = tokens[tokenIndex]!;
    if (token === 'size') {
      if (size || inlineSize) return null;
      size = true;
    } else if (token === 'inline-size') {
      if (size || inlineSize) return null;
      inlineSize = true;
    } else if (token === 'layout') {
      if (layout) return null;
      layout = true;
    } else if (token === 'style') {
      if (style) return null;
      style = true;
    } else if (token === 'paint') {
      if (paint) return null;
      paint = true;
    } else {
      return null;
    }
  }
  var parts: string[] = [];
  if (size) parts.push('size');
  if (inlineSize) parts.push('inline-size');
  if (layout) parts.push('layout');
  if (style) parts.push('style');
  if (paint) parts.push('paint');
  if (parts.length === 0) return null;
  return parts.join(' ');
}

export function computeContainValue(text: string): string {
  var prepared = prepareContainValue(text);
  if (prepared === null) return text.trim();
  if (prepared === 'layout style paint') return 'content';
  if (prepared === 'size layout style paint') return 'strict';
  return prepared;
}
