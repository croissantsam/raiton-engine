// Shadow root attachment and declarative shadow roots.
import { host as zipHost } from 'zip:host';
import { windowState } from '../../../shared/window-state';
import type { ShadowElement, ShadowInit } from './state';
import { OPEN, CLOSED, HOSTS, ROOTS, rootRecord, hostRecord, ROOT_LIST, ShadowRoot } from './state';
import { templateLower } from './template';
import { markSlotsDirty, scheduleSlotChange } from './slots';

function attachShadowHere(host: ShadowElement, init: ShadowInit | null | undefined): ShadowElement {
  if (!host || host.nodeType !== 1) {
    throw new TypeError('Illegal invocation');
  }
  if (host.namespaceURI !== 'http://www.w3.org/1999/xhtml') {
    throw new DOMException('This element does not support attachShadow', 'NotSupportedError');
  }
  var mode = init === null || init === undefined ? undefined : init.mode;
  if (mode !== OPEN && mode !== CLOSED) {
    throw new TypeError("The mode must be 'open' or 'closed'");
  }
  var hostName = typeof host.localName === 'string' ? host.localName : '';
  var customHost = hostName.indexOf('-') !== -1;
  var allowedHosts: Record<string, boolean> = {
    article: true,
    aside: true,
    blockquote: true,
    body: true,
    div: true,
    footer: true,
    h1: true,
    h2: true,
    h3: true,
    h4: true,
    h5: true,
    h6: true,
    header: true,
    main: true,
    nav: true,
    p: true,
    section: true,
    span: true,
  };
  // A custom element definition, autonomous or a customized built-in, can
  // disable shadow; read it before the local name rules.
  if (
    typeof zipHost.__zipCustomElementShadowDisabled === 'function' &&
    zipHost.__zipCustomElementShadowDisabled(host) === true
  ) {
    throw new DOMException('This element does not support attachShadow', 'NotSupportedError');
  }
  if (!customHost && allowedHosts[hostName] !== true) {
    throw new DOMException('This element does not support attachShadow', 'NotSupportedError');
  }
  if (customHost) {
    var features = null;
    try {
      features =
        (host as unknown as { constructor?: { disabledFeatures?: ArrayLike<unknown> | null } })
          .constructor?.disabledFeatures ?? null;
    } catch (error) {
      features = null;
    }
    if (features !== null && features !== undefined && typeof features.length === 'number') {
      for (var featureIndex = 0; featureIndex < features.length; featureIndex++) {
        if (features[featureIndex] === 'shadow') {
          throw new DOMException('This element does not support attachShadow', 'NotSupportedError');
        }
      }
    }
    // An element that upgrades late keeps the definition in the registry;
    // the class getter is not on the constructor until the upgrade runs.
    if (
      typeof zipHost.__zipCustomElementShadowDisabled === 'function' &&
      zipHost.__zipCustomElementShadowDisabled(host) === true
    ) {
      throw new DOMException('This element does not support attachShadow', 'NotSupportedError');
    }
  }
  var owner = host.ownerDocument;
  if (owner === null || owner === undefined) {
    throw new DOMException('The element has no document', 'NotSupportedError');
  }
  var existing = hostRecord(host);
  if (existing !== undefined) {
    if (existing.declarative !== true || existing.mode !== mode) {
      throw new DOMException('The element already hosts a shadow tree', 'NotSupportedError');
    }
    existing.declarative = false;
    var existingRoot = existing.root!;
    var existingRecord = rootRecord(existingRoot);
    if (existingRecord !== undefined) existingRecord.declarative = false;
    while (existingRoot.firstChild !== null) {
      existingRoot.removeChild(existingRoot.firstChild);
    }
    return existingRoot;
  }
  var clonable = init !== null && init !== undefined && init.clonable === true;
  var hasCustomRegistry =
    init !== null &&
    init !== undefined &&
    init.customElementRegistry !== undefined &&
    init.customElementRegistry !== null;
  var delegatesFocus = init !== null && init !== undefined && init.delegatesFocus === true;
  var serializable = init !== null && init !== undefined && init.serializable === true;
  var referenceTarget =
    init === null || init === undefined || init.referenceTarget === null || init.referenceTarget === undefined
      ? null
      : String(init.referenceTarget);
  var requestedAssignment = init !== null && init !== undefined ? init.slotAssignment : undefined;
  if (
    requestedAssignment !== undefined &&
    requestedAssignment !== null &&
    requestedAssignment !== 'manual' &&
    requestedAssignment !== 'named'
  ) {
    throw new TypeError("The slotAssignment must be 'manual' or 'named'");
  }
  var slotAssignment = requestedAssignment === 'manual' ? 'manual' : 'named';
  var root = owner.createDocumentFragment() as unknown as ShadowElement;
  Object.setPrototypeOf(root, ShadowRoot.prototype);
  root.__zipShadowRoot = true;
  if (
    init !== undefined &&
    init !== null &&
    init!.customElementRegistry !== undefined &&
    init!.customElementRegistry !== null &&
    typeof zipHost.__zipCustomElementShadowRoot === 'function'
  ) {
    zipHost.__zipCustomElementShadowRoot(root, init!.customElementRegistry);
  }
  var rootRecordValue = {
    host: host,
    mode: mode,
    clonable: clonable,
    delegatesFocus: delegatesFocus,
    serializable: serializable,
    slotAssignment: slotAssignment,
    referenceTarget: referenceTarget,
    customElementRegistry: hasCustomRegistry,
  };
  ROOTS.set(root, rootRecordValue);
  Object.defineProperty(root, '__zipShadowRecord', {
    value: rootRecordValue,
    configurable: true,
  });
  var hostRecordValue = {
    root: root,
    mode: mode,
    clonable: clonable,
    delegatesFocus: delegatesFocus,
    serializable: serializable,
    slotAssignment: slotAssignment,
    referenceTarget: referenceTarget,
    customElementRegistry: hasCustomRegistry,
  };
  HOSTS.set(host, hostRecordValue);
  Object.defineProperty(host, '__zipHostShadowRecord', {
    value: hostRecordValue,
    configurable: true,
  });
  ROOT_LIST.add(root);
  markSlotsDirty();
  if (typeof zipHost.__zipMarkShadowRoot === 'function') {
    zipHost.__zipMarkShadowRoot();
  }
  scheduleSlotChange();
  return root;
}

