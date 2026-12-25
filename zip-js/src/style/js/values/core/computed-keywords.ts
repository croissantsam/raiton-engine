// CSS-wide keyword resolution and shorthand helpers of the computed style.

import { SVG_DEFS } from './state';
import { find, put } from './properties';
import { splitValueTokens } from './env';
import type { StyleItem } from './computed-values';
import { INITIAL_VALUES, INHERITED_PROPERTIES } from './css-initials';

export function expandMarginShorthand(items: StyleItem[]): void {
  var position = find(items, 'margin');
  if (position === -1) return;
  var tokens = splitValueTokens(items[position]!.value);
  if (tokens.length === 0 || tokens.length > 4) return;
  var top = tokens[0]!;
  var right = tokens[1] === undefined ? top : tokens[1]!;
  var bottom = tokens[2] === undefined ? top : tokens[2]!;
  var left = tokens[3] === undefined ? right : tokens[3]!;
  put(items, 'margin-top', top, false);
  put(items, 'margin-right', right, false);
  put(items, 'margin-bottom', bottom, false);
  put(items, 'margin-left', left, false);
}

export function isInheritedProperty(name: string): boolean {
  var names = (
    'border-collapse border-spacing color cursor direction font font-family font-size ' +
    'font-style font-variant font-weight letter-spacing line-height list-style ' +
    'list-style-position list-style-type quotes tab-size text-align text-indent ' +
    'text-combine-upright text-orientation text-transform visibility white-space word-spacing writing-mode'
  ).split(' ');
  if (name === 'unicode-bidi') return false;
  return INHERITED_PROPERTIES[name] === true || names.indexOf(name) !== -1;
}

export function initialComputedValue(name: string, keyword: string): string {
  var known = INITIAL_VALUES[name];
  if (known !== undefined) return known;
  var def = SVG_DEFS[name];
  if (def !== undefined) return def.initial;
  var initialValues: Record<string, string> = {
    width: 'auto',
    height: 'auto',
    'min-width': 'auto',
    'min-height': 'auto',
    'max-width': 'none',
    'max-height': 'none',
    margin: '0px',
    'margin-top': '0px',
    'margin-right': '0px',
    'margin-bottom': '0px',
    'margin-left': '0px',
    padding: '0px',
    'padding-top': '0px',
    'padding-right': '0px',
    'padding-bottom': '0px',
    'padding-left': '0px',
    top: 'auto',
    right: 'auto',
    bottom: 'auto',
    left: 'auto',
    inset: 'auto',
    'border-width': 'medium',
    'border-spacing': '0px',
    'box-shadow': 'none',
    filter: 'none',
    'line-height': 'normal',
    'scroll-padding': 'auto',
    'scroll-margin': '0px',
    'text-decoration-thickness': 'auto',
    'text-shadow': 'none',
    'text-underline-offset': 'auto',
    '-webkit-text-stroke-width': '0px',
    'stroke-width': '1px',
  };
  var initial = initialValues[name];
  return initial === undefined ? keyword : initial;
}
