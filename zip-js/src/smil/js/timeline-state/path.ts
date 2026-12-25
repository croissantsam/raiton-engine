// ----- Path data interpolation -----------------------------------------

export interface PathSegment {
  command: string;
  upper: string;
  rel: boolean;
  x: number;
  y: number;
  fromX: number;
  fromY: number;
  params: number[];
  qx: number;
  qy: number;
  cx1: number;
  cy1: number;
  cx2: number;
  cy2: number;
}
export interface ParsedPath {
  segments: PathSegment[];
  empty: boolean;
}

export var PATH_TOKEN = /[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?/g;

export function parsePathSegments(text: string | null): ParsedPath | null {
  if (text === null || text === undefined) return null;
  var source = String(text).trim();
  if (source === '') return { segments: [], empty: true };
  var index = 0;
  var command = '';
  var segments = [];
  var currentX = 0,
    currentY = 0;
  var startX = 0,
    startY = 0;
  var lastControlX = 0,
    lastControlY = 0;
  var lastType = '';
  function skip(): void {
    while (index < source.length && /[\s,]/.test(source.charAt(index))) index++;
  }
  function readNumber(): number | null {
    skip();
    var match = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?/.exec(source.slice(index));
    if (match === null) return null;
    index += match[0].length;
    return Number(match[0]);
  }
  function readFlag(): number | null {
    skip();
    var ch = source.charAt(index);
    if (ch === '0' || ch === '1') {
      index++;
      return Number(ch);
    }
    return null;
  }
  var count = 0;
  while (index < source.length) {
    skip();
    if (index >= source.length) break;
    var ch = source.charAt(index);
    if (/[a-zA-Z]/.test(ch)) {
      command = ch;
      index++;
    } else if (command === '') {
      return null;
    } else if (command === 'M') {
      command = 'L';
    } else if (command === 'm') {
      command = 'l';
    }
    var relative = command === command.toLowerCase();
    var upper = command.toUpperCase();
    var seg = { command: command, upper: upper } as PathSegment;
    if (upper === 'Z') {
      seg.x = startX;
      seg.y = startY;
      seg.rel = relative;
      currentX = startX;
      currentY = startY;
      segments.push(seg);
      lastType = 'Z';
      command = '';
      count++;
      continue;
    }
    if (upper === 'H') {
      var x = readNumber();
      if (x === null) return null;
      var absX = relative ? currentX + x : x;
      seg.params = [absX];
      seg.fromX = currentX;
      seg.fromY = currentY;
      seg.x = absX;
      seg.y = currentY;
      seg.rel = relative;
      segments.push(seg);
      currentX = absX;
      lastType = 'H';
      count++;
      continue;
    }
    if (upper === 'V') {
      var y = readNumber();
      if (y === null) return null;
      var absY = relative ? currentY + y : y;
      seg.params = [absY];
      seg.fromX = currentX;
      seg.fromY = currentY;
      seg.x = currentX;
      seg.y = absY;
      seg.rel = relative;
      segments.push(seg);
      currentY = absY;
      lastType = 'V';
      count++;
      continue;
    }
    if (upper === 'M' || upper === 'L' || upper === 'T') {
      var px = readNumber(),
        py = readNumber();
      if (px === null || py === null) return null;
      var ax = relative ? currentX + px : px;
      var ay = relative ? currentY + py : py;
      seg.params = [ax, ay];
      seg.fromX = currentX;
      seg.fromY = currentY;
      seg.x = ax;
      seg.y = ay;
      seg.rel = relative;
      if (upper === 'M') {
        startX = ax;
        startY = ay;
      }
      if (upper === 'T' && lastType === 'Q') {
        seg.qx =
          2 * currentX - (segments.length > 0 ? segments[segments.length - 1]!.qx : currentX);
        seg.qy =
          2 * currentY - (segments.length > 0 ? segments[segments.length - 1]!.qy : currentY);
      } else if (upper === 'T') {
        seg.qx = currentX;
        seg.qy = currentY;
      }
      segments.push(seg);
      currentX = ax;
      currentY = ay;
      lastType = upper;
      count++;
      continue;
    }
    if (upper === 'C' || upper === 'S' || upper === 'Q') {
      var p1x, p1y, p2x, p2y, endx, endy;
      if (upper === 'Q') {
        p1x = readNumber();
        p1y = readNumber();
        endx = readNumber();
        endy = readNumber();
        if (p1x === null || p1y === null || endx === null || endy === null) return null;
        if (relative) {
          p1x += currentX;
          p1y += currentY;
          endx += currentX;
          endy += currentY;
        }
        seg.params = [p1x, p1y, endx, endy];
        seg.qx = p1x;
        seg.qy = p1y;
        seg.x = endx;
        seg.y = endy;
      } else if (upper === 'S') {
        p2x = readNumber();
        p2y = readNumber();
        endx = readNumber();
        endy = readNumber();
        if (p2x === null || p2y === null || endx === null || endy === null) return null;
        if (relative) {
          p2x += currentX;
          p2y += currentY;
          endx += currentX;
          endy += currentY;
        }
        if (lastType === 'C' || lastType === 'S') {
          var previous = segments[segments.length - 1]!;
          p1x = 2 * currentX - previous.cx2;
          p1y = 2 * currentY - previous.cy2;
        } else {
          p1x = currentX;
          p1y = currentY;
        }
        seg.params = [p1x, p1y, p2x, p2y, endx, endy];
        seg.cx1 = p1x;
        seg.cy1 = p1y;
        seg.cx2 = p2x;
        seg.cy2 = p2y;
        seg.x = endx;
        seg.y = endy;
      } else {
        p1x = readNumber();
        p1y = readNumber();
        p2x = readNumber();
        p2y = readNumber();
        endx = readNumber();
        endy = readNumber();
        if (
          p1x === null ||
          p1y === null ||
          p2x === null ||
          p2y === null ||
          endx === null ||
          endy === null
        )
          return null;
        if (relative) {
          p1x += currentX;
          p1y += currentY;
          p2x += currentX;
          p2y += currentY;
          endx += currentX;
          endy += currentY;
        }
        seg.params = [p1x, p1y, p2x, p2y, endx, endy];
        seg.cx1 = p1x;
        seg.cy1 = p1y;
        seg.cx2 = p2x;
        seg.cy2 = p2y;
        seg.x = endx;
        seg.y = endy;
      }
      seg.fromX = currentX;
      seg.fromY = currentY;
      seg.rel = relative;
      segments.push(seg);
      currentX = seg.x;
      currentY = seg.y;
      lastType = upper;
      count++;
      continue;
    }
    if (upper === 'A') {
      var rx = readNumber(),
        ry = readNumber(),
        angle = readNumber();
      var large = readFlag(),
        sweep = readFlag();
      var ax2 = readNumber(),
        ay2 = readNumber();
      if (
        rx === null ||
        ry === null ||
        angle === null ||
        large === null ||
        sweep === null ||
        ax2 === null ||
        ay2 === null
      )
        return null;
      var end2x = relative ? currentX + ax2 : ax2;
      var end2y = relative ? currentY + ay2 : ay2;
      seg.params = [rx, ry, angle, large, sweep, end2x, end2y];
      seg.fromX = currentX;
      seg.fromY = currentY;
      seg.x = end2x;
      seg.y = end2y;
      seg.rel = relative;
      segments.push(seg);
      currentX = end2x;
      currentY = end2y;
      lastType = 'A';
      count++;
      continue;
    }
    return null;
  }
  return { segments: segments, empty: false };
}
