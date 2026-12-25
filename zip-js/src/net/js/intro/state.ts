import type { HeaderState, IteratorState, RequestState, ResponseState } from './types';

export var HEADERS = new WeakMap<object, HeaderState>();
export var REQUESTS = new WeakMap<object, RequestState>();
export var RESPONSES = new WeakMap<object, ResponseState>();
export var ITERATORS = new WeakMap<object, IteratorState>();
