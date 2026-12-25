import { host as zipHost } from 'zip:host';
import { windowState } from '../../../shared/window-state';
import type { CustomHookElement, CustomHookNodes, CustomHookOptions, CustomNode } from './types';
import {
  CONSTRUCTING,
  CTOR_DEFS,
  ELEMENT_REGISTRY,
  GLOBAL,
  REGISTRIES,
  ROOT_REGISTRY,
  STATES,
  XHTML,
  activateLocal,
  report,
} from './state';
import { documentRegistry, registryFor, walk } from './traversal';
import {
  callCallback,
  definitionFor,
  notifyAttributeChanged,
  upgradeCandidate,
  upgradeCandidateLocal,
} from './upgrade';
import { CustomElementRegistry } from './registry';

(zipHost as unknown as { __zipCustomConstruct: unknown }).__zipCustomConstruct = function (
  target: unknown,
  localName: unknown,
) {
  if (CONSTRUCTING !== null && CONSTRUCTING.ctor === target && CONSTRUCTING.used === false) {
    CONSTRUCTING.used = true;
    Object.setPrototypeOf(CONSTRUCTING.element, CONSTRUCTING.def.ctor.prototype);
    return CONSTRUCTING.element;
  }
  var definition = CTOR_DEFS.get(target);
  if (definition === undefined || definition.extends === null || definition.extends !== localName) {
    return undefined;
  }
  var element =
    typeof zipHost.__zipCustomCreate === 'function'
      ? (zipHost.__zipCustomCreate(localName) as unknown as CustomHookElement)
      : undefined;
  if (element === undefined || element === null) {
    return undefined;
  }
  element.setAttribute('is', definition.name);
  STATES.set(element, {
    state: 'custom',
    def: definition,
    registry: definition.registry,
    connected: false,
  });
  Object.setPrototypeOf(element, definition.ctor.prototype);
  return element;
};

// Creates the global registry.
Object.defineProperty(globalThis, 'customElements', {
  value: GLOBAL,
  writable: false,
  enumerable: true,
  configurable: true,
});
(globalThis as unknown as { CustomElementRegistry: unknown }).CustomElementRegistry =
  CustomElementRegistry;

// Element.customElementRegistry.
Object.defineProperty(Element.prototype, 'customElementRegistry', {
  get: function (this: CustomNode) {
    if (this === null || typeof this !== 'object' || this.nodeType !== 1) {
      return undefined;
    }
    return registryFor(this);
  },
  configurable: true,
});

// ShadowRoot.customElementRegistry.
if (globalThis.ShadowRoot !== undefined) {
  Object.defineProperty(globalThis.ShadowRoot.prototype, 'customElementRegistry', {
    get: function (this: CustomNode) {
      if (this === null || typeof this !== 'object') {
        return undefined;
      }
      return registryFor(this);
    },
    configurable: true,
  });
}

windowState(globalThis)['customElementUpgradeCandidate'] = function (element: CustomNode) {
  return upgradeCandidateLocal(element);
};

// The hook of `document.createElement` and `createElementNS`: an element the
// creator made takes its `is` and registry options and upgrades at once.
(zipHost as unknown as { __zipCustomElementCreated: unknown }).__zipCustomElementCreated =
  function (element: CustomHookElement | null, options?: CustomHookOptions | null): void {
    if (element === null || typeof element !== 'object' || element.nodeType !== 1) {
      return;
    }
    if (element.namespaceURI !== XHTML) {
      return;
    }
    var registryOption;
    if (
      options !== undefined &&
      options !== null &&
      (typeof options === 'object' || typeof options === 'function')
    ) {
      registryOption = options.customElementRegistry;
      if (registryOption !== undefined && registryOption !== null) {
        activateLocal();
      }
      var isOption = options.is;
      if (isOption !== undefined && isOption !== null) {
        element.setAttribute('is', String(isOption));
      }
    }
    ELEMENT_REGISTRY.set(
      element,
      registryOption === undefined ? documentRegistry(element) : (registryOption as object),
    );
    upgradeCandidate(element);
  };

// Reports whether the definition of a custom element disables the shadow
// feature. `attachShadow` reads it before an element has upgraded, because
// the constructor does not carry the class until then.
(
  zipHost as unknown as { __zipCustomElementShadowDisabled: unknown }
).__zipCustomElementShadowDisabled = function (element: unknown): boolean {
  var definition = definitionFor(element as CustomNode);
  if (definition === undefined) {
    return false;
  }
  var features = (definition.ctor as unknown as { disabledFeatures?: unknown }).disabledFeatures;
  if (features === null || features === undefined || typeof features !== 'object') {
    return false;
  }
  var list = features as ArrayLike<unknown>;
  if (typeof list.length !== 'number') {
    return false;
  }
  for (var index = 0; index < list.length; index++) {
    if (String(list[index]) === 'shadow') {
      return true;
    }
  }
  return false;
};

