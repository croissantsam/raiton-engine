//! `NodeFilter` and `TreeWalker` for page scripts.
//!
//! The traversal algorithms stay in JavaScript because they only read the
//! `Node` surface of the wrappers: the parent, child and sibling links. The
//! document stays private to the realm session, so a walker holds
//! wrapper objects and never a raw node identifier.

use crate::ScriptError;
use v8::{Local, Object, PinScope};

/// The JavaScript classes and traversal algorithms for one realm.
const CLASSES: &str = r#"
(function (zipHost) {
  'use strict';

  // A callback interface object has no `prototype` own property, and `new`
  // throws: an arrow function has no `prototype` and is not a constructor.
  var NodeFilter = () => { throw new TypeError('Illegal constructor'); };
  var FILTER = {
    FILTER_ACCEPT: 1, FILTER_REJECT: 2, FILTER_SKIP: 3,
    SHOW_ALL: 0xFFFFFFFF, SHOW_ELEMENT: 0x1, SHOW_ATTRIBUTE: 0x2,
    SHOW_TEXT: 0x4, SHOW_CDATA_SECTION: 0x8, SHOW_ENTITY_REFERENCE: 0x10,
    SHOW_ENTITY: 0x20, SHOW_PROCESSING_INSTRUCTION: 0x40, SHOW_COMMENT: 0x80,
    SHOW_DOCUMENT: 0x100, SHOW_DOCUMENT_TYPE: 0x200,
    SHOW_DOCUMENT_FRAGMENT: 0x400, SHOW_NOTATION: 0x800
  };
  Object.keys(FILTER).forEach(function (name) {
    Object.defineProperty(NodeFilter, name, {
      value: FILTER[name], writable: false, enumerable: true, configurable: false
    });
  });

  // A node may come from another realm, whose `Node` is another function: the
  // standard asks for a node, not for one of this realm.
  function isNode(value) {
    return value !== null && typeof value === 'object' &&
           typeof value.nodeType === 'number' &&
           typeof value.nodeName === 'string';
  }

  function TreeWalker() { throw new TypeError('Illegal constructor'); }
  Object.defineProperty(TreeWalker.prototype, Symbol.toStringTag, {
    value: 'TreeWalker', configurable: true
  });
  TreeWalker.prototype.toString = function () { return '[object TreeWalker]'; };

  function toUnsignedLong(value) {
    var number = Number(value);
    if (!isFinite(number)) {
      return 0;
    }
    number = Math.trunc(number) % 4294967296;
    return number < 0 ? number + 4294967296 : number;
  }

  function filterNode(walker, node) {
    if (walker.__active) {
      throw new DOMException(
        'The filter is already active.', 'InvalidStateError'
      );
    }
    var bit = node.nodeType - 1;
    if (bit < 0 || (walker.__whatToShow & Math.pow(2, bit)) === 0) {
      return FILTER.FILTER_SKIP;
    }
    var filter = walker.__filter;
    if (filter === null) {
      return FILTER.FILTER_ACCEPT;
    }
    walker.__active = true;
    try {
      var result;
      try {
        var raw = typeof filter === 'function';
        var callable = raw ? filter : filter.acceptNode;
        if (typeof callable !== 'function') {
          throw realmTypeError(filter, 'The filter is not a function.') ||
                new TypeError('The filter is not a function.');
        }
        // A raw function filter runs with no receiver; an object filter runs
        // its `acceptNode` on itself.
        result = callable.call(raw ? undefined : filter, node);
      } catch (error) {
        // A filter of another realm gets a TypeError of its own realm, as the
        // callback interface of the standard says.
        if (error !== null && typeof error === 'object' && error.name === 'TypeError') {
          throw realmTypeError(filter, error.message) || error;
        }
        throw error;
      }
      return Number(result);
    } finally {
      walker.__active = false;
    }
  }

  // Builds a TypeError in the realm of `object`, so a filter of another realm
  // sees the error of its own realm.
  function realmTypeError(object, message) {
    if (typeof zipHost.__zipRealmGlobalOf === 'function') {
      try {
        var realm = zipHost.__zipRealmGlobalOf(object);
        if (realm !== null && realm !== undefined &&
            typeof realm.TypeError === 'function') {
          return new realm.TypeError(message);
        }
      } catch (ignored) {}
    }
    try {
      var realmFunction = object.constructor.constructor;
      var RealmTypeError = realmFunction('return TypeError')();
      return new RealmTypeError(message);
    } catch (error) {
      return null;
    }
  }

  function traverseChildren(walker, first) {
    var node = walker.__current;
    node = first ? node.firstChild : node.lastChild;
    while (node !== null) {
      var result = filterNode(walker, node);
      if (result === FILTER.FILTER_ACCEPT) {
        walker.__current = node;
        return node;
      }
      if (result === FILTER.FILTER_SKIP) {
        var child = first ? node.firstChild : node.lastChild;
        if (child !== null) {
          node = child;
          continue;
        }
      }
      while (node !== null) {
        var sibling = first ? node.nextSibling : node.previousSibling;
        if (sibling !== null) {
          node = sibling;
          break;
        }
        var parent = node.parentNode;
        if (parent === null || parent === walker.__root || parent === walker.__current) {
          return null;
        }
        node = parent;
      }
    }
    return null;
  }

  function traverseSiblings(walker, next) {
    var node = walker.__current;
    if (node === walker.__root) {
      return null;
    }
    while (true) {
      var sibling = next ? node.nextSibling : node.previousSibling;
      while (sibling !== null) {
        node = sibling;
        var result = filterNode(walker, node);
        if (result === FILTER.FILTER_ACCEPT) {
          walker.__current = node;
          return node;
        }
        sibling = next ? node.firstChild : node.lastChild;
        if (sibling === null || result === FILTER.FILTER_REJECT) {
          sibling = next ? node.nextSibling : node.previousSibling;
        }
      }
      node = node.parentNode;
      if (node === null || node === walker.__root) {
        return null;
      }
      if (filterNode(walker, node) === FILTER.FILTER_ACCEPT) {
        return null;
      }
    }
  }

  function previousNode(walker) {
    var node = walker.__current;
    while (node !== walker.__root) {
      var sibling = node.previousSibling;
      while (sibling !== null) {
        node = sibling;
        var result = filterNode(walker, node);
        while (result !== FILTER.FILTER_REJECT && node.firstChild !== null) {
          node = node.firstChild;
          result = filterNode(walker, node);
        }
        if (result === FILTER.FILTER_ACCEPT) {
          walker.__current = node;
          return node;
        }
        sibling = node.previousSibling;
      }
      if (node === walker.__root || node.parentNode === null) {
        return null;
      }
      node = node.parentNode;
      if (filterNode(walker, node) === FILTER.FILTER_ACCEPT) {
        walker.__current = node;
        return node;
      }
    }
    return null;
  }

  function nextNode(walker) {
    var node = walker.__current;
    var result = FILTER.FILTER_ACCEPT;
    while (true) {
      while (result !== FILTER.FILTER_REJECT && node.firstChild !== null) {
        node = node.firstChild;
        result = filterNode(walker, node);
        if (result === FILTER.FILTER_ACCEPT) {
          walker.__current = node;
          return node;
        }
      }
      var sibling = null;
      var temporary = node;
      while (temporary !== null) {
        if (temporary === walker.__root) {
          return null;
        }
        sibling = temporary.nextSibling;
        if (sibling !== null) {
          node = sibling;
          break;
        }
        temporary = temporary.parentNode;
      }
      if (sibling === null) {
        return null;
      }
      result = filterNode(walker, node);
      if (result === FILTER.FILTER_ACCEPT) {
        walker.__current = node;
        return node;
      }
    }
  }

  Object.defineProperty(TreeWalker.prototype, 'root', {
    get: function () { return this.__root; }, configurable: true
  });
  Object.defineProperty(TreeWalker.prototype, 'whatToShow', {
    get: function () { return this.__whatToShow; }, configurable: true
  });
  Object.defineProperty(TreeWalker.prototype, 'filter', {
    get: function () { return this.__filter; }, configurable: true
  });
  Object.defineProperty(TreeWalker.prototype, 'currentNode', {
    get: function () { return this.__current; },
    set: function (value) {
      if (!isNode(value)) {
        throw new TypeError("Failed to set 'currentNode': The value must be a node.");
      }
      this.__current = value;
    },
    configurable: true
  });

  var METHODS = {
    parentNode: function () {
      var node = this.__current;
      while (node !== null && node !== this.__root) {
        node = node.parentNode;
        if (node === null) {
          return null;
        }
        if (filterNode(this, node) === FILTER.FILTER_ACCEPT) {
          this.__current = node;
          return node;
        }
      }
      return null;
    },
    firstChild: function () { return traverseChildren(this, true); },
    lastChild: function () { return traverseChildren(this, false); },
    nextSibling: function () { return traverseSiblings(this, true); },
    previousSibling: function () { return traverseSiblings(this, false); },
    previousNode: function () { return previousNode(this); },
    nextNode: function () { return nextNode(this); }
  };
  Object.keys(METHODS).forEach(function (name) {
    Object.defineProperty(TreeWalker.prototype, name, {
      value: METHODS[name], writable: true, configurable: true
    });
  });

  zipHost.__zipCreateTreeWalker = function (root, whatToShow, filter) {
    if (!isNode(root)) {
      throw new TypeError(
        "Failed to execute 'createTreeWalker' on 'Document': The root must be a node."
      );
    }
    var walker = Object.create(TreeWalker.prototype);
    walker.__root = root;
    walker.__current = root;
    walker.__active = false;
    walker.__whatToShow = whatToShow === undefined ? 0xFFFFFFFF : toUnsignedLong(whatToShow);
    walker.__filter = filter === undefined ? null : filter;
    return walker;
  };

  // A factory installed on a prototype sends foreign-realm receivers to the
  // own factory of their document, so the result belongs to their realm.
  zipHost.__zipFactoryDispatcher = function (name, fallback) {
    var dispatcher = function () {
      var own = Object.getOwnPropertyDescriptor(this, name);
      if (own && typeof own.value === 'function' && own.value !== dispatcher) {
        return own.value.apply(this, arguments);
      }
      return fallback.apply(this, arguments);
    };
    try { Object.defineProperty(dispatcher, 'name', { value: name, configurable: true }); } catch (error) {}
    return dispatcher;
  };

  globalThis.NodeFilter = NodeFilter;
  globalThis.TreeWalker = TreeWalker;
})
"#;

