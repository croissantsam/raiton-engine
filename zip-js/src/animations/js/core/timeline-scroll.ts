// Scroll-driven timelines: ScrollTimeline and ViewTimeline.
//
// Timeline times run in percentages of the scroll range. Internal animation
// code uses plain numbers for these percentages and converts to CSSUnitValue
// at the API boundary.

export interface ScrollTimelineInstance {
  _document: Document | null;
  _progress: true;
  _kind: 'scroll' | 'view';
  _cachedGeometry?: ViewGeometry | null;
  _geomKey?: string;
  _scrollerCache?: Element | null;
  _source: Element | null;
  _axis: string;
  _subject: Element | null;
  _insets: InsetEntry[];
  _explicitSource: boolean;
}

interface InsetEntry {
  kind: 'px' | 'pct' | 'auto';
  value: number;
}

interface ComputedStyleLike {
  [key: string]: unknown;
  getPropertyValue?: (name: string) => string;
}

function globalStyle(element: Element): ComputedStyleLike {
  var getter = (globalThis as unknown as { getComputedStyle?: (el: Element) => ComputedStyleLike })
    .getComputedStyle;
  if (typeof getter !== 'function') return {};
  try {
    return getter.call(globalThis, element) || {};
  } catch (error) {
    return {};
  }
}

function styleValue(style: ComputedStyleLike, camel: string, cssName: string): string {
  var direct = style[camel];
  if (typeof direct === 'string' && direct !== '') return direct;
  if (typeof style.getPropertyValue === 'function') {
    try {
      var value = style.getPropertyValue(cssName);
      if (typeof value === 'string') return value;
    } catch (error) {}
  }
  return '';
}

function unitValue(value: number, unit: string): unknown {
  var ctor = (globalThis as unknown as { CSSUnitValue?: new (v: number, u: string) => unknown })
    .CSSUnitValue;
  if (typeof ctor === 'function') return new ctor(value, unit);
  return { value: value, unit: unit };
}

export function cssPercent(value: number): unknown {
  return unitValue(value, 'percent');
}

export function cssPx(value: number): unknown {
  return unitValue(value, 'px');
}

function docOf(element: Element | null): Document | null {
  if (element && element.ownerDocument) return element.ownerDocument;
  return (globalThis as unknown as { document?: Document }).document || null;
}

function scrollingElementOf(element: Element | null): Element | null {
  var doc = docOf(element);
  if (!doc) return null;
  try {
    return doc.scrollingElement || doc.documentElement;
  } catch (error) {
    return null;
  }
}

function isElement(value: unknown): value is Element {
  var ctor = (globalThis as unknown as { Element?: new (...args: unknown[]) => unknown }).Element;
  if (typeof ctor === 'function') return value instanceof ctor;
  return value !== null && typeof value === 'object' && 'nodeType' in (value as object);
}

function resolveAxisFromStyle(style: ComputedStyleLike, axis: string): 'x' | 'y' {
  if (axis === 'x') return 'x';
  if (axis === 'y') return 'y';
  var writingMode = String(styleValue(style, 'writingMode', 'writing-mode') || 'horizontal-tb').toLowerCase();
  var vertical =
    writingMode.indexOf('vertical') === 0 ||
    writingMode === 'sideways-lr' ||
    writingMode === 'sideways-rl';
  if (axis === 'block') return vertical ? 'x' : 'y';
  return vertical ? 'y' : 'x';
}

function resolveAxis(element: Element | null, axis: string): 'x' | 'y' {
  if (axis === 'x') return 'x';
  if (axis === 'y') return 'y';
  var style = element ? globalStyle(element) : {};
  return resolveAxisFromStyle(style, axis);
}

function isReversedFromStyle(style: ComputedStyleLike, physical: 'x' | 'y'): boolean {
  var writingMode = String(styleValue(style, 'writingMode', 'writing-mode') || 'horizontal-tb').toLowerCase();
  var direction = String(styleValue(style, 'direction', 'direction') || 'ltr').toLowerCase();
  if (physical === 'x') {
    if (writingMode.endsWith('-rl')) return true;
    if (writingMode.indexOf('horizontal') === 0 && direction === 'rtl') return true;
    return false;
  }
  if (writingMode === 'sideways-lr') return true;
  if (writingMode.indexOf('vertical') === 0 && direction === 'rtl') return true;
  return false;
}

function isReversed(element: Element | null, physical: 'x' | 'y'): boolean {
  var style = element ? globalStyle(element) : {};
  return isReversedFromStyle(style, physical);
}

interface ScrollState {
  element: Element;
  offset: number;
  max: number;
  viewport: number;
}

interface ElementStyleMeta {
  getPropertyValue?: (name: string) => string;
  [key: string]: unknown;
}

var STYLE_META_CACHE = new WeakMap<object, { key: string; meta: ElementStyleMeta }>();

