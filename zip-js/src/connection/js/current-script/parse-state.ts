import { host as zipHost } from 'zip:host';
import { run } from './parser-scripts';
import { report } from './report';

export var XHTML = 'http://www.w3.org/1999/xhtml';
export var SVG = 'http://www.w3.org/2000/svg';
// External scripts that a DOM write added while the parser was running run
// after it finishes, so the tree of the page exists when they execute.
export var DEFERRED_EXTERNAL: Array<() => void> = [];
export var PARSING = 0;

export function installParseState(): void {
  (zipHost as unknown as { __zipBeginParse: () => void }).__zipBeginParse = function () {
    PARSING += 1;
  };
  (zipHost as unknown as { __zipIsParsing: () => boolean }).__zipIsParsing = function () {
    return PARSING > 0;
  };
  (zipHost as unknown as { __zipEndParse: () => void }).__zipEndParse = function () {
    if (PARSING > 0) {
      PARSING -= 1;
    }
    if (PARSING > 0) {
      return;
    }
    var flushStyleLoads = (zipHost as unknown as { __zipFlushStyleLoads?: () => void })
      .__zipFlushStyleLoads;
    if (typeof flushStyleLoads === 'function') {
      flushStyleLoads();
    }
    while (DEFERRED_EXTERNAL.length > 0) {
      var task = DEFERRED_EXTERNAL.shift()!;
      try {
        task();
      } catch (error) {
        report(error, null);
      }
    }
  };
}
