import { host as zipHost } from 'zip:host';
import { isDiscreteTransition, sampleTransition } from './transitions';
import { physicalPropertyFor } from './logical';
import type {
  AnimationState,
  CssElement,
  TransitionSpec,
  TransitionState,
} from './css-events-types';
import {
  ACTIVE_ANIMATIONS,
  ACTIVE_TRANSITIONS,
  CSS_ANIMATIONS,
  CSS_EVENTS_CLOCK,
  CSS_TRANSITIONS,
  PREVIOUS,
  TRANSITION_CANDIDATES,
} from './css-events-state';
import { cancelAnimation, cancelTransition } from './css-events-events';
import {
  clearStartKey,
  readAnimationSpecs,
  readBase,
  readTransitionSpecs,
  setStartKey,
  transitionPropertyMatches,
  transitionSpecFor,
} from './css-events-specs';
import { now, rememberAnimatedProperties, transitionPairs } from './state';

var PREVIOUS_LIST_SCOPE = new WeakMap<object, string>();

function rawComputedValue(element: CssElement, name: string): string {
  var host = zipHost as unknown as {
    __zipSkipAllAnimationLookup?: unknown;
    __zipSkipCssAnimationLookup?: unknown;
  };
  var previousAll = host.__zipSkipAllAnimationLookup;
  var previousCss = host.__zipSkipCssAnimationLookup;
  host.__zipSkipAllAnimationLookup = true;
  host.__zipSkipCssAnimationLookup = true;
  try {
    var scope = globalThis as unknown as {
      getComputedStyle?: (target: unknown) => { getPropertyValue(property: string): string };
    };
    if (typeof scope.getComputedStyle !== 'function') return '';
    var style = scope.getComputedStyle(element);
    if (style === null || style === undefined) return '';
    return String(style.getPropertyValue(name) || '').trim();
  } catch (error) {
    return '';
  } finally {
    host.__zipSkipAllAnimationLookup = previousAll;
    host.__zipSkipCssAnimationLookup = previousCss;
  }
}
var LOGICAL_TRANSITION_CANDIDATES = [
  'margin-block',
  'margin-inline',
  'padding-block',
  'padding-inline',
  'margin-block-start',
  'margin-block-end',
  'margin-inline-start',
  'margin-inline-end',
  'padding-block-start',
  'padding-block-end',
  'padding-inline-start',
  'padding-inline-end',
];
var LIST_STYLE_KEYWORDS: Record<string, boolean> = {
  disc: true,
  circle: true,
  square: true,
  decimal: true,
  'decimal-leading-zero': true,
  'lower-roman': true,
  'upper-roman': true,
  'lower-alpha': true,
  'upper-alpha': true,
  'lower-latin': true,
  'upper-latin': true,
  'lower-greek': true,
  'lower-armenian': true,
  'upper-armenian': true,
  georgian: true,
  armenian: true,
  hebrew: true,
  'cjk-ideographic': true,
  hiragana: true,
  katakana: true,
  'hiragana-iroha': true,
  'katakana-iroha': true,
  'disclosure-open': true,
  'disclosure-closed': true,
  none: true,
};

type StyleRuleLike = {
  selectorText?: string;
  cssRules?: ArrayLike<StyleRuleLike>;
  style?: { getPropertyValue?: (name: string) => string };
};

function listStyleIsCustomIdent(value: string): boolean {
  if (!/^-?[_A-Za-z][-_A-Za-z0-9]*$/.test(value)) return false;
  return LIST_STYLE_KEYWORDS[value.toLowerCase()] !== true;
}

function safeMatches(element: CssElement, selector: string): boolean {
  try {
    var target = element as unknown as { matches?: (value: string) => boolean };
    return typeof target.matches === 'function' && target.matches(selector);
  } catch (error) {
    return false;
  }
}

function selectorPartNames(callText: string): string[] {
  return callText
    .split(/[\s,]+/)
    .map(function (name) {
      return name.trim();
    })
    .filter(function (name) {
      return name !== '';
    });
}

