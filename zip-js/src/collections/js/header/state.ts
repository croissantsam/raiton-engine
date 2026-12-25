import type { CollectionLookup, CollectionNode } from './types';

export var XHTML_NS = 'http://www.w3.org/1999/xhtml';
export var SVG_NS = 'http://www.w3.org/2000/svg';
export var MATHML_NS = 'http://www.w3.org/1998/Math/MathML';
export var INDEX_LIMIT = 4294967295;

export var BRAND = new WeakSet<object>();
export var ITEMS = new WeakMap<object, () => CollectionNode[]>();
export var NAMED = new WeakMap<object, CollectionLookup>();
export var ELEMENT_CHILDREN = new WeakMap<object, object>();
