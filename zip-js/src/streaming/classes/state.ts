import type { StreamControl } from './types';

export var trustedPolicies = new Map();
export var TRUSTED_OPTIONS = new WeakMap();
export var STREAM_CONTROLS = new Map<unknown, StreamControl>();
export var STREAM_PENDING_SCRIPTS = new WeakSet<Element>();
