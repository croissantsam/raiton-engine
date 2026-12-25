//! `Node.compareDocumentPosition` and `Node.isEqualNode`.
//!
//! The feature-module contract is in [`super`]. The tree order is computed in
//! JavaScript by walking the ancestors of the two nodes, so the module needs no
//! new document access. The doctype identifiers come from one host function,
//! because the wrapper of a doctype has no getter for them yet.

use super::bindings::{error, node_from_object, string};
use super::with_session;
use crate::ScriptError;
use v8::{FunctionCallbackArguments, Local, Object, PinScope, ReturnValue, Value};

/// The order and equality methods of one realm.
const CLASSES: &str = r#"
(function (zipHost) {
  'use strict';

  var DISCONNECTED = 1;
  var PRECEDING = 2;
  var FOLLOWING = 4;
  var CONTAINS = 8;
  var CONTAINED_BY = 16;
  var IMPLEMENTATION_SPECIFIC = 32;
  var ATTRIBUTE_NODE = 2;
  var ELEMENT_NODE = 1;
  var DOCTYPE_NODE = 10;
  var PROCESSING_INSTRUCTION_NODE = 7;

  // One stable number per node, so the order of two disconnected nodes is the
  // same in both directions.
  var ids = new WeakMap();
  var nextId = 1;

  function idOf(node) {
    var id = ids.get(node);
    if (id === undefined) {
      id = nextId;
      nextId += 1;
      ids.set(node, id);
    }
    return id;
  }

  function rootOf(node) {
    var root = node;
    while (root.parentNode !== null) {
      root = root.parentNode;
    }
    return root;
  }

  function disconnected(reference, other) {
    var flag = idOf(other) < idOf(reference) ? PRECEDING : FOLLOWING;
    return DISCONNECTED + IMPLEMENTATION_SPECIFIC + flag;
  }

  // The node before `node` in tree order, or null at the start of the tree.
  function previousNode(node) {
    if (node.previousSibling !== null) {
      node = node.previousSibling;
      while (node.lastChild !== null) {
        node = node.lastChild;
      }
      return node;
    }
    return node.parentNode;
  }

  function isAncestor(ancestor, node) {
    var parent = node.parentNode;
    while (parent !== null) {
      if (parent === ancestor) {
        return true;
      }
      parent = parent.parentNode;
    }
    return false;
  }

  // The position of the attribute in its element, or -1.
  function attributeIndex(attribute) {
    var element = attribute.ownerElement;
    if (element === null || element === undefined) {
      return -1;
    }
    var list = element.attributes;
    for (var index = 0; index < list.length; index++) {
      if (list[index] === attribute) {
        return index;
      }
    }
    return -1;
  }

  function comparePositions(reference, other) {
    if (reference === other) {
      return 0;
    }
    var refIsAttribute = reference.nodeType === ATTRIBUTE_NODE;
    var otherIsAttribute = other.nodeType === ATTRIBUTE_NODE;
    var refElement = refIsAttribute ? reference.ownerElement : reference;
    var otherElement = otherIsAttribute ? other.ownerElement : other;
    if (refElement === null || refElement === undefined ||
        otherElement === null || otherElement === undefined) {
      return disconnected(reference, other);
    }
    if (refIsAttribute && otherIsAttribute) {
      if (refElement !== otherElement) {
        return disconnected(reference, other);
      }
      var refIndex = attributeIndex(reference);
      var otherIndex = attributeIndex(other);
      if (refIndex === -1 || otherIndex === -1) {
        return disconnected(reference, other);
      }
      return refIndex < otherIndex ? FOLLOWING : PRECEDING;
    }
    if (rootOf(refElement) !== rootOf(otherElement)) {
      return disconnected(reference, other);
    }
    // An attribute stands inside its element, before its children.
    if (refIsAttribute && other === refElement) {
      return CONTAINS + PRECEDING;
    }
    if (otherIsAttribute && refElement === otherElement) {
      return CONTAINED_BY + FOLLOWING;
    }
    if (isAncestor(otherElement, refElement)) {
      return CONTAINS + PRECEDING;
    }
    if (isAncestor(refElement, otherElement)) {
      return CONTAINED_BY + FOLLOWING;
    }
    var walk = previousNode(reference);
    while (walk !== null && walk !== other) {
      walk = previousNode(walk);
    }
    return walk === other ? PRECEDING : FOLLOWING;
  }

  function doctypeInfo(node) {
    var read = zipHost.__zipDoctypeInfo;
    return read === undefined ? null : read(node);
  }

  function sameAttributes(left, right) {
    if (left.nodeType !== ELEMENT_NODE) {
      return true;
    }
    var mine = left.attributes;
    var theirs = right.attributes;
    if (mine.length !== theirs.length) {
      return false;
    }
    for (var index = 0; index < mine.length; index++) {
      var attribute = mine[index];
      var found = false;
      for (var other = 0; other < theirs.length; other++) {
        if (theirs[other].localName === attribute.localName &&
            theirs[other].namespaceURI === attribute.namespaceURI) {
          found = theirs[other].value === attribute.value;
          break;
        }
      }
      if (!found) {
        return false;
      }
    }
    return true;
  }

  function equalNodes(left, right) {
    if (left === right) {
      return true;
    }
    if (!left || !right || left.nodeType !== right.nodeType) {
      return false;
    }
    switch (left.nodeType) {
      case DOCTYPE_NODE:
        var mine = doctypeInfo(left);
        return mine !== null && mine === doctypeInfo(right);
      case ELEMENT_NODE:
        if (left.namespaceURI !== right.namespaceURI ||
            left.prefix !== right.prefix ||
            left.localName !== right.localName ||
            !sameAttributes(left, right)) {
          return false;
        }
        break;
      case ATTRIBUTE_NODE:
        if (left.namespaceURI !== right.namespaceURI ||
            left.localName !== right.localName ||
            left.value !== right.value) {
          return false;
        }
        break;
      case PROCESSING_INSTRUCTION_NODE:
        if (left.target !== right.target || left.data !== right.data) {
          return false;
        }
        break;
      default:
        if (left.data !== right.data) {
          return false;
        }
        break;
    }
    var mineChildren = left.childNodes;
    var theirChildren = right.childNodes;
    if (mineChildren.length !== theirChildren.length) {
      return false;
    }
    for (var index = 0; index < mineChildren.length; index++) {
      if (!equalNodes(mineChildren[index], theirChildren[index])) {
        return false;
      }
    }
    return true;
  }

  Object.defineProperty(Node.prototype, 'compareDocumentPosition', {
    value: function (other) {
      if (other === null || typeof other !== 'object' || typeof other.nodeType !== 'number') {
        throw new TypeError('The argument is not a node.');
      }
      return comparePositions(this, other);
    },
    writable: true,
    configurable: true
  });

  Object.defineProperty(Node.prototype, 'isEqualNode', {
    value: function (other) {
      if (other === null || other === undefined) {
        return false;
      }
      return equalNodes(this, other);
    },
    writable: true,
    configurable: true
  });

  if (Node.prototype.DOCUMENT_POSITION_DISCONNECTED === undefined) {
    [['DOCUMENT_POSITION_DISCONNECTED', DISCONNECTED],
     ['DOCUMENT_POSITION_PRECEDING', PRECEDING],
     ['DOCUMENT_POSITION_FOLLOWING', FOLLOWING],
     ['DOCUMENT_POSITION_CONTAINS', CONTAINS],
     ['DOCUMENT_POSITION_CONTAINED_BY', CONTAINED_BY],
     ['DOCUMENT_POSITION_IMPLEMENTATION_SPECIFIC', IMPLEMENTATION_SPECIFIC]
    ].forEach(function (pair) {
      Object.defineProperty(Node.prototype, pair[0], {
        value: pair[1], writable: false, configurable: true
      });
    });
  }
})
"#;

