import { CSSKeywordValue, CSSNumericValue, CSSStyleValue, CSSUnitValue } from './computed-style';

interface TransformRecord {
  _x?: unknown;
  _y?: unknown;
  _z?: unknown;
  _angle?: unknown;
  _ax?: unknown;
  _ay?: unknown;
  _length?: unknown;
  _matrix?: MatrixRecord;
  _is2D?: boolean;
  _items?: unknown[];
}

interface MatrixRecord {
  _m?: number[];
  _is2D?: boolean;
  is2D?: boolean;
  [key: string]: unknown;
}

var IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

function makeIdentity(): number[] {
  return [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
}

function multiplyMatrices(a: number[], b: number[]): number[] {
  var result: number[] = [];
  for (var row = 0; row < 4; row++) {
    for (var column = 0; column < 4; column++) {
      var sum = 0;
      for (var index = 0; index < 4; index++) {
        sum += a[row * 4 + index]! * b[index * 4 + column]!;
      }
      result[row * 4 + column] = sum;
    }
  }
  return result;
}

function is2DMatrix(m: number[]): boolean {
  return (
    m[2] === 0 &&
    m[3] === 0 &&
    m[6] === 0 &&
    m[7] === 0 &&
    m[8] === 0 &&
    m[9] === 0 &&
    m[10] === 1 &&
    m[11] === 0 &&
    m[14] === 0 &&
    m[15] === 1
  );
}

function matrixFromInit(init: unknown): { m: number[]; is2D: boolean } {
  if (init === undefined || init === null) {
    return { m: makeIdentity(), is2D: true };
  }
  if (Array.isArray(init) || init instanceof Float32Array || init instanceof Float64Array) {
    var arr = init as ArrayLike<number>;
    if (arr.length === 6) {
      var m6 = [
        Number(arr[0]),
        Number(arr[1]),
        0,
        0,
        Number(arr[2]),
        Number(arr[3]),
        0,
        0,
        0,
        0,
        1,
        0,
        Number(arr[4]),
        Number(arr[5]),
        0,
        1,
      ];
      return { m: m6, is2D: true };
    }
    if (arr.length === 16) {
      var m16: number[] = [];
      for (var index = 0; index < 16; index++) m16.push(Number(arr[index]));
      return { m: m16, is2D: is2DMatrix(m16) };
    }
    throw new TypeError('The matrix array must have 6 or 16 values.');
  }
  if (typeof init === 'object') {
    var record = init as MatrixRecord & Record<string, unknown>;
    if (record._m !== undefined) {
      return { m: record._m.slice(), is2D: record.is2D === true };
    }
    var hasAnyM = false;
    var values: number[] = [];
    for (var idx = 0; idx < 16; idx++) {
      var key = 'm' + (Math.floor(idx / 4) + 1) + ((idx % 4) + 1);
      if (record[key] !== undefined) hasAnyM = true;
      values.push(record[key] === undefined ? IDENTITY[idx]! : Number(record[key]));
    }
    if (hasAnyM) {
      return {
        m: values,
        is2D: record['is2D'] === undefined ? is2DMatrix(values) : record['is2D'] === true,
      };
    }
    var a = record['a'];
    var b = record['b'];
    var c = record['c'];
    var d = record['d'];
    var e = record['e'];
    var f = record['f'];
    var m2 = [
      a === undefined ? 1 : Number(a),
      b === undefined ? 0 : Number(b),
      0,
      0,
      c === undefined ? 0 : Number(c),
      d === undefined ? 1 : Number(d),
      0,
      0,
      0,
      0,
      1,
      0,
      e === undefined ? 0 : Number(e),
      f === undefined ? 0 : Number(f),
      0,
      1,
    ];
    return { m: m2, is2D: true };
  }
  return { m: makeIdentity(), is2D: true };
}

function defineMatrixProperties(ctor: { prototype: object }): void {
  for (var idx = 0; idx < 16; idx++) {
    (function (index: number) {
      var name = 'm' + (Math.floor(index / 4) + 1) + ((index % 4) + 1);
      Object.defineProperty(ctor.prototype, name, {
        configurable: true,
        get: function (this: MatrixRecord) {
          return this._m![index];
        },
        set: function (this: MatrixRecord, value: unknown) {
          this._m![index] = Number(value);
          this._is2D = is2DMatrix(this._m!);
        },
      });
    })(idx);
  }
  var aliases: [string, number][] = [
    ['a', 0],
    ['b', 1],
    ['c', 4],
    ['d', 5],
    ['e', 12],
    ['f', 13],
  ];
  for (var alias = 0; alias < aliases.length; alias++) {
    (function (name: string, index: number) {
      Object.defineProperty(ctor.prototype, name, {
        configurable: true,
        get: function (this: MatrixRecord) {
          return this._m![index];
        },
        set: function (this: MatrixRecord, value: unknown) {
          this._m![index] = Number(value);
        },
      });
    })(aliases[alias]![0], aliases[alias]![1]);
  }
  Object.defineProperty(ctor.prototype, 'is2D', {
    configurable: true,
    get: function (this: MatrixRecord) {
      return this._is2D === true;
    },
  });
  Object.defineProperty(ctor.prototype, 'isIdentity', {
    configurable: true,
    get: function (this: MatrixRecord) {
      for (var index = 0; index < 16; index++) {
        if (this._m![index] !== IDENTITY[index]) return false;
      }
      return true;
    },
  });
}

function installMatrixMethods(ctor: { prototype: object }): void {
  var proto = ctor.prototype as Record<string, unknown>;
  function multiplySelf(this: MatrixRecord, other: unknown): MatrixRecord {
    var rhs =
      other instanceof DOMMatrix || other instanceof DOMMatrixReadOnly
        ? (other as MatrixRecord)._m!
        : (other as MatrixRecord)._m || matrixFromInit(other).m;
    this._m = multiplyMatrices(this._m!, rhs);
    this._is2D = is2DMatrix(this._m!);
    return this;
  }
  function translateSelf(
    this: MatrixRecord,
    tx: unknown,
    ty?: unknown,
    tz?: unknown,
  ): MatrixRecord {
    var x = Number(tx) || 0;
    var y = ty === undefined ? 0 : Number(ty) || 0;
    var z = tz === undefined ? 0 : Number(tz) || 0;
    var translation = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1];
    this._m = multiplyMatrices(this._m!, translation);
    this._is2D = is2DMatrix(this._m!);
    return this;
  }
  function scaleSelf(this: MatrixRecord, sx: unknown, sy?: unknown, sz?: unknown): MatrixRecord {
    var x = Number(sx);
    if (!Number.isFinite(x)) x = 1;
    var y = sy === undefined ? x : Number(sy);
    if (!Number.isFinite(y)) y = 1;
    var z = sz === undefined ? 1 : Number(sz);
    if (!Number.isFinite(z)) z = 1;
    var scaling = [x, 0, 0, 0, 0, y, 0, 0, 0, 0, z, 0, 0, 0, 0, 1];
    this._m = multiplyMatrices(this._m!, scaling);
    this._is2D = is2DMatrix(this._m!);
    return this;
  }
  function rotateSelf(
    this: MatrixRecord,
    angle: unknown,
    originX?: unknown,
    originY?: unknown,
  ): MatrixRecord {
    var degrees = Number(angle) || 0;
    var radians = (degrees * Math.PI) / 180;
    var cos = Math.cos(radians);
    var sin = Math.sin(radians);
    var rotation = [cos, sin, 0, 0, -sin, cos, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
    if (originX !== undefined || originY !== undefined) {
      var cx = Number(originX) || 0;
      var cy = Number(originY) || 0;
      this._m = multiplyMatrices(
        this._m!,
        multiplyMatrices(
          multiplyMatrices([1, 0, 0, cx, 0, 1, 0, cy, 0, 0, 1, 0, 0, 0, 0, 1], rotation),
          [1, 0, 0, -cx, 0, 1, 0, -cy, 0, 0, 1, 0, 0, 0, 0, 1],
        ),
      );
    } else {
      this._m = multiplyMatrices(this._m!, rotation);
    }
    this._is2D = is2DMatrix(this._m!);
    return this;
  }
  function rotateAxisAngleSelf(
    this: MatrixRecord,
    x: unknown,
    y: unknown,
    z: unknown,
    angle: unknown,
  ): MatrixRecord {
    var vx = Number(x) || 0;
    var vy = Number(y) || 0;
    var vz = Number(z) || 0;
    var length = Math.sqrt(vx * vx + vy * vy + vz * vz);
    if (length === 0) return this;
    vx /= length;
    vy /= length;
    vz /= length;
    var radians = ((Number(angle) || 0) * Math.PI) / 180;
    var c = Math.cos(radians);
    var s = Math.sin(radians);
    var t = 1 - c;
    var rotation = [
      t * vx * vx + c,
      t * vx * vy + s * vz,
      t * vx * vz - s * vy,
      0,
      t * vx * vy - s * vz,
      t * vy * vy + c,
      t * vy * vz + s * vx,
      0,
      t * vx * vz + s * vy,
      t * vy * vz - s * vx,
      t * vz * vz + c,
      0,
      0,
      0,
      0,
      1,
    ];
    this._m = multiplyMatrices(this._m!, rotation);
    this._is2D = is2DMatrix(this._m!);
    return this;
  }
  function skewXSelf(this: MatrixRecord, angle: unknown): MatrixRecord {
    var degrees = Number(angle) || 0;
    var tan = Math.tan((degrees * Math.PI) / 180);
    this._m = multiplyMatrices(this._m!, [1, 0, 0, 0, tan, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
    this._is2D = is2DMatrix(this._m!);
    return this;
  }
  function skewYSelf(this: MatrixRecord, angle: unknown): MatrixRecord {
    var degrees = Number(angle) || 0;
    var tan = Math.tan((degrees * Math.PI) / 180);
    this._m = multiplyMatrices(this._m!, [1, tan, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
    this._is2D = is2DMatrix(this._m!);
    return this;
  }
  proto['multiplySelf'] = multiplySelf;
  proto['translateSelf'] = translateSelf;
  proto['scaleSelf'] = scaleSelf;
  proto['rotateSelf'] = rotateSelf;
  proto['rotateAxisAngleSelf'] = rotateAxisAngleSelf;
  proto['skewXSelf'] = skewXSelf;
  proto['skewYSelf'] = skewYSelf;
  proto['multiply'] = function (this: MatrixRecord, other: unknown) {
    return new DOMMatrix(multiplySelf.call(new DOMMatrix(this), other));
  };
  proto['translate'] = function (this: MatrixRecord, tx: unknown, ty?: unknown, tz?: unknown) {
    return new DOMMatrix(translateSelf.call(new DOMMatrix(this), tx, ty, tz));
  };
  proto['scale'] = function (this: MatrixRecord, sx: unknown, sy?: unknown, sz?: unknown) {
    return new DOMMatrix(scaleSelf.call(new DOMMatrix(this), sx, sy, sz));
  };
  proto['rotate'] = function (this: MatrixRecord, angle: unknown, ox?: unknown, oy?: unknown) {
    return new DOMMatrix(rotateSelf.call(new DOMMatrix(this), angle, ox, oy));
  };
  proto['rotateAxisAngle'] = function (
    this: MatrixRecord,
    x: unknown,
    y: unknown,
    z: unknown,
    angle: unknown,
  ) {
    return new DOMMatrix(rotateAxisAngleSelf.call(new DOMMatrix(this), x, y, z, angle));
  };
  proto['skewX'] = function (this: MatrixRecord, angle: unknown) {
    return new DOMMatrix(skewXSelf.call(new DOMMatrix(this), angle));
  };
  proto['skewY'] = function (this: MatrixRecord, angle: unknown) {
    return new DOMMatrix(skewYSelf.call(new DOMMatrix(this), angle));
  };
  proto['toFloat32Array'] = function (this: MatrixRecord) {
    var m = this._m!;
    return new Float32Array(this.is2D ? [m[0], m[1], m[4], m[5], m[12], m[13]] : m);
  };
  proto['toFloat64Array'] = function (this: MatrixRecord) {
    var m = this._m!;
    return new Float64Array(this.is2D ? [m[0], m[1], m[4], m[5], m[12], m[13]] : m);
  };
  proto['toString'] = function (this: MatrixRecord) {
    var m = this._m!;
    if (this.is2D) {
      return 'matrix(' + [m[0], m[1], m[4], m[5], m[12], m[13]].join(', ') + ')';
    }
    return 'matrix3d(' + m.join(', ') + ')';
  };
  proto['toJSON'] = function (this: MatrixRecord) {
    var m = this._m!;
    return {
      a: m[0],
      b: m[1],
      c: m[4],
      d: m[5],
      e: m[12],
      f: m[13],
      m11: m[0],
      m12: m[1],
      m13: m[2],
      m14: m[3],
      m21: m[4],
      m22: m[5],
      m23: m[6],
      m24: m[7],
      m31: m[8],
      m32: m[9],
      m33: m[10],
      m34: m[11],
      m41: m[12],
      m42: m[13],
      m43: m[14],
      m44: m[15],
      is2D: this.is2D,
      isIdentity: this.isIdentity,
    };
  };
}

function initMatrixRecord(this: MatrixRecord, init: unknown): void {
  var parsed = matrixFromInit(init);
  Object.defineProperty(this, '_m', { value: parsed.m, writable: true, configurable: true });
  Object.defineProperty(this, '_is2D', { value: parsed.is2D, writable: true, configurable: true });
}

function DOMMatrix(this: MatrixRecord, init?: unknown) {
  if (!(this instanceof DOMMatrix)) {
    throw new TypeError("Failed to construct 'DOMMatrix': Please use the 'new' operator.");
  }
  initMatrixRecord.call(this, init);
}

function DOMMatrixReadOnly(this: MatrixRecord, init?: unknown) {
  if (!(this instanceof DOMMatrixReadOnly)) {
    throw new TypeError("Failed to construct 'DOMMatrixReadOnly': Please use the 'new' operator.");
  }
  initMatrixRecord.call(this, init);
}

function defineDomMatrixClasses(): void {
  defineMatrixProperties(DOMMatrix);
  defineMatrixProperties(DOMMatrixReadOnly);
  installMatrixMethods(DOMMatrix);
  installMatrixMethods(DOMMatrixReadOnly);
  Object.defineProperty(DOMMatrix.prototype, Symbol.toStringTag, {
    value: 'DOMMatrix',
    configurable: true,
  });
  Object.defineProperty(DOMMatrixReadOnly.prototype, Symbol.toStringTag, {
    value: 'DOMMatrixReadOnly',
    configurable: true,
  });
  (globalThis as unknown as Record<string, unknown>)['DOMMatrix'] = DOMMatrix;
  (globalThis as unknown as Record<string, unknown>)['DOMMatrixReadOnly'] = DOMMatrixReadOnly;
}

function typeObject(value: unknown): Record<string, unknown> {
  if (value instanceof CSSNumericValue) {
    var method = (value as { type?: () => Record<string, unknown> }).type;
    if (typeof method === 'function') return method.call(value);
  }
  return {};
}

function onlyKeys(type: Record<string, unknown>, allowed: string[]): boolean {
  for (var name in type) {
    if (!type[name]) continue;
    if (allowed.indexOf(name) === -1) return false;
  }
  return true;
}

function numberish(value: unknown): unknown {
  if (typeof value === 'number') {
    return new (CSSUnitValue as unknown as new (v: number, u: string) => CSSUnitValue)(
      value,
      'number',
    );
  }
  if (value instanceof CSSUnitValue) {
    if (value.unit === 'number') return value;
    throw new TypeError('The value must be a number.');
  }
  if (value instanceof CSSNumericValue) {
    var type = typeObject(value);
    if (
      onlyKeys(type, ['percentHint']) &&
      type['percent'] === undefined &&
      type['length'] === undefined
    ) {
      return value;
    }
    if (Object.keys(type).length === 0) return value;
    throw new TypeError('The value must be a number.');
  }
  throw new TypeError('The value must be a number.');
}

function angleValue(value: unknown): unknown {
  if (value instanceof CSSUnitValue) {
    if (
      value.unit === 'deg' ||
      value.unit === 'grad' ||
      value.unit === 'rad' ||
      value.unit === 'turn'
    ) {
      return value;
    }
    throw new TypeError('The value must be an angle.');
  }
  if (value instanceof CSSNumericValue) {
    var type = typeObject(value);
    if (type['angle'] !== undefined && onlyKeys(type, ['angle', 'percentHint'])) return value;
    throw new TypeError('The value must be an angle.');
  }
  throw new TypeError('The value must be an angle.');
}

function lengthPercentValue(value: unknown): unknown {
  if (value instanceof CSSUnitValue) {
    if (value.unit === 'percent' || isLengthUnit(value.unit)) return value;
    throw new TypeError('The value must be a length or percentage.');
  }
  if (value instanceof CSSNumericValue) {
    var type = typeObject(value);
    if (
      (type['length'] !== undefined || type['percent'] !== undefined) &&
      onlyKeys(type, ['length', 'percent', 'percentHint'])
    ) {
      return value;
    }
    throw new TypeError('The value must be a length or percentage.');
  }
  throw new TypeError('The value must be a length or percentage.');
}

function lengthOnlyValue(value: unknown): unknown {
  if (value instanceof CSSUnitValue) {
    if (isLengthUnit(value.unit)) return value;
    throw new TypeError('The value must be a length.');
  }
  if (value instanceof CSSNumericValue) {
    var type = typeObject(value);
    if (type['length'] !== undefined && onlyKeys(type, ['length', 'percentHint'])) return value;
    throw new TypeError('The value must be a length.');
  }
  throw new TypeError('The value must be a length.');
}

function isLengthUnit(unit: string): boolean {
  return (
    unit === 'px' ||
    unit === 'cm' ||
    unit === 'mm' ||
    unit === 'q' ||
    unit === 'in' ||
    unit === 'pt' ||
    unit === 'pc' ||
    unit === 'em' ||
    unit === 'ex' ||
    unit === 'ch' ||
    unit === 'ic' ||
    unit === 'rem' ||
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
  );
}

function numericToUnit(value: unknown, unit: string): number {
  if (!(value instanceof CSSNumericValue)) throw new TypeError('The value is not numeric.');
  var converted = (value as { to?: (unit: string) => CSSUnitValue }).to;
  if (typeof converted !== 'function') throw new TypeError('The value is not numeric.');
  var result = converted.call(value, unit);
  return result.value;
}

function angleRadians(value: unknown): number {
  if (value instanceof CSSUnitValue) {
    if (value.unit === 'rad') return value.value;
    if (value.unit === 'deg') return (value.value * Math.PI) / 180;
    if (value.unit === 'grad') return (value.value * Math.PI) / 200;
    if (value.unit === 'turn') return value.value * 2 * Math.PI;
  }
  return numericToUnit(value, 'rad') * 1;
}

function angleDegrees(value: unknown): number {
  return numericToUnit(value, 'deg');
}

function lengthPx(value: unknown): number {
  if (value instanceof CSSUnitValue && value.unit === 'percent') {
    throw new TypeError('Cannot convert a percentage to pixels.');
  }
  return numericToUnit(value, 'px');
}

function defineAccessor(
  proto: object,
  name: string,
  store: string,
  validate: (value: unknown) => unknown,
): void {
  Object.defineProperty(proto, name, {
    configurable: true,
    get: function (this: TransformRecord) {
      return (this as unknown as Record<string, unknown>)[store];
    },
    set: function (this: TransformRecord, value: unknown) {
      (this as unknown as Record<string, unknown>)[store] = validate(value);
    },
  });
}

function makeComponentProto(ctor: { prototype: object }): void {
  Object.setPrototypeOf(ctor.prototype, CSSTransformComponent.prototype);
  Object.defineProperty(ctor.prototype, Symbol.toStringTag, {
    value: ctor.name,
    configurable: true,
  });
}

function invalidTransform(name: string): never {
  throw new TypeError("Failed to construct '" + name + "': Illegal constructor");
}

export function CSSTransformComponent(this: unknown): never {
  return invalidTransform('CSSTransformComponent');
}

export function CSSTranslate(this: TransformRecord, x: unknown, y: unknown, z?: unknown): void {
  if (!(this instanceof CSSTranslate)) {
    throw new TypeError("Failed to construct 'CSSTranslate': Please use the 'new' operator.");
  }
  if (arguments.length < 2) throw new TypeError('CSSTranslate needs two coordinates.');
  this._x = lengthPercentValue(x);
  this._y = lengthPercentValue(y);
  var hasZ = arguments.length >= 3 && z !== undefined;
  if (hasZ) this._z = lengthOnlyValue(z);
  else {
    this._z = new (CSSUnitValue as unknown as new (v: number, u: string) => CSSUnitValue)(0, 'px');
  }
  this._is2D = !hasZ;
}

export function CSSScale(this: TransformRecord, x: unknown, y: unknown, z?: unknown): void {
  if (!(this instanceof CSSScale)) {
    throw new TypeError("Failed to construct 'CSSScale': Please use the 'new' operator.");
  }
  if (arguments.length < 2) throw new TypeError('CSSScale needs two coordinates.');
  this._x = numberish(x);
  this._y = numberish(y);
  var hasZ = arguments.length >= 3 && z !== undefined;
  if (hasZ) this._z = numberish(z);
  else {
    this._z = new (CSSUnitValue as unknown as new (v: number, u: string) => CSSUnitValue)(
      1,
      'number',
    );
  }
  this._is2D = !hasZ;
}

export function CSSRotate(
  this: TransformRecord,
  xOrAngle: unknown,
  y?: unknown,
  z?: unknown,
  angle?: unknown,
): void {
  if (!(this instanceof CSSRotate)) {
    throw new TypeError("Failed to construct 'CSSRotate': Please use the 'new' operator.");
  }
  if (arguments.length === 1) {
    this._x = new (CSSUnitValue as unknown as new (v: number, u: string) => CSSUnitValue)(
      0,
      'number',
    );
    this._y = new (CSSUnitValue as unknown as new (v: number, u: string) => CSSUnitValue)(
      0,
      'number',
    );
    this._z = new (CSSUnitValue as unknown as new (v: number, u: string) => CSSUnitValue)(
      1,
      'number',
    );
    this._angle = angleValue(xOrAngle);
    this._is2D = true;
    return;
  }
  if (arguments.length < 4) throw new TypeError('CSSRotate needs an angle.');
  this._x = numberish(xOrAngle);
  this._y = numberish(y);
  this._z = numberish(z);
  this._angle = angleValue(angle);
  var xv = this._x instanceof CSSUnitValue ? this._x.value : NaN;
  var yv = this._y instanceof CSSUnitValue ? this._y.value : NaN;
  var zv = this._z instanceof CSSUnitValue ? this._z.value : NaN;
  this._is2D = xv === 0 && yv === 0 && zv === 1;
}

export function CSSSkew(this: TransformRecord, ax: unknown, ay: unknown): void {
  if (!(this instanceof CSSSkew)) {
    throw new TypeError("Failed to construct 'CSSSkew': Please use the 'new' operator.");
  }
  this._ax = angleValue(ax);
  this._ay = angleValue(ay);
}

export function CSSSkewX(this: TransformRecord, ax: unknown): void {
  if (!(this instanceof CSSSkewX)) {
    throw new TypeError("Failed to construct 'CSSSkewX': Please use the 'new' operator.");
  }
  this._ax = angleValue(ax);
}

export function CSSSkewY(this: TransformRecord, ay: unknown): void {
  if (!(this instanceof CSSSkewY)) {
    throw new TypeError("Failed to construct 'CSSSkewY': Please use the 'new' operator.");
  }
  this._ay = angleValue(ay);
}

function perspectiveLength(value: unknown): unknown {
  if (value instanceof CSSKeywordValue) {
    if (value.value === 'none') return value;
    throw new TypeError('The perspective must be a length or none.');
  }
  if (typeof value === 'string') {
    if (value.trim().toLowerCase() === 'none') return new CSSKeywordValue('none');
    throw new TypeError('The perspective must be a length or none.');
  }
  return lengthOnlyValue(value);
}

export function CSSPerspective(this: TransformRecord, length: unknown): void {
  if (!(this instanceof CSSPerspective)) {
    throw new TypeError("Failed to construct 'CSSPerspective': Please use the 'new' operator.");
  }
  this._length = perspectiveLength(length);
}

export function CSSMatrixComponent(
  this: TransformRecord,
  matrix: unknown,
  options?: unknown,
): void {
  if (!(this instanceof CSSMatrixComponent)) {
    throw new TypeError("Failed to construct 'CSSMatrixComponent': Please use the 'new' operator.");
  }
  if (matrix === null || typeof matrix !== 'object') {
    throw new TypeError('The matrix must be a DOMMatrix.');
  }
  this._matrix = matrix as MatrixRecord;
  var default2D = (matrix as { is2D?: unknown }).is2D === true;
  var is2D = default2D;
  if (options !== null && options !== undefined && typeof options === 'object') {
    var option = (options as { is2D?: unknown }).is2D;
    if (option !== undefined) is2D = Boolean(option);
  }
  this._is2D = is2D;
}

function setComponentIs2D(proto: object, mode: 'readwrite' | 'always-true' | 'always-false'): void {
  Object.defineProperty(proto, 'is2D', {
    configurable: true,
    get: function (this: TransformRecord) {
      if (mode === 'always-true') return true;
      if (mode === 'always-false') return false;
      return this._is2D === true;
    },
    set: function (this: TransformRecord, value: unknown) {
      if (mode === 'readwrite') this._is2D = Boolean(value);
    },
  });
}

function defineMatrixComponentAccessors(): void {
  defineAccessor(CSSMatrixComponent.prototype, 'matrix', '_matrix', function (value) {
    if (value === null || typeof value !== 'object') {
      throw new TypeError('The matrix must be a DOMMatrix.');
    }
    return value;
  });
  Object.defineProperty(CSSTranslate.prototype, 'x', {
    configurable: true,
    get: function (this: TransformRecord) {
      return this._x;
    },
    set: function (this: TransformRecord, value: unknown) {
      this._x = lengthPercentValue(value);
    },
  });
  Object.defineProperty(CSSTranslate.prototype, 'y', {
    configurable: true,
    get: function (this: TransformRecord) {
      return this._y;
    },
    set: function (this: TransformRecord, value: unknown) {
      this._y = lengthPercentValue(value);
    },
  });
  Object.defineProperty(CSSTranslate.prototype, 'z', {
    configurable: true,
    get: function (this: TransformRecord) {
      return this._z;
    },
    set: function (this: TransformRecord, value: unknown) {
      this._z = lengthOnlyValue(value);
    },
  });
  for (var scaleName of ['x', 'y', 'z'] as const) {
    (function (name: string, store: string) {
      Object.defineProperty(CSSScale.prototype, name, {
        configurable: true,
        get: function (this: TransformRecord) {
          return (this as unknown as Record<string, unknown>)[store];
        },
        set: function (this: TransformRecord, value: unknown) {
          (this as unknown as Record<string, unknown>)[store] = numberish(value);
        },
      });
    })(scaleName, '_' + scaleName);
  }
  for (var rotateName of ['x', 'y', 'z'] as const) {
    (function (name: string, store: string) {
      Object.defineProperty(CSSRotate.prototype, name, {
        configurable: true,
        get: function (this: TransformRecord) {
          return (this as unknown as Record<string, unknown>)[store];
        },
        set: function (this: TransformRecord, value: unknown) {
          (this as unknown as Record<string, unknown>)[store] = numberish(value);
        },
      });
    })(rotateName, '_' + rotateName);
  }
  Object.defineProperty(CSSRotate.prototype, 'angle', {
    configurable: true,
    get: function (this: TransformRecord) {
      return this._angle;
    },
    set: function (this: TransformRecord, value: unknown) {
      this._angle = angleValue(value);
    },
  });
  for (var skewAttr of ['ax', 'ay'] as const) {
    (function (name: string, store: string) {
      Object.defineProperty(CSSSkew.prototype, name, {
        configurable: true,
        get: function (this: TransformRecord) {
          return (this as unknown as Record<string, unknown>)[store];
        },
        set: function (this: TransformRecord, value: unknown) {
          (this as unknown as Record<string, unknown>)[store] = angleValue(value);
        },
      });
    })(skewAttr, '_' + skewAttr);
  }
  Object.defineProperty(CSSSkewX.prototype, 'ax', {
    configurable: true,
    get: function (this: TransformRecord) {
      return this._ax;
    },
    set: function (this: TransformRecord, value: unknown) {
      this._ax = angleValue(value);
    },
  });
  Object.defineProperty(CSSSkewY.prototype, 'ay', {
    configurable: true,
    get: function (this: TransformRecord) {
      return this._ay;
    },
    set: function (this: TransformRecord, value: unknown) {
      this._ay = angleValue(value);
    },
  });
  Object.defineProperty(CSSPerspective.prototype, 'length', {
    configurable: true,
    get: function (this: TransformRecord) {
      return this._length;
    },
    set: function (this: TransformRecord, value: unknown) {
      this._length = perspectiveLength(value);
    },
  });
}

function matrixFromValues(values: number[], is2D: boolean): MatrixRecord {
  var matrix = new DOMMatrix(values);
  (matrix as MatrixRecord)._is2D = is2D;
  return matrix;
}

function installComponentMatrices(): void {
  var proto = CSSTransformComponent.prototype as Record<string, unknown>;
  Object.defineProperty(CSSTranslate.prototype, 'toMatrix', {
    configurable: true,
    writable: true,
    value: function (this: TransformRecord) {
      var x = lengthPx(this._x);
      var y = lengthPx(this._y);
      var z = this.is2D ? 0 : lengthPx(this._z);
      var m = makeIdentity();
      m[12] = x;
      m[13] = y;
      m[14] = z;
      return matrixFromValues(m, this.is2D);
    },
  });
  Object.defineProperty(CSSScale.prototype, 'toMatrix', {
    configurable: true,
    writable: true,
    value: function (this: TransformRecord) {
      var x = numericToUnit(this._x, 'number');
      var y = numericToUnit(this._y, 'number');
      var z = this.is2D ? 1 : numericToUnit(this._z, 'number');
      var m = makeIdentity();
      m[0] = x;
      m[5] = y;
      m[10] = z;
      return matrixFromValues(m, this.is2D);
    },
  });
  Object.defineProperty(CSSRotate.prototype, 'toMatrix', {
    configurable: true,
    writable: true,
    value: function (this: TransformRecord) {
      var degrees = angleDegrees(this._angle);
      if (this.is2D) {
        var rotation = new DOMMatrix();
        (rotation as unknown as { rotateSelf: (a: number) => MatrixRecord }).rotateSelf(degrees);
        return rotation;
      }
      var x = numericToUnit(this._x, 'number');
      var y = numericToUnit(this._y, 'number');
      var z = numericToUnit(this._z, 'number');
      var result = new DOMMatrix();
      (
        result as unknown as {
          rotateAxisAngleSelf: (x: number, y: number, z: number, a: number) => MatrixRecord;
        }
      ).rotateAxisAngleSelf(x, y, z, degrees);
      return result;
    },
  });
  Object.defineProperty(CSSSkew.prototype, 'toMatrix', {
    configurable: true,
    writable: true,
    value: function (this: TransformRecord) {
      var ax = Math.tan(angleRadians(this._ax));
      var ay = Math.tan(angleRadians(this._ay));
      var m = makeIdentity();
      m[1] = ay;
      m[4] = ax;
      return matrixFromValues(m, true);
    },
  });
  Object.defineProperty(CSSSkewX.prototype, 'toMatrix', {
    configurable: true,
    writable: true,
    value: function (this: TransformRecord) {
      var m = makeIdentity();
      m[4] = Math.tan(angleRadians(this._ax));
      return matrixFromValues(m, true);
    },
  });
  Object.defineProperty(CSSSkewY.prototype, 'toMatrix', {
    configurable: true,
    writable: true,
    value: function (this: TransformRecord) {
      var m = makeIdentity();
      m[1] = Math.tan(angleRadians(this._ay));
      return matrixFromValues(m, true);
    },
  });
  Object.defineProperty(CSSPerspective.prototype, 'toMatrix', {
    configurable: true,
    writable: true,
    value: function (this: TransformRecord) {
      var m = makeIdentity();
      if (this._length instanceof CSSKeywordValue && this._length.value === 'none') {
        return matrixFromValues(m, false);
      }
      var length = lengthPx(this._length);
      m[11] = -1 / Math.max(1, length);
      return matrixFromValues(m, false);
    },
  });
  Object.defineProperty(CSSMatrixComponent.prototype, 'toMatrix', {
    configurable: true,
    writable: true,
    value: function (this: TransformRecord) {
      var source = (this._matrix || new DOMMatrix())._m!;
      if (this.is2D) {
        var flat = [
          source[0],
          source[1],
          0,
          0,
          source[4],
          source[5],
          0,
          0,
          0,
          0,
          1,
          0,
          source[12],
          source[13],
          0,
          1,
        ];
        return matrixFromValues(flat, true);
      }
      return new DOMMatrix(this._matrix);
    },
  });
  Object.defineProperty(CSSMatrixComponent.prototype, 'toString', {
    configurable: true,
    writable: true,
    value: function (this: TransformRecord) {
      var source = (this._matrix || new DOMMatrix())._m!;
      if (this.is2D) {
        return (
          'matrix(' +
          [source[0], source[1], source[4], source[5], source[12], source[13]].join(', ') +
          ')'
        );
      }
      return 'matrix3d(' + source.join(', ') + ')';
    },
  });
}

function isTransformComponent(value: unknown): boolean {
  return (
    value instanceof CSSTranslate ||
    value instanceof CSSScale ||
    value instanceof CSSRotate ||
    value instanceof CSSSkew ||
    value instanceof CSSSkewX ||
    value instanceof CSSSkewY ||
    value instanceof CSSPerspective ||
    value instanceof CSSMatrixComponent
  );
}

export function CSSTransformValue(this: TransformRecord, values: unknown) {
  if (!(this instanceof CSSTransformValue)) {
    throw new TypeError("Failed to construct 'CSSTransformValue': Please use the 'new' operator.");
  }
  if (!Array.isArray(values) || values.length === 0) {
    throw new TypeError('CSSTransformValue requires a non-empty array of components.');
  }
  var items: unknown[] = [];
  for (var index = 0; index < values.length; index++) {
    var value = values[index];
    if (!isTransformComponent(value)) {
      throw new TypeError('The array contains a value that is not a CSSTransformComponent.');
    }
    items.push(value);
  }
  this._items = items;
  var target = this;
  return new Proxy(this, {
    get: function (object: TransformRecord, key: PropertyKey, receiver: unknown) {
      if (typeof key === 'string' && /^(?:0|[1-9][0-9]*)$/.test(key)) {
        return object._items![Number(key)];
      }
      if (key === 'length') return object._items!.length;
      if (key === Symbol.iterator) {
        return function () {
          return object._items![Symbol.iterator]();
        };
      }
      if (key === 'toMatrix') {
        return function () {
          var result = new DOMMatrix();
          for (var at = 0; at < object._items!.length; at++) {
            var component = object._items![at] as {
              toMatrix: () => MatrixRecord;
            };
            (result as unknown as { multiplySelf: (m: unknown) => MatrixRecord }).multiplySelf(
              component.toMatrix(),
            );
          }
          return result;
        };
      }
      return Reflect.get(object, key, object);
    },
    set: function (object: TransformRecord, key: PropertyKey, value: unknown) {
      if (typeof key === 'string' && /^(?:0|[1-9][0-9]*)$/.test(key)) {
        if (!isTransformComponent(value)) return false;
        var position = Number(key);
        if (position >= object._items!.length) object._items!.push(value);
        else object._items![position] = value;
        return true;
      }
      if (key === 'is2D') return false;
      return Reflect.set(object, key, value, object);
    },
  });
}

export function installTypedOmTransform(): void {
  defineDomMatrixClasses();
  Object.setPrototypeOf(CSSTransformComponent.prototype, CSSStyleValue.prototype);
  Object.setPrototypeOf(CSSTransformValue.prototype, CSSStyleValue.prototype);
  for (var ctor of [
    CSSTranslate,
    CSSScale,
    CSSRotate,
    CSSSkew,
    CSSSkewX,
    CSSSkewY,
    CSSPerspective,
    CSSMatrixComponent,
  ]) {
    makeComponentProto(ctor);
  }
  setComponentIs2D(CSSTranslate.prototype, 'readwrite');
  setComponentIs2D(CSSScale.prototype, 'readwrite');
  setComponentIs2D(CSSRotate.prototype, 'readwrite');
  setComponentIs2D(CSSSkew.prototype, 'always-true');
  setComponentIs2D(CSSSkewX.prototype, 'always-true');
  setComponentIs2D(CSSSkewY.prototype, 'always-true');
  setComponentIs2D(CSSPerspective.prototype, 'always-false');
  setComponentIs2D(CSSMatrixComponent.prototype, 'readwrite');
  Object.defineProperty(CSSTransformValue.prototype, 'is2D', {
    configurable: true,
    get: function (this: TransformRecord) {
      for (var index = 0; index < (this._items || []).length; index++) {
        var item = this._items![index] as { is2D?: unknown };
        if (item.is2D !== true) return false;
      }
      return true;
    },
  });
  Object.defineProperty(CSSTransformComponent.prototype, Symbol.toStringTag, {
    value: 'CSSTransformComponent',
    configurable: true,
  });
  Object.defineProperty(CSSTransformValue.prototype, Symbol.toStringTag, {
    value: 'CSSTransformValue',
    configurable: true,
  });
  defineMatrixComponentAccessors();
  installComponentMatrices();
  Object.assign(globalThis, {
    CSSTransformComponent,
    CSSTransformValue,
    CSSTranslate,
    CSSScale,
    CSSRotate,
    CSSSkew,
    CSSSkewX,
    CSSSkewY,
    CSSPerspective,
    CSSMatrixComponent,
  });
}