function elementStyleMeta(element: Element): ElementStyleMeta {
  var key = '';
  try {
    key =
      String(element.getAttribute('style') || '') +
      '\u001f' +
      String(element.getAttribute('class') || '') +
      '\u001f' +
      String(element.isConnected === false ? 0 : 1);
  } catch (error) {}
  var cached = STYLE_META_CACHE.get(element as object);
  if (cached !== undefined && cached.key === key) return cached.meta;
  var style = globalStyle(element);
  var meta: ElementStyleMeta = {
    display: String(styleValue(style, 'display', 'display') || '').trim().toLowerCase(),
    overflow: String(styleValue(style, 'overflow', 'overflow') || '').trim().toLowerCase(),
    overflowX: String(styleValue(style, 'overflowX', 'overflow-x') || '').trim().toLowerCase(),
    overflowY: String(styleValue(style, 'overflowY', 'overflow-y') || '').trim().toLowerCase(),
    overflowBlock: String(styleValue(style, 'overflowBlock', 'overflow-block') || '').trim().toLowerCase(),
    overflowInline: String(styleValue(style, 'overflowInline', 'overflow-inline') || '').trim().toLowerCase(),
    writingMode: String(styleValue(style, 'writingMode', 'writing-mode') || 'horizontal-tb').trim().toLowerCase(),
    direction: String(styleValue(style, 'direction', 'direction') || 'ltr').trim().toLowerCase(),
  };
  STYLE_META_CACHE.set(element as object, { key: key, meta: meta });
  return meta;
}

function scrollableOverflow(text: string): boolean {
  var value = text.trim().toLowerCase();
  if (value === 'scroll' || value === 'auto' || value === 'hidden') return true;
  return value.indexOf('overlay') !== -1;
}

function logicalOverflowValue(style: ElementStyleMeta, physical: 'x' | 'y'): string {
  var writingMode = String(style['writingMode'] || 'horizontal-tb');
  var vertical = writingMode.indexOf('vertical') === 0 || writingMode.indexOf('sideways') === 0;
  var blockPhysical = vertical ? 'x' : 'y';
  return String(physical === blockPhysical ? style['overflowBlock'] || '' : style['overflowInline'] || '');
}

function resolvedOverflow(style: ElementStyleMeta, physical: 'x' | 'y'): string {
  var axisOverflow = String(physical === 'x' ? style['overflowX'] || '' : style['overflowY'] || '');
  if (axisOverflow !== '' && axisOverflow !== 'visible') return axisOverflow;
  var logical = logicalOverflowValue(style, physical);
  if (logical !== '' && logical !== 'visible') return logical;
  var shorthand = String(style['overflow'] || '');
  if (shorthand !== '' && shorthand !== 'visible') return shorthand;
  return axisOverflow || logical || shorthand || 'visible';
}

function scrollState(
  element: Element | null,
  physical: 'x' | 'y',
  rootAllowed: boolean,
): ScrollState | null {
  if (!element) return null;
  var doc = docOf(element);
  var scrolling = scrollingElementOf(element);
  var isRoot = false;
  if (doc && element === scrolling) isRoot = true;
  if (!rootAllowed && isRoot) return null;
  try {
    if (element.isConnected === false) return null;
  } catch (error) {}
  var elementStyle = elementStyleMeta(element);
  var displayText = String(elementStyle['display'] || '');
  if (displayText === 'none' || displayText === 'inline') return null;
  if (!isRoot) {
    if (!scrollableOverflow(resolvedOverflow(elementStyle, physical))) return null;
  }
  var view = doc
    ? (doc.defaultView as unknown as { scrollX?: number; scrollY?: number } | null)
    : null;
  var scrollWidth = 0;
  var scrollHeight = 0;
  var clientWidth = 0;
  var clientHeight = 0;
  var scrollLeft = 0;
  var scrollTop = 0;
  try {
    scrollWidth = Number(element.scrollWidth) || 0;
    scrollHeight = Number(element.scrollHeight) || 0;
    clientWidth = Number(element.clientWidth) || 0;
    clientHeight = Number(element.clientHeight) || 0;
    if (isRoot) {
      scrollLeft =
        view && typeof view.scrollX === 'number' ? view.scrollX : Number(element.scrollLeft) || 0;
      scrollTop =
        view && typeof view.scrollY === 'number' ? view.scrollY : Number(element.scrollTop) || 0;
    } else {
      scrollLeft = Number(element.scrollLeft) || 0;
      scrollTop = Number(element.scrollTop) || 0;
    }
  } catch (error) {
    return null;
  }
  if (physical === 'x') {
    return {
      element: element,
      offset: Math.abs(scrollLeft),
      max: Math.max(0, scrollWidth - clientWidth),
      viewport: clientWidth,
    };
  }
  return {
    element: element,
    offset: Math.abs(scrollTop),
    max: Math.max(0, scrollHeight - clientHeight),
    viewport: clientHeight,
  };
}

function scrollPercent(state: ScrollState | null, reversed: boolean): number | null {
  void reversed;
  if (!state || !(state.max > 0)) return null;
  var offset = state.offset;
  if (offset < 0) offset = 0;
  if (offset > state.max) offset = state.max;
  return (offset / state.max) * 100;
}