/// Installs the order methods on `Node.prototype`.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::run_with_host(scope, CLASSES)
        .ok_or_else(|| error("cannot install the order classes"))?;
    crate::js_modules::set_function(scope, "__zipDoctypeInfo", doctype_info);
    Ok(())
}

/// Adds the order hooks to the `document` object.
pub(crate) fn install_document(_scope: &mut PinScope<'_, '_>, _document: Local<'_, Object>) {}

/// Returns `name`, `publicId` and `systemId` of a doctype, joined by unit
/// separators, or null for another node.
///
/// A doctype wrapper has no getter for the two identifiers yet, so the equality
/// test reads them here.
fn doctype_info(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = arguments
        .get(0)
        .to_object(scope)
        .and_then(|object| node_from_object(scope, object))
    else {
        return;
    };
    let info = with_session(|session| {
        let doctype = session.document.node(node)?.data().as_doctype()?;
        Some(format!(
            "{}\u{1f}{}\u{1f}{}",
            doctype.name(),
            doctype.public_id().unwrap_or(""),
            doctype.system_id().unwrap_or("")
        ))
    })
    .flatten();
    match info.and_then(|info| string(scope, &info)) {
        Some(info) => return_value.set(info.into()),
        None => return_value.set(v8::null(scope).into()),
    }
}
