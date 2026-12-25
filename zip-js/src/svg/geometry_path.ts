// Path data geometry: fill boxes, segments, marker positions and command lists.
// The helpers are installed on zip:host for the SVG geometry modules.

import { host as zipHost } from 'zip:host';
import { arcCubics } from './path-arcs';
import { absolutePathString, pathVertices, specifiedPathString } from './path-format';
import { pathGeometry } from './path-parse';
import { lineGeometry, polyGeometry } from './path-shapes';

zipHost.__zipSvgPathSpecifiedString = specifiedPathString;
zipHost.__zipSvgArcCubics = arcCubics as unknown as (...args: unknown[]) => unknown;
zipHost.__zipSvgPathVertices = pathVertices;
zipHost.__zipSvgPathAbsoluteString = absolutePathString;
zipHost.__zipSvgPathGeometry = pathGeometry;
zipHost.__zipSvgLineGeometry = lineGeometry as unknown as (...args: unknown[]) => unknown;
zipHost.__zipSvgPolyGeometry = polyGeometry as unknown as (...args: unknown[]) => unknown;