function parseInsetToken(text: string): InsetEntry | null {
  var value = text.trim().toLowerCase();
  if (value === '' || value === 'auto') return { kind: 'auto', value: 0 };
  var match = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+))(px|%)$/.exec(value);
  if (!match) return null;
  var number = Number(match[1]);
  if (!isFinite(number)) return null;
  return { kind: match[2] === '%' ? 'pct' : 'px', value: number };
}

function parseInsetString(text: string): InsetEntry[] | null {
  var tokens = text.trim().split(/\s+/);
  if (tokens.length === 0 || tokens.length > 2) return null;
  var parsed: InsetEntry[] = [];
  for (var i = 0; i < tokens.length; i++) {
    var entry = parseInsetToken(tokens[i]!);
    if (!entry) return null;
    parsed.push(entry);
  }
  if (parsed.length === 1) parsed.push(parsed[0]!);
  return parsed;
}

function insetEntryFromValue(value: unknown): InsetEntry | null {
  if (typeof value === 'string') {
    var text = value.trim();
    if (text === 'auto') return { kind: 'auto', value: 0 };
    if (/^[0-9]+(\.[0-9]+)?$/.test(text) || /^[+-]/.test(text)) {
      // Plain numbers are not valid insets.
      return null;
    }
    return parseInsetToken(text);
  }
  if (value !== null && typeof value === 'object') {
    var record = value as { value?: unknown; unit?: unknown };
    if (typeof record.unit !== 'string') return null;
    var unit = record.unit.toLowerCase();
    var number = Number(record.value);
    if (!isFinite(number)) return null;
    if (unit === 'px') return { kind: 'px', value: number };
    if (unit === 'percent') return { kind: 'pct', value: number };
    return null;
  }
  return null;
}

function parseInsetOption(inset: unknown): InsetEntry[] {
  var fallback: InsetEntry[] = [
    { kind: 'auto', value: 0 },
    { kind: 'auto', value: 0 },
  ];
  if (inset === undefined) return fallback;
  if (typeof inset === 'string') {
    var parsed = parseInsetString(inset);
    if (!parsed) throw new TypeError('Invalid inset');
    return parsed;
  }
  var isArray = false;
  try {
    isArray = Array.isArray(inset);
  } catch (error) {}
  if (!isArray) throw new TypeError('Invalid inset');
  var list = inset as unknown[];
  if (list.length < 1 || list.length > 2) throw new TypeError('Invalid inset');
  var result: InsetEntry[] = [];
  for (var i = 0; i < list.length; i++) {
    var entry = insetEntryFromValue(list[i]);
    if (!entry) throw new TypeError('Invalid inset');
    result.push(entry);
  }
  if (result.length === 1) result.push(result[0]!);
  return result;
}

function findScrollContainer(subject: Element, axis: string): Element | null {
  var doc = docOf(subject);
  var root = scrollingElementOf(subject);
  var parent: Element | null = subject.parentElement || null;
  while (parent !== null && parent !== undefined) {
    if (parent === root) return root;
    var style = elementStyleMeta(parent);
    var physical = resolveAxisFromStyle(style as unknown as ComputedStyleLike, axis);
    if (scrollableOverflow(resolvedOverflow(style, physical))) return parent;
    parent = parent.parentElement || null;
  }
  return root;
}

function parseLengthPx(text: unknown): number {
  if (typeof text !== 'string') return 0;
  var match = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+))px$/.exec(text.trim());
  if (!match) return 0;
  return Number(match[1]) || 0;
}

interface ViewGeometry {
  state: ScrollState;
  contentStart: number;
  subjectSize: number;
  viewport: number;
  reversed: boolean;
}

var VIEW_GEOMETRY_DEPTH = 0;

function viewGeometry(timeline: ScrollTimelineInstance): ViewGeometry | null {
  var record = timeline as unknown as {
    _cachedGeometry?: ViewGeometry | null;
    _geomKey?: string;
    _scrollerCache?: Element | null;
  };
  if (VIEW_GEOMETRY_DEPTH > 0) return record._cachedGeometry || null;
  VIEW_GEOMETRY_DEPTH += 1;
  try {
    var subject = timeline._subject;
    if (!subject) return null;
    var scroller =
      timeline._explicitSource && timeline._source
        ? timeline._source
        : record._scrollerCache && record._scrollerCache.isConnected !== false
          ? record._scrollerCache
          : findScrollContainer(subject, timeline._axis);
    if (!scroller) return null;
    if (!record._scrollerCache && !timeline._explicitSource) record._scrollerCache = scroller;
    var scrollLeft = 0;
    var scrollTop = 0;
    try {
      scrollLeft = Number(scroller.scrollLeft) || 0;
      scrollTop = Number(scroller.scrollTop) || 0;
    } catch (error) {}
    var key = scrollLeft + '|' + scrollTop;
    if (record._geomKey === key && record._cachedGeometry !== undefined) {
      return record._cachedGeometry;
    }
    var computed = computeViewGeometry(timeline, scroller, key);
    record._cachedGeometry = computed;
    record._geomKey = key;
    return computed;
  } finally {
    VIEW_GEOMETRY_DEPTH -= 1;
  }
}

