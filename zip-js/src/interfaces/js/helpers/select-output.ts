// select-output module of the DOM interface helpers.
import { plainGet, plainHas } from './core-types';
import {
  OPTIONS_COLLECTIONS,
  OPTION_SELECTED,
  OPTION_SELECTED_DIRTY,
  SELECT_NONE_STATE,
  toUnsignedLong,
} from './form-state';
import type { El } from './focus-inert';
import { inputType } from './focus-inert';
import { htmlInterface } from './interfaces-core';
import { INDETERMINATE, INDETERMINATE_DIRTY, checkedOf, radioGroup } from './focus-helpers';
import {
  addOptionToSelect,
  childElementsOf,
  isHtmlTag,
  optionElements,
  recordSelectDefaults,
  selectedOptionsFor,
  setSelectLength,
  syncSelectedContent,
} from './select-tables';

export function optionsCollection(select: El) {
  var cached = OPTIONS_COLLECTIONS.get(select);
  if (cached !== undefined) return cached;
  interface OptionLike {
    nodeType?: number;
    localName?: string;
  }
  interface OptionsCollectionTarget {
    item?: (index: number) => unknown;
    namedItem?: (name: string) => unknown;
    add?: (element: OptionLike, before?: unknown) => void;
    remove?: (index: number) => void;
    selectedIndex?: number;
  }
  var target: OptionsCollectionTarget = {};
  function items() {
    return optionElements(select);
  }
  target.item = function item(index: number) {
    var list = items();
    var at = toUnsignedLong(index);
    return at < list.length ? list[at] : null;
  };
  function optionNamed(name: string) {
    var wanted = String(name);
    if (wanted === '') return null;
    var list = items();
    for (var index = 0; index < list.length; index++) {
      var id = plainGet(list[index]!, 'id');
      var optionName = plainGet(list[index]!, 'name');
      if (
        (id !== null && String(id) === wanted) ||
        (optionName !== null && String(optionName) === wanted)
      ) {
        return list[index];
      }
    }
    return null;
  }
  target.namedItem = function namedItem(name: string) {
    return optionNamed(name);
  };
  target.add = function add(element: OptionLike, before?: unknown) {
    if (
      element === null ||
      typeof element !== 'object' ||
      element.nodeType !== 1 ||
      (element.localName !== 'option' && element.localName !== 'optgroup')
    ) {
      throw new TypeError('The element must be an option or optgroup');
    }
    addOptionToSelect(select, element as unknown as El, before as unknown as El | null);
  };
  target.remove = function removeOption(index: number) {
    var list = items();
    var at = Math.floor(Number(index));
    if (!isFinite(at) || at < 0 || at >= list.length) return;
    var option = list[at];
    if (option!.parentNode !== null && option!.parentNode !== undefined) {
      option!.parentNode.removeChild(option!);
    }
  };
  Object.defineProperty(target, 'selectedIndex', {
    get: function () {
      return selectIndex(select);
    },
    set: function (value) {
      setSelectIndex(select, value);
    },
    configurable: true,
  });
  function isIndexKey(key: string) {
    return typeof key === 'string' && /^(0|[1-9][0-9]*)$/.test(key);
  }
  var collection = new Proxy(target, {
    get: function (object, key) {
      if (key === 'length') return items().length;
      if (key === Symbol.iterator) {
        return function () {
          return items()[Symbol.iterator]();
        };
      }
      if (isIndexKey(key as unknown as string)) return items()[Number(key)];
      if (typeof key === 'string' && !(key in object)) {
        var named = optionNamed(key);
        if (named !== null) return named;
      }
      return Reflect.get(object, key);
    },
    has: function (object, key) {
      if (key === 'length') return true;
      if (typeof key === 'string' && isIndexKey(key)) {
        return Number(key) < items().length;
      }
      return key in object;
    },
    getOwnPropertyDescriptor: function (object, key) {
      if (key === 'length') {
        return { value: items().length, writable: true, enumerable: false, configurable: false };
      }
      if (typeof key === 'string' && isIndexKey(key)) {
        var list = items();
        var at = Number(key);
        if (at < list.length) {
          return { value: list[at], writable: true, enumerable: true, configurable: true };
        }
      }
      return Reflect.getOwnPropertyDescriptor(object, key);
    },
    set: function (object, key, value) {
      if (key === 'length') {
        setSelectLength(select, value);
        return true;
      }
      if (key === 'selectedIndex') {
        setSelectIndex(select, value);
        return true;
      }
      if (isIndexKey(key as unknown as string)) {
        var at = Number(key);
        var list = items();
        if (value === null || value === undefined) {
          if (at < list.length) {
            var gone = list[at];
            if (gone!.parentNode !== null && gone!.parentNode !== undefined) {
              gone!.parentNode.removeChild(gone!);
            }
          }
          return true;
        }
        if (value.nodeType !== 1) return true;
        if (at < list.length) {
          var old = list[at];
          if (old!.parentNode !== null && old!.parentNode !== undefined) {
            old!.parentNode.insertBefore(value, old!);
            old!.parentNode.removeChild(old!);
          }
          return true;
        }
        var document_ = select.ownerDocument;
        while (list.length < at && document_ && typeof document_.createElement === 'function') {
          var filler = document_.createElement('option');
          select.appendChild(filler);
          list.push(filler as unknown as El);
        }
        select.appendChild(value);
        return true;
      }
      (object as unknown as Record<string, unknown>)[key as unknown as string] = value;
      return true;
    },
  });
  OPTIONS_COLLECTIONS.set(select, collection);
  return collection;
}

