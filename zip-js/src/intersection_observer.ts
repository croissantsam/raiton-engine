// A small IntersectionObserver.
//
// The harness has no layout engine, so this observer gives the geometry the
// frame cases need: a box of a positioned target, clipped by the viewport of
// the frame that holds it, by the CSS `transform` and `clip-path: inset()` of
// that frame, and by the viewport of the page. A change in the intersection
// rectangle notifies the callback once.
import { windowState } from './shared/window-state';

(function () {
  'use strict';

  var globalRecord = globalThis as unknown as Record<string, unknown>;
  if (globalRecord['IntersectionObserver'] !== undefined) {
    return;
  }

  interface ObserverRecord {
    callback: (entries: IntersectionEntry[], observer: object) => unknown;
    trackVisibility: boolean;
    delay: number;
    thresholds: number[];
    targets: Element[];
    last: Record<string, string>;
    poll: number;
    disconnected: boolean;
  }

  interface IntersectionEntry {
    target: Element;
    intersectionRect: { x: number; y: number; width: number; height: number };
    boundingClientRect: { x: number; y: number; width: number; height: number };
    intersectionRatio: number;
    isIntersecting: boolean;
    isVisible: boolean;
  }

  interface Rect {
    x: number;
    y: number;
    w: number;
    h: number;
  }

  function label(fn: object, name: string, length: number): void {
    Object.defineProperty(fn, 'name', { value: name, configurable: true });
    Object.defineProperty(fn, 'length', { value: length, configurable: true });
  }

  // ---- style helpers ------------------------------------------------------

  function parseStyle(text: string): Record<string, string> {
    var out: Record<string, string> = {};
    if (typeof text !== 'string') return out;
    var parts = text.split(';');
    for (var index = 0; index < parts.length; index += 1) {
      var part = parts[index]!;
      var cut = part.indexOf(':');
      if (cut <= 0) continue;
      var name = part.slice(0, cut).trim().toLowerCase();
      var value = part.slice(cut + 1).trim();
      if (name !== '') out[name] = value;
    }
    return out;
  }

  function sheetRules(element: Element): Record<string, string> {
    var out: Record<string, string> = {};
    var doc: Document | null = null;
    try {
      doc = element.ownerDocument;
    } catch (error) {
      doc = null;
    }
    if (doc === null || doc === undefined || typeof doc.querySelectorAll !== 'function') {
      return out;
    }
    var name = '';
    var id = '';
    try {
      name = String(element.localName || '').toLowerCase();
    } catch (error) {}
    var styles: Element[] = [];
    try {
      styles = doc.querySelectorAll('style') as unknown as Element[];
    } catch (error) {
      styles = [];
    }
    for (var s = 0; s < styles.length; s += 1) {
      var text = '';
      try {
        text = String(styles[s]!.textContent ?? '');
      } catch (error) {
        text = '';
      }
      var rules = text.split('}');
      for (var r = 0; r < rules.length; r += 1) {
        var rule = rules[r]!;
        var brace = rule.indexOf('{');
        if (brace < 0) continue;
        var selectors = rule.slice(0, brace).replace(/\/\*[\s\S]*?\*\//g, '');
        var declarations = rule.slice(brace + 1);
        var matches = false;
        var list = selectors.split(',');
        for (var k = 0; k < list.length; k += 1) {
          var selector = list[k]!.trim().toLowerCase();
          if (selector === name || selector === '*' || (id !== '' && selector === '#' + id)) {
            matches = true;
            break;
          }
          // A compound selector such as `fencedframe.big` still names the tag.
          if (selector.indexOf(name) === 0) {
            matches = true;
            break;
          }
        }
        if (!matches) continue;
        var parsed = parseStyle(declarations);
        var keys = Object.keys(parsed);
        for (var j = 0; j < keys.length; j += 1) {
          out[keys[j]!] = parsed[keys[j]!]!;
        }
      }
    }
    return out;
  }

  function inlineStyle(element: Element): Record<string, string> {
    var out: Record<string, string> = {};
    var raw: unknown = null;
    try {
      raw = element.getAttribute('style');
    } catch (error) {
      raw = null;
    }
    if (typeof raw === 'string') {
      var parsed = parseStyle(raw);
      var keys = Object.keys(parsed);
      for (var i = 0; i < keys.length; i += 1) out[keys[i]!] = parsed[keys[i]!]!;
    }
    var style = (element as unknown as { style?: Record<string, unknown> }).style;
    if (style !== undefined && style !== null && typeof style === 'object') {
      var names = [
        'width',
        'height',
        'position',
        'top',
        'left',
        'transform',
        'clipPath',
        'clip-path',
      ];
      for (var n = 0; n < names.length; n += 1) {
        var propName = names[n]!;
        var dashed = propName.toLowerCase().replace(/[A-Z]/g, function (c) {
          return '-' + c.toLowerCase();
        });
        var value: unknown = undefined;
        try {
          value = style[propName];
        } catch (error) {
          value = undefined;
        }
        if (typeof value !== 'string' || value === '') {
          try {
            var getter = (style as unknown as { getPropertyValue?: (p: string) => unknown })
              .getPropertyValue;
            if (typeof getter === 'function') {
              value = getter.call(style, dashed);
            }
          } catch (error) {
            value = undefined;
          }
        }
        if (typeof value === 'string' && value !== '') {
          out[dashed] = value;
        }
      }
    }
    return out;
  }

  function cssValue(element: Element, name: string): string {
    var sheets = sheetRules(element);
    var inline = inlineStyle(element);
    if (typeof inline[name] === 'string' && inline[name] !== '') return inline[name]!;
    if (typeof sheets[name] === 'string' && sheets[name] !== '') return sheets[name]!;
    try {
      var view = element.ownerDocument && element.ownerDocument.defaultView;
      if (view !== null && view !== undefined && typeof view.getComputedStyle === 'function') {
        var computed = view.getComputedStyle(element);
        var camel = name.replace(/-([a-z])/g, function (_match: string, letter: string) {
          return letter.toUpperCase();
        });
        var value = computed
          ? String(
              (computed as unknown as Record<string, unknown>)[name] ??
                (computed as unknown as Record<string, unknown>)[camel] ??
                computed.getPropertyValue(name) ??
                '',
            )
          : '';
        if (
          value !== '' &&
          value !== 'auto' &&
          value !== 'none' &&
          value !== 'normal' &&
          value !== '0px'
        ) {
          return value;
        }
      }
    } catch (error) {}
    return '';
  }

  function px(value: string, fallback: number): number {
    if (typeof value !== 'string' || value === '') return fallback;
    var parsed = parseFloat(value);
    return isFinite(parsed) ? parsed : fallback;
  }

  function boxOf(element: Element, defaultWidth: number, defaultHeight: number): Rect {
    var width = px(cssValue(element, 'width'), defaultWidth);
    var height = px(cssValue(element, 'height'), defaultHeight);
    var position = cssValue(element, 'position').toLowerCase();
    var left = 0;
    var top = 0;
    if (position === 'fixed' || position === 'absolute') {
      left = px(cssValue(element, 'left'), 0);
      top = px(cssValue(element, 'top'), 0);
    }
    return { x: left, y: top, w: width, h: height };
  }

  function translateOf(element: Element): { x: number; y: number } {
    var value = cssValue(element, 'transform');
    var out = { x: 0, y: 0 };
    if (typeof value !== 'string' || value === '' || value === 'none') return out;
    var translate = /translate\(\s*(-?[0-9.]+)px\s*(?:,\s*(-?[0-9.]+)px)?\s*\)/i.exec(value);
    if (translate) {
      out.x = parseFloat(translate[1]!);
      out.y = translate[2] !== undefined ? parseFloat(translate[2]) : 0;
      return out;
    }
    var translateX = /translateX\(\s*(-?[0-9.]+)px\s*\)/i.exec(value);
    if (translateX) out.x = parseFloat(translateX[1]!);
    var translateY = /translateY\(\s*(-?[0-9.]+)px\s*\)/i.exec(value);
    if (translateY) out.y = parseFloat(translateY[1]!);
    if (out.x !== 0 || out.y !== 0) return out;
    var matrix =
      /matrix\(\s*(-?[0-9.]+)\s*,\s*(-?[0-9.]+)\s*,\s*(-?[0-9.]+)\s*,\s*(-?[0-9.]+)\s*,\s*(-?[0-9.]+)\s*,\s*(-?[0-9.]+)\s*\)/i.exec(
        value,
      );
    if (matrix) {
      out.x = parseFloat(matrix[5]!);
      out.y = parseFloat(matrix[6]!);
    }
    return out;
  }

  function clipInsetOf(element: Element, frameWidth: number, frameHeight: number): Rect | null {
    var value = cssValue(element, 'clip-path');
    if (typeof value !== 'string' || value === '' || value === 'none') return null;
    var match = /inset\(\s*([^)]*)\)/i.exec(value);
    if (!match) return null;
    var tokens = match[1]!.trim().split(/\s+/);
    var top = px(tokens[0] || '', 0);
    var right = px(tokens[1] !== undefined ? tokens[1]! : tokens[0] || '', top);
    var bottom = px(tokens[2] !== undefined ? tokens[2]! : tokens[0] || '', top);
    var left = px(
      tokens[3] !== undefined ? tokens[3]! : tokens[1] !== undefined ? tokens[1]! : tokens[0] || '',
      top,
    );
    return {
      x: left,
      y: top,
      w: Math.max(0, frameWidth - left - right),
      h: Math.max(0, frameHeight - top - bottom),
    };
  }

  function intersect(a: Rect, b: Rect): Rect {
    var x1 = Math.max(a.x, b.x);
    var y1 = Math.max(a.y, b.y);
    var x2 = Math.min(a.x + a.w, b.x + b.w);
    var y2 = Math.min(a.y + a.h, b.y + b.h);
    return { x: x1, y: y1, w: Math.max(0, x2 - x1), h: Math.max(0, y2 - y1) };
  }

  function area(rect: Rect): number {
    return Math.max(0, rect.w) * Math.max(0, rect.h);
  }

  // The rectangle of `target` visible in the viewport of its document, in the
  // coordinates of that document.
  function intersectionRectOf(target: Element): { target: Rect; visible: Rect } {
    var targetBox = boxOf(target, 0, 0);
    if (targetBox.w === 0 && targetBox.h === 0) {
      targetBox = boxOf(target, targetBox.w, targetBox.h);
    }
    var visible: Rect = { x: targetBox.x, y: targetBox.y, w: targetBox.w, h: targetBox.h };
    var view: Window | null = null;
    try {
      view = target.ownerDocument && (target.ownerDocument.defaultView as unknown as Window);
    } catch (error) {
      view = null;
    }
    var frameElement =
      view === null || view === undefined
        ? null
        : ((view as unknown as { frameElement?: Element | null }).frameElement ?? null);
    if (frameElement !== null && frameElement !== undefined) {
      var frame = boxOf(frameElement, 300, 150);
      var shift = translateOf(frameElement);
      // The frame viewport, in the coordinates of the frame's document.
      visible = intersect(visible, { x: -shift.x, y: -shift.y, w: frame.w, h: frame.h });
      var clip = clipInsetOf(frameElement, frame.w, frame.h);
      if (clip !== null) visible = intersect(visible, clip);
      // The viewport of the page that embeds the frame.
      var parentView: Window | null = null;
      try {
        parentView =
          frameElement.ownerDocument &&
          (frameElement.ownerDocument.defaultView as unknown as Window);
      } catch (error) {
        parentView = null;
      }
      if (parentView !== null && parentView !== undefined) {
        var topWidth = Number((parentView as unknown as { innerWidth?: unknown }).innerWidth);
        var topHeight = Number((parentView as unknown as { innerHeight?: unknown }).innerHeight);
        if (isFinite(topWidth) && topWidth > 0 && isFinite(topHeight) && topHeight > 0) {
          visible = intersect(visible, {
            x: -frame.x - shift.x,
            y: -frame.y - shift.y,
            w: topWidth,
            h: topHeight,
          });
        }
      }
    }
    return { target: targetBox, visible: visible };
  }

  function signatureOf(rect: Rect, ratio: number, visible: boolean): string {
    return (
      Math.round(rect.x * 1000) / 1000 +
      ',' +
      Math.round(rect.y * 1000) / 1000 +
      ',' +
      Math.round(rect.w * 1000) / 1000 +
      ',' +
      Math.round(rect.h * 1000) / 1000 +
      ',' +
      (visible ? '1' : '0') +
      ',' +
      Math.round(ratio * 100000) / 100000
    );
  }

  function entryOf(record: ObserverRecord, target: Element): IntersectionEntry {
    var geometry = intersectionRectOf(target);
    var targetArea = area(geometry.target);
    var ratio = targetArea > 0 ? area(geometry.visible) / targetArea : 0;
    var minThreshold = record.thresholds.length > 0 ? record.thresholds[0]! : 0;
    var isVisible = true;
    if (record.trackVisibility) {
      // A visible element under `trackVisibility` reaches the first threshold.
      isVisible = ratio >= minThreshold && minThreshold > 0;
    }
    return {
      target: target,
      intersectionRect: {
        x: geometry.visible.x,
        y: geometry.visible.y,
        width: geometry.visible.w,
        height: geometry.visible.h,
      },
      boundingClientRect: {
        x: geometry.target.x,
        y: geometry.target.y,
        width: geometry.target.w,
        height: geometry.target.h,
      },
      intersectionRatio: ratio,
      isIntersecting: geometry.visible.w > 0 && geometry.visible.h > 0,
      isVisible: isVisible,
    };
  }

  function check(record: ObserverRecord): void {
    if (record.disconnected) return;
    var entries: IntersectionEntry[] = [];
    for (var index = 0; index < record.targets.length; index += 1) {
      var target = record.targets[index]!;
      var observerId = (target as unknown as { __zipObserverId?: unknown }).__zipObserverId;
      var key = String(observerId ?? index + 1);
      var entry = entryOf(record, target);
      var signature = signatureOf(
        {
          x: entry.intersectionRect.x,
          y: entry.intersectionRect.y,
          w: entry.intersectionRect.width,
          h: entry.intersectionRect.height,
        },
        entry.intersectionRatio,
        entry.isVisible,
      );
      var last = record.last[key];
      if (last === signature) continue;
      record.last[key] = signature;
      entries.push(entry);
    }
    if (entries.length === 0) return;
    try {
      record.callback.call(record as unknown as object, entries, record as unknown as object);
    } catch (error) {}
  }

  function schedulePoll(record: ObserverRecord, delay: number): void {
    if (record.disconnected) return;
    record.poll = setTimeout(function () {
      check(record);
      if (!record.disconnected && record.targets.length > 0) {
        schedulePoll(record, 20);
      }
    }, delay) as unknown as number;
  }

  function IntersectionObserver(
    this: object,
    callback: unknown,
    options?: { trackVisibility?: unknown; delay?: unknown; threshold?: unknown },
  ) {
    if (new.target === undefined) {
      throw new TypeError('Illegal constructor');
    }
    if (typeof callback !== 'function') {
      throw new TypeError('The callback is not a function');
    }
    var opts = options !== null && typeof options === 'object' ? options : {};
    var trackVisibility = opts.trackVisibility === true;
    var delay = Number(opts.delay);
    if (!isFinite(delay) || delay < 0) delay = 0;
    var thresholds: number[] = [];
    var raw = opts.threshold;
    if (typeof raw === 'number') thresholds = [raw];
    else if (
      raw !== undefined &&
      raw !== null &&
      typeof (raw as ArrayLike<unknown>).length === 'number'
    ) {
      var list = raw as ArrayLike<unknown>;
      for (var index = 0; index < list.length; index += 1) {
        var value = Number(list[index]);
        if (isFinite(value)) thresholds.push(value);
      }
    }
    thresholds.sort(function (a, b) {
      return a - b;
    });
    if (thresholds.length === 0) thresholds = [0];
    var record: ObserverRecord = {
      callback: callback as ObserverRecord['callback'],
      trackVisibility: trackVisibility,
      delay: delay,
      thresholds: thresholds,
      targets: [],
      last: {},
      poll: 0,
      disconnected: false,
    };
    (this as unknown as { __zipRecord: ObserverRecord }).__zipRecord = record;
    Object.defineProperty(this, 'root', { value: null, enumerable: true });
    Object.defineProperty(this, 'rootMargin', {
      value: '0px 0px 0px 0px',
      enumerable: true,
      writable: true,
    });
    Object.defineProperty(this, 'thresholds', { value: thresholds.slice(), enumerable: true });
  }
  Object.defineProperty(IntersectionObserver.prototype, 'observe', {
    value: function observe(this: { __zipRecord?: ObserverRecord }, target: unknown) {
      var rec = this.__zipRecord;
      if (rec === undefined) return;
      if (target === null || target === undefined || typeof target !== 'object') return;
      var element = target as Element;
      for (var i = 0; i < rec.targets.length; i += 1) {
        if (rec.targets[i] === element) return;
      }
      rec.targets.push(element);
      rec.disconnected = false;
      var id = String(rec.targets.length) + '-' + String(Math.random());
      try {
        Object.defineProperty(element, '__zipObserverId', { value: id, configurable: true });
      } catch (error) {}
      var active: ObserverRecord = rec;
      var initialDelay = active.delay;
      setTimeout(function () {
        check(active);
        if (!active.disconnected && active.targets.length > 0 && active.poll === 0) {
          schedulePoll(active, 20);
        }
      }, initialDelay);
    },
    writable: true,
    enumerable: true,
    configurable: true,
  });
  Object.defineProperty(IntersectionObserver.prototype, 'unobserve', {
    value: function unobserve(this: { __zipRecord?: ObserverRecord }, target: unknown) {
      var rec = this.__zipRecord;
      if (rec === undefined) return;
      var index = rec.targets.indexOf(target as Element);
      if (index >= 0) rec.targets.splice(index, 1);
    },
    writable: true,
    enumerable: true,
    configurable: true,
  });
  Object.defineProperty(IntersectionObserver.prototype, 'disconnect', {
    value: function disconnect(this: { __zipRecord?: ObserverRecord }) {
      var rec = this.__zipRecord;
      if (rec === undefined) return;
      rec.targets = [];
      rec.disconnected = true;
      if (rec.poll) {
        clearTimeout(rec.poll);
        rec.poll = 0;
      }
    },
    writable: true,
    enumerable: true,
    configurable: true,
  });
  Object.defineProperty(IntersectionObserver.prototype, 'takeRecords', {
    value: function takeRecords() {
      return [];
    },
    writable: true,
    enumerable: true,
    configurable: true,
  });
  label(IntersectionObserver, 'IntersectionObserver', 1);
  Object.defineProperty(IntersectionObserver.prototype, 'constructor', {
    value: IntersectionObserver,
    writable: true,
    configurable: true,
  });
  Object.defineProperty(IntersectionObserver.prototype, Symbol.toStringTag, {
    value: 'IntersectionObserver',
    configurable: true,
  });
  Object.defineProperty(globalThis, 'IntersectionObserver', {
    value: IntersectionObserver,
    writable: true,
    enumerable: false,
    configurable: true,
  });

  windowState(globalThis)['intersectionObserverInstalled'] = true;
})();
