// select-tables module of the DOM interface helpers.
import { host as zipHost } from 'zip:host';
import {
  DIRECTIONLESS_INPUT_TYPES,
  HTML_NAMESPACE,
  plainGet,
  plainHas,
  strongDirectionOfText,
} from './core-types';
import {
  OPTION_SELECTED,
  OPTION_SELECTED_DIRTY,
  SELECT_DEFAULTS,
  SELECT_NONE_STATE,
} from './form-state';
import type { El } from './focus-inert';
import { inputType } from './focus-inert';
import { TABLE_COLLECTIONS, slotHostOf } from './focus-helpers';
import {
  controlValue,
  isInput,
  isTextarea,
  optionExplicitSelected,
  optionValue,
} from './form-controls';

export function firstStrongInChildren(element: El): string | null {
  var children = element.childNodes;
  if (!children) return null;
  for (var index = 0; index < children.length; index++) {
    var child = children[index];
    if (child === null || child === undefined) continue;
    if (child.nodeType === 1) {
      var name = String((child as unknown as El).localName || '').toLowerCase();
      var namespace = (child as unknown as El).namespaceURI;
      if (name === 'template') continue;
      if (
        namespace === 'http://www.w3.org/1999/xhtml' &&
        (name === 'script' || name === 'style' || name === 'textarea' || name === 'bdi')
      ) {
        continue;
      }
      var childDir = plainGet(child as unknown as Element, 'dir');
      var childDirValue = null;
      if (childDir !== null && childDir !== undefined) {
        childDirValue = String(childDir).trim().toLowerCase();
        if (childDirValue === 'ltr' || childDirValue === 'rtl' || childDirValue === 'auto')
          continue;
      }
      if (isHtmlTag(child as unknown as El, 'slot'))
        return slotDirectionality(child as unknown as El);
      var nested: string | null = firstStrongInChildren(child as unknown as El);
      if (nested !== null) return nested;
    } else if (child.nodeType === 3 || child.nodeType === 4) {
      var direction = strongDirectionOfText((child as unknown as El)['data'] as unknown as string);
      if (direction !== null) return direction;
    }
  }
  return null;
}

export function slotDirectionality(slot: El): string | null {
  var assigned: El[] | null = null;
  if (typeof slot['assignedNodes'] === 'function') {
    try {
      assigned = slot['assignedNodes']({ flatten: true });
      if (assigned === null || assigned === undefined || assigned.length === 0) {
        assigned = slot['assignedNodes']();
      }
    } catch (error) {
      assigned = null;
    }
  }
  if (assigned !== null && assigned !== undefined) {
    for (var index = 0; index < assigned.length; index++) {
      var node = assigned[index]!;
      if (node.nodeType === 1) {
        if (isHtmlTag(node, 'slot')) return slotDirectionality(node);
        return directionalityOf(node);
      }
      if (node.nodeType === 3 || node.nodeType === 4) {
        var host = slotHostOf(slot);
        return host === null ? 'ltr' : directionalityOf(host);
      }
    }
  }
  var fallbackHost = slotHostOf(slot);
  return fallbackHost === null ? 'ltr' : directionalityOf(fallbackHost);
}

export function autoDirectionality(element: El): string | null {
  if (isInput(element)) {
    if ((DIRECTIONLESS_INPUT_TYPES as Record<string, boolean>)[inputType(element)] === true)
      return 'ltr';
    return strongDirectionOfText(controlValue(element)) || 'ltr';
  }
  if (isTextarea(element)) {
    return strongDirectionOfText(controlValue(element)) || 'ltr';
  }
  if (isHtmlTag(element, 'slot') && typeof element['assignedNodes'] === 'function') {
    var assigned: El[] | null = null;
    try {
      assigned = element['assignedNodes']!();
    } catch (error) {
      assigned = null;
    }
    if (assigned === null || assigned === undefined || assigned.length === 0) {
      assigned = [];
      var fallbackChildren = element.childNodes;
      if (fallbackChildren) {
        for (var fallbackIndex = 0; fallbackIndex < fallbackChildren.length; fallbackIndex++) {
          var fallbackChild = fallbackChildren[fallbackIndex];
          if (fallbackChild!.nodeType === 1 && isHtmlTag(fallbackChild! as unknown as El, 'slot'))
            continue;
          assigned.push(fallbackChild as unknown as El);
        }
      }
    }
    if (assigned !== null && assigned !== undefined) {
      for (var index = 0; index < assigned.length; index++) {
        var node = assigned[index]!;
        if (node.nodeType === 3 || node.nodeType === 4) {
          var direction = strongDirectionOfText(node.data!);
          if (direction !== null) return direction;
        } else if (node.nodeType === 1) {
          if (isHtmlTag(node, 'bdi')) continue;
          if (isHtmlTag(node, 'slot') && node.parentNode === element) continue;
          var assignedDir = plainGet(node, 'dir');
          if (assignedDir !== null && assignedDir !== undefined) {
            var assignedDirValue = String(assignedDir).trim().toLowerCase();
            if (
              assignedDirValue === 'ltr' ||
              assignedDirValue === 'rtl' ||
              assignedDirValue === 'auto'
            )
              continue;
          }
          if (isHtmlTag(node, 'slot')) {
            var slotDirection: string | null = slotDirectionality(node);
            if (slotDirection !== null) return slotDirection;
          }
          var nested: string | null = firstStrongInChildren(node);
          if (nested !== null) return nested;
        }
      }
      return 'ltr';
    }
  }
  return firstStrongInChildren(element) || 'ltr';
}