export var selectHookDepth = 0;

export function selectHook(select: El, key: string, named: unknown, checkOnly: unknown) {
  if (selectHookDepth > 0) return checkOnly ? false : undefined;
  selectHookDepth += 1;
  try {
    if (named) {
      var found = optionsCollection(select).namedItem(key);
      if (checkOnly) return found !== null;
      return found === null ? undefined : found;
    }
    var list = optionElements(select);
    var at = Number(key);
    var present = at >= 0 && at < list.length && at === Math.floor(at);
    if (checkOnly) return present;
    return present ? list[at] : undefined;
  } finally {
    selectHookDepth -= 1;
  }
}

export function tableCaption(table: El) {
  var children = table.children;
  for (var index = 0; index < children.length; index++) {
    if (isHtmlTag(children[index]! as unknown as El, 'caption')) return children[index];
  }
  return null;
}

export function tableHead(table: El) {
  var children = table.children;
  for (var index = 0; index < children.length; index++) {
    if (isHtmlTag(children[index]! as unknown as El, 'thead')) return children[index];
  }
  return null;
}

export function tableFoot(table: El) {
  var children = table.children;
  for (var index = 0; index < children.length; index++) {
    if (isHtmlTag(children[index]! as unknown as El, 'tfoot')) return children[index];
  }
  return null;
}

export function tableBodies(table: El) {
  return childElementsOf(table, function (child: El) {
    return isHtmlTag(child, 'tbody');
  });
}

export function isTableSection(element: El) {
  return isHtmlTag(element, 'thead') || isHtmlTag(element, 'tbody') || isHtmlTag(element, 'tfoot');
}

export function tableRowsOf(table: El) {
  var head: El[] = [];
  var middle: El[] = [];
  var foot: El[] = [];
  var children = table.children;
  for (var index = 0; index < children.length; index++) {
    var child = children[index];
    if (isHtmlTag(child! as unknown as El, 'tr')) {
      middle.push(child as unknown as El);
    } else if (isTableSection(child! as unknown as El)) {
      var target: El[] = isHtmlTag(child! as unknown as El, 'thead')
        ? head
        : isHtmlTag(child! as unknown as El, 'tfoot')
          ? foot
          : middle;
      var sectionRows = child!.children;
      for (var at = 0; at < sectionRows.length; at++) {
        if (isHtmlTag(sectionRows[at]! as unknown as El, 'tr'))
          target.push(sectionRows[at]! as unknown as El);
      }
    }
  }
  return head.concat(middle, foot);
}

