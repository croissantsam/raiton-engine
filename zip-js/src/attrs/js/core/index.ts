// Attribute nodes and the NamedNodeMap of an element.
import './attr';
import './named-node-map';
import './maps';
import { installRealmNote } from './realm';
import { installElement } from './element';
import { installBridges } from './bridges';

installRealmNote();
installElement();
installBridges();
