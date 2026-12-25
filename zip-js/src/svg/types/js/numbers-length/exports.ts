import { host as zipHost } from 'zip:host';
import { formatNumber, interfaceNamed, parseInteger, parseNumber } from './helpers.ts';
import { makeLength, makeNumber, parseLength } from './number-length.ts';
import { angleState, angleText, makeAngle, makePoint, makeRect } from './angle-rect-point.ts';
import { makeMatrix, makeTransform, matrixState } from './matrix-transform.ts';
import { SVGAnimatedInteger, SVGAnimatedNumber } from './animated.ts';
import type { AngleState } from './number-length.ts';

// Expose the factories for the list and element modules.
(zipHost as unknown as Record<string, unknown>)['__zipSvgInterfaceNamed'] = interfaceNamed;
(zipHost as unknown as Record<string, unknown>)['__zipSvgParseNumber'] = parseNumber;
(zipHost as unknown as Record<string, unknown>)['__zipSvgParseInteger'] = parseInteger;
(zipHost as unknown as Record<string, unknown>)['__zipSvgParseLength'] = parseLength;
(zipHost as unknown as Record<string, unknown>)['__zipSvgFormatNumber'] = formatNumber;
(zipHost as unknown as Record<string, unknown>)['__zipSvgAnimatedNumberPrototype'] =
  SVGAnimatedNumber.prototype;
(zipHost as unknown as Record<string, unknown>)['__zipSvgAnimatedIntegerPrototype'] =
  SVGAnimatedInteger.prototype;
(zipHost as unknown as Record<string, unknown>)['__zipSvgAngleRead'] = function (object: object) {
  var state = angleState(object);
  return { unitType: state.unitType, valueInSpecifiedUnits: state.valueInSpecifiedUnits };
};
(zipHost as unknown as Record<string, unknown>)['__zipSvgAngleText'] = function (raw: unknown) {
  return angleText(raw as AngleState);
};
(zipHost as unknown as Record<string, unknown>)['__zipSvgMakeLength'] = makeLength;
(zipHost as unknown as Record<string, unknown>)['__zipSvgMakeNumber'] = makeNumber;
(zipHost as unknown as Record<string, unknown>)['__zipSvgMakeAngle'] = makeAngle;
(zipHost as unknown as Record<string, unknown>)['__zipSvgMakeRect'] = makeRect;
(zipHost as unknown as Record<string, unknown>)['__zipSvgMakePoint'] = makePoint;
(zipHost as unknown as Record<string, unknown>)['__zipSvgMakeMatrix'] = makeMatrix;
(zipHost as unknown as Record<string, unknown>)['__zipSvgMakeTransform'] = function (
  matrix: object | null | undefined,
) {
  var object = makeTransform();
  if (matrix !== undefined && matrix !== null) {
    var values = matrixState(matrix);
    zipHost.__zipSvgTransformWriteRaw(object, {
      type: 1,
      angle: 0,
      a: values.a,
      b: values.b,
      c: values.c,
      d: values.d,
      e: values.e,
      f: values.f,
    });
  }
  return object;
};