export function sectionRowsOf(section: El) {
  return childElementsOf(section, function (child: El) {
    return isHtmlTag(child, 'tr');
  });
}

export function rowCellsOf(row: El) {
  return childElementsOf(row, function (child: El) {
    return isHtmlTag(child, 'td') || isHtmlTag(child, 'th');
  });
}

export function insertSectionAtTop(table: El, section: El) {
  var children = table.children;
  var reference = null;
  for (var index = 0; index < children.length; index++) {
    var child = children[index];
    if (
      !isHtmlTag(child! as unknown as El, 'caption') &&
      !isHtmlTag(child! as unknown as El, 'colgroup')
    ) {
      reference = child;
      break;
    }
  }
  if (reference !== null) table.insertBefore(section, reference!);
  else table.appendChild(section);
}

export var optionPrototype = htmlInterface('HTMLOptionElement').prototype;

export function indeterminateOf(element: El) {
  var kind = inputType(element);
  if (kind === 'radio') {
    if (checkedOf(element)) return false;
    var group = radioGroup(element);
    for (var index = 0; index < group.length; index++) {
      if (checkedOf(group[index]! as unknown as El)) return false;
    }
    return true;
  }
  if (kind === 'checkbox' && plainHas(element, 'switch')) return false;
  if (INDETERMINATE_DIRTY.has(element)) return INDETERMINATE.get(element) === true;
  return kind === 'checkbox' && plainHas(element, 'defaultindeterminate');
}

export function selectIndex(select: El) {
  var chosen = selectedOptionsFor(select);
  if (chosen.length === 0) return -1;
  var options = optionElements(select);
  for (var index = 0; index < options.length; index++) {
    if (options[index] === chosen[0]) return index;
  }
  return -1;
}

export function setSelectIndex(select: El, value: unknown) {
  recordSelectDefaults(select);
  var options = optionElements(select);
  var wanted = Number(value);
  var chosen =
    wanted >= 0 && wanted < options.length && wanted === Math.floor(wanted) ? wanted : -1;
  for (var index = 0; index < options.length; index++) {
    OPTION_SELECTED_DIRTY.add(options[index]!);
    OPTION_SELECTED.set(options[index]!, index === chosen);
  }
  if (chosen < 0) SELECT_NONE_STATE.set(select, { count: options.length });
  else SELECT_NONE_STATE.delete(select);
  syncSelectedContent(select);
}

// The default value of an `output` is its text in the default mode; once
// `value` is written, the default stays behind in the map.
export var OUTPUT_VALUE_MODE = new WeakSet<El>();

export var OUTPUT_DEFAULT = new WeakMap<El, string>();

export function outputText(output: El) {
  var text = output.textContent;
  return text === null || text === undefined ? '' : String(text);
}

export function outputValueSet(output: El, text: string) {
  if (OUTPUT_VALUE_MODE.has(output as unknown as WeakKey as unknown as El) !== true) {
    OUTPUT_DEFAULT.set(output as unknown as WeakKey as unknown as El, outputText(output));
    OUTPUT_VALUE_MODE.add(output as unknown as WeakKey as unknown as El);
  }
  output.textContent = text;
}

export function resetOutput(output: El) {
  var value =
    OUTPUT_VALUE_MODE.has(output as unknown as WeakKey as unknown as El) === true
      ? OUTPUT_DEFAULT.get(output as unknown as WeakKey as unknown as El)
      : outputText(output);
  OUTPUT_VALUE_MODE.delete(output as unknown as WeakKey as unknown as El);
  OUTPUT_DEFAULT.delete(output as unknown as WeakKey as unknown as El);
  output.textContent = value === undefined ? '' : String(value);
}