function computeViewGeometry(
  timeline: ScrollTimelineInstance,
  scroller: Element,
  key: string,
): ViewGeometry | null {
  void key;
  var subject = timeline._subject;
  if (!subject) return null;
  var style = globalStyle(scroller);
  var physical = resolveAxisFromStyle(style, timeline._axis);
  var state = scrollState(scroller, physical, true);
  if (!state) return null;
  var subjectRect: { left: number; top: number; width: number; height: number };
  var scrollerRect: { left: number; top: number; width: number; height: number };
  try {
    var a = subject.getBoundingClientRect();
    var b = scroller.getBoundingClientRect();
    subjectRect = { left: a.left, top: a.top, width: a.width, height: a.height };
    scrollerRect = { left: b.left, top: b.top, width: b.width, height: b.height };
  } catch (error) {
    return null;
  }
  var border = 0;
  try {
    border = physical === 'x' ? Number(scroller.clientLeft) || 0 : Number(scroller.clientTop) || 0;
    if (border === 0) {
      border =
        physical === 'x'
          ? parseLengthPx(styleValue(style, 'borderLeftWidth', 'border-left-width'))
          : parseLengthPx(styleValue(style, 'borderTopWidth', 'border-top-width'));
    }
  } catch (error) {}
  var reversed = isReversedFromStyle(style, physical);
  var scrollOffset =
    physical === 'x' ? Number(scroller.scrollLeft) || 0 : Number(scroller.scrollTop) || 0;
  var absScroll = Math.abs(scrollOffset);
  var contentStart: number;
  var subjectSize: number;
  if (physical === 'x') {
    subjectSize = subjectRect.width;
    if (reversed) {
      var rightEdge = scrollerRect.left + border + state.viewport;
      contentStart = rightEdge - (subjectRect.left + subjectRect.width) + absScroll;
    } else {
      contentStart = subjectRect.left - scrollerRect.left - border + absScroll;
    }
  } else {
    subjectSize = subjectRect.height;
    if (reversed) {
      var bottomEdge = scrollerRect.top + border + state.viewport;
      contentStart = bottomEdge - (subjectRect.top + subjectRect.height) + absScroll;
    } else {
      contentStart = subjectRect.top - scrollerRect.top - border + absScroll;
    }
  }
  return {
    state: state,
    contentStart: contentStart,
    subjectSize: subjectSize,
    viewport: state.viewport,
    reversed: reversed,
  };
}

interface RangeOffsets {
  start: number;
  end: number;
}

function baseRanges(geometry: ViewGeometry): Record<string, RangeOffsets> {
  var s = geometry.contentStart;
  var z = geometry.subjectSize;
  var v = geometry.viewport;
  var coverStart = s - v;
  var coverEnd = s + z;
  var containStart = Math.min(s, s + z - v);
  var containEnd = Math.max(s, s + z - v);
  return {
    cover: { start: coverStart, end: coverEnd },
    contain: { start: containStart, end: containEnd },
    entry: { start: coverStart, end: containStart },
    exit: { start: containEnd, end: coverEnd },
    'entry-crossing': { start: coverStart, end: s + z - v },
    'exit-crossing': { start: s, end: coverEnd },
  };
}

function resolveInset(
  entry: InsetEntry,
  scroller: Element,
  physical: 'x' | 'y',
  viewport: number,
  sideStart: boolean,
): number {
  if (entry.kind === 'px') return entry.value;
  if (entry.kind === 'pct') return (entry.value / 100) * viewport;
  // auto: scroll-padding on the scroller, logical side.
  var style = globalStyle(scroller);
  var axisName = physical === 'x' ? 'inline' : 'block';
  var camel =
    'scrollPadding' + (axisName === 'inline' ? 'Inline' : 'Block') + (sideStart ? 'Start' : 'End');
  var cssName = 'scroll-padding-' + axisName + '-' + (sideStart ? 'start' : 'end');
  var candidate = styleValue(style, camel, cssName);
  if (candidate === '' || candidate.trim() === 'auto') {
    var axisShorthand = axisName === 'inline' ? 'scroll-padding-inline' : 'scroll-padding-block';
    var axisCamel = axisName === 'inline' ? 'scrollPaddingInline' : 'scrollPaddingBlock';
    candidate = styleValue(style, axisCamel, axisShorthand);
  }
  if (candidate === '' || candidate.trim() === 'auto') {
    var fallbackSide = physical === 'x' ? (sideStart ? 'Left' : 'Right') : sideStart ? 'Top' : 'Bottom';
    candidate = styleValue(
      style,
      'scrollPadding' + fallbackSide,
      'scroll-padding-' + fallbackSide.toLowerCase(),
    );
  }
  var value = typeof candidate === 'string' ? candidate.trim() : '';
  if (value === '' || value === 'auto') return 0;
  var tokens = value.split(/\s+/);
  if (tokens.length > 1) {
    value = sideStart ? tokens[0]! : tokens[1] ?? tokens[0]!;
  }
  if (value.endsWith('%')) {
    var pct = Number(value.slice(0, -1));
    return isFinite(pct) ? (pct / 100) * viewport : 0;
  }
  return parseLengthPx(value);
}

