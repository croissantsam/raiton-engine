// The Animation class, Element.animate and getAnimations.

import { Animation } from './animation-class';
import { defineAnimationProperties } from './animation-properties';
import { defineAnimationMethods } from './animation-methods';
import { defineAnimationEvents } from './animation-events';

defineAnimationProperties();
defineAnimationMethods();
defineAnimationEvents();

export type { AnimationInternal } from './animation-types';
export { Animation, allAnimations } from './animation-class';
export { installAnimations } from './animation-install';
