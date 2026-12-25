import type { NodeRecord } from './types';
import { CharacterData } from './constructors';
import {
  characterData,
  setCharacterData,
  toUnsignedLong,
  editData,
  indexSizeError,
  requireArguments,
} from './helpers';

export function installCharacterData(): void {
  var DATA_GETTERS = ['data', 'nodeValue', 'textContent'];
  for (var index = 0; index < DATA_GETTERS.length; index++) {
    Object.defineProperty(CharacterData.prototype, DATA_GETTERS[index]!, {
      get: function (this: NodeRecord) {
        return characterData(this);
      },
      set: function (this: NodeRecord, value: unknown) {
        setCharacterData(this, value === null ? '' : String(value));
      },
      configurable: true,
    });
  }
  Object.defineProperty(CharacterData.prototype, 'length', {
    get: function (this: NodeRecord) {
      return characterData(this).length;
    },
    configurable: true,
  });

  Object.defineProperty(CharacterData.prototype, 'substringData', {
    value: function (this: NodeRecord, offset: unknown, count: unknown) {
      requireArguments('substringData', 2, arguments.length);
      var text = characterData(this);
      var start = toUnsignedLong(offset);
      if (start > text.length) {
        throw indexSizeError();
      }
      var end = Math.min(start + toUnsignedLong(count), text.length);
      return text.substring(start, end);
    },
    writable: true,
    configurable: true,
  });
  Object.defineProperty(CharacterData.prototype, 'appendData', {
    value: function (this: NodeRecord, data: unknown) {
      requireArguments('appendData', 1, arguments.length);
      setCharacterData(this, characterData(this) + String(data));
    },
    writable: true,
    configurable: true,
  });
  Object.defineProperty(CharacterData.prototype, 'insertData', {
    value: function (this: NodeRecord, offset: unknown, data: unknown) {
      requireArguments('insertData', 2, arguments.length);
      editData(this, toUnsignedLong(offset), 0, String(data));
    },
    writable: true,
    configurable: true,
  });
  Object.defineProperty(CharacterData.prototype, 'deleteData', {
    value: function (this: NodeRecord, offset: unknown, count: unknown) {
      requireArguments('deleteData', 2, arguments.length);
      editData(this, toUnsignedLong(offset), toUnsignedLong(count), '');
    },
    writable: true,
    configurable: true,
  });
  Object.defineProperty(CharacterData.prototype, 'replaceData', {
    value: function (this: NodeRecord, offset: unknown, count: unknown, data: unknown) {
      requireArguments('replaceData', 3, arguments.length);
      editData(this, toUnsignedLong(offset), toUnsignedLong(count), String(data));
    },
    writable: true,
    configurable: true,
  });
}