function shadowSelectorMatchesElement(
  element: CssElement,
  host: CssElement | null,
  selector: string,
): boolean {
  var trimmed = selector.trim();
  var hostMatch = /^:host(?:\(([^)]*)\))?/i.exec(trimmed);
  if (hostMatch !== null) {
    var condition = (hostMatch[1] || '').trim();
    if (condition !== '' && (host === null || !safeMatches(host, condition))) return false;
    var rest = trimmed.slice(hostMatch[0].length).trim();
    if (rest === '') return false;
    var descendant = rest.replace(/^>\s*/, '').trim();
    return descendant !== '' && safeMatches(element, descendant);
  }
  return safeMatches(element, trimmed);
}

function documentPartSelectorMatchesElement(element: CssElement, selector: string): boolean {
  var partIndex = selector.indexOf('::part');
  if (partIndex === -1) return false;
  var hostSelector = selector.slice(0, partIndex).trim();
  var call = /^::part\s*\(([^)]*)\)/i.exec(selector.slice(partIndex));
  if (call === null) return false;
  var names = selectorPartNames(call[1] || '');
  if (names.length === 0) return false;
  var target = element as unknown as { getAttribute?: (name: string) => string | null };
  var partAttribute =
    typeof target.getAttribute === 'function' ? target.getAttribute('part') || '' : '';
  var ownParts = selectorPartNames(partAttribute);
  var hasPart = false;
  for (var nameIndex = 0; nameIndex < names.length; nameIndex++) {
    if (ownParts.indexOf(names[nameIndex]!) !== -1) hasPart = true;
  }
  if (!hasPart) return false;
  var root = (element as unknown as { getRootNode?: () => unknown }).getRootNode?.() as
    | { host?: CssElement }
    | null
    | undefined;
  var host = root && root.host ? root.host : null;
  var guard = 0;
  while (host !== null && host !== undefined && guard < 32) {
    if (hostSelector === '' || safeMatches(host, hostSelector)) return true;
    var hostRoot = (host as unknown as { getRootNode?: () => unknown }).getRootNode?.() as
      | { host?: CssElement }
      | null
      | undefined;
    host = hostRoot && hostRoot.host ? hostRoot.host : null;
    guard++;
  }
  return false;
}

function ruleSetsListStyle(rule: StyleRuleLike, value: string): boolean {
  try {
    var style = rule.style;
    if (style === undefined || typeof style.getPropertyValue !== 'function') return false;
    return String(style.getPropertyValue('list-style-type') || '').trim() === value;
  } catch (error) {
    return false;
  }
}

function styleRulesOf(styleElement: unknown): StyleRuleLike[] {
  var node = styleElement as { sheet?: { cssRules?: ArrayLike<StyleRuleLike> } | null } | null;
  var rules: StyleRuleLike[] = [];
  try {
    var cssRules = node && node.sheet ? node.sheet.cssRules : null;
    if (cssRules && cssRules.length) {
      for (var index = 0; index < cssRules.length; index++) rules.push(cssRules[index]!);
    }
  } catch (error) {}
  return rules;
}

function scopeDeclaresListStyle(
  element: CssElement,
  scopeRoot: unknown,
  kind: 'shadow' | 'document',
  value: string,
): boolean {
  var scope = scopeRoot as
    | { querySelectorAll?: (selector: string) => ArrayLike<unknown>; host?: CssElement }
    | null
    | undefined;
  if (scope === null || scope === undefined || typeof scope.querySelectorAll !== 'function') {
    return false;
  }
  var host = scope.host ? scope.host : null;
  var styles: ArrayLike<unknown>;
  try {
    styles = scope.querySelectorAll('style');
  } catch (error) {
    return false;
  }
  for (var styleIndex = 0; styleIndex < styles.length; styleIndex++) {
    var rules = styleRulesOf(styles[styleIndex]);
    for (var ruleIndex = 0; ruleIndex < rules.length; ruleIndex++) {
      var rule = rules[ruleIndex]!;
      if (!ruleSetsListStyle(rule, value)) continue;
      var selector = String(rule.selectorText || '');
      if (selector === '') continue;
      var matches =
        kind === 'shadow'
          ? shadowSelectorMatchesElement(element, host, selector)
          : selector.indexOf('::part') !== -1
            ? documentPartSelectorMatchesElement(element, selector)
            : safeMatches(element, selector);
      if (matches) return true;
    }
  }
  return false;
}