// The hook of `attachShadow`: a shadow root with a scoped registry.
(zipHost as unknown as { __zipCustomElementShadowRoot: unknown }).__zipCustomElementShadowRoot =
  function (root: object | null, registry?: object): void {
    if (root === null || typeof root !== 'object') {
      return;
    }
    ROOT_REGISTRY.set(root as CustomNode, registry === undefined ? null : registry);
    var record = REGISTRIES.get(registry as object);
    if (record !== undefined) {
      record.roots.add(root as CustomNode);
    }
  };

// The hook after an insertion: a newly connected element upgrades and runs
// its `connectedCallback`.
(zipHost as unknown as { __zipCustomElementConnected: unknown }).__zipCustomElementConnected =
  function (nodes: CustomHookNodes | null | undefined, connectedFlag?: unknown): void {
    if (
      (zipHost as unknown as { __zipCustomElementsActive?: boolean }).__zipCustomElementsActive !==
      true
    ) {
      return;
    }
    if (nodes === null || nodes === undefined) {
      return;
    }
    var hasFlag = arguments.length > 1;
    for (var index = 0; index < nodes.length; index++) {
      walk(nodes[index] as CustomNode | null | undefined, function (element: CustomHookElement) {
        if (element.nodeType !== 1) {
          return;
        }
        var connected = hasFlag ? connectedFlag === true : element.isConnected === true;
        if (!connected) {
          return;
        }
        var state = upgradeCandidate(element);
        if (state !== undefined && state.state === 'custom' && state.connected !== true) {
          state.connected = true;
          callCallback(state.def!.callbacks.connected, element);
        }
      });
    }
  };

// Upgrades candidate elements even while their target is disconnected.
(zipHost as unknown as { __zipCustomElementUpgrade: unknown }).__zipCustomElementUpgrade =
  function (nodes: CustomHookNodes | null | undefined): void {
    if (nodes === null || nodes === undefined) {
      return;
    }
    for (var index = 0; index < nodes.length; index++) {
      walk(nodes[index] as CustomNode | null | undefined, function (element: CustomHookElement) {
        if (element.nodeType !== 1) {
          return;
        }
        if (typeof zipHost.__zipAdoptElement === 'function') {
          zipHost.__zipAdoptElement(element);
        }
        upgradeCandidate(element);
      });
    }
  };

// Calls the disconnected callbacks of a subtree that was connected when the
// parser unlinked it, even though it is already detached now.
(
  zipHost as unknown as { __zipCustomElementDisconnectForced: unknown }
).__zipCustomElementDisconnectForced = function (nodes: CustomHookNodes | null | undefined): void {
  if (nodes === null || nodes === undefined) {
    return;
  }
  for (var index = 0; index < nodes.length; index++) {
    var node = nodes[index] as CustomHookElement | null | undefined;
    if (node === null || typeof node !== 'object') {
      continue;
    }
    walk(node, function (element: CustomHookElement) {
      if (element.nodeType !== 1) {
        return;
      }
      var state = STATES.get(element);
      if (state !== undefined && state.state === 'custom' && state.connected === true) {
        state.connected = false;
        callCallback(state.def!.callbacks.disconnected, element);
      }
    });
  }
};

// The hook before a removal: the disconnected callbacks of a connected
// subtree run while the subtree is still connected, as the standard says.
(zipHost as unknown as { __zipCustomElementDisconnect: unknown }).__zipCustomElementDisconnect =
  function (nodes: CustomHookNodes | null | undefined): void {
    if (
      (zipHost as unknown as { __zipSuppressConnection?: boolean }).__zipSuppressConnection ===
        true ||
      (zipHost as unknown as { __zipCustomElementsActive?: boolean }).__zipCustomElementsActive !==
        true
    ) {
      return;
    }
    if (nodes === null || nodes === undefined) {
      return;
    }
    for (var index = 0; index < nodes.length; index++) {
      var node = nodes[index] as CustomHookElement | null | undefined;
      if (node === null || typeof node !== 'object' || node.isConnected !== true) {
        continue;
      }
      walk(node, function (element: CustomHookElement) {
        if (element.nodeType !== 1) {
          return;
        }
        var state = STATES.get(element);
        if (state !== undefined && state.state === 'custom') {
          state.connected = false;
          callCallback(state.def!.callbacks.disconnected, element);
        }
      });
    }
  };

