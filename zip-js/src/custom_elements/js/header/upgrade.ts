import type { CustomCallback, CustomDefinition, CustomNode, CustomState } from './types';
import {
  CONSTRUCTING,
  REGISTRIES,
  STATES,
  XHTML,
  isValidName,
  report,
  setConstructing,
} from './state';
import { documentRealmOf, registryFor, walk } from './traversal';
import { windowState } from '../../../shared/window-state';

export function definitionFor(element: CustomNode): CustomDefinition | undefined {
  if (
    element === null ||
    typeof element !== 'object' ||
    element.nodeType !== 1 ||
    element.namespaceURI !== XHTML
  ) {
    return undefined;
  }
  var localName = element.localName;
  if (typeof localName !== 'string') {
    return undefined;
  }
  var isValue = null;
  if (typeof element.getAttribute === 'function') {
    var raw = element.getAttribute('is');
    if (typeof raw === 'string' && raw !== '') {
      isValue = raw;
    }
  }
  var name: string;
  if (isValue !== null) {
    name = isValue;
  } else if (isValidName(localName)) {
    name = localName;
  } else {
    return undefined;
  }
  var registry = registryFor(element);
  var record = REGISTRIES.get(registry);
  if (record === undefined) {
    return undefined;
  }
  var definition = record.definitions.get(name);
  if (definition === undefined) {
    return undefined;
  }
  if (definition.extends !== null && definition.extends !== localName) {
    return undefined;
  }
  return definition;
}

// True when `element` is an HTML element that names a custom definition.
export function isCandidate(element: CustomNode): boolean {
  if (
    element === null ||
    typeof element !== 'object' ||
    element.nodeType !== 1 ||
    element.namespaceURI !== XHTML
  ) {
    return false;
  }
  var localName = element.localName;
  if (typeof localName !== 'string') {
    return false;
  }
  if (typeof element.getAttribute === 'function') {
    var raw = element.getAttribute('is');
    if (typeof raw === 'string' && raw !== '') {
      return true;
    }
  }
  return isValidName(localName);
}

// Upgrades `element` to `definition`. Returns true when the constructor ran.
export function upgrade(
  element: CustomNode,
  definition: CustomDefinition,
  registry: object,
): boolean {
  var existing = STATES.get(element);
  if (existing !== undefined && existing.state === 'custom') {
    return false;
  }
  STATES.set(element, { state: 'custom', def: definition, registry: registry, connected: false });
  if (Object.getPrototypeOf(element) !== definition.ctor.prototype) {
    Object.setPrototypeOf(element, definition.ctor.prototype);
  }
  var frame = { ctor: definition.ctor, element: element, def: definition, used: false };
  var previous = CONSTRUCTING;
  setConstructing(frame);
  try {
    Reflect.construct(
      definition.ctor as unknown as Function,
      [],
      definition.ctor as unknown as Function,
    );
  } catch (error) {
    STATES.set(element, { state: 'failed', def: definition, registry: registry });
    report(error);
    setConstructing(previous);
    return true;
  }
  setConstructing(previous);
  notifyUpgradeAttributes(element, definition);
  return true;
}

export function callCallback(
  callback: CustomCallback | null | undefined,
  element: CustomNode,
  ...args: unknown[]
): void {
  if (callback === null || callback === undefined) {
    return;
  }
  try {
    callback.apply(element, args);
  } catch (error) {
    report(error);
  }
}

// Runs the attributeChangedCallback of `definition` for one attribute change
// when the attribute is observed.
export function notifyAttributeChanged(
  definition: CustomDefinition,
  element: CustomNode,
  name: string,
  oldValue: string | null,
  newValue: string | null,
  namespace: string | null,
): void {
  if (definition.observed.indexOf(name) === -1) {
    return;
  }
  callCallback(definition.callbacks.attributeChanged, element, name, oldValue, newValue, namespace);
}

// Enqueues attributeChangedCallback for the attributes an element already has
// when it upgrades.
function notifyUpgradeAttributes(element: CustomNode, definition: CustomDefinition): void {
  var list = element.attributes;
  if (list === null || list === undefined) {
    return;
  }
  var length = Number(list.length);
  if (!isFinite(length) || length <= 0) {
    return;
  }
  for (var index = 0; index < length; index++) {
    var row = list[index];
    if (row === undefined && typeof list.item === 'function') {
      row = list.item(index) || undefined;
    }
    if (row === undefined || row === null) {
      continue;
    }
    var name = row.localName !== undefined ? row.localName : row.name;
    if (typeof name !== 'string') {
      continue;
    }
    var value = row.value === undefined ? '' : String(row.value);
    var namespace =
      row.namespaceURI === undefined || row.namespaceURI === null || row.namespaceURI === ''
        ? null
        : row.namespaceURI;
    notifyAttributeChanged(definition, element, name, null, value, namespace);
  }
}

// Upgrades the unknown candidate `element` when its registry defines it.
// The upgrade runs in the realm of the node document, which owns the
// registry and the constructor of the definition.
export function upgradeCandidate(element: CustomNode): CustomState | undefined {
  var view = documentRealmOf(element);
  var upgrade = windowState(view)['customElementUpgradeCandidate'] as
    | ((element: CustomNode) => CustomState | undefined)
    | undefined;
  if (view !== null && (view as unknown) !== globalThis && typeof upgrade === 'function') {
    return upgrade(element);
  }
  return upgradeCandidateLocal(element);
}

export function upgradeCandidateLocal(element: CustomNode): CustomState | undefined {
  var state = STATES.get(element);
  if (state !== undefined && state.state === 'custom') {
    return state;
  }
  var definition = definitionFor(element);
  if (definition === undefined) {
    if (isCandidate(element) && state === undefined) {
      STATES.set(element, {
        state: 'undefined',
        def: undefined,
        registry: registryFor(element),
      });
    }
    return STATES.get(element);
  }
  upgrade(element, definition, definition.registry);
  return STATES.get(element);
}

// Finds the unknown candidate elements of a registered definition under
// `root`, in shadow-including tree order.
export function collectUpgrades(
  root: CustomNode | null | undefined,
  definition: CustomDefinition,
  registry: object,
  found: CustomNode[],
): void {
  if (root === null || root === undefined) {
    return;
  }
  walk(root, function (element) {
    if (element.nodeType !== 1 || element.namespaceURI !== XHTML) {
      return;
    }
    if (registryFor(element) !== registry) {
      return;
    }
    var state = STATES.get(element);
    if (state !== undefined && state.state !== 'undefined') {
      return;
    }
    var localName = element.localName;
    if (definition.extends === null) {
      if (localName !== definition.name) {
        return;
      }
    } else {
      if (localName !== definition.extends) {
        return;
      }
      var raw = typeof element.getAttribute === 'function' ? element.getAttribute('is') : null;
      if (raw !== definition.name) {
        return;
      }
    }
    found.push(element);
  });
}
