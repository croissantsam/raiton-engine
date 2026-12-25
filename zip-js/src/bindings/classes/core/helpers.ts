import { host as zipHost } from 'zip:host';
import type { NodeRecord } from './types';
import { NodeList } from './constructors';
import { DOMException } from './dom-exception';
import { staticNodes, liveHosts, genericLiveNodes } from './state';

export function listItem(list: unknown, index: unknown): NodeRecord | null {
  var nodes = staticNodes.get(list as object);
  if (nodes !== undefined) {
    var position = Number(index);
    if (!(position >= 0) || position % 1 !== 0 || position >= nodes.length) {
      return null;
    }
    return nodes[position]!;
  }
  var host = liveHosts.get(list as object);
  if (host !== undefined) {
    return zipHost.__zipChildAt(host, Number(index)) as NodeRecord | null;
  }
  var items = genericLiveNodes.get(list as object);
  if (items !== undefined) {
    var nodes: NodeRecord[] | undefined = items();
    var position = Number(index);
    if (!(position >= 0) || position % 1 !== 0 || position >= nodes.length) {
      return null;
    }
    return nodes[position]!;
  }
  throw new TypeError('Illegal invocation');
}

export function rememberCharacterData(node: NodeRecord, text: unknown, stored: unknown): void {
  Object.defineProperty(node, '__zipData', {
    value: text,
    writable: true,
    enumerable: false,
    configurable: true,
  });
  Object.defineProperty(node, '__zipStored', {
    value: stored,
    writable: true,
    enumerable: false,
    configurable: true,
  });
}
export function characterData(node: NodeRecord): string {
  var stored: unknown = zipHost.__zipNodeRead(node, 'nodeValue');
  if (stored === undefined || stored === null) {
    stored = '';
  }
  if (Object.prototype.hasOwnProperty.call(node, '__zipData') && node.__zipStored === stored) {
    return node.__zipData as string;
  }
  rememberCharacterData(node, stored, stored);
  return stored as string;
}
export function setCharacterData(node: NodeRecord, text: string): void {
  zipHost.__zipSetData(node, text);
  var stored: unknown = zipHost.__zipNodeRead(node, 'nodeValue');
  rememberCharacterData(
    node,
    text,
    stored === undefined || stored === null ? '' : (stored as string),
  );
}
export function toUnsignedLong(value: unknown): number {
  var number = Number(value);
  if (!isFinite(number)) {
    return 0;
  }
  number = Math.trunc(number) % 4294967296;
  return number < 0 ? number + 4294967296 : number;
}
export function indexSizeError(): Error {
  return new (DOMException as unknown as new (message: string, name: string) => Error)(
    'The offset is larger than the data length.',
    'IndexSizeError',
  );
}
export function editData(node: NodeRecord, offset: number, count: number, data: string): void {
  var text = characterData(node);
  if (offset > text.length) {
    throw indexSizeError();
  }
  var end = Math.min(offset + count, text.length);
  setCharacterData(node, text.substring(0, offset) + data + text.substring(end));
}
export function requireArguments(name: string, required: number, given: number): void {
  if (given < required) {
    throw new TypeError(
      "Failed to execute '" +
        name +
        "': " +
        required +
        ' arguments required, but only ' +
        given +
        ' present.',
    );
  }
}

export function staticList(nodes: NodeRecord[]): object {
  var list = Object.create(NodeList.prototype);
  for (var index = 0; index < nodes.length; index++) {
    Object.defineProperty(list, index, {
      value: nodes[index],
      writable: false,
      enumerable: true,
      configurable: true,
    });
  }
  staticNodes.set(list, nodes);
  return list;
}

export function documentOf(node: NodeRecord): NodeRecord {
  return (node.nodeType === 9 ? node : node.ownerDocument) as NodeRecord;
}

export function convertNodes(node: NodeRecord, args: ArrayLike<unknown>): NodeRecord[] {
  var nodes: NodeRecord[] = [];
  var document = documentOf(node);
  for (var index = 0; index < args.length; index++) {
    var value = args[index];
    // A node of another realm is still a node: `instanceof` compares the
    // prototypes of one realm, so it would turn a frame node into text.
    if (
      value !== null &&
      typeof value === 'object' &&
      typeof (value as { nodeType?: unknown }).nodeType === 'number'
    ) {
      nodes.push(value as NodeRecord);
    } else {
      nodes.push(document.createTextNode(String(value)));
    }
  }
  return nodes;
}

export function nextNotIn(node: NodeRecord, nodes: NodeRecord[]): NodeRecord | null {
  var next = node.nextSibling;
  while (next && nodes.indexOf(next) !== -1) {
    next = next.nextSibling;
  }
  return next;
}

// "Convert nodes into a node": one node is itself, so a single node is
// inserted before any move happens and a refused insert leaves the tree as
// it was. Several nodes become one fragment, which pre-inserts as a whole, so
// a document refuses a second element before anything lands.
export function collectNodes(parent: NodeRecord, nodes: NodeRecord[]): NodeRecord {
  var fragment = documentOf(parent).createDocumentFragment();
  for (var index = 0; index < nodes.length; index++) {
    fragment.appendChild(nodes[index]!);
  }
  return fragment;
}

export function insertNodes(
  parent: NodeRecord,
  nodes: NodeRecord[],
  reference: NodeRecord | null | undefined,
): void {
  if (nodes.length === 0) {
    return;
  }
  var node = nodes.length === 1 ? nodes[0]! : collectNodes(parent, nodes);
  parent.insertBefore(node, reference as NodeRecord | null);
}

export function xmlOwner(node: NodeRecord): boolean {
  var owner = node.ownerDocument;
  return (
    owner !== null &&
    owner !== undefined &&
    typeof owner.contentType === 'string' &&
    owner.contentType !== 'text/html'
  );
}
