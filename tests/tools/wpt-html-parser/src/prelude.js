
(function () {
  'use strict';
  function Element(id) { this.__node = id; }
  Element.prototype.setAttribute = function (name, value) {
    __setAttribute(this.__node, String(name), String(value));
  };
  Element.prototype.getAttribute = function (name) {
    return __getAttribute(this.__node, String(name));
  };
  Element.prototype.remove = function () { __remove(this.__node); };
  Element.prototype.appendChild = function (child) {
    __appendChild(this.__node, child.__node);
    return child;
  };
  Object.defineProperty(Element.prototype, 'id', {
    get: function () {
      var value = __getAttribute(this.__node, 'id');
      return value === null ? '' : value;
    },
    set: function (value) { __setAttribute(this.__node, 'id', String(value)); }
  });
  function wrap(node) { return node > 0 ? new Element(node) : null; }
  function wrapped(nodes) { return Array.prototype.map.call(nodes, wrap); }
  var document = {
    write: function () { __write(Array.prototype.join.call(arguments, '')); },
    getElementById: function (id) { return wrap(__byId(String(id))); },
    getElementsByTagName: function (name) { return wrapped(__byTag(String(name))); },
    querySelector: function (selector) {
      return wrap(__querySelector(String(selector)));
    },
    appendChild: function (child) {
      __appendToDocument(child.__node);
      return child;
    }
  };
  Object.defineProperty(document, 'documentElement', {
    get: function () { return wrap(__documentElement()); }
  });
  globalThis.document = document;
  globalThis.Element = Element;
})();
