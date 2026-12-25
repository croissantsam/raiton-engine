// Exposes the host page clock step on the window state for the harness.
import { host as zipHost } from 'zip:host';
import { windowState } from '../../shared/window-state';

(function () {
  'use strict';

  var state = windowState(globalThis);
  state['advanceNetworkTime'] = (
    zipHost as unknown as { __zipAdvanceNetworkTime?: unknown }
  ).__zipAdvanceNetworkTime;
})();
