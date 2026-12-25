// Entry point of the Navigation API bundle. The bundle is one IIFE script
// that the Rust module embeds with `include_str!`.
//
// The guard runs before any installation, so a realm that already has the
// Navigation API keeps its objects. Everything is installed in the order the
// original single file used: seed the entry list, publish the classes, build
// the singleton, install the host bridges, then wrap the location and scroll
// surfaces.

import { host as zipHost } from 'zip:host';
import { S } from './state';
import { address } from './url';
import { installScrollSurface, setTargetFragment } from './scroll';
import { seed } from './history';
import { Navigation } from './navigation';
import {
  NavigationActivation,
  NavigationCurrentEntryChangeEvent,
  NavigationDestination,
  NavigationHistoryEntry,
} from './entry';
import { NavigateEvent } from './navigate-event';
import { NavigationTransition } from './transitions';
import { installBridges } from './bridges';
import { installBridgeState } from './bridges-state';
import { installBridgeTransfer } from './bridges-transfer';
import { installLocation } from './location';

function install(): void {
  if ((zipHost.__zipNavigationInstalled as unknown as boolean) === true) {
    return;
  }
  if (typeof EventTarget !== 'function' || typeof Event !== 'function') {
    return;
  }
  (zipHost as unknown as { __zipNavigationInstalled: boolean }).__zipNavigationInstalled = true;

  seed();
  setTargetFragment(address());

  (globalThis as unknown as { Navigation: unknown }).Navigation = Navigation;
  (globalThis as unknown as { NavigationHistoryEntry: unknown }).NavigationHistoryEntry =
    NavigationHistoryEntry;
  (globalThis as unknown as { NavigateEvent: unknown }).NavigateEvent = NavigateEvent;
  (
    globalThis as unknown as { NavigationCurrentEntryChangeEvent: unknown }
  ).NavigationCurrentEntryChangeEvent = NavigationCurrentEntryChangeEvent;
  (globalThis as unknown as { NavigationDestination: unknown }).NavigationDestination =
    NavigationDestination;
  (globalThis as unknown as { NavigationTransition: unknown }).NavigationTransition =
    NavigationTransition;

  S.instance = new Navigation();

  installBridges();
  installBridgeState();
  installBridgeTransfer();
  installLocation();

  Object.defineProperty(globalThis, 'navigation', {
    value: S.instance,
    writable: false,
    configurable: true,
    enumerable: true,
  });
  installScrollSurface();
}

install();
