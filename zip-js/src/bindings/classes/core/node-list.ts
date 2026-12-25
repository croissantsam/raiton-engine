import { host as zipHost } from 'zip:host';
import { NodeList } from './constructors';
import { staticNodes, liveHosts, genericLiveNodes } from './state';
import { listItem } from './helpers';

export function installNodeList(): void {
  Object.defineProperty(NodeList.prototype, 'length', {
    get: function (this: unknown) {
      var nodes = staticNodes.get(this as object);
      if (nodes !== undefined) {
        return nodes.length;
      }
      var host = liveHosts.get(this as object);
      if (host !== undefined) {
        return zipHost.__zipChildCount(host);
      }
      var items = genericLiveNodes.get(this as object);
      if (items !== undefined) {
        return items().length;
      }
      throw new TypeError('Illegal invocation');
    },
    enumerable: true,
    configurable: true,
  });
  Object.defineProperty(NodeList.prototype, 'item', {
    value: function item(index: unknown) {
      return listItem(this, index);
    },
    writable: true,
    enumerable: true,
    configurable: true,
  });
  Object.defineProperty(NodeList.prototype, Symbol.toStringTag, {
    value: 'NodeList',
    configurable: true,
  });
}
