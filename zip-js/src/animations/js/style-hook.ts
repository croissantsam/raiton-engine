// Helpers the style code asks for animated property values: whether a
// document has keyframes, and which properties an element animates.

import { host as zipHost } from 'zip:host';
import { physicalPropertyFor } from './core/logical';
interface StyleDocument {
  querySelectorAll(selectors: string): NodeListOf<Element>;
}

interface HookElement {
  nodeType?: number;
  namespaceURI?: string | null;
  getAttribute(name: string): string | null;
  ownerDocument?: Document | null;
  matches?: (selector: string) => boolean;
}

interface HookAnimation {
  _cancelled?: boolean;
  _byProperty?: Record<string, unknown>;
}

interface HookTransition {
  property: string;
}

interface HookFrames {
  props: Record<string, string>;
}

var KEYFRAMES_DOC = new WeakMap<object, { revision: number; text: string; has: boolean }>();

// A CSS animation needs a `@keyframes` rule. The check is cached by the DOM
// revision, so a property lookup does not walk the document for every
// element. The style text is the fallback when no revision hook exists.
var STYLE_TEXT_CACHE = new WeakMap<object, { revision: number; epoch: number; text: string }>();

export function documentStyleText(document_: StyleDocument): string {
  var host = zipHost as unknown as {
    __zipDocumentRevision?: () => number;
    __zipStyleEpoch?: () => number;
  };
  var revision =
    typeof host.__zipDocumentRevision === 'function' ? host.__zipDocumentRevision() : -1;
  var epoch = typeof host.__zipStyleEpoch === 'function' ? host.__zipStyleEpoch() : -1;
  if (revision !== -1) {
    var cacheKey = document_ as unknown as object;
    var cachedText = STYLE_TEXT_CACHE.get(cacheKey);
    if (
      cachedText !== undefined &&
      cachedText.revision === revision &&
      cachedText.epoch === epoch
    ) {
      return cachedText.text;
    }
  }
  var nodes = document_.querySelectorAll('style');
  var text = '';
  for (var s = 0; s < nodes.length; s++) {
    var node = nodes[s]! as unknown as {
      textContent?: string | null;
      sheet?: {
        cssRules?: {
          length?: number;
          [index: number]: {
            cssText?: string;
            name?: string;
            cssRules?: {
              length?: number;
              [index: number]: { keyText?: string; style?: { cssText?: string } };
            };
          };
        };
      } | null;
    };
    text += (node.textContent || '') + '\u0000';
    if (node.sheet && node.sheet.cssRules) {
      var sheetRules = node.sheet.cssRules;
      var ruleCount = sheetRules.length || 0;
      for (var ruleIndex = 0; ruleIndex < ruleCount; ruleIndex++) {
        var rule = sheetRules[ruleIndex];
        if (!rule) continue;
        if (rule.cssRules && typeof rule.name === 'string') {
          var keyframeParts: string[] = [];
          for (var keyIndex = 0; keyIndex < (rule.cssRules.length || 0); keyIndex++) {
            var keyRule = rule.cssRules[keyIndex];
            if (!keyRule) continue;
            var keyBody = keyRule.style ? keyRule.style.cssText || '' : '';
            keyframeParts.push((keyRule.keyText || '') + ' { ' + keyBody + ' }');
          }
          text += '@keyframes ' + rule.name + ' { ' + keyframeParts.join(' ') + ' }\u0000';
          continue;
        }
        if (typeof rule.cssText === 'string') text += rule.cssText + '\u0000';
      }
    }
  }
  if (revision !== -1) {
    STYLE_TEXT_CACHE.set(document_ as unknown as object, { revision, epoch, text });
  }
  return text;
}

export function hasKeyframes(document_: StyleDocument): boolean {
  var revisionHook = (zipHost as unknown as { __zipDocumentRevision?: () => number })
    .__zipDocumentRevision;
  var revision = typeof revisionHook === 'function' ? revisionHook() : -1;
  var cached = KEYFRAMES_DOC.get(document_ as object);
  if (revision !== -1 && cached !== undefined && cached.revision === revision) return cached.has;
  var text = documentStyleText(document_);
  if (cached !== undefined && cached.text === text) {
    cached.revision = revision;
    return cached.has;
  }
  var has = text.indexOf('@keyframes') !== -1;
  KEYFRAMES_DOC.set(document_ as object, { revision: revision, text: text, has: has });
  return has;
}

export function animationsApply(element: HookElement): boolean {
  var document_ = element.ownerDocument || globalThis.document;
  return (
    !!document_ &&
    typeof document_.querySelectorAll === 'function' &&
    hasKeyframes(document_ as StyleDocument)
  );
}

