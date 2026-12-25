import { host as zipHost } from 'zip:host';
import { ADVANCE, UPEM } from './advance';
import { KERNING_A } from './kerning-a';
import { KERNING_B } from './kerning-b';
import { LIGATURES } from './ligatures';

const KERNING: Record<string, number> = { ...KERNING_A, ...KERNING_B };

(zipHost as unknown as { __zipSvgLatoMetrics: unknown }).__zipSvgLatoMetrics = {
  advance: function (character: string) {
    var code = character.charCodeAt(0);
    if (code >= 32 && code <= 126) return ADVANCE[code - 32]! / UPEM;
    if (code >= 0x0300 && code <= 0x036f) return 0;
    return 0.55;
  },
  kerning: function (first: string, second: string) {
    var value = KERNING[first + second];
    return value === undefined ? 0 : value;
  },
  ligature: function (text: string) {
    return LIGATURES[text];
  },
};