function listStyleScopeOf(element: CssElement, value: string): string {
  if (!listStyleIsCustomIdent(value)) return '';
  var root = (element as unknown as { getRootNode?: () => unknown }).getRootNode?.() as
    | { host?: CssElement; querySelectorAll?: (selector: string) => ArrayLike<unknown> }
    | null
    | undefined;
  if (root && root.host) {
    if (scopeDeclaresListStyle(element, root, 'shadow', value)) return 'shadow';
    if (scopeDeclaresListStyle(element, element.ownerDocument, 'document', value))
      return 'document';
    return '';
  }
  var document_ = element.ownerDocument || root;
  if (scopeDeclaresListStyle(element, document_, 'document', value)) return 'document';
  return '';
}

function currentTransitionSpec(specs: TransitionSpec[], property: string): TransitionSpec | null {
  return transitionSpecFor(specs, property);
}

export function initializePrevious(element: CssElement): Record<string, string> {
  var previous = PREVIOUS.get(element);
  if (previous !== undefined) return previous;
  previous = Object.create(null) as Record<string, string>;
  PREVIOUS.set(element, previous);
  for (var pref = 0; pref < TRANSITION_CANDIDATES.length; pref++) {
    var prefName = TRANSITION_CANDIDATES[pref]!;
    previous[prefName] = readBase(element, prefName);
  }
  for (var lf = 0; lf < LOGICAL_TRANSITION_CANDIDATES.length; lf++) {
    var logicalName = LOGICAL_TRANSITION_CANDIDATES[lf]!;
    if (previous[logicalName] === undefined) previous[logicalName] = readBase(element, logicalName);
  }
  return previous;
}

export function updateElement(rawElement: CssElement): void {
  var host = zipHost as unknown as {
    __zipReadBaseBatch?: { items?: Map<Element, unknown> };
  };
  var previousBatch = host.__zipReadBaseBatch;
  host.__zipReadBaseBatch = {};
  try {
    updateElementInner(rawElement);
  } finally {
    host.__zipReadBaseBatch = previousBatch;
  }
}