// A declarative shadow root: a `<template shadowrootmode>` in inserted markup
// becomes the shadow root of its parent element, and the template leaves the
// tree. A root inside the new shadow tree is attached too, because the walk
// continues over the moved children.
function attachDeclarativeChildren(parent: ShadowElement): void {
  var children = parent.childNodes;
  // Attaching a root removes its template, so walk a snapshot of the list.
  var list: ShadowElement[] = [];
  for (var at = 0; at < children.length; at++) list.push(children[at]!);
  for (var index = 0; index < list.length; index++) {
    attachDeclarativeIn(list[index]!);
  }
}

function attachDeclarativeIn(node: ShadowElement | null | undefined, skipHost?: boolean): void {
  if (node === null || typeof node !== 'object') {
    return;
  }
  var el = node as ShadowElement;
  if (skipHost !== true && el.nodeType === 1 && el.localName === 'template') {
    var mode = el.getAttribute('shadowrootmode');
    var host = el.parentNode;
    if (
      (mode === OPEN || mode === CLOSED) &&
      host !== null &&
      host !== undefined &&
      host.nodeType === 1
    ) {
      if (hostRecord(host) !== undefined) {
        return;
      }
      var init: {
        mode: unknown;
        delegatesFocus?: boolean;
        clonable?: boolean;
        serializable?: boolean;
        slotAssignment?: string;
        referenceTarget?: string | null;
      } = { mode: mode };
      if (el.hasAttribute('shadowrootdelegatesfocus')) init.delegatesFocus = true;
      if (el.hasAttribute('shadowrootclonable')) init.clonable = true;
      if (el.hasAttribute('shadowrootserializable')) init.serializable = true;
      var referenceTargetAttr = el.getAttribute('shadowrootreferencetarget');
      if (referenceTargetAttr !== null) init.referenceTarget = referenceTargetAttr;
      var assignment = el.getAttribute('shadowrootslotassignment');
      if (assignment !== null && templateLower(assignment) === 'manual') {
        init.slotAssignment = 'manual';
      }
      var root: ShadowElement | null = null;
      try {
        root = host.attachShadow(init as unknown);
      } catch (error) {
        root = null;
      }
      if (root === null) {
        return;
      }
      if (
        el.hasAttribute('shadowrootcustomelementregistry') &&
        typeof zipHost.__zipCustomElementShadowRoot === 'function'
      ) {
        zipHost.__zipCustomElementShadowRoot(root, null);
      }
      var created = hostRecord(host);
      if (created !== undefined) {
        created.declarative = true;
        created.availableToInternals = true;
        if (el.hasAttribute('shadowrootcustomelementregistry')) created.customElementRegistry = true;
      }
      var createdRoot = rootRecord(root);
      if (createdRoot !== undefined) {
        createdRoot.declarative = true;
        createdRoot.availableToInternals = true;
        if (el.hasAttribute('shadowrootcustomelementregistry')) {
          createdRoot.customElementRegistry = true;
        }
      }
      if (el.content !== null && el.content !== undefined) {
        root.appendChild(el.content);
      }
      if (typeof zipHost.__zipAdoptTree === 'function') {
        zipHost.__zipAdoptTree(root);
      }
      el.__zipDeclarativeRoot = root;
      el.__zipDeclarativeHost = host;
      host.removeChild(el);
      attachDeclarativeChildren(root);
      return;
    }
  }
  attachDeclarativeChildren(el);
  if (
    el.nodeType === 1 &&
    el.localName === 'template' &&
    el.content !== null &&
    el.content !== undefined
  ) {
    attachDeclarativeChildren(el.content);
  }
}