/// Installs `NodeFilter` and the `TreeWalker` factory into the realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    let error = || ScriptError {
        name: "Error".to_owned(),
        message: "cannot install the traversal classes".to_owned(),
    };
    crate::js_modules::run_with_host(scope, CLASSES).ok_or_else(error)
}

/// Copies a factory function from the global object onto `object`.
pub(crate) fn install_factory(
    scope: &mut PinScope<'_, '_>,
    object: Local<'_, Object>,
    name: &str,
    global_name: &str,
) {
    let Some(factory) = crate::js_modules::lookup(scope, global_name) else {
        return;
    };
    let Some(key) = v8::String::new(scope, name) else {
        return;
    };
    object.set(scope, key.into(), factory);
    // The method also belongs on the interface prototype, so a method of a
    // frame realm can be called with a document of the page as `this`.
    if let Some(prototype) = object
        .get_prototype(scope)
        .and_then(|value| Local::<Object>::try_from(value).ok())
        && prototype
            .get(scope, key.into())
            .is_none_or(|value| value.is_undefined())
    {
        let mut installed = factory;
        if let Some(builder) = crate::js_modules::lookup(scope, "__zipFactoryDispatcher")
            .and_then(|value| Local::<v8::Function>::try_from(value).ok())
            && let Some(name_value) = v8::String::new(scope, name)
            && let Some(dispatched) =
                builder.call(scope, prototype.into(), &[name_value.into(), factory])
        {
            installed = dispatched;
        }
        prototype.set(scope, key.into(), installed);
    }
}
