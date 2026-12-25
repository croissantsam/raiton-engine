// The `<meta name="viewport">` parser for the realm.
//
// It reads the keys the WPT `css/css-device-adapt` cases use: `width`,
// `height`, `initial-scale`, `minimum-scale`, `maximum-scale` and
// `user-scalable`. The realm uses the clamped initial scale for
// `visualViewport.scale`; `zip-layout` keeps its own width reader for media
// queries.

export type MetaViewport = {
  width: number | 'device-width' | null;
  height: number | 'device-height' | null;
  initialScale: number | null;
  minimumScale: number | null;
  maximumScale: number | null;
  userScalable: boolean | null;
};

var POSITIVE_NUMBER = /^(?:\d+(?:\.\d*)?|\.\d+)$/;

function positiveNumber(text: string): number | null {
  if (!POSITIVE_NUMBER.test(text)) return null;
  var value = Number(text);
  return value > 0 && isFinite(value) ? value : null;
}

function dimension<K extends 'device-width' | 'device-height'>(
  text: string,
  deviceKeyword: K,
): number | K | null {
  if (text === deviceKeyword) return deviceKeyword;
  return positiveNumber(text);
}

export function parseMetaViewport(content: string): MetaViewport {
  var parsed: MetaViewport = {
    width: null,
    height: null,
    initialScale: null,
    minimumScale: null,
    maximumScale: null,
    userScalable: null,
  };
  var parts = content.split(/[,;]/);
  for (var index = 0; index < parts.length; index += 1) {
    var part = parts[index]!.trim();
    var equals = part.indexOf('=');
    if (equals < 0) continue;
    var key = part.slice(0, equals).trim().toLowerCase();
    var value = part
      .slice(equals + 1)
      .trim()
      .toLowerCase();
    if (key === 'width') {
      parsed.width = dimension(value, 'device-width');
    } else if (key === 'height') {
      parsed.height = dimension(value, 'device-height');
    } else if (key === 'initial-scale') {
      parsed.initialScale = positiveNumber(value);
    } else if (key === 'minimum-scale') {
      parsed.minimumScale = positiveNumber(value);
    } else if (key === 'maximum-scale') {
      parsed.maximumScale = positiveNumber(value);
    } else if (key === 'user-scalable') {
      if (value === 'no' || value === '0') parsed.userScalable = false;
      else if (value === 'yes' || value === '1') parsed.userScalable = true;
    }
  }
  return parsed;
}

// The initial scale of a page, clamped into `[minimum-scale, maximum-scale]`.
// With no `initial-scale`, a numeric `width` or `height` sets it from the
// device size; otherwise it is 1.
export function initialScaleOf(
  parsed: MetaViewport,
  deviceWidth: number,
  deviceHeight: number,
): number {
  var scale = parsed.initialScale;
  if (scale === null) {
    if (typeof parsed.width === 'number') scale = deviceWidth / parsed.width;
    else if (typeof parsed.height === 'number') scale = deviceHeight / parsed.height;
    else scale = 1;
  }
  if (parsed.minimumScale !== null && scale < parsed.minimumScale) scale = parsed.minimumScale;
  if (parsed.maximumScale !== null && scale > parsed.maximumScale) scale = parsed.maximumScale;
  return scale > 0 && isFinite(scale) ? scale : 1;
}
