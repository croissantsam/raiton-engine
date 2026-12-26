// Parsing and serialization for the CSS Sizing 4 `aspect-ratio` property:
// `auto || <ratio>`.

import { splitValueTokens } from './env';
import { fmtNum } from './normalize-length';
import { WIDE_KEYWORDS } from './declaration-grammars';

var NUMBER = '(?:\\d+(?:\\.\\d+)?|\\.\\d+)';
var RATIO_RE = new RegExp('^(' + NUMBER + ')(?:\\s*/\\s*(' + NUMBER + '))?$');

export function prepareAspectRatio(text: string): string | null {
  var lower = text.toLowerCase();
  if (WIDE_KEYWORDS[lower] === true) return lower;
  var tokens = splitValueTokens(text.trim());
  if (tokens.length === 0) return null;
  var auto = false;
  var ratioText = '';
  for (var i = 0; i < tokens.length; i++) {
    var token = tokens[i]!;
    if (token.toLowerCase() === 'auto') {
      if (auto) return null;
      auto = true;
      continue;
    }
    ratioText = ratioText === '' ? token : ratioText + ' ' + token;
  }
  if (ratioText === '') return auto ? 'auto' : null;
  var match = RATIO_RE.exec(ratioText);
  if (match === null) return null;
  var numerator = Number(match[1]!);
  var denominator = match[2] === undefined ? 1 : Number(match[2]!);
  if (!isFinite(numerator) || !isFinite(denominator) || numerator < 0 || denominator < 0) {
    return null;
  }
  var result = fmtNum(numerator) + ' / ' + fmtNum(denominator);
  return auto ? 'auto ' + result : result;
}