function updateElementInner(rawElement: CssElement): void {
  if (CSS_EVENTS_CLOCK.flushing === false) return;
  var element = rawElement;
  var display = readBase(element, 'display');
  var hidden = display === 'none';
  var transitionSpecs = readTransitionSpecs(element);
  var animationSpecs = readAnimationSpecs(element);

  // Transitions: compare the new underlying values with the values of the
  // previous flush.
  var previous = initializePrevious(element);
  var candidates: string[] = [];
  var seen: Record<string, boolean> = Object.create(null);
  for (var s = 0; s < transitionSpecs.length; s++) {
    var specEntry = transitionSpecs[s]!;
    if (specEntry.property === 'all') {
      for (var c = 0; c < TRANSITION_CANDIDATES.length; c++) {
        var candidate = TRANSITION_CANDIDATES[c]!;
        if (seen[candidate] !== true) {
          seen[candidate] = true;
          candidates.push(candidate);
        }
      }
    } else if (seen[specEntry.property] !== true) {
      seen[specEntry.property] = true;
      candidates.push(specEntry.property);
    }
  }
  if (!hidden) {
    var activeList = CSS_TRANSITIONS.get(element);
    if (activeList !== undefined) {
      var activeCopy = activeList.slice();
      for (var ar = 0; ar < activeCopy.length; ar++) {
        var recordCheck = activeCopy[ar]!;
        if (recordCheck.cancelled || recordCheck.removed) continue;
        var activeState = recordCheck as unknown as {
          _mappedProperty?: string;
          _valueSampled?: boolean;
          _sampledProperty?: string;
          _sampledDirection?: string;
          _sampledWritingMode?: string;
        };
        var mappedNew = physicalPropertyFor(element, recordCheck.property);
        var mappedOld = activeState._mappedProperty;
        if (mappedOld === undefined) {
          activeState._mappedProperty = mappedNew;
          continue;
        }
        if (mappedNew !== mappedOld) {
          var remapBefore = previous[mappedNew];
          var currentDirection = rawComputedValue(element, 'direction').toLowerCase();
          var currentWritingMode = rawComputedValue(element, 'writing-mode').toLowerCase();
          var directionOnly =
            activeState._sampledDirection !== undefined &&
            activeState._sampledDirection !== '' &&
            currentDirection !== '' &&
            activeState._sampledDirection !== currentDirection &&
            (activeState._sampledWritingMode === undefined ||
              currentWritingMode === '' ||
              activeState._sampledWritingMode === currentWritingMode);
          var remapAfter = directionOnly ? '' : rawComputedValue(element, mappedNew);
          if (remapBefore !== undefined && remapBefore !== '') recordCheck.from = remapBefore;
          if (remapAfter !== '') recordCheck.to = remapAfter;
          activeState._mappedProperty = mappedNew;
          activeState._valueSampled = false;
          activeState._sampledProperty = undefined;
          if (currentDirection !== '') activeState._sampledDirection = currentDirection;
          if (currentWritingMode !== '') activeState._sampledWritingMode = currentWritingMode;
        } else {
          var underlyingNow = rawComputedValue(element, mappedNew);
          if (
            underlyingNow !== '' &&
            underlyingNow !== recordCheck.to &&
            underlyingNow !== recordCheck.from
          ) {
            recordCheck.from = sampleTransition(recordCheck, mappedNew);
            recordCheck.to = underlyingNow;
            activeState._valueSampled = false;
            activeState._sampledProperty = undefined;
          }
        }
      }
    }
    for (var uc = 0; uc < TRANSITION_CANDIDATES.length; uc++) {
      var unnamed = TRANSITION_CANDIDATES[uc]!;
      if (seen[unnamed] !== true) previous[unnamed] = readBase(element, unnamed);
    }
    for (var ul = 0; ul < LOGICAL_TRANSITION_CANDIDATES.length; ul++) {
      var logicalUnnamed = LOGICAL_TRANSITION_CANDIDATES[ul]!;
      if (seen[logicalUnnamed] !== true) previous[logicalUnnamed] = readBase(element, logicalUnnamed);
    }
  }
  if (hidden) {
    var activeTransitions = ACTIVE_TRANSITIONS.values();
    var toCancel: TransitionState[] = [];
    var nextTransition = activeTransitions.next();
    while (nextTransition.done !== true) {
      if (nextTransition.value.element === element) toCancel.push(nextTransition.value);
      nextTransition = activeTransitions.next();
    }
    for (var tc = 0; tc < toCancel.length; tc++) cancelTransition(element, toCancel[tc]!);
  } else {
    for (var ci = 0; ci < candidates.length; ci++) {
      var property = candidates[ci]!;
      var current = readBase(element, property);
      var before = previous[property];
      previous[property] = current;
      var scopeChanged = false;
      if (property === 'list-style-type') {
        var currentScope = listStyleScopeOf(element, current);
        var beforeScope = PREVIOUS_LIST_SCOPE.get(element) || '';
        PREVIOUS_LIST_SCOPE.set(element, currentScope);
        scopeChanged =
          before === current &&
          beforeScope !== '' &&
          currentScope !== '' &&
          beforeScope !== currentScope;
      }
      if (
        before === undefined ||
        before === '' ||
        current === '' ||
        (before === current && !scopeChanged)
      )
        continue;
      var spec = currentTransitionSpec(transitionSpecs, property);
      if (spec === null || spec.duration <= 0) continue;
      if (!transitionPropertyMatches(spec.property, property)) continue;
      if (isDiscreteTransition(property, before, current) && spec.allowDiscrete !== true) continue;
      var pairs = transitionPairs(property, before, current);
      var start = now();
      var list = CSS_TRANSITIONS.get(element);
      if (list === undefined) {
        list = [];
        CSS_TRANSITIONS.set(element, list);
      }
      var animated: Record<string, boolean> = {};
      for (var pairIndex = 0; pairIndex < pairs.length; pairIndex++) {
        var targetProperty = pairs[pairIndex]![0];
        var hasActive = false;
        var existing = CSS_TRANSITIONS.get(element);
        if (existing !== undefined) {
          for (var ei = existing.length - 1; ei >= 0; ei--) {
            if (
              existing[ei]!.property === targetProperty &&
              !existing[ei]!.cancelled &&
              !existing[ei]!.removed
            ) {
              hasActive = true;
              break;
            }
          }
        }
        if (!hasActive) {
          var record: TransitionState & { _mappedProperty?: string } = {
            property: targetProperty,
            element: element,
            from: pairs[pairIndex]![1],
            to: pairs[pairIndex]![2],
            start: start,
            duration: spec.duration,
            delay: spec.delay,
            easing: spec.easing,
            firedRun: false,
            firedStart: false,
            firedEnd: false,
            cancelled: false,
            removed: false,
            allowDiscrete: spec.allowDiscrete,
          };
          record._mappedProperty = physicalPropertyFor(element, targetProperty);
          list.push(record);
          ACTIVE_TRANSITIONS.add(record);
        }
        animated[targetProperty] = true;
      }
      rememberAnimatedProperties(element, animated);
    }
  }
  // Cancel transitions whose property is no longer listed.
  var stillActive = CSS_TRANSITIONS.get(element);
  if (stillActive !== undefined) {
    var copy = stillActive.slice();
    for (var ai = 0; ai < copy.length; ai++) {
      var activeRecord = copy[ai]!;
      if (activeRecord.removed || activeRecord.cancelled) continue;
      if (hidden) {
        cancelTransition(element, activeRecord);
        continue;
      }
      var activeSpec = currentTransitionSpec(transitionSpecs, activeRecord.property);
      if (
        activeSpec === null ||
        !transitionPropertyMatches(activeSpec.property, activeRecord.property) ||
        activeSpec.duration !== activeRecord.duration ||
        activeSpec.delay !== activeRecord.delay ||
        activeSpec.easing !== activeRecord.easing
      ) {
        cancelTransition(element, activeRecord);
      }
    }
  }

  // Animations: keep the records that match the current animation list.
  var holder = CSS_ANIMATIONS.get(element);
  if (holder === undefined) {
    holder = { records: [] };
    CSS_ANIMATIONS.set(element, holder);
  }
  var used: AnimationState[] = [];
  if (!hidden) {
    for (var asi = 0; asi < animationSpecs.length; asi++) {
      var animation = animationSpecs[asi]!;
      if (animation.playState === 'paused') continue;
      var found: AnimationState | null = null;
      for (var ri = 0; ri < holder.records.length; ri++) {
        var existingRecord = holder.records[ri]!;
        if (
          existingRecord.removed ||
          existingRecord.cancelled ||
          existingRecord.slot !== asi ||
          existingRecord.name !== animation.name ||
          existingRecord.duration !== animation.duration ||
          existingRecord.easing !== animation.easing ||
          existingRecord.iterations !== animation.iterations ||
          existingRecord.direction !== animation.direction
        ) {
          continue;
        }
        found = existingRecord;
        break;
      }
      if (found === null) {
        var created: AnimationState = {
          element: element,
          name: animation.name,
          slot: asi,
          duration: animation.duration,
          delay: animation.delay,
          easing: animation.easing,
          iterations: animation.iterations,
          direction: animation.direction,
          start: now(),
          started: false,
          nextIteration: 1,
          finished: false,
          cancelled: false,
          removed: false,
          startKey: '',
        };
        holder.records.push(created);
        ACTIVE_ANIMATIONS.add(created);
        setStartKey(element, created, created.start);
        found = created;
      } else if (found.delay !== animation.delay) {
        clearStartKey(element, found);
        found.delay = animation.delay;
        setStartKey(element, found, found.start);
      }
      used.push(found);
    }
  }
  var oldRecords = holder.records.slice();
  for (var oi = 0; oi < oldRecords.length; oi++) {
    var old = oldRecords[oi]!;
    if (old.removed || old.cancelled) continue;
    if (used.indexOf(old) !== -1) continue;
    if (old.finished) {
      var finishedIndex = holder.records.indexOf(old);
      if (finishedIndex !== -1) holder.records.splice(finishedIndex, 1);
      clearStartKey(element, old);
      old.removed = true;
      continue;
    }
    cancelAnimation(old);
  }
}
