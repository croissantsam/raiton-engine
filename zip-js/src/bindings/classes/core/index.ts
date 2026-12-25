// Entry point of the DOM core classes bundle.

import { installStringGlobal } from './string-global';
import { installNodeList } from './node-list';
import { installDOMException } from './dom-exception';
import { installFinalizationRegistryCleanupSome } from './finalization';
import { installPrototypes } from './prototypes';
import { installParentNode } from './parent-node';
import { installElement } from './element';
import { installCharacterData } from './character-data';
import { installNodeProps } from './node-props';
import { installNodeChildren } from './node-children';
import { installNodeMutation } from './node-mutation';
import { installConstants } from './constants';
import { installGlobals } from './globals';

installStringGlobal();
installNodeList();
installDOMException();
installFinalizationRegistryCleanupSome();
installPrototypes();
installParentNode();
installElement();
installCharacterData();
installNodeProps();
installNodeChildren();
installNodeMutation();
installConstants();
installGlobals();
