// Entry point of the animations bundle. The bundle is one IIFE script that the
// Rust module embeds with `include_str!`.

import { host as zipHost } from 'zip:host';
import { installAnimHook } from '../style-hook';
import { TRANSITIONS, WA, attributeOrInline, inlineMap } from './state';
import { parseEasing, parseTime } from './timing';
import {
  addValues,
  formatColorValue,
  formatNumber,
  interpolateValues,
  parseColorValue,
  parseNumericList,
  parseNumericValue,
  splitList,
  toPxToken,
} from './values';
import { cssKeyframesFor, expandAnimationShorthand, stylesheetAnimationMap } from './keyframes';
import { installCssEvents } from './css-events';
import {
  animationCacheKey,
  animatedPropertyNames,
  defineAnimationAccessors,
  installAnimate,
} from './web-animations';
import { animatedValue } from './svg-hook';

installAnimHook(
  inlineMap,
  stylesheetAnimationMap,
  expandAnimationShorthand,
  cssKeyframesFor,
  WA,
  TRANSITIONS,
);

(zipHost as unknown as { __zipSvgAnimatedValue: unknown }).__zipSvgAnimatedValue = animatedValue;
(zipHost as unknown as { __zipAnimationCacheKey: unknown }).__zipAnimationCacheKey =
  animationCacheKey;
(zipHost as unknown as { __zipAnimatedPropertyNames: unknown }).__zipAnimatedPropertyNames =
  animatedPropertyNames;

(zipHost as unknown as { __zipAnimationHelpers: unknown }).__zipAnimationHelpers = {
  parseColorValue: parseColorValue,
  formatColorValue: formatColorValue,
  parseNumericValue: parseNumericValue,
  parseNumericList: parseNumericList,
  interpolateValues: interpolateValues,
  addValues: addValues,
  parseTime: parseTime,
  parseEasing: parseEasing,
  formatNumber: formatNumber,
  splitList: splitList,
  toPxToken: toPxToken,
  inlineMap: inlineMap,
  attributeOrInline: attributeOrInline,
};

defineAnimationAccessors();
installAnimate();
installCssEvents();
