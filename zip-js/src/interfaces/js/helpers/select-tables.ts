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
  var seenOptgroup = false;
  while (parent !== null && parent !== undefined && parent.nodeType === 1) {
    var name = String(parent.localName || '').toLowerCase();
    if (name === 'optgroup') {
      if (seenOptgroup) break;
      seenOptgroup = true;
      if (plainHas(parent, 'disabled')) return true;
    } else if (name === 'select') {
      if (plainHas(parent, 'disabled')) return true;
      break;
    } else if (
      name === 'option' ||
      name === 'hr' ||
      name === 'datalist' ||
      name === 'selectedcontent'
    ) {
      break;
    }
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

export function optionListOf(select: El) {
  var found = select.querySelectorAll('option');
  var list: El[] = [];
  for (var index = 0; index < found.length; index++) {
    var option = found[index] as unknown as El;
    var owner: El | null = option.parentNode as unknown as El | null;
    var excluded = false;
    var sawOptgroup = false;
    while (owner !== null && owner !== undefined && (owner as unknown) !== (select as unknown)) {
      if (owner.nodeType === 1) {
        var name = String(owner.localName || '').toLowerCase();
        if (
          name === 'selectedcontent' ||
          name === 'select' ||
          name === 'option' ||
          name === 'hr' ||
          name === 'datalist'
        ) {
          excluded = true;
          break;
        }
        if (name === 'optgroup') {
          if (sawOptgroup) {
            excluded = true;
            break;
          }
          sawOptgroup = true;
        }
      }
      owner = owner.parentNode as unknown as El | null;
    }
    if (!excluded && (owner as unknown) === (select as unknown)) list.push(option);
  }
  return list;
}

export function optionSelectedAttributeChanged(option: El, selected: boolean) {
  if (OPTION_SELECTED_DIRTY.has(option)) return;
  OPTION_SELECTED.set(option, selected);
  var select = selectOfNode(option);
  if (select === null) return;
  if (selected && !plainHas(select, 'multiple')) {
    SELECT_NONE_STATE.delete(select);
    deselectOthers(select, option);
  }
  syncSelectedContent(select);
}

var SELECTEDCONTENT_HIDDEN: Record<string, boolean> = {
  script: true,
  frame: true,
  iframe: true,
  embed: true,
  object: true,
};

interface SelectedContentDocument {
  createTextNode(text: string): Node;
  createDocumentFragment(): Node;
}

function cloneIntoSelectedContent(source: El, target: El, document_: SelectedContentDocument) {
  var children = source.childNodes;
  if (children === null || children === undefined) return;
  for (var index = 0; index < children.length; index++) {
    var child = children[index] as unknown as El;
    if (child.nodeType === 3) {
      target.appendChild(document_.createTextNode(String(child['data'] ?? child.nodeValue ?? '')));
      continue;
    }
    if (child.nodeType !== 1) continue;
    var name = String(child.localName || '').toLowerCase();
    if (SELECTEDCONTENT_HIDDEN[name] === true) continue;
    var copy = child.cloneNode(false) as unknown as El;
    target.appendChild(copy);
    cloneIntoSelectedContent(child, copy, document_);
  }
}

function selectedcontentDisabled(candidate: El) {
  var owner = candidate.parentNode as unknown as El | null;
  var selectAncestors = 0;
  while (owner !== null && owner !== undefined && owner.nodeType === 1) {
    var name = String(owner.localName || '').toLowerCase();
    if (name === 'selectedcontent') return true;
    if (name === 'select') {
      selectAncestors += 1;
      if (selectAncestors > 1) return true;
    }
    owner = owner.parentNode as unknown as El | null;
  }
  return false;
}

function selectedContentsOf(select: El) {
  var result: El[] = [];
  if (typeof select.querySelectorAll !== 'function') return result;
  if (select.querySelector('selectedcontent') === null) return result;
  var found = select.querySelectorAll('selectedcontent');
  for (var index = 0; index < found.length; index++) {
    var candidate = found[index] as unknown as El;
    var owner = candidate.parentNode as unknown as El | null;
    var direct = false;
    while (owner !== null && owner !== undefined) {
      if ((owner as unknown) === (select as unknown)) {
        direct = true;
        break;
      }
      owner = owner.parentNode as unknown as El | null;
    }
    if (direct && !selectedcontentDisabled(candidate)) result.push(candidate);
  }
  return result;
}

var SELECTED_CONTENT_SOURCE = new WeakMap<El, El | null>();

interface MultipleState {
  options: El[];
  clones: El[];
}

var MULTIPLE_STATE = new WeakMap<El, MultipleState>();
var MULTIPLE_QUEUED = new WeakSet<El>();

// Returns the clones already in `content` when they match `options`, either
// from an earlier sync or from the parser.
function multipleStateMatches(content: El, options: El[]): MultipleState | null {
  var stored = MULTIPLE_STATE.get(content);
  if (
    stored !== undefined &&
    stored.options.length === options.length &&
    stored.clones.length === options.length
  ) {
    var same = true;
    for (var index = 0; index < options.length; index++) {
      if (stored.options[index] !== options[index]) {
        same = false;
        break;
      }
    }
    if (same) return stored;
  }
  var children = content.children;
  if (children !== undefined && children !== null && children.length === options.length) {
    var clones: El[] = [];
    for (var at = 0; at < children.length; at++) {
      var child = children[at] as unknown as El;
      if (child.nodeType !== 1 || String(child.localName || '').toLowerCase() !== 'option')
        return null;
      clones.push(child);
    }
    var adopted: MultipleState = { options: options.slice(), clones: clones };
    MULTIPLE_STATE.set(content, adopted);
    return adopted;
  }
  return null;
}

function rebuildMultipleContent(content: El, options: El[], document_: unknown): void {
  while (content.firstChild !== null && content.firstChild !== undefined) {
    content.removeChild(content.firstChild);
  }
  var clones: El[] = [];
  for (var index = 0; index < options.length; index++) {
    var option = options[index]!;
    if (document_ === null || document_ === undefined) break;
    var copy = option.cloneNode(false) as unknown as El;
    if (copy === null || copy === undefined) continue;
    cloneIntoSelectedContent(option, copy, document_ as SelectedContentDocument);
    OPTION_SELECTED.set(copy, selectednessOf(option));
    content.appendChild(copy);
    clones.push(copy);
  }
  MULTIPLE_STATE.set(content, { options: options.slice(), clones: clones });
}

function syncMultipleSelectedContent(select: El, force: boolean): void {
  var contents = selectedContentsOf(select);
  if (contents.length === 0) return;
  var options = optionListOf(select);
  var document_ = select.ownerDocument;
  for (var at = 0; at < contents.length; at++) {
    var content = contents[at]!;
    var matched = force ? null : multipleStateMatches(content, options);
    if (matched !== null) {
      for (var index = 0; index < options.length; index++) {
        OPTION_SELECTED.set(matched.clones[index]!, selectednessOf(options[index]!));
      }
      continue;
    }
    rebuildMultipleContent(content, options, document_);
  }
}

function queueMultipleResync(select: El): void {
  if (MULTIPLE_QUEUED.has(select)) return;
  MULTIPLE_QUEUED.add(select);
  var run = function () {
    MULTIPLE_QUEUED.delete(select);
    syncSelectedContent(select, false);
  };
  if (typeof globalThis.queueMicrotask === 'function') globalThis.queueMicrotask(run);
  else void Promise.resolve().then(run);
}

function selectBeingParsed(select: El): boolean {
  var host = zipHost as unknown as { __zipSelectIsParsing?: (select: Element) => boolean };
  return (
    typeof host.__zipSelectIsParsing === 'function' &&
    host.__zipSelectIsParsing(select as unknown as Element) === true
  );
}

export function syncSelectedContent(select: El, force?: boolean) {
  if (plainHas(select, 'multiple')) {
    if (selectBeingParsed(select)) return;
    syncMultipleSelectedContent(select, force === true);
    return;
  }
  var contents = selectedContentsOf(select);
  if (contents.length === 0) return;
  var chosen = selectedOptionsFor(select);
  var option = chosen.length === 0 ? null : (chosen[0] as unknown as El);
  var document_ = select.ownerDocument;
  PENDING_SELECTEDCONTENT.delete(select);
  var optionHTML = option === null ? '' : String(option.innerHTML ?? '');
  for (var at = 0; at < contents.length; at++) {
    var content = contents[at]!;
    var previous = SELECTED_CONTENT_SOURCE.get(content);
    PENDING_SELECTEDCONTENT.delete(select);
    if (force !== true && previous !== undefined && previous === option) continue;
    var currentHTML = String(content.innerHTML ?? '');
    if (force !== true && previous === undefined && currentHTML === optionHTML) {
      SELECTED_CONTENT_SOURCE.set(content, option);
      continue;
    }
    SELECTED_CONTENT_SOURCE.set(content, option);
    var replaceAll = (
      zipHost as unknown as { __zipReplaceAll?: (parent: Node, node: Node | null) => void }
    ).__zipReplaceAll;
    if (
      document_ !== null &&
      document_ !== undefined &&
      typeof replaceAll === 'function' &&
      typeof (document_ as unknown as SelectedContentDocument).createDocumentFragment === 'function'
    ) {
      var documentSource = document_ as unknown as SelectedContentDocument;
      if (option === null) {
        replaceAll(content as unknown as Node, null);
        continue;
      }
      var fragment = documentSource.createDocumentFragment();
      cloneIntoSelectedContent(option, fragment as unknown as El, documentSource);
      replaceAll(content as unknown as Node, fragment);
      CONTENT_VERSION.set(content, (CONTENT_VERSION.get(content) ?? 0) + 1);
      continue;
    }
    while (content.firstChild !== null && content.firstChild !== undefined) {
      content.removeChild(content.firstChild);
    }
    if (option === null || document_ === null || document_ === undefined) continue;
    cloneIntoSelectedContent(option, content, document_ as unknown as SelectedContentDocument);
  }
}

var PENDING_SELECTEDCONTENT = new WeakSet<El>();
var MOVED_OPTIONS = new WeakSet<El>();
var CONTENT_VERSION = new WeakMap<El, number>();
var MOVED_CONTENTS: El[] = [];
var MOVED_VERSION = new WeakMap<El, number>();
var MOVED_SCHEDULED = false;

function runMovedContentUpdates(): void {
  MOVED_SCHEDULED = false;
  var list = MOVED_CONTENTS;
  MOVED_CONTENTS = [];
  var selects: El[] = [];
  for (var index = 0; index < list.length; index++) {
    var content = list[index]!;
    if ((CONTENT_VERSION.get(content) ?? 0) !== (MOVED_VERSION.get(content) ?? 0)) continue;
    var select = selectOfNode(content);
    if (select === null || select.isConnected !== true) continue;
    if (plainHas(select, 'multiple')) continue;
    if (selects.indexOf(select) < 0) selects.push(select);
  }
  for (var selectIndex = 0; selectIndex < selects.length; selectIndex++) {
    syncSelectedContent(selects[selectIndex]!, true);
  }
}

function queueMovedSelectedContent(content: El): void {
  if (MOVED_CONTENTS.indexOf(content) < 0) {
    MOVED_CONTENTS.push(content);
    MOVED_VERSION.set(content, CONTENT_VERSION.get(content) ?? 0);
  }
  if (MOVED_SCHEDULED) return;
  MOVED_SCHEDULED = true;
  if (typeof globalThis.queueMicrotask === 'function')
    globalThis.queueMicrotask(runMovedContentUpdates);
  else void Promise.resolve().then(runMovedContentUpdates);
}

export function selectBeforeRemove(node: El): void {
  if (node === null || node === undefined || node.nodeType !== 1) return;
  var name = String(node.localName || '').toLowerCase();
  if (name === 'select') return;
  if (name === 'selectedcontent') {
    queueMovedSelectedContent(node);
    return;
  }
  var parent = node.parentNode as unknown as El | null;
  while (parent !== null && parent !== undefined && parent.nodeType === 1) {
    if (String(parent.localName || '').toLowerCase() === 'select') {
      var select = parent;
      var options = subtreeHas(node, 'option')
        ? node.localName && String(node.localName).toLowerCase() === 'option'
          ? [node]
          : []
        : [];
      var found =
        typeof node.querySelectorAll === 'function' ? node.querySelectorAll('option') : [];
      for (var index = 0; index < found.length; index++)
        options.push(found[index] as unknown as El);
      for (var markIndex = 0; markIndex < options.length; markIndex++) {
        MOVED_OPTIONS.add(options[markIndex]!);
      }
      var changed = false;
      for (var optionIndex = 0; optionIndex < options.length; optionIndex++) {
        if (selectednessOf(options[optionIndex]!)) changed = true;
      }
      if (!changed && selectDisplaySize(select) === 1 && options.length > 0) changed = true;
      if (changed) {
        PENDING_SELECTEDCONTENT.add(select);
        var run = function () {
          syncSelectedContent(select, false);
        };
        if (typeof globalThis.queueMicrotask === 'function') globalThis.queueMicrotask(run);
        else void Promise.resolve().then(run);
      }
      return;
    }
    parent = parent.parentNode as unknown as El | null;
  }
}

function insideSelectedContent(node: El): boolean {
  var owner = node.parentNode as unknown as El | null;
  while (owner !== null && owner !== undefined && owner.nodeType === 1) {
    if (String(owner.localName || '').toLowerCase() === 'selectedcontent') return true;
    owner = owner.parentNode as unknown as El | null;
  }
  return false;
}

function selectedContentInserted(nodes: unknown): void {
  if (nodes === null || nodes === undefined || typeof nodes !== 'object') return;
  var list = nodes as ArrayLike<El>;
  for (var index = 0; index < list.length; index++) {
    var node = list[index]!;
    if (node === null || node === undefined || node.nodeType !== 1) continue;
    var options: El[] = [];
    if (String(node.localName || '').toLowerCase() === 'option') options.push(node);
    if (typeof node.querySelectorAll === 'function') {
      var found = node.querySelectorAll('option');
      for (var at = 0; at < found.length; at++) options.push(found[at] as unknown as El);
    }
    for (var optionIndex = 0; optionIndex < options.length; optionIndex++) {
      var option = options[optionIndex]!;
      if (insideSelectedContent(option)) continue;
      var select = selectOfNode(option);
      if (select === null || select.isConnected !== true) continue;
      if (plainHas(select, 'multiple')) continue;
      PENDING_SELECTEDCONTENT.add(select);
    }
  }
}

function selectedContentPostConnection(node: unknown): void {
  if (node === null || node === undefined || typeof node !== 'object') return;
  var element = node as El;
  if (element.nodeType !== 1) return;
  var name = String(element.localName || '').toLowerCase();
  if (name === 'selectedcontent') {
    if (MOVED_CONTENTS.indexOf(element) >= 0) return;
    var owner = selectOfNode(element);
    if (owner === null || owner.isConnected !== true) return;
    if (plainHas(owner, 'multiple')) return;
    if (PENDING_SELECTEDCONTENT.has(owner)) return;
    syncSelectedContent(owner, false);
    return;
  }
  if (name === 'option') {
    if (insideSelectedContent(element)) return;
    var select = selectOfNode(element);
    if (select === null || select.isConnected !== true) return;
    if (plainHas(select, 'multiple')) return;
    if (MOVED_OPTIONS.has(element)) {
      var movedSelect = select;
      PENDING_SELECTEDCONTENT.delete(movedSelect);
      var movedUpdate = function () {
        syncSelectedContent(movedSelect, false);
      };
      if (typeof globalThis.queueMicrotask === 'function') globalThis.queueMicrotask(movedUpdate);
      else void Promise.resolve().then(movedUpdate);
      return;
    }
    if (!PENDING_SELECTEDCONTENT.has(select)) return;
    PENDING_SELECTEDCONTENT.delete(select);
    syncSelectedContent(select, false);
  }
}

(
  zipHost as unknown as {
    __zipSelectedContentInserted?: (nodes: unknown) => void;
    __zipSelectedContentPostConnection?: (node: unknown) => void;
  }
).__zipSelectedContentInserted = selectedContentInserted;
(
  zipHost as unknown as {
    __zipSelectedContentPostConnection?: (node: unknown) => void;
  }
).__zipSelectedContentPostConnection = selectedContentPostConnection;

export function selectednessOf(option: El) {
  if (OPTION_SELECTED.has(option)) return OPTION_SELECTED.get(option) === true;
  return plainHas(option, 'selected');
}

function deselectOthers(select: El, chosen: El) {
  var options = optionListOf(select);
  for (var index = 0; index < options.length; index++) {
    if ((options[index] as unknown) === (chosen as unknown)) continue;
    if (OPTION_SELECTED.has(options[index]!) && OPTION_SELECTED.get(options[index]!) === false)
      continue;
    OPTION_SELECTED.set(options[index]!, false);
  }
}

export function selectedOptionsFor(select: El) {
  var options = optionListOf(select);
  var multiple = plainHas(select, 'multiple');
  if (multiple) {
    var chosenMultiple = [];
    for (var at = 0; at < options.length; at++) {
      if (selectednessOf(options[at]! as unknown as El)) chosenMultiple.push(options[at]);
    }
    return chosenMultiple;
  }
  var chosen = null;
  for (var index = 0; index < options.length; index++) {
    if (selectednessOf(options[index]! as unknown as El)) chosen = options[index];
  }
  if (chosen !== null) return [chosen];
  var noneState = SELECT_NONE_STATE.get(select);
  if (noneState !== undefined) {
    if (noneState.count === options.length) return [];
    SELECT_NONE_STATE.delete(select);
  }
  if (selectDisplaySize(select) === 1) {
    for (var scan = 0; scan < options.length; scan++) {
      if (!optionDisabled(options[scan]! as unknown as El)) {
        if (OPTION_SELECTED_DIRTY.has(options[scan]!)) return [options[scan]];
        return [options[scan]];
      }
    }
  }
  return [];
}

export function optionSelected(option: El) {
  var parent = option.parentNode;
  while (parent !== null && parent !== undefined) {
    if (parent.nodeType === 1) {
      var name = String(parent.localName || '').toLowerCase();
      if (name === 'selectedcontent') return selectednessOf(option);
      if (name === 'select') break;
    }
    parent = parent.parentNode;
  }
  if (parent === null || parent === undefined) {
    return selectednessOf(option);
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
  var options = optionListOf(select);
  for (var index = 0; index < options.length; index++) {
    if (SELECT_DEFAULTS.has(options[index]!) === false) {
      SELECT_DEFAULTS.set(options[index]!, plainHas(options[index]!, 'selected'));
    }
  }
}

export function setSelectValue(select: El, value: unknown) {
  recordSelectDefaults(select);
  var options = optionListOf(select);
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
  syncSelectedContent(select);
}

export function optionElements(select: El) {
  return optionListOf(select);
}

function insideSelectedContentOrSelect(option: El, select: El) {
  var owner = option.parentNode as unknown as El | null;
  var sawOptgroup = false;
  while (owner !== null && owner !== undefined && (owner as unknown) !== (select as unknown)) {
    if (owner.nodeType === 1) {
      var name = String(owner.localName || '').toLowerCase();
      if (
        name === 'selectedcontent' ||
        name === 'select' ||
        name === 'option' ||
        name === 'hr' ||
        name === 'datalist'
      ) {
        return true;
      }
      if (name === 'optgroup') {
        if (sawOptgroup) return true;
        sawOptgroup = true;
      }
    }
    owner = owner.parentNode as unknown as El | null;
  }
  return false;
}

function optionsInSubtree(node: El, select: El) {
  var list: El[] = [];
  if (node.nodeType !== 1) return list;
  var name = String(node.localName || '').toLowerCase();
  if (name === 'option' && !insideSelectedContentOrSelect(node, select)) list.push(node);
  if (typeof node.querySelectorAll === 'function') {
    var found = node.querySelectorAll('option');
    for (var index = 0; index < found.length; index++) {
      var option = found[index] as unknown as El;
      if (!insideSelectedContentOrSelect(option, select)) list.push(option);
    }
  }
  return list;
}

function insideSelectedContentOf(node: El, select: El): boolean {
  var owner = node.parentNode as unknown as El | null;
  while (owner !== null && owner !== undefined && (owner as unknown) !== (select as unknown)) {
    if (owner.nodeType === 1 && String(owner.localName || '').toLowerCase() === 'selectedcontent')
      return true;
    owner = owner.parentNode as unknown as El | null;
  }
  return false;
}

function subtreeHas(node: El, tag: string): boolean {
  if (node.nodeType !== 1) return false;
  if (String(node.localName || '').toLowerCase() === tag) return true;
  return typeof node.querySelector === 'function' && node.querySelector(tag) !== null;
}

// The selectedness update after a subtree insertion or a batch of inserted
// nodes: in a single select, the last newly inserted option whose selectedness
// is true becomes the selected one and the other options become unselected.
function selectOfNode(node: El): El | null {
  if (node.nodeType !== 1) return null;
  if (String(node.localName || '').toLowerCase() === 'select') return node;
  var parent = node.parentNode as unknown as El | null;
  while (parent !== null && parent !== undefined && parent.nodeType === 1) {
    if (String(parent.localName || '').toLowerCase() === 'select') return parent;
    parent = parent.parentNode as unknown as El | null;
  }
  return null;
}

export function selectOptionsInserted(nodes: El[] | El | null | undefined) {
  if (nodes === null || nodes === undefined || typeof nodes !== 'object') return;
  var list: El[] = Array.isArray(nodes) ? (nodes as El[]) : [nodes as El];
  var selects: El[] = [];
  var insertedBySelect: El[][] = [];
  for (var at = 0; at < list.length; at++) {
    var node = list[at]!;
    if (node === null || node === undefined || typeof node !== 'object' || node.nodeType !== 1)
      continue;
    var select = selectOfNode(node);
    if (select === null) continue;
    if (
      plainHas(select, 'multiple') &&
      (select as unknown) !== (node as unknown) &&
      !insideSelectedContentOf(node, select) &&
      (subtreeHas(node, 'selectedcontent') ||
        subtreeHas(node, 'option') ||
        subtreeHas(node, 'optgroup'))
    ) {
      queueMultipleResync(select);
    }
    var slot = selects.indexOf(select);
    if (slot < 0) {
      selects.push(select);
      insertedBySelect.push([]);
      slot = selects.length - 1;
    }
    var inserted = select === node ? optionListOf(select) : optionsInSubtree(node, select);
    for (var index = 0; index < inserted.length; index++)
      insertedBySelect[slot]!.push(inserted[index]!);
  }
  for (var s = 0; s < selects.length; s++) {
    var target = selects[s]!;
    if (plainHas(target, 'multiple')) continue;
    var insertedOptions = insertedBySelect[s]!;
    var chosen: El | null = null;
    for (var i = 0; i < insertedOptions.length; i++) {
      if (selectednessOf(insertedOptions[i]!)) chosen = insertedOptions[i]!;
    }
    if (chosen !== null) {
      SELECT_NONE_STATE.delete(target);
      deselectOthers(target, chosen);
    }
    var selectedContentChild =
      target.isConnected === true && typeof target.querySelector === 'function'
        ? target.querySelector('selectedcontent')
        : null;
    if (
      selectedContentChild !== null &&
      (chosen !== null ||
        selectedContentChild.firstChild === null ||
        selectedContentChild.firstChild === undefined ||
        SELECT_NONE_STATE.has(target))
    ) {
      var moved = false;
      for (var movedIndex = 0; movedIndex < insertedOptions.length; movedIndex++) {
        if (MOVED_OPTIONS.has(insertedOptions[movedIndex]!)) {
          moved = true;
          MOVED_OPTIONS.delete(insertedOptions[movedIndex]!);
        }
      }
      if (moved) {
        var movedTarget = target;
        var runMoved = function () {
          syncSelectedContent(movedTarget, false);
        };
        if (typeof globalThis.queueMicrotask === 'function') globalThis.queueMicrotask(runMoved);
        else void Promise.resolve().then(runMoved);
      } else {
        syncSelectedContent(target, false);
      }
    }
  }
  if (
    (zipHost as unknown as { __zipSuppressConnection?: boolean }).__zipSuppressConnection === true
  )
    return;
  for (var nodeIndex = 0; nodeIndex < list.length; nodeIndex++) {
    var insertedNode = list[nodeIndex]!;
    if (insertedNode === null || insertedNode === undefined || insertedNode.nodeType !== 1)
      continue;
    var name = String(insertedNode.localName || '').toLowerCase();
    if (name === 'selectedcontent') {
      var ownerSelect = selectOfNode(insertedNode);
      if (
        ownerSelect !== null &&
        ownerSelect.isConnected === true &&
        MOVED_CONTENTS.indexOf(insertedNode) < 0
      )
        syncSelectedContent(ownerSelect, plainHas(ownerSelect, 'multiple'));
    } else if (name === 'select') {
      if (insertedNode.isConnected === true) syncSelectedContent(insertedNode, false);
    } else if (name !== 'option' && name !== 'optgroup') {
      var nearbySelect = selectOfNode(insertedNode);
      if (
        nearbySelect !== null &&
        nearbySelect.isConnected === true &&
        insertedNode.querySelector('selectedcontent') !== null
      ) {
        syncSelectedContent(nearbySelect, plainHas(nearbySelect, 'multiple'));
      }
      if (typeof insertedNode.querySelectorAll === 'function') {
        var nestedSelects = insertedNode.querySelectorAll('select');
        for (var nestedIndex = 0; nestedIndex < nestedSelects.length; nestedIndex++) {
          var nestedSelect = nestedSelects[nestedIndex] as unknown as El;
          if (
            typeof nestedSelect.querySelector === 'function' &&
            nestedSelect.querySelector('selectedcontent') !== null
          )
            syncSelectedContent(nestedSelect, false);
        }
      }
    }
  }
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
