// Shadow tree core entry: installs the attach, slot, element and internals
// surfaces in the realm.
import { host as zipHost } from 'zip:host';
import { ShadowRoot } from './state';
import { installAttach } from './attach';
import { installSlots } from './slots';
import { installSlotted } from './slotted';
import { installElementHooks } from './element';
import { ElementInternals, installInternals } from './internals';

(function () {
  'use strict';

  if ((zipHost.__zipShadowClasses as unknown as boolean) === true) {
    return;
  }
  (zipHost as unknown as { __zipShadowClasses: boolean }).__zipShadowClasses = true;

  installAttach();
  installSlots();
  installElementHooks();
  installSlotted();
  installInternals();

  (globalThis as unknown as { ShadowRoot: unknown }).ShadowRoot = ShadowRoot;
  (globalThis as unknown as { ElementInternals: unknown }).ElementInternals = ElementInternals;
})();
