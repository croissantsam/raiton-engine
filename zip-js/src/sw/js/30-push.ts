// The Push API classes: PushManager, PushSubscription, PushSubscriptionOptions,
// PushMessageData, PushEvent and PushSubscriptionChangeEvent. The browser
// state lives in Rust (`zip-js/src/push.rs`); this module maps the JS shapes
// to it and gives `window.pushManager` (secure contexts only) and
// `ServiceWorkerRegistration.pushManager` their owner keys.

import { host as zipHost } from 'zip:host';
import type { PushHost } from './30-push-helpers';
import { installPushEvents, installServiceWorkerPush } from './30-push-events';
import { installPushManager } from './30-push-manager';
import { installSubscription } from './30-push-subscription';

(function () {
  'use strict';

  var host = zipHost as unknown as PushHost;
  if (typeof host.__zipPushSubscribe !== 'function') return;

  var internal = host.__zipSwInternal;
  if (typeof host.__zipSwInternal === 'undefined') {
    internal = undefined;
  }

  var events = installPushEvents(host);
  var subscription = installSubscription(host);
  installPushManager(host, internal, subscription.makeSubscription);
  if (host.__zipWorkerService === true) {
    installServiceWorkerPush(events.PushEvent);
  }
})();