function resolveMapVars(map: Record<string, string>): void {
  var names = Object.keys(map);
  var hasVar = false;
  for (var n = 0; n < names.length; n++) {
    if (map[names[n]!]!.indexOf('var(') !== -1) {
      hasVar = true;
      break;
    }
  }
  if (!hasVar) return;
  var pattern = /var\(\s*(--[A-Za-z0-9_-]+)\s*(?:,\s*([^()]*(?:\([^()]*\)[^()]*)*))?\)/g;
  for (var pass = 0; pass < 8; pass++) {
    var changed = false;
    for (var i = 0; i < names.length; i++) {
      var key = names[i]!;
      if (key.slice(0, 2) === '--') continue;
      var value = map[key]!;
      if (value.indexOf('var(') === -1) continue;
      var replaced = value.replace(
        pattern,
        function (_match: string, name: string, fallback?: string) {
          if (map[name] !== undefined) return map[name]!;
          if (fallback !== undefined) return fallback.trim();
          return '';
        },
      );
      if (replaced !== value) {
        map[key] = replaced;
        changed = true;
      }
    }
    if (!changed) break;
  }
}

export function animMap(
  element: HookElement,
  inlineMap: (target: HookElement | null | undefined) => Record<string, string>,
  stylesheetAnimationMap: (target: HookElement) => Record<string, string> | null,
  expandAnimationShorthand: (map: Record<string, string>) => void,
): Record<string, string> {
  var map = inlineMap(element);
  var sheetMap = stylesheetAnimationMap(element);
  if (sheetMap !== null) {
    for (var name in sheetMap) {
      if (map[name] === undefined) map[name] = sheetMap[name]!;
    }
  }
  resolveMapVars(map);
  expandAnimationShorthand(map);
  return map;
}

export function animNames(map: Record<string, string>): string[] {
  return (map['animation-name'] || '')
    .split(',')
    .map(function (item: string) {
      return item.trim();
    })
    .filter(function (item: string) {
      return item !== '' && item !== 'none';
    });
}

type MapReader = (target: HookElement | null | undefined) => Record<string, string>;
type SheetMapReader = (target: HookElement) => Record<string, string> | null;
type ShorthandExpander = (map: Record<string, string>) => void;
type KeyframesGetter = (target: HookElement, name: string) => HookFrames[] | null;

// Installs the hook that lists the property names with a running Web Animation,
// transition or CSS animation on an element, or null when none exists. The
// style code calls it once per element instead of one animated lookup per SVG
// property. A `names` list keeps only those names.
export function installAnimHook(
  inlineMap: MapReader,
  sheetAnimationMap: SheetMapReader,
  expandAnimationShorthand: ShorthandExpander,
  cssKeyframesFor: KeyframesGetter,
  animations: WeakMap<object, HookAnimation[]>,
  transitions: WeakMap<object, HookTransition[]>,
): void {
  function animatedProperties(
    element: unknown,
    names: string[] | null,
  ): Record<string, boolean> | null {
    if (!element || typeof element !== 'object' || (element as HookElement).nodeType !== 1) {
      return null;
    }
    var target = element as HookElement;
    var wanted: Record<string, boolean> | null = null;
    if (names !== null && names !== undefined) {
      wanted = Object.create(null) as Record<string, boolean>;
      for (var n = 0; n < names.length; n++) wanted[names[n]!] = true;
    }
    var props = Object.create(null) as Record<string, boolean>;
    var any = false;
    function add(name: string): void {
      var physical = physicalPropertyFor(target, name);
      if (wanted !== null && wanted[name] !== true && wanted[physical] !== true) return;
      props[physical] = true;
      any = true;
    }
    var records = animations.get(target);
    if (records !== undefined) {
      for (var i = 0; i < records.length; i++) {
        var record = records[i]! as unknown as {
          _cancelled?: boolean;
          _byProperty?: Record<string, unknown>;
          _effect?: { _byProperty?: Record<string, unknown> } | null;
        };
        if (record._cancelled === true) continue;
        var byProperty =
          record._byProperty || (record._effect ? record._effect._byProperty : undefined);
        if (!byProperty) continue;
        for (var key in byProperty) add(key);
      }
    }
    var activeTransitions = transitions.get(target);
    if (activeTransitions !== undefined) {
      for (var t = 0; t < activeTransitions.length; t++) add(activeTransitions[t]!.property);
    }
    var skip = (zipHost.__zipSkipCssAnimationLookup as unknown as boolean) === true;
    if (!skip && animationsApply(target)) {
      var list = animNames(animMap(target, inlineMap, sheetAnimationMap, expandAnimationShorthand));
      for (var a = 0; a < list.length; a++) {
        var frames = cssKeyframesFor(target, list[a]!);
        if (frames === null) continue;
        for (var f = 0; f < frames.length; f++) {
          var frameProps = frames[f]!.props;
          for (var prop in frameProps) add(prop);
        }
      }
    }
    return any ? props : null;
  }
  (
    zipHost as unknown as { __zipElementAnimatedProperties: unknown }
  ).__zipElementAnimatedProperties = animatedProperties;
}
