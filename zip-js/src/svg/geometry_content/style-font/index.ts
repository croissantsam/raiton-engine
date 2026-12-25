// Entry point of the SVG text layout and image intrinsic bundle. The globals
// and the document hooks are installed in the original order.

import { host as zipHost } from 'zip:host';
import { inheritedFont, styleSnapshot } from './style';
import { notRendered } from './attributes';
import { htmlTextLayout } from './html-layout';
import { textBox, textChars } from './text-layout';
import { rangeClientRect } from './range';
import { imageIntrinsic } from './image';
import { caretPositionFromPoint } from './caret';
import { boxToClient } from './box';

(zipHost as unknown as { __zipSvgHitStyles?: Map<unknown, unknown> | null }).__zipSvgHitStyles ??=
  null;
(zipHost as unknown as { __zipSvgStyleSnapshot: unknown }).__zipSvgStyleSnapshot = styleSnapshot;
(zipHost as unknown as { __zipSvgNotRendered: unknown }).__zipSvgNotRendered = notRendered;
(zipHost as unknown as { __zipSvgHtmlTextLayout: unknown }).__zipSvgHtmlTextLayout = htmlTextLayout;
(zipHost as unknown as { __zipSvgHtmlInlineWidth: unknown }).__zipSvgHtmlInlineWidth = function (
  element: Element,
) {
  return htmlTextLayout(element).width;
};
(zipHost as unknown as { __zipSvgCaretFromPoint: unknown }).__zipSvgCaretFromPoint =
  caretPositionFromPoint;
if (globalThis.document && typeof globalThis.document.caretPositionFromPoint !== 'function') {
  try {
    (globalThis.document as unknown as { caretPositionFromPoint: unknown }).caretPositionFromPoint =
      function (x: unknown, y: unknown) {
        return caretPositionFromPoint(Number(x), Number(y));
      };
  } catch (error) {}
}
if (
  typeof globalThis.Document === 'function' &&
  globalThis.Document.prototype &&
  typeof globalThis.Document.prototype.caretPositionFromPoint !== 'function'
) {
  try {
    Object.defineProperty(globalThis.Document.prototype, 'caretPositionFromPoint', {
      configurable: true,
      writable: true,
      value: function (x: unknown, y: unknown) {
        if (typeof zipHost.__zipSvgCaretFromPoint !== 'function') return null;
        return zipHost.__zipSvgCaretFromPoint(Number(x), Number(y));
      },
    });
  } catch (error) {}
}
(zipHost as unknown as { __zipSvgBoxToClient: unknown }).__zipSvgBoxToClient = boxToClient;
(zipHost as unknown as { __zipSvgTextBox: unknown }).__zipSvgTextBox = textBox;
(zipHost as unknown as { __zipSvgTextChars: unknown }).__zipSvgTextChars = textChars;
(zipHost as unknown as { __zipSvgTextFont: unknown }).__zipSvgTextFont = inheritedFont;
(zipHost as unknown as { __zipSvgRangeClientRect: unknown }).__zipSvgRangeClientRect =
  rangeClientRect;
(zipHost as unknown as { __zipSvgImageIntrinsic: unknown }).__zipSvgImageIntrinsic = imageIntrinsic;
