import { host as zipHost } from 'zip:host';
import { zipParseColorValue } from './color-input';
import { zipFormatColor } from './color-modern';
import type { ZipColor } from './color-modern';

export function installColor(): void {
  (zipHost as unknown as Record<string, unknown>)['__zipParseColorValue'] = zipParseColorValue;

  (zipHost as unknown as Record<string, unknown>)['__zipFormatInputColor'] = function (
    color: ZipColor | null | undefined,
    space: string,
    withAlpha: boolean,
  ) {
    if (color === null || color === undefined) {
      color = { space: 'srgb', r: 0, g: 0, b: 0, a: 1 };
    }
    return zipFormatColor(color, space, withAlpha === true, false);
  };

  (zipHost as unknown as Record<string, unknown>)['__zipSerializeCssColor'] = function (
    color: ZipColor | null | undefined,
    forceColor: boolean,
  ) {
    if (color === null || color === undefined) return 'rgb(0, 0, 0)';
    var space = color.space === 'display-p3' ? 'display-p3' : 'limited-srgb';
    return zipFormatColor(color, space, true, forceColor !== false);
  };
}
