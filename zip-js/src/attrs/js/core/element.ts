import { host as zipHost } from 'zip:host';
import type { AttributeRow } from './types';
import { XHTML_NS, attributeName, checkName, checkNewAttributeName, requireElement } from './state';
import { accessor, method } from './dom';
import { adopt, adoptNS, detach, findAttribute, surrender } from './attributes';
import { namedMap } from './maps';

export function installElement(): void {
  var elementProto = Element.prototype;

  accessor(elementProto, 'attributes', function () {
    requireElement(this);
    return namedMap(this);
  });

  method(elementProto, 'hasAttribute', function (name) {
    var qualified = attributeName(this, checkName(name));
    requireElement(this);
    return zipHost.__zipAttributeGet(this, qualified, true) !== null;
  });

  method(elementProto, 'hasAttributes', function () {
    return requireElement(this).length > 0;
  });

  method(elementProto, 'getAttributeNames', function () {
    return requireElement(this).map(function (row: AttributeRow) {
      return row[0];
    });
  });

  method(elementProto, 'getAttributeNode', function (name) {
    var qualified = String(name);
    if (qualified === '') {
      return null;
    }
    var rows = requireElement(this);
    return findAttribute(this, rows, attributeName(this, qualified), true);
  });

  method(elementProto, 'setAttributeNode', function (attr) {
    requireElement(this);
    return adopt(this, attr);
  });

  method(elementProto, 'setAttributeNodeNS', function (attr) {
    requireElement(this);
    return adoptNS(this, attr);
  });

  method(elementProto, 'removeAttributeNode', function (attr) {
    requireElement(this);
    return detach(this, attr);
  });

  method(elementProto, 'removeAttribute', function (name) {
    var qualified = attributeName(this, checkName(name));
    requireElement(this);
    surrender(this, qualified);
    zipHost.__zipAttributeRemove(this, qualified);
  });

  // `toggleAttribute` looks at the qualified name over the whole attribute
  // list, namespaces included, so it removes the first attribute whose name
  // matches even when that attribute is in a namespace. The name is checked
  // before `force` decides anything, so an invalid name throws every time.
  method(elementProto, 'toggleAttribute', function (qualifiedName, force) {
    var qualified = attributeName(this, checkNewAttributeName(qualifiedName));
    var rows = requireElement(this);
    var stored: string | null = null;
    for (var index = 0; index < rows.length; index++) {
      var row = rows[index]!;
      if (row[0] === qualified) {
        stored = row[0];
        break;
      }
    }
    var present = stored !== null;
    if (force === undefined) {
      if (present) {
        surrender(this, stored!);
        zipHost.__zipAttributeRemove(this, stored!);
        return false;
      }
      zipHost.__zipAttributeSet(this, qualified, '');
      return true;
    }
    if (force) {
      if (!present) {
        zipHost.__zipAttributeSet(this, qualified, '');
      }
      return true;
    }
    if (present) {
      surrender(this, stored!);
      zipHost.__zipAttributeRemove(this, stored!);
    }
    return false;
  });
}