// The hook after `moveBefore`: the moved node stays connected, and each
// custom element in its shadow-including subtree runs `connectedMoveCallback`
// when it has one, otherwise `disconnectedCallback` then `connectedCallback`.
(zipHost as unknown as { __zipCustomElementMoved: unknown }).__zipCustomElementMoved = function (
  node: CustomHookElement | null,
): void {
  if (node === null || typeof node !== 'object' || node.isConnected !== true) {
    return;
  }
  walk(node, function (element: CustomHookElement) {
    if (element.nodeType !== 1) {
      return;
    }
    var state = upgradeCandidate(element);
    if (state === undefined || state.state !== 'custom') {
      return;
    }
    state.connected = true;
    var callbacks = state.def!.callbacks;
    try {
      if (callbacks.connectedMove !== null) {
        callbacks.connectedMove.call(element);
      } else {
        if (callbacks.disconnected !== null) {
          callbacks.disconnected.call(element);
        }
        if (callbacks.connected !== null) {
          callbacks.connected.call(element);
        }
      }
    } catch (error) {
      report(error);
    }
  });
};

// Runs the attributeChangedCallback of one custom element after an attribute
// write or removal.
(
  zipHost as unknown as { __zipCustomElementAttributeChanged: unknown }
).__zipCustomElementAttributeChanged = function (
  element: CustomHookElement | null,
  name: unknown,
  oldValue: unknown,
  newValue: unknown,
  namespace: unknown,
): void {
  if (
    (zipHost as unknown as { __zipCustomElementsActive?: boolean }).__zipCustomElementsActive !==
    true
  ) {
    return;
  }
  if (element === null || typeof element !== 'object' || element.nodeType !== 1) {
    return;
  }
  var state = STATES.get(element);
  if (state === undefined || state.state !== 'custom' || state.def === undefined) {
    return;
  }
  notifyAttributeChanged(
    state.def,
    element,
    String(name),
    oldValue === null || oldValue === undefined ? null : String(oldValue),
    newValue === null || newValue === undefined ? null : String(newValue),
    namespace === null || namespace === undefined || String(namespace) === ''
      ? null
      : String(namespace),
  );
};

// Runs the adoptedCallback of every custom element in the adopted subtree.
(zipHost as unknown as { __zipCustomElementAdopted: unknown }).__zipCustomElementAdopted =
  function (nodes: CustomHookNodes | null | undefined, oldDocument: unknown, newDocument: unknown) {
    if (
      (zipHost as unknown as { __zipCustomElementsActive?: boolean }).__zipCustomElementsActive !==
      true
    ) {
      return;
    }
    if (nodes === null || nodes === undefined) {
      return;
    }
    var source = nodes as unknown as CustomHookElement;
    if (source.nodeType === undefined && typeof nodes.length === 'number') {
      for (var index = 0; index < nodes.length; index++) {
        var entry = nodes[index] as CustomHookElement | null | undefined;
        if (entry === null || entry === undefined) continue;
        walk(entry, function (element: CustomHookElement) {
          if (element.nodeType !== 1) return;
          var state = STATES.get(element);
          if (state !== undefined && state.state === 'custom' && state.def !== undefined) {
            callCallback(state.def.callbacks.adopted, element, oldDocument, newDocument);
          }
        });
      }
      return;
    }
    walk(source, function (element: CustomHookElement) {
      if (element.nodeType !== 1) return;
      var state = STATES.get(element);
      if (state !== undefined && state.state === 'custom' && state.def !== undefined) {
        callCallback(state.def.callbacks.adopted, element, oldDocument, newDocument);
      }
    });
  };

// Kept for the registry surface: the callbacks of a definition.
(zipHost as unknown as { __zipCustomElementCallbacks: unknown }).__zipCustomElementCallbacks =
  function (element: CustomNode) {
    var state = STATES.get(element);
    return state === undefined || state.state !== 'custom' ? null : state.def!.callbacks;
  };
(
  zipHost as unknown as { __zipCustomElementFormAssociated: unknown }
).__zipCustomElementFormAssociated = function (element: CustomHookElement | null): boolean {
  if (element === null || typeof element !== 'object' || element.nodeType !== 1) {
    return false;
  }
  var state = STATES.get(element);
  var definition =
    state !== undefined && state.def !== undefined ? state.def! : definitionFor(element);
  if (definition === undefined) return false;
  try {
    return definition.ctor.formAssociated === true;
  } catch (error) {
    return false;
  }
};
