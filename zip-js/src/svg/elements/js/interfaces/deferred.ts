import { host as zipHost } from 'zip:host';
import { isSvg } from './core.ts';
import { CONSTRUCTORS } from './constructors.ts';
import { namedFunction } from './accessors.ts';
import { ANIMATE_ELEMENTS, ensureSmil, installElementMethod, smilMethod } from './behavior.ts';

// ----- SVGAElement relList and Document.rootElement ------------------

export var A_PROTO = CONSTRUCTORS['SVGAElement']!.prototype;
Object.defineProperty(A_PROTO, 'relList', {
  configurable: true,
  enumerable: true,
  get: namedFunction('get relList', 0, function (this: Element) {
    if (!isSvg(this) || this.localName !== 'a') throw new TypeError('Illegal invocation');
    return zipHost.__zipTokenListFor(this, 'rel');
  }),
  set: namedFunction('set relList', 1, function (this: Element, value: unknown) {
    if (!isSvg(this) || this.localName !== 'a') throw new TypeError('Illegal invocation');
    var list = zipHost.__zipTokenListFor(this, 'rel');
    (list as { value: unknown }).value = String(value);
  }),
});
zipHost.__zipDefineSvgDeferredInterfaces = function () {
  if (
    typeof globalThis.Document === 'function' &&
    globalThis.Document.prototype &&
    !Object.prototype.hasOwnProperty.call(globalThis.Document.prototype, 'rootElement')
  ) {
    Object.defineProperty(globalThis.Document.prototype, 'rootElement', {
      configurable: true,
      enumerable: true,
      get: namedFunction('get rootElement', 0, function (this: Document) {
        if (this === null || typeof this !== 'object' || this.nodeType !== 9) {
          throw new TypeError('Illegal invocation');
        }
        var root = this.documentElement;
        return root && root.localName === 'svg' ? root : null;
      }),
    });
  }

  // ----- SVGAnimationElement attributes and timing methods --------------

  interface AnimationSetup {
    construct?: (this: unknown, first: unknown, second: unknown) => unknown;
    members?: (ctor: object, proto: object) => void;
  }
  var ANIMATION_HANDLERS = new WeakMap<object, Record<string, unknown>>();
  function animationBrand(element: Element) {
    ensureSmil();
    if (!isSvg(element) || ANIMATE_ELEMENTS.indexOf(element.localName) === -1) {
      throw new TypeError('Illegal invocation');
    }
  }
  var ANIMATION_PROTO = CONSTRUCTORS['SVGAnimationElement']!.prototype;
  Object.defineProperty(ANIMATION_PROTO, 'targetElement', {
    configurable: true,
    enumerable: true,
    get: namedFunction('get targetElement', 0, function (this: Element) {
      animationBrand(this);
      if (typeof zipHost.__zipSmilTargetOf === 'function') {
        return zipHost.__zipSmilTargetOf(this);
      }
      var href = this.getAttribute('href') || this.getAttribute('xlink:href');
      if (href === null || href === undefined || String(href).charAt(0) !== '#') return null;
      var id = String(href).slice(1);
      var doc = this.ownerDocument;
      if (doc && typeof doc.getElementById === 'function') return doc.getElementById(id);
      return null;
    }),
  });
  function inheritedAccessor(name: string): PropertyDescriptor | null {
    var proto = Object.getPrototypeOf(ANIMATION_PROTO);
    while (proto !== null && proto !== undefined) {
      var descriptor = Object.getOwnPropertyDescriptor(proto, name);
      if (descriptor !== undefined) return descriptor;
      proto = Object.getPrototypeOf(proto);
    }
    return null;
  }
  ['onbegin', 'onend', 'onrepeat'].forEach(function (name: string) {
    Object.defineProperty(ANIMATION_PROTO, name, {
      configurable: true,
      enumerable: true,
      get: namedFunction('get ' + name, 0, function (this: Element) {
        animationBrand(this);
        var descriptor = inheritedAccessor(name);
        if (descriptor && typeof descriptor.get === 'function') {
          return descriptor.get.call(this);
        }
        var handlers = ANIMATION_HANDLERS.get(this);
        var value = handlers === undefined ? undefined : handlers[name];
        return value === undefined ? null : value;
      }),
      set: namedFunction('set ' + name, 1, function (this: Element, value: unknown) {
        animationBrand(this);
        var descriptor = inheritedAccessor(name);
        if (descriptor && typeof descriptor.set === 'function') {
          descriptor.set.call(this, value);
          return;
        }
        var handlers = ANIMATION_HANDLERS.get(this);
        if (handlers === undefined) {
          handlers = Object.create(null) as Record<string, unknown>;
          ANIMATION_HANDLERS.set(this, handlers);
        }
        handlers[name] = typeof value === 'function' ? value : null;
      }),
    });
  });
  installElementMethod('SVGAnimationElement', ANIMATE_ELEMENTS, 'getStartTime', 0, function () {
    ensureSmil();
    if (zipHost.__zipSmilMethods as unknown) {
      return smilMethod('getStartTime', this, arguments);
    }
    return 0;
  });
  installElementMethod('SVGAnimationElement', ANIMATE_ELEMENTS, 'getCurrentTime', 0, function () {
    ensureSmil();
    var root = (this as unknown as { ownerSVGElement?: Element | null }).ownerSVGElement;
    if (
      root &&
      typeof (root as unknown as { getCurrentTime?: () => unknown }).getCurrentTime === 'function'
    ) {
      return (root as unknown as { getCurrentTime: () => unknown }).getCurrentTime();
    }
    return 0;
  });
  installElementMethod(
    'SVGAnimationElement',
    ANIMATE_ELEMENTS,
    'getSimpleDuration',
    0,
    function () {
      ensureSmil();
      if (zipHost.__zipSmilMethods as unknown) {
        return smilMethod('getSimpleDuration', this, arguments);
      }
      return 0;
    },
  );

  // ----- TimeEvent and ShadowAnimation ----------------------------------

  function defineStubInterface(
    name: string,
    length: number,
    parentName: string | null,
    setup?: AnimationSetup,
  ) {
    var parent = (
      parentName === null ? null : (globalThis as unknown as Record<string, unknown>)[parentName]
    ) as { prototype?: object } | null | undefined;
    var ctor = function (this: unknown, first: unknown, second: unknown) {
      if (!new.target) throw new TypeError('Illegal constructor');
      if (setup && typeof setup.construct === 'function') {
        return setup.construct.call(this, first, second);
      }
      throw new TypeError('Illegal constructor');
    };
    Object.defineProperty(ctor, 'name', { value: name, configurable: true });
    Object.defineProperty(ctor, 'length', { value: length, configurable: true });
    var proto =
      parent && parent.prototype
        ? Object.create(parent.prototype)
        : Object.create(Object.prototype);
    Object.defineProperty(ctor, 'prototype', {
      value: proto,
      writable: false,
      enumerable: false,
      configurable: false,
    });
    Object.defineProperty(proto, 'constructor', {
      value: ctor,
      writable: true,
      enumerable: false,
      configurable: true,
    });
    Object.defineProperty(proto, Symbol.toStringTag, {
      value: name,
      writable: false,
      enumerable: false,
      configurable: true,
    });
    Object.setPrototypeOf(ctor, parent || Function.prototype);
    Object.defineProperty(globalThis, name, {
      value: ctor,
      writable: true,
      enumerable: false,
      configurable: true,
    });
    if (setup && typeof setup.members === 'function') setup.members(ctor, proto);
    return ctor;
  }
  if (
    typeof globalThis.Event === 'function' &&
    !(globalThis as unknown as Record<string, unknown>)['TimeEvent']
  ) {
    defineStubInterface('TimeEvent', 0, 'Event', {
      members: function (ctor: object, proto: object) {
        function stateOf(object: unknown) {
          throw new TypeError('Illegal invocation');
        }
        Object.defineProperty(proto, 'view', {
          configurable: true,
          enumerable: true,
          get: namedFunction('get view', 0, function (this: unknown) {
            return stateOf(this);
          }),
        });
        Object.defineProperty(proto, 'detail', {
          configurable: true,
          enumerable: true,
          get: namedFunction('get detail', 0, function (this: unknown) {
            return stateOf(this);
          }),
        });
        Object.defineProperty(proto, 'initTimeEvent', {
          configurable: true,
          enumerable: true,
          writable: true,
          value: namedFunction('initTimeEvent', 1, function (this: unknown) {
            throw new TypeError('Illegal invocation');
          }),
        });
      },
    });
  }
  var SHADOW_STATE = new WeakMap<object, unknown>();
  if (
    typeof globalThis.Animation === 'function' &&
    !(globalThis as unknown as Record<string, unknown>)['ShadowAnimation']
  ) {
    defineStubInterface('ShadowAnimation', 2, 'Animation', {
      construct: function (this: unknown, source: unknown, newTarget: unknown) {
        if (!source || typeof source !== 'object' || !(source instanceof globalThis.Animation)) {
          throw new TypeError('source must be an Animation');
        }
        if (!newTarget || typeof newTarget !== 'object') {
          throw new TypeError('newTarget must be an Element or CSSPseudoElement');
        }
        SHADOW_STATE.set(this as object, source);
      },
      members: function (ctor: object, proto: object) {
        Object.defineProperty(proto, 'sourceAnimation', {
          configurable: true,
          enumerable: true,
          get: namedFunction('get sourceAnimation', 0, function (this: object) {
            if (!SHADOW_STATE.has(this)) throw new TypeError('Illegal invocation');
            return SHADOW_STATE.get(this);
          }),
        });
      },
    });
  }
};
zipHost.__zipDefineSvgDeferredInterfaces();