function viewRangeOffsets(timeline: ScrollTimelineInstance): Record<string, RangeOffsets> | null {
  var geometry = viewGeometry(timeline);
  if (!geometry) return null;
  var ranges = baseRanges(geometry);
  var scroller = geometry.state.element;
  var physical = resolveAxis(scroller, timeline._axis);
  var insets = timeline._insets;
  if (!insets || insets.length < 2) return ranges;
  var startSide = resolveInset(insets[0]!, scroller, physical, geometry.viewport, true);
  var endSide = resolveInset(insets[1]!, scroller, physical, geometry.viewport, false);
  var cover = ranges['cover']!;
  var coverStart = cover.start + endSide;
  var coverEnd = cover.end - startSide;
  var deltaStart = coverStart - cover.start;
  var deltaEnd = coverEnd - cover.end;
  // Insets adjust the cover range.
  ranges['cover'] = { start: coverStart, end: coverEnd };
  void deltaStart;
  void deltaEnd;
  return ranges;
}

function viewOffsetsFor(timeline: ScrollTimelineInstance, name: string): RangeOffsets | null {
  var geometry = viewGeometry(timeline);
  if (!geometry) return null;
  if (name === 'scroll') {
    var max = geometry.state.max;
    if (!(max > 0)) return null;
    return { start: 0, end: max };
  }
  var base = baseRanges(geometry)[name];
  if (!base) return null;
  if (name !== 'cover') return base;
  var ranges = viewRangeOffsets(timeline);
  return ranges ? ranges['cover']! : base;
}

function timelinePercentAt(
  scroll: number,
  range: RangeOffsets,
  reversed: boolean,
  max: number,
): number {
  var length = range.end - range.start;
  if (!(length !== 0)) return 0;
  void reversed;
  void max;
  return ((scroll - range.start) / length) * 100;
}

function timelineCurrentFor(timeline: ScrollTimelineInstance, name?: string): number | null {
  if (timeline._kind === 'view') {
    var geometry = viewGeometry(timeline);
    if (!geometry) return null;
    if (!(geometry.state.max > 0)) return null;
    var coverRange = viewRangeOffsets(timeline);
    if (!coverRange || !(coverRange['cover']!.end - coverRange['cover']!.start > 0)) return null;
    var rangeName = name === undefined ? 'cover' : String(name);
    if (rangeName === 'scroll') {
      var pct = timelinePercentAt(
        geometry.state.offset,
        { start: 0, end: geometry.state.max },
        geometry.reversed,
        geometry.state.max,
      );
      return pct;
    }
    var range = viewOffsetsFor(timeline, rangeName);
    if (!range) return null;
    if (!(range.end - range.start > 0)) return null;
    return timelinePercentAt(geometry.state.offset, range, geometry.reversed, geometry.state.max);
  }
  if (name !== undefined && name !== 'scroll') return null;
  if (!timeline._source) return null;
  var physical = resolveAxis(timeline._source, timeline._axis);
  var state = scrollState(timeline._source, physical, true);
  return scrollPercent(state, isReversed(timeline._source, physical));
}

export function timelinePercent(timeline: unknown): number | null {
  if (timeline === null || timeline === undefined) return null;
  var record = timeline as Partial<ScrollTimelineInstance>;
  if (record._progress !== true) return null;
  return timelineCurrentFor(record as ScrollTimelineInstance);
}

export function isScrollTimeline(timeline: unknown): boolean {
  return (
    timeline !== null &&
    typeof timeline === 'object' &&
    (timeline as { _progress?: unknown })._progress === true
  );
}

function defineTimelineProperties(proto: object, kind: 'scroll' | 'view'): void {
  function asTimeline(this: ScrollTimelineInstance): ScrollTimelineInstance {
    return this;
  }
  Object.defineProperty(proto, 'duration', {
    configurable: true,
    enumerable: true,
    get: function (this: ScrollTimelineInstance) {
      asTimeline.call(this);
      return cssPercent(100);
    },
  });
  Object.defineProperty(proto, Symbol.toStringTag, {
    value: kind === 'scroll' ? 'ScrollTimeline' : 'ViewTimeline',
    configurable: true,
  });
}

export function ScrollTimeline(this: ScrollTimelineInstance, options?: unknown) {
  if (!(this instanceof ScrollTimeline)) {
    throw new TypeError("Failed to construct 'ScrollTimeline': Please use the 'new' operator.");
  }
  var opts: Record<string, unknown> =
    options !== null && typeof options === 'object' ? (options as Record<string, unknown>) : {};
  var axis = opts['axis'];
  var axisValue = 'block';
  if (axis !== undefined) {
    axisValue = String(axis);
    if (axisValue !== 'block' && axisValue !== 'inline' && axisValue !== 'x' && axisValue !== 'y') {
      throw new TypeError('Invalid axis');
    }
  }
  var source: Element | null = null;
  var explicit = false;
  if ('source' in opts && opts['source'] !== undefined) {
    explicit = true;
    var raw = opts['source'];
    if (raw !== null) {
      if (!isElement(raw)) throw new TypeError('source must be an Element or null');
      source = raw;
    }
  } else {
    source = scrollingElementOf(null);
    explicit = false;
  }
  this._document = null;
  this._progress = true;
  this._kind = 'scroll';
  this._source = source;
  this._axis = axisValue;
  this._subject = null;
  this._insets = [];
  this._explicitSource = explicit;
}

