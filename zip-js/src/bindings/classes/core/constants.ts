import { Node } from './constructors';

export function installConstants(): void {
  var NODE_TYPES: [string, number][] = [
    ['ELEMENT_NODE', 1],
    ['ATTRIBUTE_NODE', 2],
    ['TEXT_NODE', 3],
    ['CDATA_SECTION_NODE', 4],
    ['ENTITY_REFERENCE_NODE', 5],
    ['ENTITY_NODE', 6],

    ['PROCESSING_INSTRUCTION_NODE', 7],
    ['COMMENT_NODE', 8],
    ['DOCUMENT_NODE', 9],
    ['DOCUMENT_TYPE_NODE', 10],
    ['DOCUMENT_FRAGMENT_NODE', 11],
    ['NOTATION_NODE', 12],
  ];
  var POSITIONS: [string, number][] = [
    ['DOCUMENT_POSITION_DISCONNECTED', 1],
    ['DOCUMENT_POSITION_PRECEDING', 2],
    ['DOCUMENT_POSITION_FOLLOWING', 4],
    ['DOCUMENT_POSITION_CONTAINS', 8],
    ['DOCUMENT_POSITION_CONTAINED_BY', 16],
    ['DOCUMENT_POSITION_IMPLEMENTATION_SPECIFIC', 32],
  ];
  function defineConstants(target: object, values: [string, number][]): void {
    for (var index = 0; index < values.length; index++) {
      Object.defineProperty(target, values[index]![0], {
        value: values[index]![1],
        writable: false,
        enumerable: true,
        configurable: false,
      });
    }
  }
  defineConstants(Node, NODE_TYPES);
  defineConstants(Node.prototype, NODE_TYPES);
  defineConstants(Node, POSITIONS);
  defineConstants(Node.prototype, POSITIONS);
}
