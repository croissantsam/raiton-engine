import { installColor } from './install-color';
import { installPen } from './install-pen';
import { installPenRect } from './install-pen-rect';
import { installContext } from './install-context';
import { installContextProps } from './install-context-props';
import { installContextMethods } from './install-context-methods';
import { installGradient } from './install-gradient';
import { installImageData } from './install-image-data';
import { installText } from './install-text';
import { installPath2d } from './install-path2d';
import { installOffscreen } from './install-offscreen';
import { installGlobals } from './install-globals';
import { installPolyfillsOne } from './install-polyfills-1';
import { installPolyfillsTwo } from './install-polyfills-2';

// Runs the top-level statements of the canvas bundle in their original order.
export function install(): void {
  installColor();
  installPen();
  installPenRect();
  installContext();
  installContextProps();
  installContextMethods();
  installGradient();
  installImageData();
  installText();
  installPath2d();
  installOffscreen();
  installGlobals();
  installPolyfillsOne();
  installPolyfillsTwo();
}
