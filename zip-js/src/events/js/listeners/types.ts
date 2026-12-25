export interface EventLike {
  type?: string;
  target?: unknown;
  currentTarget?: unknown;
  eventPhase?: number;
  bubbles?: boolean;
  cancelable?: boolean;
  composed?: boolean;
  defaultPrevented?: boolean;
  isTrusted?: boolean;
  timeStamp?: number;
  preventDefault?: () => void;
  stopPropagation?: () => void;
  stopImmediatePropagation?: () => void;
  composedPath?: () => unknown[];
  message?: unknown;
  error?: unknown;
  constructor?: unknown;
  dispatchEvent?: (event: unknown) => boolean;
  [key: symbol]: unknown;
  [key: number]: unknown;
}
export interface NodeLike {
  nodeType?: number;
  localName?: string;
  parentNode?: unknown;
  host?: unknown;
  assignedSlot?: unknown;
  ownerDocument?: unknown;
  namespaceURI?: string;
  isConnected?: boolean;
  defaultView?: unknown;
  getAttribute?: (name: string) => string | null;
  getAttributeNS?: (ns: string, name: string) => string | null;
  getElementById?: (id: string) => unknown;
  __zipRealmId?: number;
  __node?: number;
  window?: unknown;
  parent?: unknown;
  frameElement?: unknown;
  __zipFrameActive?: boolean;
  __zipCanonicalWindow?: unknown;
  mode?: string;
  [key: symbol]: unknown;
}
export interface EventPathItem {
  invocationTarget: unknown;
  invocationTargetInShadowTree: boolean;
  shadowAdjustedTarget: unknown;
  relatedTarget: unknown;
  touchTargets: unknown[];
  rootOfClosedTree: boolean;
  slotInClosedTree: boolean;
}
export interface EventState {
  type: string;
  bubbles: boolean;
  cancelable: boolean;
  composed: boolean;
  canceled: boolean;
  stop: boolean;
  stopImmediate: boolean;
  passive: boolean;
  dispatching: boolean;
  initialized: boolean;
  target: unknown;
  currentTarget: unknown;
  phase: number;
  path: EventPathItem[];
  errors: number;
  detail: unknown;
  timeStamp: number;
  sourceCapabilities?: unknown;
  sourceCapabilitiesToken?: unknown;
  dataTransfer?: unknown;
  trusted?: boolean | undefined;
  freshTrust?: boolean | undefined;
  shadowHidden?: WeakSet<object> | undefined;
  relatedTarget?: unknown;
  touchTargetList?: unknown[];
  view?: unknown;
  data?: unknown;
  origin?: string;
  lastEventId?: string;
  source?: unknown;
  sourceRetargets?: boolean;
  command?: unknown;
  ports?: unknown;
  oldState?: string;
  newState?: string;
  ctrlKey?: boolean;
  shiftKey?: boolean;
  altKey?: boolean;
  metaKey?: boolean;
  screenX?: number;
  screenY?: number;
  clientX?: number;
  clientY?: number;
  offsetX?: number;
  offsetY?: number;
  pseudoTarget?: unknown;
  button?: number;
  buttons?: number;
  deltaX?: number;
  deltaY?: number;
  deltaZ?: number;
  deltaMode?: number;
  key?: string;
  code?: string;
  location?: number;
  repeat?: boolean;
  isComposing?: boolean;
  charCode?: number;
  keyCode?: number;
  which?: number;
  computable?: boolean;
  loaded?: number;
  total?: number;
  popstate?: unknown;
  hasUAVisualTransition?: boolean;
  message?: string;
  filename?: string;
  lineno?: number;
  colno?: number;
  error?: unknown;
  clipboardData?: unknown;
  touches?: unknown;
  targetTouches?: unknown;
  changedTouches?: unknown;
  [key: string]: unknown;
}
export interface ListenerEntry {
  callback?: unknown;
  capture: boolean;
  once: boolean;
  passive: boolean;
  removed: boolean;
  realm?: unknown;
  incumbent?: unknown;
}
export type ListenerMap = Map<unknown, Map<string, ListenerEntry[]>>;
export interface EventInitDict {
  bubbles?: unknown;
  cancelable?: unknown;
  composed?: unknown;
  detail?: unknown;
  view?: unknown;
  relatedTarget?: unknown;
  screenX?: unknown;
  screenY?: unknown;
  clientX?: unknown;
  clientY?: unknown;
  button?: unknown;
  buttons?: unknown;
  deltaX?: unknown;
  deltaY?: unknown;
  deltaZ?: unknown;
  deltaMode?: unknown;
  ctrlKey?: unknown;
  shiftKey?: unknown;
  altKey?: unknown;
  metaKey?: unknown;
  key?: unknown;
  code?: unknown;
  location?: unknown;
  repeat?: unknown;
  isComposing?: unknown;
  charCode?: unknown;
  keyCode?: unknown;
  which?: unknown;
  data?: unknown;
  origin?: unknown;
  lastEventId?: unknown;
  source?: unknown;
  ports?: unknown;
  oldState?: unknown;
  newState?: unknown;
  lengthComputable?: unknown;
  loaded?: unknown;
  total?: unknown;
  state?: unknown;
  hasUAVisualTransition?: unknown;
  message?: unknown;
  filename?: unknown;
  lineno?: unknown;
  colno?: unknown;
  error?: unknown;
  clipboardData?: unknown;
  identifier?: unknown;
  touchType?: unknown;
  touches?: unknown;
  targetTouches?: unknown;
  changedTouches?: unknown;
  target?: unknown;
  pageX?: unknown;
  pageY?: unknown;
  radiusX?: unknown;
  radiusY?: unknown;
  rotationAngle?: unknown;
  force?: unknown;
  altitudeAngle?: unknown;
  azimuthAngle?: unknown;
  withCredentials?: unknown;
  serverCertificateHashes?: unknown;
  [key: string]: unknown;
}
export interface EventMethodHost {
  initEvent: (type: unknown, bubbles: unknown, cancelable: unknown) => void;
  initUIEvent: (...args: unknown[]) => void;
}
export interface TouchListLike {
  [key: number]: unknown;
  length: number;
}
export interface MessageChannelInstance {
  port1?: unknown;
  port2?: unknown;
}
export type HandlerFn = (this: unknown, ...args: unknown[]) => unknown;
export type FetchSyncAnswer = [string, number, unknown, string];
export interface EventSourceInstance {
  url?: string;
  withCredentials?: boolean;
  readyState?: number;
  dispatchEvent?: (event: unknown) => boolean;
}
export interface WebSocketInstance extends EventSourceInstance {
  protocol?: string;
  extensions?: string;
  bufferedAmount?: number;
  binaryType?: string;
}
export interface WebTransportInstance {
  url?: string;
  closed?: Promise<unknown>;
  ready?: Promise<unknown>;
  __zipCloseTransport?: () => void;
}
export interface ListenerOptionsInput {
  capture?: unknown;
  once?: unknown;
  passive?: unknown;
  signal?: unknown;
}

export interface FileReaderInstance {
  readyState: number;
  result: unknown;
  error: unknown;
  onload:
    | ((event: {
        type: string;
        target: FileReaderInstance;
        currentTarget: FileReaderInstance;
      }) => void)
    | null;
  onerror: ((event: unknown) => void) | null;
  onloadend:
    | ((event: {
        type: string;
        target: FileReaderInstance;
        currentTarget: FileReaderInstance;
      }) => void)
    | null;
  readAsText: (blob: unknown, label: unknown) => void;
  readAsArrayBuffer: (blob: unknown) => void;
  readAsBinaryString: (blob: unknown) => void;
  readAsDataURL: (blob: unknown) => void;
  abort: () => void;
  EMPTY: number;
  LOADING: number;
  DONE: number;
}
export interface FileReaderConstructor {
  new (): FileReaderInstance;
  prototype: FileReaderInstance;
  EMPTY: number;
  LOADING: number;
  DONE: number;
}
