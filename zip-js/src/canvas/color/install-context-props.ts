import { copyState, domError, ensureSurface, resetCanvasState } from './canvas-state';
import type { SaveEntry } from './color-base';
import { parseElementColor } from './color-modern';
import { serializeColor } from './color-parse';
import {
  COMPOSITE_OPERATIONS,
  defineAccessor,
  defineMethod,
  normalizeSpacing,
  validFilterText,
} from './context';
import { CanvasFilter } from './filter-layer';
import { baseFontMetrics } from './image-data';
import { normalizeFont } from './text';

export function installContextProps(): void {
  defineAccessor(
    'lineWidth',
    function () {
      return ensureSurface(this).state.lineWidth;
    },
    function (value) {
      var data = ensureSurface(this);
      var number = Number(value);
      if (isFinite(number) && number > 0) data.state.lineWidth = number;
    },
    true,
  );

  defineAccessor(
    'lineCap',
    function () {
      return ensureSurface(this).state.lineCap;
    },
    function (value) {
      var data = ensureSurface(this);
      var text = String(value);
      if (text === 'butt' || text === 'round' || text === 'square') data.state.lineCap = text;
    },
    true,
  );

  defineAccessor(
    'lineJoin',
    function () {
      return ensureSurface(this).state.lineJoin;
    },
    function (value) {
      var data = ensureSurface(this);
      var text = String(value);
      if (text === 'round' || text === 'bevel' || text === 'miter') data.state.lineJoin = text;
    },
    true,
  );

  defineAccessor(
    'miterLimit',
    function () {
      return ensureSurface(this).state.miterLimit;
    },
    function (value) {
      var data = ensureSurface(this);
      var number = Number(value);
      if (isFinite(number) && number > 0) data.state.miterLimit = number;
    },
    true,
  );

  defineAccessor(
    'lineDashOffset',
    function () {
      return ensureSurface(this).state.lineDashOffset;
    },
    function (value) {
      var data = ensureSurface(this);
      var number = Number(value);
      if (isFinite(number)) data.state.lineDashOffset = number;
    },
    true,
  );

  defineAccessor(
    'font',
    function () {
      return ensureSurface(this).state.font;
    },
    function (value) {
      var data = ensureSurface(this);
      var element = data.owner && typeof data.owner.getAttribute === 'function' ? data.owner : null;
      var base = baseFontMetrics(element);
      var parsed = normalizeFont(String(value), base.size, base.lineHeight);
      if (parsed !== null) data.state.font = parsed.normalized;
    },
    true,
  );

  defineAccessor(
    'textAlign',
    function () {
      return ensureSurface(this).state.textAlign;
    },
    function (value) {
      var data = ensureSurface(this);
      var text = String(value);
      if (
        text === 'left' ||
        text === 'right' ||
        text === 'center' ||
        text === 'start' ||
        text === 'end'
      ) {
        data.state.textAlign = text;
      }
    },
    true,
  );

  defineAccessor(
    'textBaseline',
    function () {
      return ensureSurface(this).state.textBaseline;
    },
    function (value) {
      var data = ensureSurface(this);
      var text = String(value);
      if (
        text === 'top' ||
        text === 'hanging' ||
        text === 'middle' ||
        text === 'alphabetic' ||
        text === 'ideographic' ||
        text === 'bottom'
      ) {
        data.state.textBaseline = text;
      }
    },
    true,
  );

  defineAccessor(
    'direction',
    function () {
      return ensureSurface(this).state.direction;
    },
    function (value) {
      var data = ensureSurface(this);
      var text = String(value);
      if (text === 'ltr' || text === 'rtl' || text === 'inherit') data.state.direction = text;
    },
    true,
  );

  defineAccessor(
    'globalAlpha',
    function () {
      return ensureSurface(this).state.globalAlpha;
    },
    function (value) {
      var data = ensureSurface(this);
      var number = Number(value);
      if (isFinite(number) && number >= 0 && number <= 1) data.state.globalAlpha = number;
    },
    true,
  );

  defineAccessor(
    'globalCompositeOperation',
    function () {
      return ensureSurface(this).state.globalCompositeOperation;
    },
    function (value) {
      var data = ensureSurface(this);
      var text = String(value);
      for (var i = 0; i < COMPOSITE_OPERATIONS.length; i++) {
        if (COMPOSITE_OPERATIONS[i]! === text) {
          data.state.globalCompositeOperation = text;
          return;
        }
      }
    },
    true,
  );

  defineAccessor(
    'shadowColor',
    function () {
      return ensureSurface(this).state.shadowColor;
    },
    function (value) {
      var data = ensureSurface(this);
      var element = data.owner && typeof data.owner.getAttribute === 'function' ? data.owner : null;
      var parsed = parseElementColor(String(value), element);
      if (parsed !== null) {
        data.state.shadowColor = serializeColor(parsed);
        data.state.shadowColorValue = parsed;
      }
    },
    true,
  );

  defineAccessor(
    'shadowBlur',
    function () {
      return ensureSurface(this).state.shadowBlur;
    },
    function (value) {
      var data = ensureSurface(this);
      var number = Number(value);
      if (isFinite(number) && number >= 0) data.state.shadowBlur = number;
    },
    true,
  );

  defineAccessor(
    'shadowOffsetX',
    function () {
      return ensureSurface(this).state.shadowOffsetX;
    },
    function (value) {
      var data = ensureSurface(this);
      var number = Number(value);
      if (isFinite(number)) data.state.shadowOffsetX = number;
    },
    true,
  );

  defineAccessor(
    'shadowOffsetY',
    function () {
      return ensureSurface(this).state.shadowOffsetY;
    },
    function (value) {
      var data = ensureSurface(this);
      var number = Number(value);
      if (isFinite(number)) data.state.shadowOffsetY = number;
    },
    true,
  );

  defineAccessor(
    'filter',
    function () {
      return ensureSurface(this).state.filter;
    },
    function (value) {
      var data = ensureSurface(this);
      if (value instanceof CanvasFilter) {
        data.state.filter = value;
        return;
      }
      var text = validFilterText(value);
      if (text !== null) data.state.filter = text;
    },
    true,
  );

  defineAccessor(
    'imageSmoothingEnabled',
    function () {
      return ensureSurface(this).state.imageSmoothingEnabled;
    },
    function (value) {
      ensureSurface(this).state.imageSmoothingEnabled = Boolean(value);
    },
    true,
  );

  defineAccessor(
    'imageSmoothingQuality',
    function () {
      return ensureSurface(this).state.imageSmoothingQuality;
    },
    function (value) {
      var data = ensureSurface(this);
      var text = String(value);
      if (text === 'low' || text === 'medium' || text === 'high')
        data.state.imageSmoothingQuality = text;
    },
    true,
  );

  defineAccessor(
    'letterSpacing',
    function () {
      return ensureSurface(this).state.letterSpacing;
    },
    function (value) {
      var data = ensureSurface(this);
      var parsed = normalizeSpacing(value);
      if (parsed !== null) data.state.letterSpacing = parsed;
    },
    true,
  );

  defineAccessor(
    'wordSpacing',
    function () {
      return ensureSurface(this).state.wordSpacing;
    },
    function (value) {
      var data = ensureSurface(this);
      var parsed = normalizeSpacing(value);
      if (parsed !== null) data.state.wordSpacing = parsed;
    },
    true,
  );

  defineAccessor(
    'fontKerning',
    function () {
      return ensureSurface(this).state.fontKerning;
    },
    function (value) {
      var data = ensureSurface(this);
      var text = String(value);
      if (text === 'auto' || text === 'normal' || text === 'none') data.state.fontKerning = text;
    },
    true,
  );

  defineAccessor(
    'fontStretch',
    function () {
      return ensureSurface(this).state.fontStretch;
    },
    function (value) {
      var data = ensureSurface(this);
      var text = String(value);
      if (
        text === 'ultra-condensed' ||
        text === 'extra-condensed' ||
        text === 'condensed' ||
        text === 'semi-condensed' ||
        text === 'normal' ||
        text === 'semi-expanded' ||
        text === 'expanded' ||
        text === 'extra-expanded' ||
        text === 'ultra-expanded'
      ) {
        data.state.fontStretch = text;
      }
    },
    true,
  );

  defineAccessor(
    'fontVariantCaps',
    function () {
      return ensureSurface(this).state.fontVariantCaps;
    },
    function (value) {
      var data = ensureSurface(this);
      var text = String(value);
      if (
        text === 'normal' ||
        text === 'small-caps' ||
        text === 'all-small-caps' ||
        text === 'petite-caps' ||
        text === 'all-petite-caps' ||
        text === 'unicase' ||
        text === 'titling-caps'
      ) {
        data.state.fontVariantCaps = text;
      }
    },
    true,
  );

  defineAccessor(
    'textRendering',
    function () {
      return ensureSurface(this).state.textRendering;
    },
    function (value) {
      var data = ensureSurface(this);
      var text = String(value);
      if (
        text === 'auto' ||
        text === 'optimizeSpeed' ||
        text === 'optimizeLegibility' ||
        text === 'geometricPrecision'
      ) {
        data.state.textRendering = text;
      }
    },
    true,
  );

  defineAccessor(
    'lang',
    function () {
      return ensureSurface(this).state.lang;
    },
    function (value) {
      ensureSurface(this).state.lang = String(value);
    },
    true,
  );

  // --- State and transform methods ---

  defineMethod('save', function save() {
    var data = ensureSurface(this);
    if (data.stack === undefined) data.stack = [];
    data.stack.push({
      state: copyState(data.state),
      matrix: data.matrix.slice(),
      clip: data.clip,
    });
  });

  defineMethod('restore', function restore() {
    var data = ensureSurface(this);
    // A layer owns its saved state: restore cannot pop the state of the
    // context that existed before the layer.
    if (
      data.layer !== null &&
      data.layer !== undefined &&
      (data.stack === undefined || data.stack.length <= data.layer.saveDepth)
    ) {
      throw domError('InvalidStateError', 'restore cannot cross the layer');
    }
    if (data.stack === undefined || data.stack.length === 0) return;
    var entry = data.stack.pop() as SaveEntry;
    data.state = entry.state;
    data.matrix = entry.matrix;
    data.clip = entry.clip;
  });

  defineMethod('reset', function reset() {
    var data = ensureSurface(this);
    var width = data.surface.width,
      height = data.surface.height;
    resetCanvasState(data, width, height);
  });
}
