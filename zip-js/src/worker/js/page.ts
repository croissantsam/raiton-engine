// Page-side `Worker` and `SharedWorker` classes and their host bridges.
import { host as zipHost } from 'zip:host';
import { installWorkerClasses } from './page-classes';
import { installWorkerDelivery } from './page-delivery';
import { blobSource } from './page-url';

(function () {
  'use strict';
  if ((zipHost.__zipWorkerPageInstalled as unknown) === true) {
    return;
  }
  (zipHost as unknown as Record<string, unknown>)['__zipWorkerPageInstalled'] = true;
  (zipHost as unknown as Record<string, unknown>)['__zipModuleLoadBlob'] = blobSource;
  installWorkerClasses();
  installWorkerDelivery();
})();