export function ViewTimeline(this: ScrollTimelineInstance, options?: unknown) {
  if (!(this instanceof ViewTimeline)) {
    throw new TypeError("Failed to construct 'ViewTimeline': Please use the 'new' operator.");
  }
  var opts: Record<string, unknown> =
    options !== null && typeof options === 'object' ? (options as Record<string, unknown>) : {};
  var subject = opts['subject'];
  if (!isElement(subject)) throw new TypeError('subject must be an Element');
  var axis = opts['axis'];
  var axisValue = 'block';
  if (axis !== undefined) {
    axisValue = String(axis);
    if (axisValue !== 'block' && axisValue !== 'inline' && axisValue !== 'x' && axisValue !== 'y') {
      throw new TypeError('Invalid axis');
    }
  }
  var insets = parseInsetOption(opts['inset']);
  var source: Element | null = null;
  var explicit = false;
  if ('source' in opts && opts['source'] !== undefined) {
    var raw = opts['source'];
    if (raw !== null) {
      if (!isElement(raw)) throw new TypeError('source must be an Element or null');
      source = raw;
      explicit = true;
    }
  }
  this._document = null;
  this._progress = true;
  this._kind = 'view';
  this._source = source;
  this._axis = axisValue;
  this._subject = subject;
  this._insets = insets;
  this._explicitSource = explicit;
}

interface RangeSpec {
  rangeName?: string | undefined;
  offset: number;
  offsetUnit: 'percent' | 'px';
  stored: unknown;
  pxPart?: number;
  pctPart?: number;
}

function lengthToPx(unit: string, value: number): number | null {
  switch (unit) {
    case 'px':
      return value;
    case 'in':
      return value * 96;
    case 'cm':
      return (value * 96) / 2.54;
    case 'mm':
      return (value * 96) / 25.4;
    case 'pt':
      return (value * 96) / 72;
    case 'pc':
      return value * 16;
    case 'percent':
      return null;
    default:
      return null;
  }
}

function parseOffsetValue(value: unknown): { px: number; pct: number; stored: unknown } | null {
  if (typeof value === 'number') {
    if (!isFinite(value)) return null;
    return { px: 0, pct: value, stored: cssPercent(value) };
  }
  if (typeof value === 'string') {
    var text = value.trim();
    var calc = parseCalcExpression(text);
    if (calc) return calc;
    var match = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+))(%|px|in|cm|mm|pt|pc)$/.exec(text);
    if (!match) return null;
    var num = Number(match[1]);
    var unit = match[2]!;
    if (!isFinite(num)) return null;
    if (unit === '%') return { px: 0, pct: num, stored: cssPercent(num) };
    var px = lengthToPx(unit, num);
    if (px === null) return null;
    return { px: px, pct: 0, stored: cssPx(px) };
  }
  if (value !== null && typeof value === 'object') {
    var record = value as Record<string, unknown>;
    if (Array.isArray(record['values'])) {
      var values = record['values'] as unknown[];
      var totalPx = 0;
      var totalPct = 0;
      for (var i = 0; i < values.length; i++) {
        var part = values[i];
        if (part === null || typeof part !== 'object') return null;
        var sub = part as Record<string, unknown>;
        var subUnit = String(sub['unit']);
        var subValue = Number(sub['value']);
        if (!isFinite(subValue)) return null;
        if (subUnit === 'percent') totalPct += subValue;
        else {
          var subPx = lengthToPx(subUnit, subValue);
          if (subPx === null) return null;
          totalPx += subPx;
        }
      }
      var storedCalc = totalPx !== 0 && totalPct === 0 ? cssPx(totalPx) : cssPercent(totalPct);
      return { px: totalPx, pct: totalPct, stored: storedCalc };
    }
    var unitValue = record['unit'];
    if (typeof unitValue === 'string' && 'value' in record) {
      var amount = Number(record['value']);
      if (!isFinite(amount)) return null;
      if (unitValue === 'percent') return { px: 0, pct: amount, stored: value };
      var converted = lengthToPx(unitValue, amount);
      if (converted === null) return null;
      return { px: converted, pct: 0, stored: value };
    }
    if ('value' in record && typeof record['value'] === 'number') {
      return { px: 0, pct: record['value'], stored: value };
    }
    return null;
  }
  return null;
}

function parseCalcExpression(text: string): { px: number; pct: number; stored: unknown } | null {
  var match = /^calc\((.*)\)$/i.exec(text.trim());
  if (!match) return null;
  var body = match[1]!.replace(/\s+/g, '');
  if (body.indexOf('*') !== -1 || body.indexOf('/') !== -1) return null;
  var tokens = body.replace(/-/g, '+-').split('+');
  var totalPx = 0;
  var totalPct = 0;
  var any = false;
  for (var i = 0; i < tokens.length; i++) {
    var token = tokens[i]!;
    if (token === '') continue;
    var term = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+))(%|px|in|cm|mm|pt|pc)$/.exec(token);
    if (!term) return null;
    var number = Number(term[1]);
    var unit = term[2]!;
    if (!isFinite(number)) return null;
    if (unit === '%') totalPct += number;
    else {
      var px = lengthToPx(unit, number);
      if (px === null) return null;
      totalPx += px;
    }
    any = true;
  }
  if (!any) return null;
  var stored =
    totalPx !== 0 && totalPct !== 0
      ? calcSum(totalPct, totalPx)
      : totalPx !== 0
        ? cssPx(totalPx)
        : cssPercent(totalPct);
  return { px: totalPx, pct: totalPct, stored: stored };
}

