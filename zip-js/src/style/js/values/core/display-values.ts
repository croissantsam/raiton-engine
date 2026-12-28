// Parsing and computed value of the `display` property.

var WIDE = /^(?:inherit|initial|unset|revert|revert-layer)$/;

var SINGLE_ONLY: Record<string, boolean> = {
  none: true,
  contents: true,
  'table-row-group': true,
  'table-header-group': true,
  'table-footer-group': true,
  'table-row': true,
  'table-cell': true,
  'table-column-group': true,
  'table-column': true,
  'table-caption': true,
  'ruby-base': true,
  'ruby-text': true,
  'ruby-base-container': true,
  'ruby-text-container': true,
  'inline-block': true,
  'inline-table': true,
  'inline-flex': true,
  'inline-grid': true,
  'inline-grid-lanes': true,
};

export function prepareDisplayValue(text: string): string | null {
  var trimmed = text.trim();
  if (trimmed === '') return null;
  var lower = trimmed.toLowerCase();
  if (WIDE.test(lower)) return lower;
  if (lower === '-webkit-box') return '-webkit-box';
  if (lower === '-webkit-inline-box') return '-webkit-inline-box';
  if (lower === '-webkit-flex') return 'flex';
  if (lower === '-webkit-inline-flex') return 'inline-flex';
  var rawTokens = lower.split(/\s+/);
  var tokens: string[] = [];
  for (var index = 0; index < rawTokens.length; index++) {
    var rawToken = rawTokens[index]!;
    if (rawToken === '') return null;
    tokens.push(rawToken);
  }
  if (tokens.length === 1) {
    var single = tokens[0]!;
    if (SINGLE_ONLY[single] === true) return single;
  } else {
    for (var singleIndex = 0; singleIndex < tokens.length; singleIndex++) {
      if (SINGLE_ONLY[tokens[singleIndex]!] === true) return null;
    }
  }
  var outside: string | null = null;
  var inside: string | null = null;
  var hasList = false;
  for (var tokenIndex = 0; tokenIndex < tokens.length; tokenIndex++) {
    var token = tokens[tokenIndex]!;
    if (token === 'block' || token === 'inline' || token === 'run-in') {
      if (outside !== null) return null;
      outside = token;
    } else if (
      token === 'flow' ||
      token === 'flow-root' ||
      token === 'table' ||
      token === 'flex' ||
      token === 'grid' ||
      token === 'grid-lanes' ||
      token === 'ruby'
    ) {
      if (inside !== null) return null;
      inside = token;
    } else if (token === 'list-item') {
      if (hasList) return null;
      hasList = true;
    } else {
      return null;
    }
  }
  if (hasList) {
    if (inside !== null && inside !== 'flow' && inside !== 'flow-root') return null;
    var listOutside = outside === null ? 'block' : outside;
    var listInside = inside === null ? 'flow' : inside;
    if (listInside === 'flow-root') {
      if (listOutside === 'block') return 'flow-root list-item';
      return listOutside + ' flow-root list-item';
    }
    if (listOutside === 'block') return 'list-item';
    return listOutside + ' list-item';
  }
  if (inside === null) {
    if (outside === null) return null;
    return outside;
  }
  if (outside === null) {
    if (inside === 'flow') return 'block';
    return inside;
  }
  if (outside === 'block') {
    if (inside === 'flow') return 'block';
    if (inside === 'ruby') return 'block ruby';
    return inside;
  }
  if (outside === 'inline') {
    if (inside === 'flow') return 'inline';
    if (inside === 'flow-root') return 'inline-block';
    if (inside === 'table') return 'inline-table';
    if (inside === 'flex') return 'inline-flex';
    if (inside === 'grid') return 'inline-grid';
    if (inside === 'grid-lanes') return 'inline grid-lanes';
    if (inside === 'ruby') return 'ruby';
    return inside;
  }
  if (inside === 'flow') return 'run-in';
  return 'run-in ' + inside;
}

var BLOCKIFIED: Record<string, string> = {
  inline: 'block',
  'inline-block': 'block',
  'inline-table': 'table',
  'inline-flex': 'flex',
  'inline-grid': 'grid',
  'inline-grid-lanes': 'grid-lanes',
  'inline grid-lanes': 'grid-lanes',
  'table-row-group': 'block',
  'table-header-group': 'block',
  'table-footer-group': 'block',
  'table-row': 'block',
  'table-cell': 'block',
  'table-column-group': 'block',
  'table-column': 'block',
  'table-caption': 'block',
  'ruby-base': 'block',
  'ruby-text': 'block',
  'ruby-base-container': 'block',
  'ruby-text-container': 'block',
  'inline list-item': 'list-item',
};

export function computeDisplayValue(text: string, blockified: boolean): string {
  var prepared = prepareDisplayValue(text);
  if (prepared === null) return text.trim();
  if (!blockified) return prepared;
  var mapped = BLOCKIFIED[prepared];
  if (mapped !== undefined) return mapped;
  return prepared;
}
