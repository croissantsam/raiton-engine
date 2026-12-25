// Publishes the computed-role and accessible-name hooks on the window state
// for the WPT test_driver accessibility bridge.

import { windowState } from '../shared/window-state';
import { computedRole } from './role';
import { computedLabel } from './name';
import { accessibilityProperties } from './accessibility-properties';
import { installAriaIdl } from './aria-idl';

installAriaIdl();
windowState(globalThis)['computedRole'] = computedRole;
windowState(globalThis)['computedLabel'] = computedLabel;
windowState(globalThis)['accessibilityProperties'] = accessibilityProperties;