function calcSum(pct: number, px: number): unknown {
  var ctor = (
    globalThis as unknown as {
      CSSMathSum?: new (...args: unknown[]) => unknown;
    }
  ).CSSMathSum;
  if (typeof ctor !== 'function') return cssPercent(pct);
  try {
    return new ctor(cssPercent(pct), cssPx(px));
  } catch (error) {
    return cssPx(px);
  }
}

function parseRangeSpec(spec: unknown, side: 'start' | 'end'): RangeSpec {
  var defaultPct = side === 'start' ? 0 : 100;
  if (spec === undefined || spec === null) {
    return { rangeName: undefined, offset: defaultPct, offsetUnit: 'percent', stored: cssPercent(defaultPct) };
  }
  if (typeof spec === 'string') {
    var text = spec.trim();
    if (text === 'normal') {
      return { rangeName: undefined, offset: defaultPct, offsetUnit: 'percent', stored: cssPercent(defaultPct) };
    }
    var names = ['cover', 'contain', 'entry', 'exit', 'entry-crossing', 'exit-crossing', 'scroll'];
    var rangeName: string | undefined = undefined;
    for (var i = 0; i < names.length; i++) {
      if (text === names[i]) {
        rangeName = names[i];
        text = '';
        break;
      }
      if (text.indexOf(names[i] + ' ') === 0) {
        rangeName = names[i];
        text = text.slice(names[i]!.length + 1).trim();
        break;
      }
    }
    if (text === '' && rangeName !== undefined) {
      var inferred = rangeName;
      var pctDefault = side === 'start' ? 0 : 100;
      if (side === 'end') {
        if (inferred === 'entry') pctDefault = 100;
        else pctDefault = 100;
      }
      return {
        rangeName: inferred,
        offset: pctDefault,
        offsetUnit: 'percent',
        stored: cssPercent(pctDefault),
      };
    }
    var parsed = parseOffsetValue(text);
    if (!parsed) throw new TypeError('Invalid animation range: ' + spec);
    var unit: 'percent' | 'px' = parsed.pct !== 0 ? 'percent' : 'px';
    return {
      rangeName: rangeName,
      offset: unit === 'percent' ? parsed.pct : parsed.px,
      offsetUnit: unit,
      stored: parsed.stored,
      pxPart: parsed.px,
      pctPart: parsed.pct,
    };
  }
  if (typeof spec === 'object') {
    var record = spec as Record<string, unknown>;
    var nameValue = record['rangeName'];
    var rangeName2 = nameValue === undefined || nameValue === null ? undefined : String(nameValue);
    var known = ['cover', 'contain', 'entry', 'exit', 'entry-crossing', 'exit-crossing', 'scroll'];
    if (rangeName2 !== undefined && known.indexOf(rangeName2) === -1) {
      throw new TypeError('Invalid range name');
    }
    var offsetValue = record['offset'];
    if (offsetValue === undefined || offsetValue === null) {
      var fallback = side === 'start' ? 0 : 100;
      return {
        rangeName: rangeName2,
        offset: fallback,
        offsetUnit: 'percent',
        stored: cssPercent(fallback),
      };
    }
    var parsed2 = parseOffsetValue(offsetValue);
    if (!parsed2) throw new TypeError('Invalid range offset');
    var unit2: 'percent' | 'px' = parsed2.pct !== 0 || parsed2.px === 0 ? 'percent' : 'px';
    return {
      rangeName: rangeName2,
      offset: unit2 === 'percent' ? parsed2.pct : parsed2.px,
      offsetUnit: unit2,
      stored: parsed2.stored,
      pxPart: parsed2.px,
      pctPart: parsed2.pct,
    };
  }
  throw new TypeError('Invalid animation range');
}

