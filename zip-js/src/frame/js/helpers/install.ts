// Installs the frame module into the realm, in the order of the original
// bundle: history globals, frame globals, tree globals and wrappers, then the
// element properties and the attribute wrappers.

import { installElement } from './element';
import { installFrames } from './frames';
import { installHistory } from './history';
import { installTree } from './tree';

export function install(): void {
  installHistory();
  installFrames();
  installTree();
  installElement();
}