export function installAttach(): void {
  windowState(globalThis)['attachShadowHere'] = attachShadowHere;

  // `Element.attachShadow` and `Element.shadowRoot`.
  var proto = Element.prototype;
  if (Object.prototype.hasOwnProperty.call(proto, 'attachShadow') === false) {
    Object.defineProperty(proto, 'attachShadow', {
      value: function attachShadow(this: ShadowElement, init: ShadowInit | null | undefined) {
        if (!this || this.nodeType !== 1) {
          throw new TypeError('Illegal invocation');
        }
        var owner = this.ownerDocument;
        if (
          owner !== null &&
          owner !== undefined &&
          typeof zipHost.__zipRealmGlobalOfDocument === 'function'
        ) {
          var ownerRealm = zipHost.__zipRealmGlobalOfDocument(owner) as unknown as object | null;
          var ownerAttach = windowState(ownerRealm)['attachShadowHere'] as
            | ((element: unknown, init: unknown) => unknown)
            | undefined;
          if (
            ownerRealm !== null &&
            ownerRealm !== undefined &&
            ownerRealm !== globalThis &&
            typeof ownerAttach === 'function'
          ) {
            return ownerAttach(this, init);
          }
        }
        return attachShadowHere(this, init);
      },
      writable: true,
      enumerable: true,
      configurable: true,
    });
    Object.defineProperty(proto, 'shadowRoot', {
      get: function (this: ShadowElement) {
        if (!this || this.nodeType !== 1) {
          return null;
        }
        var record = hostRecord(this);
        return record === undefined || record.mode !== OPEN ? null : record.root;
      },
      enumerable: true,
      configurable: true,
    });
  }

  (
    zipHost as unknown as { __zipAttachDeclarativeShadowRoots: unknown }
  ).__zipAttachDeclarativeShadowRoots = function (nodes: ArrayLike<ShadowElement>) {
    for (var index = 0; index < nodes.length; index++) {
      attachDeclarativeIn(nodes[index]);
    }
  };
}
