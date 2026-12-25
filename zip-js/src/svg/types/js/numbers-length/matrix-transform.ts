import { host as zipHost } from 'zip:host';
import { accessor, define, interfaceNamed, toFloat } from './helpers.ts';
import { makePoint, pointState } from './angle-rect-point.ts';

export var SVGMatrix = interfaceNamed('SVGMatrix');
export var MATRIX_STATE = new WeakMap();
export var MATRIX_NAMES: string[] = ['a', 'b', 'c', 'd', 'e', 'f'];
export var MATRIX_ALIASES: Record<string, string> = {
  a: 'm11',
  b: 'm12',
  c: 'm21',
  d: 'm22',
  e: 'm41',
  f: 'm42',
};

export function makeMatrix(
  values?: { a?: number; b?: number; c?: number; d?: number; e?: number; f?: number } | null,
) {
  var object = Object.create(SVGMatrix.prototype);
  var state = values || { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
  MATRIX_STATE.set(object, state);
  return object;
}
export function matrixState(object: object): {
  a: number;
  b: number;
  c: number;
  d: number;
  e: number;
  f: number;
  [key: string]: number;
} {
  var state = MATRIX_STATE.get(object);
  if (state === undefined) throw new TypeError('Illegal invocation');
  return state;
}
define(SVGPoint.prototype, 'matrixTransform', function (matrix: object) {
  if (arguments.length < 1) throw new TypeError('matrixTransform needs 1 argument.');
  var state = pointState(this);
  var m = matrixState(matrix);
  return makePoint(state.x * m.a + state.y * m.c + m.e, state.x * m.b + state.y * m.d + m.f);
});

MATRIX_NAMES.forEach(function (name) {
  accessor(
    SVGMatrix.prototype,
    name,
    function () {
      return matrixState(this)[name];
    },
    function (value) {
      matrixState(this)[name] = toFloat(value);
    },
  );
  var alias = MATRIX_ALIASES[name]!;
  accessor(
    SVGMatrix.prototype,
    alias,
    function () {
      return matrixState(this)[name];
    },
    function (value) {
      matrixState(this)[name] = toFloat(value);
    },
  );
});
export function readMatrixInit(init: unknown) {
  var result: {
    a: number;
    b: number;
    c: number;
    d: number;
    e: number;
    f: number;
    [key: string]: number;
  } = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
  if (init === undefined || init === null) return result;
  if (typeof init !== 'object') throw new TypeError('Not a DOMMatrix2DInit.');
  var pairs = [
    ['a', 'm11'],
    ['b', 'm12'],
    ['c', 'm21'],
    ['d', 'm22'],
    ['e', 'm41'],
    ['f', 'm42'],
  ];
  for (var index = 0; index < pairs.length; index++) {
    var simple = pairs[index]![0]!,
      alias = pairs[index]![1]!;
    var hasSimple = simple in init;
    var hasAlias = alias in init;
    var value;
    if (hasSimple && hasAlias) {
      var left = Number((init as Record<string, unknown>)[simple]);
      var right = Number((init as Record<string, unknown>)[alias]);
      if (
        !Object.is(left, right) &&
        !(left === 0 && right === 0) &&
        !(Number.isNaN(left) && Number.isNaN(right))
      ) {
        throw new TypeError('The matrix aliases disagree.');
      }
      value = left;
    } else if (hasSimple) {
      value = Number((init as Record<string, unknown>)[simple]);
    } else if (hasAlias) {
      value = Number((init as Record<string, unknown>)[alias]);
    } else {
      continue;
    }
    if (!Number.isFinite(value)) throw new TypeError('Not a finite matrix component.');
    result[simple] = value;
  }
  return result;
}
export function multiplyMatrices(
  left: { a: number; b: number; c: number; d: number; e: number; f: number },
  right: { a: number; b: number; c: number; d: number; e: number; f: number },
) {
  return {
    a: left.a * right.a + left.c * right.b,
    b: left.b * right.a + left.d * right.b,
    c: left.a * right.c + left.c * right.d,
    d: left.b * right.c + left.d * right.d,
    e: left.a * right.e + left.c * right.f + left.e,
    f: left.b * right.e + left.d * right.f + left.f,
  };
}
define(SVGMatrix.prototype, 'multiply', function (secondMatrix) {
  var left = matrixState(this);
  var right = readMatrixInit(secondMatrix);
  var product = multiplyMatrices(left, right);
  left.a = product.a;
  left.b = product.b;
  left.c = product.c;
  left.d = product.d;
  left.e = product.e;
  left.f = product.f;
  return this;
});
define(SVGMatrix.prototype, 'inverse', function () {
  var state = matrixState(this);
  var det = state.a * state.d - state.b * state.c;
  if (det === 0)
    throw new globalThis.DOMException('The matrix is not invertible.', 'InvalidStateError');
  var result = {
    a: state.d / det,
    b: -state.b / det,
    c: -state.c / det,
    d: state.a / det,
    e: (state.c * state.f - state.d * state.e) / det,
    f: (state.b * state.e - state.a * state.f) / det,
  };
  state.a = result.a;
  state.b = result.b;
  state.c = result.c;
  state.d = result.d;
  state.e = result.e;
  state.f = result.f;
  return this;
});
define(SVGMatrix.prototype, 'translate', function (x, y) {
  var state = matrixState(this);
  var tx = toFloat(x),
    ty = toFloat(y);
  state.e += state.a * tx + state.c * ty;
  state.f += state.b * tx + state.d * ty;
  return this;
});
define(
  SVGMatrix.prototype,
  'scale',
  function (this: { scaleNonUniform(a: unknown, b: unknown): unknown }, scaleFactor: unknown) {
    return this.scaleNonUniform(scaleFactor, scaleFactor);
  },
);
define(SVGMatrix.prototype, 'scaleNonUniform', function (scaleX, scaleY) {
  var state = matrixState(this);
  var sx = toFloat(scaleX),
    sy = toFloat(scaleY);
  state.a *= sx;
  state.b *= sx;
  state.c *= sy;
  state.d *= sy;
  return this;
});
define(
  SVGMatrix.prototype,
  'rotate',
  function (this: { rotateFromVector(x: unknown, y: unknown): unknown }, angle: unknown) {
    return this.rotateFromVector(
      Math.cos((Number(angle) * Math.PI) / 180),
      Math.sin((Number(angle) * Math.PI) / 180),
    );
  },
);
define(SVGMatrix.prototype, 'rotateFromVector', function (x, y) {
  var state = matrixState(this);
  var nx = toFloat(x),
    ny = toFloat(y);
  var length = Math.sqrt(nx * nx + ny * ny);
  if (length === 0) {
    state.a = 1;
    state.b = 0;
    state.c = 0;
    state.d = 1;
    return this;
  }
  var cos = nx / length,
    sin = ny / length;
  var a = cos,
    b = sin,
    c = -sin,
    d = cos;
  var next = multiplyMatrices(state, { a: a, b: b, c: c, d: d, e: 0, f: 0 });
  state.a = next.a;
  state.b = next.b;
  state.c = next.c;
  state.d = next.d;
  state.e = next.e;
  state.f = next.f;
  return this;
});
define(
  SVGMatrix.prototype,
  'flipX',
  function (this: { scaleNonUniform(a: unknown, b: unknown): unknown }) {
    return this.scaleNonUniform(-1, 1);
  },
);
define(
  SVGMatrix.prototype,
  'flipY',
  function (this: { scaleNonUniform(a: unknown, b: unknown): unknown }) {
    return this.scaleNonUniform(1, -1);
  },
);
define(SVGMatrix.prototype, 'skewX', function (angle) {
  var state = matrixState(this);
  state.c += Math.tan((Number(angle) * Math.PI) / 180) * state.a;
  state.d += Math.tan((Number(angle) * Math.PI) / 180) * state.b;
  return this;
});
define(SVGMatrix.prototype, 'skewY', function (angle) {
  var state = matrixState(this);
  state.a += Math.tan((Number(angle) * Math.PI) / 180) * state.c;
  state.b += Math.tan((Number(angle) * Math.PI) / 180) * state.d;
  return this;
});

// ----- SVGTransform ----------------------------------------------------

export var SVGTransform = interfaceNamed('SVGTransform');
export interface MatrixValues {
  a: number;
  b: number;
  c: number;
  d: number;
  e: number;
  f: number;
}
export interface TransformState {
  type: number;
  matrix: object;
  angle: number;
  guard: unknown;
  onChange: unknown;
}
export interface AnimatedOptions {
  defaultValue?: string;
}
export interface AnimatedState {
  kind: string;
  element: Element;
  attr: string;
  options: AnimatedOptions;
  baseVal: unknown;
  animVal: unknown;
}
export var TRANSFORM_STATE = new WeakMap<object, TransformState>();
export var TRANSFORM_CONSTANTS: Record<string, number> = {
  SVG_TRANSFORM_UNKNOWN: 0,
  SVG_TRANSFORM_MATRIX: 1,
  SVG_TRANSFORM_TRANSLATE: 2,
  SVG_TRANSFORM_SCALE: 3,
  SVG_TRANSFORM_ROTATE: 4,
  SVG_TRANSFORM_SKEWX: 5,
  SVG_TRANSFORM_SKEWY: 6,
};
for (var transformConstant in TRANSFORM_CONSTANTS) {
  define(SVGTransform, transformConstant, TRANSFORM_CONSTANTS[transformConstant]);
  define(SVGTransform.prototype, transformConstant, TRANSFORM_CONSTANTS[transformConstant]);
}
export function transformState(object: object): TransformState {
  var state = TRANSFORM_STATE.get(object);
  if (state === undefined) throw new TypeError('Illegal invocation');
  return state;
}
export function makeTransform() {
  var object = Object.create(SVGTransform.prototype);
  TRANSFORM_STATE.set(object, {
    type: 0,
    matrix: makeMatrix(),
    angle: 0,
    guard: null,
    onChange: null,
  });
  return object;
}
export function guardTransform(state: TransformState): void {
  if (typeof state.guard === 'function') state.guard();
}
export function changedTransform(state: TransformState): void {
  if (typeof state.onChange === 'function') state.onChange();
}
accessor(SVGTransform.prototype, 'type', function () {
  return transformState(this).type;
});
accessor(SVGTransform.prototype, 'matrix', function () {
  return transformState(this).matrix;
});
accessor(SVGTransform.prototype, 'angle', function () {
  return transformState(this).angle;
});
define(SVGTransform.prototype, 'setMatrix', function () {
  var state = transformState(this);
  var matrix = arguments.length > 0 ? arguments[0] : undefined;
  guardTransform(state);
  var copy = matrixState(state.matrix);
  if (matrix === undefined || matrix === null) {
    copy.a = 1;
    copy.b = 0;
    copy.c = 0;
    copy.d = 1;
    copy.e = 0;
    copy.f = 0;
  } else {
    var m = matrixState(matrix);
    copy.a = m.a;
    copy.b = m.b;
    copy.c = m.c;
    copy.d = m.d;
    copy.e = m.e;
    copy.f = m.f;
  }
  state.type = 1;
  changedTransform(state);
  return undefined;
});
define(SVGTransform.prototype, 'setTranslate', function (tx, ty) {
  var state = transformState(this);
  if (arguments.length < 2) throw new TypeError('setTranslate needs 2 arguments.');
  guardTransform(state);
  var copy = matrixState(state.matrix);
  copy.a = 1;
  copy.b = 0;
  copy.c = 0;
  copy.d = 1;
  copy.e = Number(tx);
  copy.f = Number(ty);
  state.type = 2;
  changedTransform(state);
});
define(SVGTransform.prototype, 'setScale', function (sx, sy) {
  var state = transformState(this);
  if (arguments.length < 2) throw new TypeError('setScale needs 2 arguments.');
  guardTransform(state);
  var copy = matrixState(state.matrix);
  copy.a = Number(sx);
  copy.b = 0;
  copy.c = 0;
  copy.d = Number(sy);
  copy.e = 0;
  copy.f = 0;
  state.type = 3;
  changedTransform(state);
});
define(SVGTransform.prototype, 'setRotate', function (angle, cx, cy) {
  var state = transformState(this);
  if (arguments.length < 3) throw new TypeError('setRotate needs 3 arguments.');
  guardTransform(state);
  var copy = matrixState(state.matrix);
  var radians = (Number(angle) * Math.PI) / 180;
  var x = Number(cx);
  var y = Number(cy);
  var cos = Math.cos(radians),
    sin = Math.sin(radians);
  copy.a = cos;
  copy.b = sin;
  copy.c = -sin;
  copy.d = cos;
  copy.e = x - cos * x + sin * y;
  copy.f = y - sin * x - cos * y;
  state.type = 4;
  state.angle = Number(angle);
  changedTransform(state);
});
define(SVGTransform.prototype, 'setSkewX', function (angle) {
  var state = transformState(this);
  if (arguments.length < 1) throw new TypeError('setSkewX needs 1 argument.');
  guardTransform(state);
  var copy = matrixState(state.matrix);
  copy.a = 1;
  copy.b = 0;
  copy.c = Math.tan((Number(angle) * Math.PI) / 180);
  copy.d = 1;
  copy.e = 0;
  copy.f = 0;
  state.type = 5;
  changedTransform(state);
});
define(SVGTransform.prototype, 'setSkewY', function (angle) {
  var state = transformState(this);
  if (arguments.length < 1) throw new TypeError('setSkewY needs 1 argument.');
  guardTransform(state);
  var copy = matrixState(state.matrix);
  copy.a = 1;
  copy.b = Math.tan((Number(angle) * Math.PI) / 180);
  copy.c = 0;
  copy.d = 1;
  copy.e = 0;
  copy.f = 0;
  state.type = 6;
  changedTransform(state);
});
(zipHost as unknown as Record<string, unknown>)['__zipSvgTransformRead'] = function (
  object: object,
) {
  var state = transformState(object);
  var m = matrixState(state.matrix);
  return { type: state.type, angle: state.angle, a: m.a, b: m.b, c: m.c, d: m.d, e: m.e, f: m.f };
};
(zipHost as unknown as Record<string, unknown>)['__zipSvgTransformWriteRaw'] = function (
  object: object,
  raw: {
    type: number;
    angle: number;
    a: number;
    b: number;
    c: number;
    d: number;
    e: number;
    f: number;
  },
) {
  var state = transformState(object);
  state.type = raw.type;
  state.angle = raw.angle;
  var m = matrixState(state.matrix);
  m.a = raw.a;
  m.b = raw.b;
  m.c = raw.c;
  m.d = raw.d;
  m.e = raw.e;
  m.f = raw.f;
};
(zipHost as unknown as Record<string, unknown>)['__zipSvgTransformClone'] = function (
  object: object,
) {
  var copy = makeTransform();
  zipHost.__zipSvgTransformWriteRaw(
    copy,
    zipHost.__zipSvgTransformRead(object) as {
      type: number;
      angle: number;
      a: number;
      b: number;
      c: number;
      d: number;
      e: number;
      f: number;
    },
  );
  return copy;
};
(zipHost as unknown as Record<string, unknown>)['__zipSvgTransformBind'] = function (
  object: object,
  guard: unknown,
  onChange: unknown,
) {
  var state = transformState(object);
  state.guard = guard;
  state.onChange = onChange;
};
