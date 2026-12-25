// CSS transitions and CSS animations: timing, events and mirrored values.
//
// The style code is pull based. This module keeps a small clock for each
// element that carries a transition or an animation, flushes when a style
// attribute changes or a computed style is read, and dispatches the trusted
// CSS transition and animation events.

export { installCssEvents } from './css-events-install';
