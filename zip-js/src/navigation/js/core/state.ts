// Shared mutable state of the Navigation API domain.
//
// The state lives in one object so the modules can read and write it without
// a global property. The WeakMap of entry records and the internal creation
// token sit here too.

import type {
  NavActiveIntercept,
  NavLocationObject,
  NavigationRecord,
  ScrollAnchor,
} from './types';
import type { NavigationHistoryEntry } from './entry';
import type { NavigateEvent } from './navigate-event';
import type { NavigationTransition } from './transitions';
import type { Navigation } from './navigation';
import { uuid } from './url';

// The token that only the domain holds; an entry cannot be built without it.
export const INTERNAL = Symbol('NavigationHistoryEntry');

// The state of each history entry, kept off the object so no script reads it.
export const RECORDS = new WeakMap<object, NavigationRecord>();

// The mutable state shared by the modules of this domain.
export const S = {
  scrollX: 0,
  scrollY: 0,
  scrollAnchor: null as ScrollAnchor | null,
  scrollGeneration: 0,
  targetFragment: null as string | null,
  entries: [] as NavigationHistoryEntry[],
  current: 0,
  currentDocumentId: uuid(),
  activeIntercept: null as NavActiveIntercept | null,
  navigationGeneration: 0,
  activationState: null as unknown,
  activationInitialized: false,
  enforcingHistoryLimit: false,
  transitionState: null as NavigationTransition | null,
  currentNavigateEvent: null as NavigateEvent | null,
  instance: null as unknown as Navigation,
  LOCATION: null as NavLocationObject | null,
  existingLocation: null as Location | null,
  locationDescriptor: undefined as PropertyDescriptor | null | undefined,
};