export function directionalityOf(element: El): string | null {
  var current: El | null = element;
  while (current !== null && current !== undefined && current.nodeType === 1) {
    var raw = null;
    try {
      raw = plainGet(current, 'dir');
    } catch (error) {
      raw = null;
    }
    if (raw !== null && raw !== undefined) {
      var value = String(raw).trim().toLowerCase();
      if (value === 'rtl') return 'rtl';
      if (value === 'ltr') return 'ltr';
      if (value === 'auto') return autoDirectionality(current);
    }
    if (isHtmlTag(current, 'bdi')) return autoDirectionality(current);
    if (isInput(current) && inputType(current) === 'tel') return 'ltr';
    if (isHtmlTag(current, 'slot')) {
      var slotDirection: string | null = slotDirectionality(current);
      if (slotDirection !== null) return slotDirection;
    }
    var parent: El | null = current.parentNode;
    if (
      parent !== null &&
      parent !== undefined &&
      parent.nodeType === 11 &&
      parent['host'] !== null &&
      parent['host'] !== undefined
    ) {
      current = parent['host'] as unknown as El;
      continue;
    }
    if (parent === null || parent === undefined || parent.nodeType !== 1) break;
    current = parent;
  }
  return 'ltr';
}

export function optionDisabled(option: El) {
  if (plainHas(option, 'disabled')) return true;
  var parent = option.parentNode;
  while (parent !== null && parent !== undefined) {
    if (parent.localName === 'optgroup' && plainHas(parent, 'disabled')) return true;
    if (parent.localName === 'select') break;
    parent = parent.parentNode;
  }
  return false;
}

export function selectDisplaySize(select: El) {
  var raw = plainGet(select, 'size');
  if (raw === null) return 1;
  var size = Number(String(raw).trim());
  if (!isFinite(size) || size <= 1) return 1;
  return size;
}

export function selectedOptionsFor(select: El) {
  var options = select.querySelectorAll('option');
  var multiple = plainHas(select, 'multiple');
  if (multiple) {
    var chosenMultiple = [];
    for (var at = 0; at < options.length; at++) {
      if (optionExplicitSelected(options[at]! as unknown as El)) chosenMultiple.push(options[at]);
    }
    return chosenMultiple;
  }
  var dirtyChosen = null;
  var attributeChosen = null;
  for (var index = 0; index < options.length; index++) {
    if (OPTION_SELECTED_DIRTY.has(options[index]!)) {
      if (OPTION_SELECTED.get(options[index]!) === true) dirtyChosen = options[index];
    } else if (plainHas(options[index]!, 'selected')) {
      attributeChosen = options[index];
    }
  }
  if (dirtyChosen !== null) return [dirtyChosen];
  if (attributeChosen !== null) return [attributeChosen];
  var noneState = SELECT_NONE_STATE.get(select);
  if (noneState !== undefined) {
    if (noneState.count === options.length) return [];
    SELECT_NONE_STATE.delete(select);
  }
  if (selectDisplaySize(select) === 1) {
    for (var scan = 0; scan < options.length; scan++) {
      if (!optionDisabled(options[scan]! as unknown as El)) return [options[scan]];
    }
  }
  return [];
}

export function optionSelected(option: El) {
  var parent = option.parentNode;
  while (parent !== null && parent !== undefined && parent.localName !== 'select') {
    parent = parent.parentNode;
  }
  if (parent === null || parent === undefined) {
    return OPTION_SELECTED_DIRTY.has(option)
      ? OPTION_SELECTED.get(option) === true
      : plainHas(option, 'selected');
  }
  var chosen = selectedOptionsFor(parent);
  for (var index = 0; index < chosen.length; index++) {
    if ((chosen[index] as unknown) === (option as unknown)) return true;
  }
  return false;
}

