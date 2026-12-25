import { domError } from './canvas-state';
import { ImageBitmap, OffscreenCanvas } from './canvases';
import { matInverse, matMultiply } from './color-input';
import { matrixFromValue } from './filter-layer';
import { cloneStructuredValue, initMatrix } from './style-shims';
import type { MatrixCtor, MatrixValues } from './style-shims';

export function installPolyfillsOne(): void {
  if (typeof globalThis.structuredClone !== 'function') {
    (globalThis as unknown as Record<string, unknown>)['structuredClone'] =
      function structuredClone(value: unknown, options?: { transfer?: unknown } | null) {
        var transferSet = new Set();
        if (options !== undefined && options !== null && options.transfer !== undefined) {
          var list = options.transfer;
          if (list !== null && typeof list === 'object') {
            for (var i = 0; i < (list as ArrayLike<unknown>).length; i++) {
              var item = (list as ArrayLike<unknown>)[i]!;
              if (transferSet.has(item)) {
                throw domError('DataCloneError', 'the transfer list holds a duplicate value');
              }
              if (
                !(item instanceof OffscreenCanvas) &&
                !(item instanceof ImageBitmap) &&
                !(item instanceof ArrayBuffer)
              ) {
                throw domError('DataCloneError', 'the value is not transferable');
              }
              transferSet.add(item);
            }
          }
        }
        var result = cloneStructuredValue(value, new Map(), transferSet);
        transferSet.forEach(function (item) {
          if (
            item instanceof ArrayBuffer &&
            !((item as unknown as { __zipDetached?: unknown }).__zipDetached === true)
          ) {
            if (typeof item.transfer === 'function') {
              try {
                item.transfer(0);
                return;
              } catch (error) {}
            }
            try {
              Object.defineProperty(item, '__zipDetached', {
                value: true,
                configurable: true,
              });
              Object.defineProperty(item, 'byteLength', {
                value: 0,
                configurable: true,
              });
            } catch (error) {}
          }
        });
        return result;
      };
  }

  if (typeof globalThis.DOMMatrix !== 'function') {
    function DOMMatrix(this: MatrixValues, init: unknown) {
      if (!(this instanceof DOMMatrix)) {
        throw new TypeError("Failed to construct 'DOMMatrix': use new");
      }
      var m = [1, 0, 0, 1, 0, 0];
      if (init !== undefined) m = initMatrix(init);
      this.a = m[0]!;
      this.b = m[1]!;
      this.c = m[2]!;
      this.d = m[3]!;
      this.e = m[4]!;
      this.f = m[5]!;
      this.m11 = m[0]!;
      this.m12 = m[1]!;
      this.m21 = m[2]!;
      this.m22 = m[3]!;
      this.m41 = m[4]!;
      this.m42 = m[5]!;
      this.m13 = 0;
      this.m14 = 0;
      this.m23 = 0;
      this.m24 = 0;
      this.m31 = 0;
      this.m32 = 0;
      this.m33 = 1;
      this.m34 = 0;
      this.m43 = 0;
      this.m44 = 1;
      this.is2D = true;
      this.isIdentity =
        m[0]! === 1 && m[1]! === 0 && m[2]! === 0 && m[3]! === 1 && m[4]! === 0 && m[5]! === 0;
    }
    (DOMMatrix as unknown as Record<string, unknown>)['fromMatrix'] = function (other: unknown) {
      return new (DOMMatrix as unknown as MatrixCtor)(other);
    };
    (DOMMatrix as unknown as Record<string, unknown>)['fromFloat32Array'] = function (
      array: ArrayLike<number>,
    ) {
      return new (DOMMatrix as unknown as MatrixCtor)([
        array[0]!,
        array[1]!,
        array[2]!,
        array[3]!,
        array[4]!,
        array[5]!,
      ]);
    };
    (DOMMatrix as unknown as Record<string, unknown>)['fromFloat64Array'] = function (
      array: ArrayLike<number>,
    ) {
      return new (DOMMatrix as unknown as MatrixCtor)([
        array[0]!,
        array[1]!,
        array[2]!,
        array[3]!,
        array[4]!,
        array[5]!,
      ]);
    };
    (DOMMatrix.prototype as unknown as Record<string, unknown>)['toFloat32Array'] = function (
      this: MatrixValues,
    ) {
      return new Float32Array([this.a, this.b, this.c, this.d, this.e, this.f]);
    };
    (DOMMatrix.prototype as unknown as Record<string, unknown>)['toFloat64Array'] = function (
      this: MatrixValues,
    ) {
      return new Float64Array([this.a, this.b, this.c, this.d, this.e, this.f]);
    };
    (DOMMatrix.prototype as unknown as Record<string, unknown>)['toJSON'] = function (
      this: MatrixValues,
    ) {
      return { a: this.a, b: this.b, c: this.c, d: this.d, e: this.e, f: this.f };
    };
    (DOMMatrix.prototype as unknown as Record<string, unknown>)['translate'] = function (
      this: MatrixValues,
      x: unknown,
      y: unknown,
    ) {
      return new (DOMMatrix as unknown as MatrixCtor)(
        matMultiply(
          [this.a, this.b, this.c, this.d, this.e, this.f],
          [1, 0, 0, 1, Number(x) || 0, Number(y) || 0],
        ),
      );
    };
    (DOMMatrix.prototype as unknown as Record<string, unknown>)['scale'] = function (
      this: MatrixValues,
      x: unknown,
      y: unknown,
    ) {
      var sx = Number(x),
        sy = y === undefined ? sx : Number(y);
      return new (DOMMatrix as unknown as MatrixCtor)(
        matMultiply([this.a, this.b, this.c, this.d, this.e, this.f], [sx, 0, 0, sy, 0, 0]),
      );
    };
    (DOMMatrix.prototype as unknown as Record<string, unknown>)['inverse'] = function (
      this: MatrixValues,
    ) {
      var inverse = matInverse([this.a, this.b, this.c, this.d, this.e, this.f]);
      if (inverse === null) return new (DOMMatrix as unknown as MatrixCtor)([0, 0, 0, 0, 0, 0]);
      return new (DOMMatrix as unknown as MatrixCtor)(inverse);
    };
    (DOMMatrix.prototype as unknown as Record<string, unknown>)['multiply'] = function (
      this: MatrixValues,
      other: unknown,
    ) {
      var m = matrixFromValue(other);
      return new (DOMMatrix as unknown as MatrixCtor)(
        matMultiply([this.a, this.b, this.c, this.d, this.e, this.f], m),
      );
    };
    (DOMMatrix.prototype as unknown as Record<string, unknown>)['rotate'] = function (
      this: MatrixValues,
      angle: unknown,
      originX: unknown,
      originY: unknown,
    ) {
      var radians = ((Number(angle) || 0) * Math.PI) / 180;
      var cos = Math.cos(radians),
        sin = Math.sin(radians);
      var rotation = [cos, sin, -sin, cos, 0, 0];
      if (originX !== undefined || originY !== undefined) {
        var cx = Number(originX) || 0,
          cy = Number(originY) || 0;
        rotation = matMultiply([1, 0, 0, 1, cx, cy], matMultiply(rotation, [1, 0, 0, 1, -cx, -cy]));
      }
      return new (DOMMatrix as unknown as MatrixCtor)(
        matMultiply([this.a, this.b, this.c, this.d, this.e, this.f], rotation),
      );
    };
    (DOMMatrix.prototype as unknown as Record<string, unknown>)['skewX'] = function (
      this: MatrixValues,
      angle: unknown,
    ) {
      return new (DOMMatrix as unknown as MatrixCtor)(
        matMultiply(
          [this.a, this.b, this.c, this.d, this.e, this.f],
          [1, 0, Math.tan(((Number(angle) || 0) * Math.PI) / 180), 1, 0, 0],
        ),
      );
    };
    (DOMMatrix.prototype as unknown as Record<string, unknown>)['skewY'] = function (
      this: MatrixValues,
      angle: unknown,
    ) {
      return new (DOMMatrix as unknown as MatrixCtor)(
        matMultiply(
          [this.a, this.b, this.c, this.d, this.e, this.f],
          [1, Math.tan(((Number(angle) || 0) * Math.PI) / 180), 0, 1, 0, 0],
        ),
      );
    };
    Object.defineProperty(DOMMatrix, 'prototype', {
      writable: false,
      enumerable: false,
      configurable: false,
    });
    (globalThis as unknown as Record<string, unknown>)['DOMMatrix'] = DOMMatrix;
  }

  if (typeof globalThis.DOMMatrixReadOnly !== 'function') {
    function DOMMatrixReadOnly(this: MatrixValues, init: unknown) {
      if (!(this instanceof DOMMatrixReadOnly)) {
        throw new TypeError("Failed to construct 'DOMMatrixReadOnly': use new");
      }
      var m = [1, 0, 0, 1, 0, 0];
      if (init !== undefined) m = initMatrix(init);
      this.a = m[0]!;
      this.b = m[1]!;
      this.c = m[2]!;
      this.d = m[3]!;
      this.e = m[4]!;
      this.f = m[5]!;
      this.m11 = m[0]!;
      this.m12 = m[1]!;
      this.m21 = m[2]!;
      this.m22 = m[3]!;
      this.m41 = m[4]!;
      this.m42 = m[5]!;
      this.m13 = 0;
      this.m14 = 0;
      this.m23 = 0;
      this.m24 = 0;
      this.m31 = 0;
      this.m32 = 0;
      this.m33 = 1;
      this.m34 = 0;
      this.m43 = 0;
      this.m44 = 1;
      this.is2D = true;
      this.isIdentity =
        m[0]! === 1 && m[1]! === 0 && m[2]! === 0 && m[3]! === 1 && m[4]! === 0 && m[5]! === 0;
    }
    (DOMMatrixReadOnly as unknown as Record<string, unknown>)['fromMatrix'] = function (
      other: unknown,
    ) {
      return new (DOMMatrixReadOnly as unknown as MatrixCtor)(other);
    };
    (DOMMatrixReadOnly as unknown as Record<string, unknown>)['fromFloat32Array'] = function (
      array: unknown,
    ) {
      return new (DOMMatrixReadOnly as unknown as MatrixCtor)(array);
    };
    (DOMMatrixReadOnly as unknown as Record<string, unknown>)['fromFloat64Array'] = function (
      array: unknown,
    ) {
      return new (DOMMatrixReadOnly as unknown as MatrixCtor)(array);
    };
    (DOMMatrixReadOnly.prototype as unknown as Record<string, unknown>)['toFloat32Array'] =
      function (this: MatrixValues) {
        return new Float32Array([this.a, this.b, this.c, this.d, this.e, this.f]);
      };
    (DOMMatrixReadOnly.prototype as unknown as Record<string, unknown>)['toFloat64Array'] =
      function (this: MatrixValues) {
        return new Float64Array([this.a, this.b, this.c, this.d, this.e, this.f]);
      };
    (DOMMatrixReadOnly.prototype as unknown as Record<string, unknown>)['toJSON'] = function (
      this: MatrixValues,
    ) {
      return { a: this.a, b: this.b, c: this.c, d: this.d, e: this.e, f: this.f };
    };
    (DOMMatrixReadOnly.prototype as unknown as Record<string, unknown>)['toString'] = function (
      this: MatrixValues,
    ) {
      return 'matrix(' + [this.a, this.b, this.c, this.d, this.e, this.f].join(', ') + ')';
    };
    (globalThis as unknown as Record<string, unknown>)['DOMMatrixReadOnly'] = DOMMatrixReadOnly;
    if (typeof globalThis.DOMMatrix === 'function') {
      (globalThis.DOMMatrix.prototype as unknown as Record<string, unknown>)['toString'] = (
        DOMMatrixReadOnly.prototype as unknown as Record<string, unknown>
      )['toString'];
    }
  }
}
