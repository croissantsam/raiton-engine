import type { NodeRecord } from './types';

export var staticNodes = new WeakMap<object, NodeRecord[]>();
export var liveHosts = new WeakMap<object, unknown>();
export var genericLiveNodes = new WeakMap<object, () => NodeRecord[]>();
export var childLists = new WeakMap();
export var listMethods = Object.create(null);
listMethods.keys = Array.prototype.keys;
listMethods.entries = Array.prototype.entries;
listMethods.forEach = Array.prototype.forEach;
if (Array.prototype.values) {
  listMethods.values = Array.prototype.values;
}