export function selectValue(select: El) {
  var chosen = selectedOptionsFor(select);
  return chosen.length > 0 ? optionValue(chosen[0]! as unknown as El) : '';
}

export function recordSelectDefaults(select: El) {
  var options = select.querySelectorAll('option');
  for (var index = 0; index < options.length; index++) {
    if (SELECT_DEFAULTS.has(options[index]!) === false) {
      SELECT_DEFAULTS.set(options[index]!, plainHas(options[index]!, 'selected'));
    }
  }
}

export function setSelectValue(select: El, value: unknown) {
  recordSelectDefaults(select);
  var options = select.querySelectorAll('option');
  var text = String(value);
  var matched = null;
  for (var index = 0; index < options.length; index++) {
    OPTION_SELECTED_DIRTY.add(options[index]!);
    if (matched === null && optionValue(options[index]! as unknown as El) === text) {
      matched = options[index];
      OPTION_SELECTED.set(options[index]!, true);
    } else {
      OPTION_SELECTED.set(options[index]!, false);
    }
  }
  if (matched === null) SELECT_NONE_STATE.set(select, { count: options.length });
  else SELECT_NONE_STATE.delete(select);
}

export function optionElements(select: El) {
  var found = select.querySelectorAll('option');
  var list: El[] = [];
  for (var index = 0; index < found.length; index++) {
    var option = found[index];
    var owner: El | null = option!.parentNode as unknown as El | null;
    var group: El | null = null;
    while (owner !== null && owner !== undefined && owner.localName !== 'select') {
      if (group === null && owner.localName === 'optgroup') group = owner;
      owner = owner.parentNode;
    }
    if ((owner as unknown) !== (select as unknown)) continue;
    if (group !== null && (group.parentNode as unknown) !== (select as unknown)) continue;
    list.push(option as unknown as El);
  }
  return list;
}

export function setSelectLength(select: El, length: number) {
  var wanted = Number(length);
  if (!isFinite(wanted) || wanted < 0) wanted = 0;
  wanted = Math.floor(wanted);
  var options = optionElements(select);
  var document_ = select.ownerDocument;
  while (options.length > wanted) {
    var last = options.pop();
    if (last!.parentNode !== null && last!.parentNode !== undefined) {
      last!.parentNode.removeChild(last!);
    }
  }
  while (options.length < wanted && document_ && typeof document_.createElement === 'function') {
    var created = document_.createElement('option');
    select.appendChild(created);
    options.push(created as unknown as El);
  }
}

export function addOptionToSelect(select: El, element: El, before: El | null) {
  if (element === null || element === undefined || element.nodeType !== 1) return;
  var reference = null;
  if (before === undefined || before === null) {
    reference = null;
  } else if (typeof before === 'number') {
    var list = optionElements(select);
    var at = Math.floor(Number(before));
    if (isFinite(at) && at >= 0 && at < list.length) reference = list[at];
  } else if (typeof before === 'object' && before.nodeType === 1) {
    if (before === element) return;
    reference = before;
  }
  if (reference !== null && reference!.parentNode === element) return;
  var parent = reference !== null ? reference!.parentNode : select;
  if (parent === null || parent === undefined) parent = select;
  if (parent !== select && element.localName === 'optgroup') parent = select;
  parent.insertBefore(element, reference as unknown as Node | null);
}

// Table interfaces. A parsed table element keeps `Element.prototype`, so
// every accessor and method also lives on `Element.prototype` and checks the
// local name and the HTML namespace itself.
export function isHtmlTag(node: El, tag: string) {
  return (
    node !== null &&
    node !== undefined &&
    node.nodeType === 1 &&
    node.namespaceURI === HTML_NAMESPACE &&
    node.localName === tag
  );
}

export function tableCollection(element: El, kind: string, compute: unknown) {
  var store = TABLE_COLLECTIONS.get(element);
  if (store === undefined) {
    store = {};
    TABLE_COLLECTIONS.set(element, store);
  }
  if (store[kind] === undefined) {
    store[kind] = zipHost.__zipLiveCollection(compute);
  }
  return store[kind];
}

export function childElementsOf(element: El, filter: (child: El) => boolean) {
  var found: El[] = [];
  var children = element.children;
  for (var index = 0; index < children.length; index++) {
    if (filter(children[index]! as unknown as El)) found.push(children[index]! as unknown as El);
  }
  return found;
}