export function animationRangeValue(
  timeline: unknown,
  side: 'start' | 'end',
  spec: unknown,
): { percent: number; stored: { rangeName?: string; offset: unknown } } {
  var parsed = parseRangeSpec(spec, side);
  var hasParts = parsed.pxPart !== undefined || parsed.pctPart !== undefined;
  var partPx = parsed.pxPart === undefined ? 0 : parsed.pxPart;
  var partPct = parsed.pctPart === undefined ? 0 : parsed.pctPart;
  var isView =
    !!timeline && (timeline as { _progress?: unknown; _kind?: unknown })._kind === 'view';
  if (isView) {
    var view = timeline as ScrollTimelineInstance;
    var geometry = viewGeometry(view);
    if (!geometry) {
      return {
        percent: parsed.offsetUnit === 'percent' ? parsed.offset : 0,
        stored: { offset: parsed.stored },
      };
    }
    var rangeName = parsed.rangeName || 'cover';
    var base: RangeOffsets;
    if (rangeName === 'cover') {
      var rangeOffsets = viewRangeOffsets(view);
      base = rangeOffsets ? rangeOffsets['cover']! : baseRanges(geometry)['cover']!;
    } else {
      base = baseRanges(geometry)[rangeName] || baseRanges(geometry)['cover']!;
    }
    var cover = baseRanges(geometry)['cover']!;
    var pxOffset = base.start;
    if (hasParts) {
      pxOffset += partPx + ((base.end - base.start) * partPct) / 100;
    } else if (parsed.offsetUnit === 'percent') {
      pxOffset += ((base.end - base.start) * parsed.offset) / 100;
    } else {
      pxOffset += parsed.offset;
    }
    var coverLength = cover.end - cover.start;
    var percent = coverLength !== 0 ? ((pxOffset - cover.start) / coverLength) * 100 : 0;
    var storedObj: { rangeName?: string; offset: unknown } = { offset: parsed.stored };
    if (parsed.rangeName !== undefined) storedObj.rangeName = parsed.rangeName;
    return { percent: percent, stored: storedObj };
  }
  if (timeline && (timeline as { _progress?: unknown })._progress === true) {
    var scrollTimeline = timeline as ScrollTimelineInstance;
    var source = scrollTimeline._source;
    var physical = source ? resolveAxis(source, scrollTimeline._axis) : 'y';
    var state = scrollState(source, physical, true);
    var max = state ? state.max : 0;
    var pct = hasParts
      ? partPct
      : parsed.offsetUnit === 'percent'
        ? parsed.offset
        : 0;
    var px = hasParts ? partPx : parsed.offsetUnit === 'px' ? parsed.offset : 0;
    if (max > 0) pct += (px / max) * 100;
    var storedScroll: { rangeName?: string; offset: unknown } = { offset: parsed.stored };
    if (parsed.rangeName !== undefined) storedScroll.rangeName = parsed.rangeName;
    return { percent: pct, stored: storedScroll };
  }
  return {
    percent: parsed.offset,
    stored: { offset: parsed.stored },
  };
}

export function installScrollTimelines(baseProto: object): void {
  Object.setPrototypeOf(ScrollTimeline.prototype, baseProto);
  Object.setPrototypeOf(ViewTimeline.prototype, baseProto);
  defineTimelineProperties(ScrollTimeline.prototype, 'scroll');
  defineTimelineProperties(ViewTimeline.prototype, 'view');

  Object.defineProperty(ScrollTimeline.prototype, 'source', {
    configurable: true,
    enumerable: true,
    get: function (this: ScrollTimelineInstance) {
      return this._source;
    },
  });
  Object.defineProperty(ScrollTimeline.prototype, 'axis', {
    configurable: true,
    enumerable: true,
    get: function (this: ScrollTimelineInstance) {
      return this._axis;
    },
  });

  Object.defineProperty(ViewTimeline.prototype, 'source', {
    configurable: true,
    enumerable: true,
    get: function (this: ScrollTimelineInstance) {
      return this._source;
    },
  });
  Object.defineProperty(ViewTimeline.prototype, 'subject', {
    configurable: true,
    enumerable: true,
    get: function (this: ScrollTimelineInstance) {
      return this._subject;
    },
  });
  Object.defineProperty(ViewTimeline.prototype, 'axis', {
    configurable: true,
    enumerable: true,
    get: function (this: ScrollTimelineInstance) {
      return this._axis;
    },
  });
  Object.defineProperty(ViewTimeline.prototype, 'startOffset', {
    configurable: true,
    enumerable: true,
    get: function (this: ScrollTimelineInstance) {
      var range = viewOffsetsFor(this, 'cover');
      return cssPx(range ? range.start : 0);
    },
  });
  Object.defineProperty(ViewTimeline.prototype, 'endOffset', {
    configurable: true,
    enumerable: true,
    get: function (this: ScrollTimelineInstance) {
      var range = viewOffsetsFor(this, 'cover');
      return cssPx(range ? range.end : 0);
    },
  });
  Object.defineProperty(ViewTimeline.prototype, 'getCurrentTime', {
    configurable: true,
    writable: true,
    value: function (this: ScrollTimelineInstance, rangeName?: unknown) {
      if (rangeName !== undefined && rangeName !== null) {
        var name = String(rangeName);
        var known = [
          'cover',
          'contain',
          'entry',
          'exit',
          'entry-crossing',
          'exit-crossing',
          'scroll',
        ];
        if (known.indexOf(name) === -1) return null;
        var value = timelineCurrentFor(this, name);
        return value === null ? null : cssPercent(value);
      }
      var current = timelineCurrentFor(this);
      return current === null ? null : cssPercent(current);
    },
  });
  // Timeline currentTime getter needs the scroll override.
  Object.defineProperty(ScrollTimeline.prototype, '_isProgress', {
    value: true,
    configurable: true,
  });
  Object.defineProperty(ViewTimeline.prototype, '_isProgress', {
    value: true,
    configurable: true,
  });
}
