import { host as zipHost } from 'zip:host';
import { COMPUTED, LINK_SHEETS, RULE_DECL_RULES, S, SVG_DEFS } from './state';
import { ruleState } from './cssom-state';
import { setCssSupports } from '../../../../shared/css-supports';
import type { SvgDef } from './state';
import { fmtNum, lengthFactor } from './normalize-length';
import { normalizePaint } from './normalize-color';
import {
  atPropertyDefinition,
  hasJavascriptRegistration,
  isValidPropertyName,
  registerPropertyForDocument,
} from './registered-properties';
import { normalizeSvgSpecified } from './normalize-svg';
import { preparePageSizeDescriptor } from './page';
import {
  PROPERTIES,
  camelCase,
  cascadePut,
  declarationElement,
  find,
  parse,
  put,
  requireElement,
  textOf,
  cssTrim,
} from './properties';
import { styleSheetFor } from './stylesheets';
import { containingBlockWidthForElement, documentHasAnimations, stylesheetItems } from './trees';
import { presentationalHints } from './mathml';
import {
  computedColorOf,
  computedFontSizeFor,
  computedSvgValue,
  inNonRenderedSvg,
  specifiedSvgValue,
  svgViewportSize,
} from './computed-values';
import type { StyleItem } from './computed-values';
import {
  commit,
  computedFallbackValue,
  computedItems,
  itemsOf,
  listingItemsOf,
} from './computed-items';
import {
  CSSStyleDeclaration,
  accessor,
  assignDeclaration,
  declarationFor,
  isSizeProperty,
  markerFromItems,
  method,
  normalizeDeclarationValue,
  prepareDeclaration,
  setMarkerShorthand,
} from './declaration';
import {
  canonicalProperty,
  expandShorthand,
  isShorthand,
  shorthandFromValues,
  shorthandLonghands,
} from './shorthands';
import { expandGridShorthand, isGridLonghand, isGridShorthand, prepareGridValue } from './grid';
import {
  CSSKeywordValue,
  CSSNumericValue,
  CSSStyleValue,
  CSSUnitValue,
  CSSUnparsedValue,
  CSSVariableReferenceValue,
  StylePropertyMap,
  getComputedStyle,
  styleMapFor,
  styleMapForComputed,
  styleMapDeclaration,
} from './computed-style';
import type { KeywordCtor, KeywordValue, StyleMap, UnitCtor, UnitValue } from './computed-style';
import { installTypedOmNumeric } from './typed-om-numeric';
import { installTypedOmColor } from './typed-om-color';
import { installTypedOmTransform } from './typed-om-transform';

function styleMapSplitList(text: string): string[] {
  var parts: string[] = [];
  var current = '';
  var depth = 0;
  var quote = '';
  for (var index = 0; index < text.length; index++) {
    var ch = text.charAt(index);
    if (quote !== '') {
      current += ch;
      if (ch === quote) quote = '';
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
      continue;
    }
    if (ch === '(') depth++;
    else if (ch === ')' && depth > 0) depth--;
    if (ch === ',' && depth === 0) {
      parts.push(current);
      current = '';
      continue;
    }
    current += ch;
  }
  parts.push(current);
  return parts;
}

function styleMapValueForToken(text: string): unknown {
  var value = text.trim();
  var dimension = /^([+-]?(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+)(?:[eE][+-]?[0-9]+)?)(%|[a-zA-Z]+)$/.exec(
    value,
  );
  if (dimension !== null) {
    var unit = dimension[2] === '%' ? 'percent' : dimension[2]!;
    return new (CSSUnitValue as unknown as UnitCtor)(Number(dimension[1]), unit);
  }
  if (/^[+-]?(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+)(?:[eE][+-]?[0-9]+)?$/.test(value)) {
    return new (CSSUnitValue as unknown as UnitCtor)(Number(value), 'number');
  }
  return new (CSSKeywordValue as unknown as KeywordCtor)(value);
}

var STYLE_MAP_LIST_PROPERTIES: Record<string, boolean> = {
  'transition-duration': true,
  'transition-delay': true,
  'transition-property': true,
  'transition-timing-function': true,
  'transition-behavior': true,
  'animation-duration': true,
  'animation-delay': true,
  'animation-name': true,
  'animation-timing-function': true,
  'animation-iteration-count': true,
  'animation-direction': true,
  'animation-fill-mode': true,
  'animation-play-state': true,
  'animation-composition': true,
  'background-image': true,
  'background-size': true,
  'background-position': true,
  'background-repeat': true,
  'background-attachment': true,
  'background-origin': true,
  'background-clip': true,
  'font-family': true,
};

function styleMapBalanced(text: string): boolean {
  var depth = 0;
  var quote = '';
  for (var index = 0; index < text.length; index++) {
    var ch = text.charAt(index);
    if (quote !== '') {
      if (ch === quote && text.charAt(index - 1) !== '\\') quote = '';
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === '(') depth++;
    else if (ch === ')') {
      depth--;
      if (depth < 0) return false;
    }
  }
  return quote === '' && depth === 0;
}

function styleMapIsListProperty(name: string): boolean {
  return STYLE_MAP_LIST_PROPERTIES[name] === true;
}

function styleMapIsUnparsed(value: unknown): boolean {
  if (value === null || typeof value !== 'object') return false;
  var record = value as { length?: unknown; variable?: unknown; constructor?: { name?: string } };
  if (typeof record.variable === 'string') return true;
  return typeof record.length === 'number' && record.constructor?.name === 'CSSUnparsedValue';
}

