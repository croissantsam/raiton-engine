export function isAsciiWhitespace(c: unknown) {
  return c === ' ' || c === '\t' || c === '\n' || c === '\f' || c === '\r';
}

export function asciiLower(text: unknown): string {
  return String(text).replace(/[A-Z]/g, function (c: string) {
    return String.fromCharCode(c.charCodeAt(0) + 32);
  });
}

export function trimAsciiWhitespace(text: string): string {
  var start = 0;
  var end = text.length;
  while (start < end && isAsciiWhitespace(text[start])) start++;
  while (end > start && isAsciiWhitespace(text[end - 1])) end--;
  return text.slice(start, end);
}
