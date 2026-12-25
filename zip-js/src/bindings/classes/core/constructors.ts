import { host as zipHost } from 'zip:host';
export function Node() {
  throw new TypeError('Illegal constructor');
}
export function CharacterData() {
  throw new TypeError('Illegal constructor');
}
export function Element() {
  throw new TypeError('Illegal constructor');
}
export function Comment(this: unknown, data: unknown) {
  if (!(this instanceof Comment)) {
    throw new TypeError('Illegal constructor');
  }
  return zipHost.__zipConstructNode('comment', data);
}
export function Text(this: unknown, data: unknown) {
  if (!(this instanceof Text)) {
    throw new TypeError('Illegal constructor');
  }
  return zipHost.__zipConstructNode('text', data);
}
export function DocumentFragment(this: unknown) {
  if (!(this instanceof DocumentFragment)) {
    throw new TypeError('Illegal constructor');
  }
  return zipHost.__zipConstructNode('fragment', undefined);
}
export function NodeList() {
  throw new TypeError('Illegal constructor');
}
export function CDATASection() {
  throw new TypeError('Illegal constructor');
}