function styleMapIsVarText(value: unknown): boolean {
  return typeof value === 'string' && /(?:^|[^a-z-])var\s*\(/i.test(value);
}

function styleMapPropertyName(property: unknown): string {
  var name = String(property);
  if (name.startsWith('--')) return name;
  var lower = name.toLowerCase();
  if (PROPERTIES.indexOf(lower) === -1 && SVG_DEFS[lower] === undefined) {
    throw new TypeError("'" + name + "' is not a valid property name.");
  }
  return lower;
}

function styleMapValuesOf(declaration: CSSStyleDeclaration, property: string): unknown[] {
  var name = String(property);
  var lookup = name.startsWith('--') ? name : name.toLowerCase();
  var raw = declaration.getPropertyValue(lookup);
  if (raw === '') {
    if (COMPUTED.has(declaration) && find(listingItemsOf(declaration), lookup) !== -1) {
      var emptyGeneric = Object.create(CSSStyleValue.prototype) as {
        toString: () => string;
        _styleMapProperty?: string;
      };
      emptyGeneric.toString = function () {
        return '';
      };
      emptyGeneric._styleMapProperty = lookup;
      return [emptyGeneric];
    }
    return [];
  }
  if (lookup.startsWith('--')) {
    var tokens = raw.match(/\S+|\s+/g) || [raw];
    return [new (CSSUnparsedValue as unknown as new (members: unknown) => unknown)(tokens)];
  }
  if (isShorthand(lookup)) {
    var generic = Object.create(CSSStyleValue.prototype) as {
      toString: () => string;
      _styleMapProperty?: string;
    };
    generic.toString = function () {
      return raw;
    };
    generic._styleMapProperty = lookup;
    return [generic];
  }
  var parsed = styleMapSplitList(raw).map(styleMapValueForToken);
  for (var parsedIndex = 0; parsedIndex < parsed.length; parsedIndex++) {
    var entry = parsed[parsedIndex];
    if (entry !== null && typeof entry === 'object') {
      Object.defineProperty(entry, '_styleMapProperty', {
        value: lookup,
        configurable: true,
      });
    }
  }
  return parsed;
}

function styleMapValueText(value: unknown): string {
  if (value !== null && typeof value === 'object') {
    var record = value as { value?: unknown; unit?: unknown; length?: unknown };
    if (record.value !== undefined && record.unit !== undefined && record.unit !== null) {
      return record.unit === 'percent'
        ? String(record.value) + '%'
        : String(record.value) + String(record.unit);
    }
    if (record.value !== undefined) return String(record.value);
    if (typeof record.length === 'number') {
      var parts: string[] = [];
      for (var index = 0; index < record.length; index++) {
        parts.push(String((record as { [index: number]: unknown })[index]));
      }
      return parts.join('');
    }
    return String(value);
  }
  return String(value);
}

function styleMapComputedEmpty(map: StyleMap): boolean {
  if (map._computed !== true || map._element === undefined) return false;
  return !(map._element as Element).isConnected;
}

function styleMapComparePropertyNames(a: string, b: string): number {
  var aPrefixed = a.charAt(0) === '-';
  var bPrefixed = b.charAt(0) === '-';
  if (aPrefixed !== bPrefixed) return aPrefixed ? 1 : -1;
  return a < b ? -1 : a > b ? 1 : 0;
}

function styleMapKeysOf(map: StyleMap): string[] {
  if (styleMapComputedEmpty(map)) return [];
  var declaration = styleMapDeclaration(map);
  if (map._computed === true) {
    var computed = listingItemsOf(declaration);
    var regular: string[] = [];
    var custom: string[] = [];
    for (var index = 0; index < computed.length; index++) {
      var name = computed[index]!.name;
      if (name.slice(0, 2) === '--') custom.push(name);
      else regular.push(name);
    }
    regular.sort(styleMapComparePropertyNames);
    custom.sort(function (a, b) {
      return a < b ? -1 : a > b ? 1 : 0;
    });
    return regular.concat(custom);
  }
  var names: string[] = [];
  var items = itemsOf(declaration);
  for (var itemIndex = 0; itemIndex < items.length; itemIndex++) {
    names.push(items[itemIndex]!.name);
  }
  return names;
}

export function installPart3(): void {
  method('removeProperty', function (name) {
    var items = itemsOf(this);
    var rawKey = String(name);
    var key = rawKey.startsWith('--') ? rawKey : rawKey.toLowerCase();
    if (key === 'marker') {
      var combined = markerFromItems(items);
      if (combined === '' && !COMPUTED.has(this)) {
        var markerPosition = find(items, 'marker');
        if (markerPosition === -1) return '';
        combined = items[markerPosition]!.value;
      }
      if (!COMPUTED.has(this)) {
        setMarkerShorthand(items, '');
        commit(this, items);
      }
      return combined;
    }
    if (key === 'margin') {
      var marginOwner = RULE_DECL_RULES.get(this);
      if (marginOwner !== undefined) {
        var marginOwnerKind = ruleState(marginOwner).kind;
        if (marginOwnerKind === 'page' || marginOwnerKind === 'margin-rule') {
          var marginLonghands = ['margin-top', 'margin-right', 'margin-bottom', 'margin-left'];
          var removedMargin = false;
          for (var marginIndex = 0; marginIndex < marginLonghands.length; marginIndex++) {
            var marginPosition = find(items, marginLonghands[marginIndex]!);
            if (marginPosition !== -1) {
              items.splice(marginPosition, 1);
              removedMargin = true;
            }
          }
          if (!COMPUTED.has(this) && removedMargin) commit(this, items);
          return '';
        }
      }
    }
    if (isShorthand(key)) {
      var longhands = shorthandLonghands(key);
      if (longhands !== null) {
        var removedValue = '';
        var removedAny = false;
        for (var longhandIndex = 0; longhandIndex < longhands.length; longhandIndex++) {
          var longhandPosition = find(items, longhands[longhandIndex]!);
          if (longhandPosition === -1) continue;
          if (removedValue === '') removedValue = items[longhandPosition]!.value;
          items.splice(longhandPosition, 1);
          removedAny = true;
        }
        if (!COMPUTED.has(this) && removedAny) commit(this, items);
        if (removedAny) return removedValue;
      }
    }
    var position = find(items, key);
    if (position === -1) {
      return '';
    }
    var value = items[position]!.value;
    if (!COMPUTED.has(this)) {
      items.splice(position, 1);
      commit(this, items);
    }
    return value;
  });

  PROPERTIES.forEach(function (name) {
    var camel = camelCase(name);
    var lowerCamel = camel.charAt(0).toLowerCase() + camel.slice(1);
    var names = camel === name ? [name] : [camel, name];
    if (camel[0] === '-' || name[0] === '-') {
      if (names.indexOf(lowerCamel) === -1) names.push(lowerCamel);
    }
    names.forEach(function (accessorName) {
      var key = canonicalProperty(name);
      accessor(
        accessorName,
        function () {
          var items = itemsOf(this);
          if (isShorthand(key)) {
            var pendingPosition = find(items, key);
            if (pendingPosition !== -1) return items[pendingPosition]!.value;
            if (COMPUTED.has(this)) {
              var shorthandElement = declarationElement(this);
              var pseudoKey = COMPUTED.get(this);
              if (pseudoKey !== undefined && pseudoKey !== '') {
                if (key === 'list-style' && pseudoKey === '::marker') {
                  return 'outside none disc';
                }
                var pseudoShorthand = shorthandFromValues(
                  key,
                  function (longhand) {
                    var longhandPosition = find(items, longhand);
                    return longhandPosition === -1 ? '' : items[longhandPosition]!.value;
                  },
                  true,
                );
                if (pseudoShorthand !== '') return pseudoShorthand;
              }
              if (shorthandElement !== null) return computedFallbackValue(shorthandElement, key);
            }
            return shorthandFromValues(
              key,
              function (longhand) {
                var longhandPosition = find(items, longhand);
                return longhandPosition === -1 ? '' : items[longhandPosition]!.value;
              },
              COMPUTED.has(this),
            );
          }
          var position = find(items, key);
          if (position === -1) {
            if (COMPUTED.has(this)) {
              var computedElement = declarationElement(this);
              if (computedElement !== null) return computedFallbackValue(computedElement, key);
            }
            if (key === 'mask-border-mode') return 'alpha';
            if (key === 'marker') return markerFromItems(items);
            return '';
          }
          var accessorValue = normalizeDeclarationValue(key, items[position]!.value);
          if (COMPUTED.has(this) && key === 'width') {
            var widthPercent =
              /^([+-]?(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+)(?:[eE][+-]?[0-9]+)?)%$/.exec(
                accessorValue.trim(),
              );
            var widthDisplayPosition = find(items, 'display');
            var widthDisplay =
              widthDisplayPosition === -1
                ? ''
                : String(items[widthDisplayPosition]!.value).trim().toLowerCase();
            if (
              widthPercent !== null &&
              widthDisplay !== 'inline' &&
              widthDisplay !== 'none' &&
              widthDisplay !== 'contents'
            ) {
              var widthElement = declarationElement(this);
              var blockWidth = containingBlockWidthForElement(widthElement);
              return fmtNum((blockWidth * Number(widthPercent[1]!)) / 100) + 'px';
            }
          }
          return accessorValue;
        },
        function (value) {
          if (COMPUTED.has(this)) return;
          var element = declarationElement(this);
          var rawText = value === null || value === undefined ? '' : String(value).trim();
          var items = itemsOf(this);
          var ownerRule = RULE_DECL_RULES.get(this);
          if (key === 'size' && ownerRule !== undefined && ruleState(ownerRule).kind === 'page') {
            var sizePosition = find(items, 'size');
            if (rawText === '') {
              if (sizePosition !== -1) items.splice(sizePosition, 1);
              commit(this, items);
              return;
            }
            var pageSizeValue = preparePageSizeDescriptor(rawText);
            if (pageSizeValue === null) return;
            if (sizePosition === -1) {
              items.push({ name: 'size', value: pageSizeValue, important: false });
            } else {
              items[sizePosition]!.value = pageSizeValue;
            }
            commit(this, items);
            return;
          }
          if (!assignDeclaration(items, key, rawText, false, element)) return;
          commit(this, items);
        },
      );
    });
  });

  zipHost.__zipComputedSnapshot = function (element: Element) {
    if (!element || typeof element !== 'object' || element.nodeType !== 1) return null;
    var sheetMap: Map<Element, StyleItem[]> = new Map();
    var itemMap: Map<Element, StyleItem[]> = new Map();
    var preview: StyleItem[] | null = null;
    var cache: Record<string, string> = Object.create(null);
    var colorCache: string | null = null;
    var fontSizeCache: number | null = null;
    var rootFontSizeCache: number | null = null;
    var animationsActiveCache: boolean | null = null;
    function animationsActive(): boolean {
      if (animationsActiveCache !== null) return animationsActiveCache;
      animationsActiveCache = false;
      var node = element;
      var depth = 0;
      while (node !== null && node !== undefined && node.nodeType === 1 && depth < 64) {
        var styleText = node.getAttribute ? node.getAttribute('style') : null;
        if (
          styleText !== null &&
          styleText !== undefined &&
          /animation|transition/i.test(String(styleText))
        ) {
          animationsActiveCache = true;
          break;
        }
        if (
          typeof zipHost.__zipElementHasAnimations === 'function' &&
          zipHost.__zipElementHasAnimations(node)
        ) {
          animationsActiveCache = true;
          break;
        }
        node = node.parentNode as unknown as Element;
        depth++;
      }
      if (!animationsActiveCache) {
        var document_ = element.ownerDocument || globalThis.document;
        if (document_ && documentHasAnimations(document_)) {
          animationsActiveCache = true;
        }
      }
      return animationsActiveCache;
    }
    function withSheets(fn: () => unknown): unknown {
      var previous = S.SNAPSHOT_SHEETS;
      var previousItems = S.SNAPSHOT_ITEMS;
      var previousSkip = S.SKIP_ANIMATED_LOOKUP;
      S.SNAPSHOT_SHEETS = sheetMap;
      S.SNAPSHOT_ITEMS = itemMap;
      if (!animationsActive()) S.SKIP_ANIMATED_LOOKUP = true;
      try {
        return fn();
      } finally {
        S.SNAPSHOT_SHEETS = previous;
        S.SNAPSHOT_ITEMS = previousItems;
        S.SKIP_ANIMATED_LOOKUP = previousSkip;
      }
    }
    function ensurePreview(): StyleItem[] {
      if (preview !== null) return preview;
      preview = [];
      var hints = presentationalHints(element);
      for (var hint = 0; hint < hints.length; hint++) {
        put(preview!, hints[hint]![0], hints[hint]![1] as string, false);
      }
      withSheets(function () {
        var sheetItems = stylesheetItems(element);
        for (var sheet = 0; sheet < sheetItems.length; sheet++) {
          cascadePut(
            preview!,
            sheetItems[sheet]!.name,
            sheetItems[sheet]!.value,
            sheetItems[sheet]!.important,
          );
        }
      });
      var inline = parse(textOf(element));
      for (var at = 0; at < inline.length; at++) {
        cascadePut(preview!, inline[at]!.name, inline[at]!.value, inline[at]!.important);
      }
      return preview;
    }
    function computeValue(name: string): string {
      if (
        (name === 'width' || name === 'height') &&
        element.namespaceURI === 'http://www.w3.org/1999/xhtml' &&
        inNonRenderedSvg(element)
      ) {
        return 'auto';
      }
      if (name === 'font-size') {
        return withSheets(function () {
          return fmtNum(computedFontSizeFor(element)) + 'px';
        }) as string;
      }
      if (name === 'display') {
        var displayItems = computedItems(element, '');
        var displayPosition = find(displayItems, 'display');
        return displayPosition === -1 ? '' : displayItems[displayPosition]!.value;
      }
      if (name === 'color-scheme') {
        var schemeItems = ensurePreview();
        var schemePosition = find(schemeItems, 'color-scheme');
        if (schemePosition !== -1) return schemeItems[schemePosition]!.value;
        var fullSchemeItems = computedItems(element, '');
        var fullSchemePosition = find(fullSchemeItems, 'color-scheme');
        return fullSchemePosition === -1 ? 'normal' : fullSchemeItems[fullSchemePosition]!.value;
      }
      if (SVG_DEFS[name] !== undefined) {
        return withSheets(function () {
          var specified = specifiedSvgValue(element, name, 0);
          if (colorCache === null) colorCache = computedColorOf(element, 0);
          if (fontSizeCache === null) {
            fontSizeCache = computedFontSizeFor(element);
            var rootElement = element.ownerDocument && element.ownerDocument.documentElement;
            rootFontSizeCache = rootElement ? computedFontSizeFor(rootElement) : 16;
          }
          var ctx = {
            fontSize: fontSizeCache as number,
            rootFontSize: rootFontSizeCache as number,
            viewport: svgViewportSize(element),
            resolvePercent: true,
          };
          return computedSvgValue(name, specified, element, ctx, colorCache);
        }) as string;
      }
      var cssItems = ensurePreview();
      var cssPosition = find(cssItems, name);
      if (cssPosition !== -1) return cssItems[cssPosition]!.value;
      var fullItems = computedItems(element, '');
      var fullPosition = find(fullItems, name);
      return fullPosition === -1 ? '' : fullItems[fullPosition]!.value;
    }
    return new Proxy(cache, {
      get: function (
        target: Record<string, string>,
        name: string | symbol,
        receiver: CSSStyleDeclaration,
      ) {
        if (typeof name !== 'string') return undefined;
        if (name === 'overlay' && COMPUTED.get(receiver) === '::backdrop') return 'none';
        if (name in target) return target[name];
        var value = withSheets(function () {
          return computeValue(name);
        }) as string;
        target[name] = value;
        return value;
      },
      has: function (target: Record<string, string>, name: string | symbol) {
        return true;
      },
      set: function (target: Record<string, string>, name: string | symbol, value: string) {
        (target as Record<string | symbol, string>)[name] = value;
        return true;
      },
    });
  } as unknown as (...args: unknown[]) => unknown;
  Object.defineProperty(getComputedStyle, 'length', { value: 1, configurable: true });
  globalThis.getComputedStyle = getComputedStyle;

  var styleGetter = function (this: Element) {
    return declarationFor(requireElement(this));
  };
  // The attribute is `[PutForwards=cssText]`, so a write reads the attribute
  // through the element (an own getter wins), then assigns `cssText` on the
  // value it gives. A failed set does not throw, as WebIDL PutForwards says.
  var styleSetter = function (this: Element, value: unknown) {
    var target = (this as { style?: unknown }).style;
    if (
      target === null ||
      target === undefined ||
      (typeof target !== 'object' && typeof target !== 'function')
    ) {
      throw new TypeError("Failed to set the 'style' property: the target is not an object");
    }
    Reflect.set(target as object, 'cssText', value);
  };
  var styleDescriptor = {
    get: styleGetter,
    set: styleSetter,
    enumerable: true,
    configurable: true,
  };
  // Parsed elements keep `Element.prototype`, while a created element has
  // the prototype of its HTML, SVG or MathML interface. The mixin sits on all
  // of them, so the descriptor exists where the IDL puts it.
  var stylePrototypes: unknown[] = [Element.prototype];
  for (var styleName of ['HTMLElement', 'SVGElement', 'MathMLElement']) {
    var styleInterface = (globalThis as unknown as Record<string, { prototype?: unknown }>)[
      styleName
    ];
    if (styleInterface && styleInterface.prototype) stylePrototypes.push(styleInterface.prototype);
  }
  for (var stylePrototype of stylePrototypes) {
    Object.defineProperty(stylePrototype as object, 'style', styleDescriptor);
  }

  zipHost.__zipComputedFontSize = computedFontSizeFor as unknown as (...args: unknown[]) => unknown;
  zipHost.__zipLengthFactor = function (unit: unknown, element: Element | null | undefined) {
    var font = 16;
    var root = 16;
    if (element && element.nodeType === 1) {
      font = computedFontSizeFor(element);
      var doc = element.ownerDocument || globalThis.document;
      var rootEl = doc && doc.documentElement;
      if (rootEl) root = computedFontSizeFor(rootEl);
    }
    return lengthFactor(unit, {
      fontSize: font,
      rootFontSize: root,
      viewport: { width: globalThis.innerWidth || 1024, height: globalThis.innerHeight || 768 },
    });
  } as unknown as (...args: unknown[]) => unknown;
  setCssSupports(function (property: unknown, value: unknown) {
    var name = String(property).toLowerCase();
    var text = value === null || value === undefined ? '' : cssTrim(String(value));
    if (text === '') return false;
    if (text.indexOf('\u000b') !== -1) return false;
    if (name === 'glyph-orientation-horizontal') return false;
    if (/^(?:inherit|initial|unset|revert|revert-rule|revert-layer)$/i.test(text)) {
      return SVG_DEFS[name] !== undefined || PROPERTIES.indexOf(name) !== -1;
    }
    if (isGridShorthand(name)) return expandGridShorthand(name, text) !== null;
    if (isGridLonghand(name)) return prepareGridValue(name, text) !== null;
    if (name === 'size' || name === 'min-size' || name === 'max-size') {
      return expandShorthand(name, text) !== null;
    }
    if (isSizeProperty(name)) return prepareDeclaration(name, text, null) !== null;
    if (name === 'opacity') return prepareDeclaration(name, text, null) !== null;
    if (name === 'translate') return prepareDeclaration('translate', text, null) !== null;
    if (name === 'transform' || name === '-webkit-transform') {
      return prepareDeclaration(name, text, null) !== null;
    }
    if (
      name === 'backface-visibility' ||
      name === 'perspective' ||
      name === '-webkit-perspective' ||
      name === 'perspective-origin' ||
      name === 'transform-origin' ||
      name === 'rotate' ||
      name === 'scale'
    ) {
      return prepareDeclaration(name, text, null) !== null;
    }
    if (name === 'filter' && text !== 'none') return /^[a-z-]+\(/i.test(text);
    if (
      name === 'clip-path' &&
      text.toLowerCase() !== 'none' &&
      /^(?:url|inset|circle|ellipse|polygon|path|rect|xywh)\(/i.test(text)
    ) {
      return true;
    }
    if (name === 'mask') return prepareDeclaration('mask', text, null) !== null;
    if (name === 'border-spacing') return prepareDeclaration('border-spacing', text, null) !== null;
    if (
      name === 'overflow' ||
      name === 'overflow-x' ||
      name === 'overflow-y' ||
      name === 'overflow-block' ||
      name === 'overflow-inline' ||
      name === 'overflow-clip-margin' ||
      name === 'text-overflow'
    ) {
      return prepareDeclaration(name, text, null) !== null;
    }
    if (name === 'white-space' || name === 'text-wrap') {
      return expandShorthand(name, text) !== null;
    }
    if (SVG_DEFS[name] === undefined) {
      return PROPERTIES.indexOf(name) !== -1 && prepareDeclaration(name, text, null) !== null;
    }
    if (name === 'marker') return normalizePaint(text, { single: true } as SvgDef) !== null;
    return normalizeSvgSpecified(name, text, 'specified') !== null;
  });
  (globalThis as unknown as { CSSStyleDeclaration: unknown }).CSSStyleDeclaration =
    CSSStyleDeclaration;

  Object.defineProperty(CSSKeywordValue.prototype, 'value', {
    configurable: true,
    get: function (this: KeywordValue) {
      return this._value;
    },
    set: function (this: KeywordValue, next: unknown) {
      var text = String(next);
      if (text === '') throw new TypeError('The keyword value cannot be empty.');
      this._value = text;
    },
  });
  CSSKeywordValue.prototype.toString = function (this: KeywordValue) {
    return this.value;
  };
  Object.defineProperty(CSSKeywordValue.prototype, Symbol.toStringTag, {
    value: 'CSSKeywordValue',
    configurable: true,
  });
  (globalThis as unknown as { CSSKeywordValue: unknown }).CSSKeywordValue = CSSKeywordValue;

  CSSUnitValue.prototype.toString = function (this: UnitValue) {
    if (this.unit === 'number') return String(this.value);
    if (this.unit === 'percent') return String(this.value) + '%';
    return String(this.value) + this.unit;
  };
  Object.defineProperty(CSSUnitValue.prototype, Symbol.toStringTag, {
    value: 'CSSUnitValue',
    configurable: true,
  });
  (globalThis as unknown as { CSSUnitValue: unknown }).CSSUnitValue = CSSUnitValue;
  Object.setPrototypeOf(CSSUnitValue.prototype, CSSNumericValue.prototype);
  Object.defineProperty(CSSNumericValue.prototype, 'type', {
    configurable: true,
    writable: true,
    value: function (this: { unit?: unknown }) {
      var unit = String(this.unit || 'number').toLowerCase();
      var result: Record<string, number> = {};
      if (
        unit === 'px' ||
        unit === 'cm' ||
        unit === 'mm' ||
        unit === 'q' ||
        unit === 'in' ||
        unit === 'pt' ||
        unit === 'pc' ||
        unit === 'em' ||
        unit === 'rem' ||
        unit === 'ex' ||
        unit === 'ch' ||
        unit === 'cap' ||
        unit === 'ic' ||
        unit === 'lh' ||
        unit === 'rlh' ||
        unit === 'vw' ||
        unit === 'vh' ||
        unit === 'vi' ||
        unit === 'vb' ||
        unit === 'vmin' ||
        unit === 'vmax' ||
        unit === 'svw' ||
        unit === 'svh' ||
        unit === 'lvw' ||
        unit === 'lvh' ||
        unit === 'dvw' ||
        unit === 'dvh' ||
        unit === 'cqw' ||
        unit === 'cqh' ||
        unit === 'cqi' ||
        unit === 'cqb' ||
        unit === 'cqmin' ||
        unit === 'cqmax'
      ) {
        result['length'] = 1;
      } else if (unit === 'deg' || unit === 'grad' || unit === 'rad' || unit === 'turn') {
        result['angle'] = 1;
      } else if (unit === 's' || unit === 'ms') {
        result['time'] = 1;
      } else if (unit === 'hz' || unit === 'khz') {
        result['frequency'] = 1;
      } else if (unit === 'dpi' || unit === 'dpcm' || unit === 'dppx' || unit === 'x') {
        result['resolution'] = 1;
      } else if (unit === 'fr') {
        result['flex'] = 1;
      } else if (unit === 'percent') {
        result['percent'] = 1;
      }
      return result;
    },
  });
  Object.defineProperty(CSSNumericValue.prototype, Symbol.toStringTag, {
    value: 'CSSNumericValue',
    configurable: true,
  });
  Object.defineProperty(CSSNumericValue, 'parse', {
    configurable: true,
    writable: true,
    value: function (text: unknown) {
      var source = String(text).trim();
      var match = /^([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)(%|[a-zA-Z]+)?$/i.exec(source);
      if (match === null) {
        throw new TypeError("Failed to parse '" + source + "' as a CSSNumericValue.");
      }
      var unit = 'number';
      if (match[2] === '%') unit = 'percent';
      else if (match[2] !== undefined) unit = match[2].toLowerCase();
      return new (CSSUnitValue as unknown as UnitCtor)(Number(match[1]), unit);
    },
  });
  (globalThis as unknown as { CSSNumericValue: unknown }).CSSNumericValue = CSSNumericValue;
  if (typeof globalThis.CSS !== 'object' || globalThis.CSS === null) {
    (globalThis as unknown as { CSS: Record<string, unknown> }).CSS = {};
  }
  [
    'px',
    'cm',
    'mm',
    'q',
    'in',
    'pt',
    'pc',
    'em',
    'ex',
    'ch',
    'rem',
    'lh',
    'rlh',
    'vw',
    'vh',
    'vmin',
    'vmax',
    'vb',
    'vi',
    'svw',
    'svh',
    'lvw',
    'lvh',
    'dvw',
    'dvh',
    'cap',
    'ic',
    'deg',
    'grad',
    'rad',
    'turn',
    's',
    'ms',
  ].forEach(function (unit) {
    if (typeof (globalThis.CSS as unknown as Record<string, unknown>)[unit] !== 'function') {
      (globalThis.CSS as unknown as Record<string, unknown>)[unit] = function (value: unknown) {
        return new (CSSUnitValue as unknown as UnitCtor)(value, unit);
      };
    }
  });
  if (typeof (globalThis.CSS as unknown as { number: unknown }).number !== 'function') {
    (globalThis.CSS as unknown as { number: unknown }).number = function (value: unknown) {
      return new (CSSUnitValue as unknown as UnitCtor)(value, 'number');
    };
  }
  if (typeof (globalThis.CSS as unknown as { percent: unknown }).percent !== 'function') {
    (globalThis.CSS as unknown as { percent: unknown }).percent = function (value: unknown) {
      return new (CSSUnitValue as unknown as UnitCtor)(value, 'percent');
    };
  }

  installTypedOmNumeric();
  installTypedOmColor();
  installTypedOmTransform();
  (globalThis as unknown as { CSSStyleValue: unknown }).CSSStyleValue = CSSStyleValue;
  Object.defineProperty(CSSStyleValue.prototype, Symbol.toStringTag, {
    value: 'CSSStyleValue',
    configurable: true,
  });
  CSSUnparsedValue.prototype.toString = function (this: {
    length?: number;
    [index: number]: unknown;
  }) {
    var parts: string[] = [];
    for (var index = 0; index < (this.length || 0); index++) {
      var token = this[index];
      parts.push(token !== null && typeof token === 'object' ? String(token) : String(token));
    }
    return parts.join('');
  };
  Object.defineProperty(CSSUnparsedValue.prototype, Symbol.toStringTag, {
    value: 'CSSUnparsedValue',
    configurable: true,
  });
  Object.defineProperty(CSSUnparsedValue.prototype, Symbol.iterator, {
    configurable: true,
    writable: true,
    value: function (this: { length?: number; [index: number]: unknown }) {
      var tokens: unknown[] = [];
      for (var index = 0; index < (this.length || 0); index++) tokens.push(this[index]);
      return tokens[Symbol.iterator]();
    },
  });
  Object.defineProperty(CSSUnparsedValue, Symbol.hasInstance, {
    configurable: true,
    value: function (instance: unknown) {
      return (
        instance !== null &&
        typeof instance === 'object' &&
        Object.prototype.toString.call(instance) === '[object CSSUnparsedValue]'
      );
    },
  });
  Object.defineProperty(CSSVariableReferenceValue.prototype, 'variable', {
    configurable: true,
    get: function (this: { _variable?: string }) {
      return this._variable;
    },
    set: function (this: { _variable?: string }, next: unknown) {
      var name = String(next);
      if (!/^--[^\s]+$/.test(name)) {
        throw new TypeError('The variable name must be a valid custom property name.');
      }
      this._variable = name;
    },
  });
  CSSVariableReferenceValue.prototype.toString = function (this: {
    variable?: string;
    fallback?: { toString?: () => string } | null;
  }) {
    return (
      'var(' + String(this.variable) + (this.fallback ? ', ' + String(this.fallback) : '') + ')'
    );
  };
  Object.defineProperty(CSSVariableReferenceValue.prototype, Symbol.toStringTag, {
    value: 'CSSVariableReferenceValue',
    configurable: true,
  });
  (globalThis as unknown as { CSSUnparsedValue: unknown }).CSSUnparsedValue = CSSUnparsedValue;
  (globalThis as unknown as { CSSVariableReferenceValue: unknown }).CSSVariableReferenceValue =
    CSSVariableReferenceValue;

  Object.defineProperty(StylePropertyMap.prototype, Symbol.toStringTag, {
    value: 'StylePropertyMap',
    configurable: true,
  });
  Object.defineProperties(StylePropertyMap.prototype, {
    size: {
      get: function (this: StyleMap) {
        return styleMapKeysOf(this).length;
      },
      configurable: true,
    },
    set: {
      value: function (this: StyleMap, property: unknown, value: unknown, ...extra: unknown[]) {
        var declaration = styleMapDeclaration(this);
        var name = styleMapPropertyName(property);
        var values: unknown[] = [value];
        for (var index = 0; index < extra.length; index++) values.push(extra[index]);
        if (values.length === 0) {
          throw new TypeError('At least one value is required.');
        }
        var listValued = styleMapIsListProperty(name);
        if (!listValued) {
          if (values.length > 1) {
            throw new TypeError("'" + name + "' does not accept multiple values.");
          }
          if (typeof values[0] === 'string' && styleMapSplitList(values[0]).length > 1) {
            throw new TypeError("'" + name + "' does not accept a list of values.");
          }
        }
        if (values.length > 1) {
          for (var check = 0; check < values.length; check++) {
            if (styleMapIsUnparsed(values[check]) || styleMapIsVarText(values[check])) {
              throw new TypeError('A variable reference cannot be part of a value list.');
            }
          }
        }
        if (values.length === 1 && styleMapIsUnparsed(values[0]) && !name.startsWith('--')) {
          throw new TypeError('A CSSUnparsedValue is only valid for a custom property.');
        }
        var texts: string[] = [];
        for (var item = 0; item < values.length; item++) {
          var current = values[item];
          if (current !== null && typeof current === 'object') {
            var associated = (current as { _styleMapProperty?: string })._styleMapProperty;
            if (associated !== undefined && associated !== name) {
              throw new TypeError('The CSSStyleValue belongs to another property.');
            }
          }
          texts.push(styleMapValueText(current));
        }
        var before = declaration.getPropertyValue(name);
        declaration.setProperty(name, texts.join(', '));
        if (
          declaration.getPropertyValue(name) === '' &&
          before === '' &&
          texts.join(', ').trim() !== ''
        ) {
          throw new TypeError(
            "'" + texts.join(', ') + "' is not a valid value for '" + name + "'.",
          );
        }
      },
      writable: true,
      configurable: true,
    },
    append: {
      value: function (this: StyleMap, property: unknown, ...values: unknown[]) {
        var declaration = styleMapDeclaration(this);
        var name = styleMapPropertyName(property);
        if (!styleMapIsListProperty(name)) {
          throw new TypeError("'" + name + "' is not a list-valued property.");
        }
        if (values.length === 0) return;
        var wide = /^(?:inherit|initial|unset|revert|revert-layer)$/i;
        var existing = declaration.getPropertyValue(name);
        var shorthandParent = '';
        if (name.indexOf('transition-') === 0) shorthandParent = 'transition';
        else if (name.indexOf('animation-') === 0) shorthandParent = 'animation';
        var shorthandValue =
          shorthandParent === '' ? '' : declaration.getPropertyValue(shorthandParent);
        if (
          wide.test(existing.trim()) ||
          /(?:^|[^a-z-])var\s*\(/i.test(existing) ||
          /(?:^|[^a-z-])var\s*\(/i.test(shorthandValue)
        ) {
          throw new TypeError('Cannot append to a CSS-wide or variable value.');
        }
        var texts: string[] = [];
        for (var index = 0; index < values.length; index++) {
          var value = values[index];
          if (styleMapIsUnparsed(value) || styleMapIsVarText(value)) {
            throw new TypeError('A variable reference cannot be appended.');
          }
          var text = styleMapValueText(value);
          if (wide.test(text.trim())) {
            throw new TypeError('A CSS-wide keyword cannot be appended.');
          }
          if (!styleMapBalanced(text)) {
            throw new TypeError("'" + text + "' is not a complete CSS value.");
          }
          if (value !== null && typeof value === 'object') {
            var associated = (value as { _styleMapProperty?: string })._styleMapProperty;
            if (associated !== undefined && associated !== name) {
              throw new TypeError('The CSSStyleValue belongs to another property.');
            }
          }
          texts.push(text);
        }
        var addition = texts.join(', ');
        declaration.setProperty(name, existing === '' ? addition : existing + ', ' + addition);
        var after = declaration.getPropertyValue(name);
        if (after === '' || (existing !== '' && after === existing)) {
          if (existing !== '') declaration.setProperty(name, existing);
          throw new TypeError("'" + addition + "' is not a valid value for '" + name + "'.");
        }
      },
      writable: true,
      configurable: true,
    },
    get: {
      value: function (this: StyleMap, property: unknown) {
        if (styleMapComputedEmpty(this)) return undefined;
        var values = styleMapValuesOf(styleMapDeclaration(this), styleMapPropertyName(property));
        return values.length === 0 ? undefined : values[0];
      },
      writable: true,
      configurable: true,
    },
    getAll: {
      value: function (this: StyleMap, property: unknown) {
        if (styleMapComputedEmpty(this)) return [];
        return styleMapValuesOf(styleMapDeclaration(this), styleMapPropertyName(property));
      },
      writable: true,
      configurable: true,
    },
    has: {
      value: function (this: StyleMap, property: unknown) {
        if (styleMapComputedEmpty(this)) return false;
        var name = styleMapPropertyName(property);
        if ((this as StyleMap)._computed === true) {
          return (
            styleMapKeysOf(this).indexOf(name) !== -1 ||
            styleMapDeclaration(this).getPropertyValue(name) !== ''
          );
        }
        return styleMapDeclaration(this).getPropertyValue(name) !== '';
      },
      writable: true,
      configurable: true,
    },
    delete: {
      value: function (this: StyleMap, property: unknown) {
        var declaration = styleMapDeclaration(this);
        var name = styleMapPropertyName(property);
        var had = declaration.getPropertyValue(name) !== '';
        declaration.removeProperty(name);
        return had;
      },
      writable: true,
      configurable: true,
    },
    clear: {
      value: function (this: StyleMap) {
        styleMapDeclaration(this).cssText = '';
      },
      writable: true,
      configurable: true,
    },
    keys: {
      value: function (this: StyleMap) {
        return styleMapKeysOf(this)[Symbol.iterator]();
      },
      writable: true,
      configurable: true,
    },
    values: {
      value: function (this: StyleMap) {
        if (styleMapComputedEmpty(this)) return [][Symbol.iterator]();
        var declaration = styleMapDeclaration(this);
        var keys = styleMapKeysOf(this);
        var lists: unknown[][] = [];
        for (var index = 0; index < keys.length; index++) {
          lists.push(styleMapValuesOf(declaration, keys[index]!));
        }
        return lists[Symbol.iterator]();
      },
      writable: true,
      configurable: true,
    },
    entries: {
      value: function (this: StyleMap) {
        if (styleMapComputedEmpty(this)) return [][Symbol.iterator]();
        var declaration = styleMapDeclaration(this);
        var keys = styleMapKeysOf(this);
        var pairs: [string, unknown[]][] = [];
        for (var index = 0; index < keys.length; index++) {
          var key = keys[index]!;
          pairs.push([key, styleMapValuesOf(declaration, key)]);
        }
        return pairs[Symbol.iterator]();
      },
      writable: true,
      configurable: true,
    },
    forEach: {
      value: function (this: StyleMap, callback: unknown, thisArg?: unknown) {
        if (typeof callback !== 'function') {
          throw new TypeError('The callback is not a function.');
        }
        if (styleMapComputedEmpty(this)) return;
        var declaration = styleMapDeclaration(this);
        var keys = styleMapKeysOf(this);
        for (var index = 0; index < keys.length; index++) {
          var key = keys[index]!;
          (callback as (value: unknown, key: string, map: StyleMap) => void).call(
            thisArg,
            styleMapValuesOf(declaration, key),
            key,
            this,
          );
        }
      },
      writable: true,
      configurable: true,
    },
  });
  Object.defineProperty(StylePropertyMap.prototype, Symbol.iterator, {
    configurable: true,
    writable: true,
    value: function (this: StyleMap) {
      var entries = Object.getOwnPropertyDescriptor(StylePropertyMap.prototype, 'entries')!
        .value as (this: StyleMap) => Iterator<[string, unknown[]]>;
      return entries.call(this);
    },
  });
  (globalThis as unknown as { StylePropertyMap: unknown }).StylePropertyMap = StylePropertyMap;
  Object.defineProperty(Element.prototype, 'attributeStyleMap', {
    get: function (this: Element) {
      return styleMapFor(requireElement(this));
    },
    enumerable: true,
    configurable: true,
  });
  Object.defineProperty(Element.prototype, 'computedStyleMap', {
    value: function (this: Element) {
      return styleMapForComputed(requireElement(this));
    },
    writable: true,
    enumerable: true,
    configurable: true,
  });

  // A parsed element keeps `Element.prototype`, so the accessor sits there
  // and checks the name of the element.
  Object.defineProperty(Element.prototype, 'sheet', {
    get: function () {
      requireElement(this);
      if (this.localName === 'style') return styleSheetFor(this);
      if (this.localName === 'link') {
        var sheet = LINK_SHEETS.get(this);
        return sheet === undefined ? null : sheet;
      }
      return null;
    },
    enumerable: true,
    configurable: true,
  });

  if (typeof globalThis.CSS !== 'object' || globalThis.CSS === null) {
    (globalThis as unknown as { CSS: Record<string, unknown> }).CSS = {};
  }
  function throwRegisterError(name: string, message: string): never {
    var error: { name?: string; message?: string } = new Error(message);
    try {
      if (
        typeof (globalThis as unknown as { DOMException?: unknown }).DOMException === 'function'
      ) {
        error = new (
          globalThis as unknown as {
            DOMException: new (m: string, n: string) => { name?: string; message?: string };
          }
        ).DOMException(message, name);
      }
    } catch (ignored) {}
    try {
      error.name = name;
      error.message = message;
    } catch (ignored) {}
    throw error;
  }
  if (
    typeof (globalThis.CSS as unknown as { registerProperty?: unknown }).registerProperty !==
    'function'
  ) {
    (globalThis.CSS as unknown as Record<string, unknown>).registerProperty = function (
      definition: unknown,
    ) {
      if (
        definition === null ||
        definition === undefined ||
        typeof definition !== 'object' ||
        Array.isArray(definition)
      ) {
        throw new TypeError(
          "Failed to execute 'registerProperty': parameter 1 is not a dictionary.",
        );
      }
      var record = definition as Record<string, unknown>;
      if (record['name'] === undefined) {
        throw new TypeError(
          "Failed to execute 'registerProperty': required member name is undefined.",
        );
      }
      var name = String(record['name']);
      if (!isValidPropertyName(name)) {
        throwRegisterError(
          'SyntaxError',
          "Failed to execute 'registerProperty': invalid property name '" + name + "'.",
        );
      }
      var syntax = record['syntax'] === undefined ? '*' : String(record['syntax']);
      var inherits = record['inherits'] === undefined ? true : record['inherits'];
      if (typeof inherits !== 'boolean') {
        throw new TypeError("Failed to execute 'registerProperty': inherits is not a boolean.");
      }
      var initialValue =
        record['initialValue'] === undefined || record['initialValue'] === null
          ? null
          : String(record['initialValue']);
      var document_ = globalThis.document || null;
      if (hasJavascriptRegistration(document_, name)) {
        throwRegisterError(
          'InvalidModificationError',
          "Failed to execute 'registerProperty': the property '" +
            name +
            "' is already registered.",
        );
      }
      var registration = atPropertyDefinition(
        name,
        syntax,
        inherits ? 'true' : 'false',
        initialValue,
      );
      if (registration === null) {
        throwRegisterError(
          'SyntaxError',
          "Failed to execute 'registerProperty': invalid syntax or initial value.",
        );
      }
      registerPropertyForDocument(document_, registration);
    };
  }
}
