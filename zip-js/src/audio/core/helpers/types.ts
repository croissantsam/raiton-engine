import type { BaseAudioContext } from './base-context';
import type { AudioBuffer } from './buffer';
import type { AudioNode, AudioScheduledSourceNode } from './node';
import type { AudioParam } from './param';
import type { outputChannelCount } from './render';
import type { AudioWorkletProcessor } from './worklet-processor';

// Installs an event handler IDL attribute, such as `onended`, on one
// prototype. The setter keeps the handler as a listener of `type` so the
// shared event dispatcher runs it.
export interface AudioHandlerHolder {
  [key: string]: unknown;
  removeEventListener(type: string, listener: unknown): void;
  addEventListener(type: string, listener: unknown): void;
}

// An `AudioBuffer`: the channels are `Float32Array`s the page holds, so a
// write through `getChannelData` is visible to the renderer at once.
export interface AudioBufferInstance {
  readonly numberOfChannels: number;
  readonly length: number;
  readonly sampleRate: number;
  readonly duration: number;
  _channels: Float32Array[];
  _length: number;
  _sampleRate: number;
  getChannelData(channel: unknown): Float32Array;
  copyFromChannel(destination: unknown, channelNumber: unknown, bufferOffset?: unknown): void;
  copyToChannel(source: unknown, channelNumber: unknown, bufferOffset?: unknown): void;
}
// The Web Audio nodes: the graph base, the sources, the filters and the
// processing each node does for one render quantum. A node reads and writes
// `Float32Array`s the realm owns; nothing here touches a device.

// ---------------------------------------------------------------------------
// The node base

export interface AudioNodeConnection {
  node: AudioNode;
  output: number;
}
export interface AudioParamEvent {
  type: string;
  time: number;
  value?: number;
  duration?: number;
  timeConstant?: number;
  startTime?: number;
  values?: Float32Array | number[];
}
export interface AudioListenerState {
  _params: AudioParam[];
}
export interface AudioProcessNode extends AudioNode {
  _process(
    inputs: (Float32Array[] | null)[],
    outputs: Float32Array[][],
    start: number,
    count: number,
  ): void;
}
export interface AudioNodeOptions {
  channelCount?: number;
  channelCountMode?: string;
  channelInterpretation?: string;
}

export interface AudioDestinationNodeState extends AudioNode {}
export interface GainNodeState extends AudioScheduledSourceNode {
  __param_gain: AudioParam;
  gain: AudioParam;
  _process(
    inputs: (Float32Array[] | null)[],
    outputs: Float32Array[][],
    start: number,
    count: number,
  ): void;
}
export interface ConstantSourceNodeState extends AudioScheduledSourceNode {
  __param_offset: AudioParam;
  offset: AudioParam;
  _process(
    inputs: (Float32Array[] | null)[],
    outputs: Float32Array[][],
    start: number,
    count: number,
  ): void;
}

// ---------------------------------------------------------------------------
// Buffer source

export interface AudioBufferLike {
  sampleRate: number;
  length: number;
  duration: number;
  numberOfChannels: number;
  getChannelData(channel: number): Float32Array;
}
export type AudioParamLike = AudioParam;
export interface AudioBufferSourceState extends AudioNode, AudioScheduledSourceNode {
  _context: BaseAudioContext;
  _interfaceName: string;
  _buffer: AudioBufferLike | null;
  _loop: boolean;
  _loopStart: number;
  _loopEnd: number;
  _offset: number;
  _duration: number;
  _position: number | null;
  _consumed: number;
  _startExact: number;
  _startFrame: number;
  _bufferSet: boolean;
  _started: boolean;
  _ended: boolean;
  _stopFrame: number;
  playbackRate: AudioParamLike;
  detune: AudioParamLike;
  ['__param_playbackRate']: AudioParamLike;
  ['__param_detune']: AudioParamLike;
  dispatchEvent(event: Event): boolean;
  buffer: AudioBufferLike | null;
  loop: boolean;
  loopStart: number;
  loopEnd: number;
}
export interface PeriodicWaveState {
  _context: BaseAudioContext;
  _coefficients: { harmonic: number; real: number; imag: number }[];
  _length: number;
  _disableNormalization: boolean;
  _table: Float32Array | null;
  _sampleRate: number;
  _ensureTable(): Float32Array;
}
export interface PeriodicWaveOptionsLike {
  real?: unknown;
  imag?: unknown;
  disableNormalization?: unknown;
}
export interface OscillatorState extends AudioNode, AudioScheduledSourceNode {
  _context: BaseAudioContext;
  _interfaceName: string;
  _type: string;
  _wave: PeriodicWaveState | null;
  _phase: number;
  _started: boolean;
  _startFrame: number;
  _stopFrame: number;
  frequency: AudioParamLike;
  detune: AudioParamLike;
  ['__param_frequency']: AudioParamLike;
  ['__param_detune']: AudioParamLike;
  setPeriodicWave(wave: unknown): void;
  type: string;
}
export interface DelayState extends AudioNode {
  _context: BaseAudioContext;
  _interfaceName: string;
  _maxDelay: number;
  _buffer: Float32Array;
  _write: number;
  _cyclePending: boolean;
  delayTime: AudioParamLike;
  ['__param_delayTime']: AudioParamLike;
  _commitInput(channels: Float32Array[], count: number): void;
}
export interface AudioNodeState {
  _context: BaseAudioContext;
  _interfaceName: string;
  _buffer: Float32Array;
  _write: number;
}
export interface ChannelMergerState extends AudioNode {
  _interfaceName: string;
  _fixedChannelCount: boolean;
  _fixedChannelCountMode: boolean;
  _process(
    inputs: (Float32Array[] | null)[],
    outputs: Float32Array[][],
    start: number,
    count: number,
  ): void;
}
export interface ChannelSplitterState extends AudioNode {
  _interfaceName: string;
  _fixedChannelCount: boolean;
  _fixedChannelCountMode: boolean;
  _fixedChannelInterpretation: boolean;
  _process(
    inputs: (Float32Array[] | null)[],
    outputs: Float32Array[][],
    start: number,
    count: number,
  ): void;
}
export interface StereoPannerState extends AudioNode {
  _interfaceName: string;
  _maxChannelCount: number;
  _forbiddenChannelCountModes: Record<string, boolean>;
  pan: AudioParam;
  ['__param_pan']: AudioParam;
  _process(
    inputs: (Float32Array[] | null)[],
    outputs: Float32Array[][],
    start: number,
    count: number,
  ): void;
}
export interface BiquadFilterState extends AudioNode {
  _interfaceName: string;
  _type: string;
  _state: Float64Array[];
  type: string;
  frequency: AudioParam;
  detune: AudioParam;
  Q: AudioParam;
  gain: AudioParam;
  ['__param_frequency']: AudioParam;
  ['__param_detune']: AudioParam;
  ['__param_Q']: AudioParam;
  ['__param_gain']: AudioParam;
  _coefficients(index: number, sampleRate: number): number[];
  _process(
    inputs: (Float32Array[] | null)[],
    outputs: Float32Array[][],
    start: number,
    count: number,
  ): void;
}

// ---------------------------------------------------------------------------
// IIR filter

export interface IIRFilterState extends AudioNode {
  _feedforward: number[];
  _feedback: number[];
  _states: { x: Float64Array; y: Float64Array }[];
}
export interface WaveShaperState extends AudioNode {
  _curve: Float32Array | null;
  _oversample: string;
  curve: Float32Array | null;
  oversample: string;
}
export interface AnalyserState extends AudioNode {
  _fftSize: number;
  _minDecibels: number;
  _maxDecibels: number;
  _smoothing: number;
  _ring: Float32Array;
  _write: number;
  _magnitudes: Float32Array;
  fftSize: number;
  frequencyBinCount: number;
  minDecibels: number;
  maxDecibels: number;
  smoothingTimeConstant: number;
}

// ---------------------------------------------------------------------------
// Convolver

export interface ConvolverKernel {
  length: number;
  uniform: boolean;
  uniformValue: number;
  taps: number[];
  nonzero: number;
}
export interface ConvolverImpulse {
  channels: ConvolverKernel[];
  length: number;
}
export interface ConvolverState extends AudioNode {
  _normalize: boolean;
  _rawChannels: Float32Array[] | null;
  _impulse: ConvolverImpulse | null;
  _history: Float32Array[];
  _historyPosition: number;
  _uniformSums: Record<string, number>;
  _tailRemaining: number;
  _lastInputChannels: number;
  _buffer: { numberOfChannels: number } | null;
  buffer: unknown;
  normalize: boolean;
  _rebuildImpulse(): void;
}
export interface CompressorState extends AudioNode {
  _reduction: number;
  _envelope: number;
  threshold: AudioParam;
  knee: AudioParam;
  ratio: AudioParam;
  attack: AudioParam;
  release: AudioParam;
  makeupGain: AudioParam;
  __param_threshold: AudioParam;
  __param_knee: AudioParam;
  __param_ratio: AudioParam;
  __param_attack: AudioParam;
  __param_release: AudioParam;
  __param_makeupGain: AudioParam;
}
export interface ListenerParams {
  _positionX: AudioParam;
  _positionY: AudioParam;
  _positionZ: AudioParam;
  _forwardX: AudioParam;
  _forwardY: AudioParam;
  _forwardZ: AudioParam;
  _upX: AudioParam;
  _upY: AudioParam;
  _upZ: AudioParam;
}
export interface PannerState extends AudioNode {
  _panningModel: string;
  _distanceModel: string;
  _refDistance: number;
  _maxDistance: number;
  _rolloff: number;
  _coneInner: number;
  _coneOuter: number;
  _coneOuterGain: number;
  positionX: AudioParam;
  positionY: AudioParam;
  positionZ: AudioParam;
  orientationX: AudioParam;
  orientationY: AudioParam;
  orientationZ: AudioParam;
  panningModel: string;
  distanceModel: string;
  refDistance: number;
  maxDistance: number;
  rolloffFactor: number;
  coneInnerAngle: number;
  coneOuterAngle: number;
  coneOuterGain: number;
  __param_positionX: AudioParam;
  __param_positionY: AudioParam;
  __param_positionZ: AudioParam;
  __param_orientationX: AudioParam;
  __param_orientationY: AudioParam;
  __param_orientationZ: AudioParam;
  _distanceGain(distance: number): number;
  _coneGain(
    listenerX: number,
    listenerY: number,
    listenerZ: number,
    x: number,
    y: number,
    z: number,
    index: number,
    rate: number,
  ): number;
}
export interface EffectParamSource {
  input: number;
  kernel: number;
}
export interface AudioBufferLike {
  numberOfChannels: number;
  sampleRate: number;
  length: number;
  getChannelData(channel: number): Float32Array;
}

// ---------------------------------------------------------------------------
// Script processor

export interface ScriptProcessorState extends AudioNode {
  _bufferSize: number;
  _inputChannels: number;
  _outputChannels: number;
  _inputBuffers: Float32Array[];
  _position: number;
  _blocks: { start: number; channels: Float32Array[] }[];
}
export interface MediaElementSourceState extends AudioNode {
  _mediaElement: unknown;
}
export interface MediaTrackLike {
  kind?: string;
  readyState?: string;
  enabled?: boolean;
  muted?: boolean;
  _source?: MediaDestinationState | null;
}
export interface MediaDestinationState extends AudioNode {
  _stream: unknown;
  _track: unknown;
  _ringSize: number;
  _ring: Float32Array | null;
  _ring2: Float32Array | null;
  _writtenUntil: number;
}
export interface MediaStreamAudioSourceState extends AudioNode {
  _mediaStream: unknown;
  _track: MediaTrackLike | null;
}
export interface MediaStreamTrackSourceState extends AudioNode {
  _track: MediaTrackLike;
  _mediaStream: null;
}
export interface MediaStreamAudioDestinationState extends AudioNode {
  _stream: { addTrack(track: unknown): void };
  _track: unknown;
  _ringSize: number;
  _ring: Float32Array;
  _ring2: Float32Array;
  _writtenUntil: number;
}
export interface MediaNodeCtor {
  new (...args: unknown[]): unknown;
}

export interface AudioListenerLike {
  _context: BaseAudioContext;
  _params: AudioParam[];
  _positionX: AudioParam;
  _positionY: AudioParam;
  _positionZ: AudioParam;
  _forwardX: AudioParam;
  _forwardY: AudioParam;
  _forwardZ: AudioParam;
  _upX: AudioParam;
  _upY: AudioParam;
  _upZ: AudioParam;
  [key: string]: unknown;
}

export interface FrameLike {
  getAttribute?: (name: string) => string | null;
  allow?: unknown;
  isConnected?: boolean;
  ownerDocument?: Document | null;
  [key: string]: unknown;
}
export interface AudioRealmWindow {
  __zipFrameActive?: boolean | ((...args: unknown[]) => unknown);
  frameElement?: { isConnected?: boolean } | null;
  parent?: AudioRealmWindow | null;
}

// ---------------------------------------------------------------------------
// BaseAudioContext

export interface AudioCtor<T = unknown> {
  new (...args: unknown[]): T;
}
export interface AudioPendingReject {
  reject(reason: unknown): void;
  settled?: boolean;
}
export interface AudioBufferResult {
  getChannelData(channel: number): Float32Array;
}
export interface BaseAudioContextInternal extends BaseAudioContext {
  _interfaceName: string;
  _length: number;
  _rendering: boolean;
  _suspends: AudioPendingReject[];
  _suspendAt: number | null;
  _suspendResolve: ((value: unknown) => void) | null;
  _renderResolve: ((value: unknown) => void) | null;
  _renderReject: ((reason: unknown) => void) | null;
  _listener: AudioListenerState & { [key: string]: unknown };
  _destination: unknown;
  _audioWorklet: unknown;
  _documentDetached: boolean;
  _inRender: boolean;
  _closing?: boolean;
  _buffer: unknown;
  _stateQueue?: AudioPendingReject[];
  _pendingSinks?: AudioPendingReject[];
  _playbackStats?: { _onContextStopped?: () => void; _onContextRunning?: () => void };
  _stopRealtimePump?: () => void;
  _abortRenders?: (error: string) => void;
  _rejectSuspends?: () => void;
  dispatchEvent(event: Event): boolean;
  _closeForDocumentUnload(): void;
  _enterInterrupted(): void;
  _leaveInterrupted(): void;
  _syncVisibilityState(): void;
}

// ---------------------------------------------------------------------------
// OfflineAudioContext

export interface RenderRequest {
  start: number;
  end: number;
  size: number;
  resolve: ((value: AudioBuffer) => void) | null;
  reject: ((reason?: unknown) => void) | null;
  settled: boolean;
  buffer: AudioBuffer | null;
}
export interface SuspendEntry {
  frame: number;
  done: boolean;
  resolve: () => void;
  reject: (reason?: unknown) => void;
}
export interface OfflineContext extends BaseAudioContext {
  _requestedQuantum?: number;
  _length: number;
  _lengthWasNull: boolean;
  _reserved: number;
  _renderQueue: RenderRequest[];
  _renderProcessing: boolean;
  _activeRender: RenderRequest | null;
  _buffer: AudioBuffer | null;
  _interfaceName: string;
  _suspends: SuspendEntry[];
  _documentDetached?: boolean;
  _state: string;
  _rendering: boolean;
  _drainRenderQueueYielded?: boolean;
  _closeForDocumentUnload(): void;
  _setState(state: string): void;
  _processRenderQueue(): void;
  _drainRenderQueue(): void;
  _rejectSuspends(): void;
  _abortRenders(name: string): void;
  _destinationView(start: number, count: number): Float32Array[] | null;
  _dueSuspend(): SuspendEntry | null;
  dispatchEvent(event: Event): boolean;
}

// ---------------------------------------------------------------------------
// AudioContext

export interface AudioStateRequest {
  target: string;
  resolve: (...args: never[]) => void;
  reject: (reason: unknown) => void;
}
export interface AudioSinkDeferred {
  resolve: ((...args: never[]) => void) | null;
  reject: ((...args: never[]) => void) | null;
  settled: boolean;
}
export interface AudioPlaybackStatsState {
  _context: BaseAudioContextInternal | null;
  _totalDuration: number;
  _underrunDuration: number;
  _underrunEvents: number;
  _averageLatency: number;
  _minimumLatency: number;
  _maximumLatency: number;
  _startStamp: number | null;
  _dirty: boolean;
  _now(): number;
  _sync(): void;
  _onContextRunning(): void;
  _onContextStopped(): void;
  underrunDuration: number;
  underrunEvents: number;
  totalDuration: number;
  averageLatency: number;
  minimumLatency: number;
  maximumLatency: number;
}
export interface MediaStreamTrackState {
  id: string;
  kind: string;
  _enabled: boolean;
  _contentHint: string;
  muted: boolean;
  readyState: string;
  _source: unknown;
  stop(): void;
  clone(): MediaStreamTrackState;
}
export interface MediaStreamState {
  _tracks: { kind?: string }[];
  id: string;
  getTracks(): unknown[];
  getAudioTracks(): unknown[];
  getVideoTracks(): unknown[];
  addTrack(track: unknown): void;
  removeTrack(track: unknown): void;
}
export interface AudioContextInternal extends BaseAudioContextInternal {
  _sinkId: unknown;
  _stateBusy: boolean;
  _pumpTimer: number | null;
  _pumping: boolean;
  _stateQueue: AudioStateRequest[];
  _pendingSinks: AudioPendingReject[];
  _playbackStats: AudioPlaybackStatsState;
  _setState(state: string): void;
  _requestState(target: string): Promise<void>;
  _pumpStateQueue(): void;
  _startRealtimePump(): void;
  _stopRealtimePump(): void;
  _wakeRealtimePump(): void;
  _advanceRealtimeForRead(): void;
  _destinationView(): null;
}

// ---------------------------------------------------------------------------
// HTMLMediaElement playback and MediaElementAudioSourceNode input

export interface MediaElementLike {
  localName?: string;
  getAttribute?(name: string): unknown;
  setAttribute?(name: string, value: string): void;
  dispatchEvent(event: Event): boolean;
}
export interface MediaPlayResolver {
  resolve: (...args: never[]) => void;
  reject: (reason: unknown) => void;
}
export interface MediaElementDecoded {
  sampleRate: number;
  channels: Float32Array[];
}
export interface MediaElementRecord {
  element: MediaElementLike;
  src: string | undefined;
  crossOrigin: string | null | undefined;
  volume: number;
  muted: boolean;
  loop: boolean;
  autoplay: boolean;
  paused: boolean;
  ended: boolean;
  readyState: number;
  duration: number;
  networkState: number;
  currentTime: number;
  sinkId: unknown;
  srcObject: unknown;
  data: MediaElementDecoded | null;
  channels: number;
  sampleRate: number;
  position: number;
  loading: boolean;
  loaded: boolean;
  loadToken: number;
  playRequested: boolean;
  playResolvers: MediaPlayResolver[];
  playEventScheduled: boolean;
  endedScheduled: boolean;
  sources: { _outputChannels: number }[];
  error: unknown;
  pendingDuration: number;
}
export interface WorkletConstruction {
  used: boolean;
  port: MessagePort;
}
export interface WorkletProcessorState {
  _port: MessagePort;
}
export interface AudioParamMapState {
  _map: Map<string, AudioParam>;
}

export interface WorkletPort {
  onmessage: ((this: WorkletPort, event: MessageEvent) => unknown) | null;
  onmessageerror: ((this: WorkletPort, event: MessageEvent) => unknown) | null;
  _peer: WorkletPort | null;
  _closed: boolean;
  _audioContext?: BaseAudioContext;
  postMessage(message: unknown, transfer?: Iterable<unknown>): void;
  start(): void;
  close(): void;
  dispatchEvent(event: Event): boolean;
  [key: string]: unknown;
}
export interface WorkletCloneState {
  transferred: Map<unknown, unknown>;
  seen: Map<unknown, unknown>;
  detach: unknown[];
}

// ---------------------------------------------------------------------------
// Scope and processor registration

export interface AudioParamDescriptorRecord {
  name?: unknown;
  defaultValue?: unknown;
  minValue?: unknown;
  maxValue?: unknown;
  automationRate?: unknown;
}
export interface WorkletParamDescriptor {
  name: string;
  defaultValue: number;
  minValue: number;
  maxValue: number;
  automationRate: string;
}
export interface WorkletProcessorEntry {
  constructor: new (...args: unknown[]) => unknown;
  descriptors: WorkletParamDescriptor[];
  filename: string;
}
export interface WorkletState {
  context: BaseAudioContext;
  processors: Record<string, WorkletProcessorEntry>;
  moduleUrl: string;
  sharedPort: unknown;
}
export interface WorkletScope {
  [key: string]: unknown;
  AudioWorkletProcessor: unknown;
  registerProcessor: (name: unknown, constructor: unknown) => void;
  port: unknown;
  postMessage: (...args: unknown[]) => void;
  globalThis: unknown;
  self: unknown;
}
export interface AudioWorkletInstance {
  _context: BaseAudioContext;
  _processors: Record<string, WorkletProcessorEntry>;
  _modules: string[];
  _port: unknown;
  _state: WorkletState;
  _scope: WorkletScope;
  addModule(url: unknown): unknown;
}

export interface WorkletFetchPromise<T> {
  then<U>(onFulfilled: (value: T) => U, onRejected?: () => unknown): WorkletFetchPromise<U>;
}
export interface WorkletFetchResponse {
  ok?: boolean;
  text(): string;
}

// ---------------------------------------------------------------------------
// AudioWorkletNode

export interface WorkletProcessorInstance {
  process?: (...args: unknown[]) => unknown;
}
export interface WorkletNodeState extends AudioNode {
  _processor: WorkletProcessorInstance | null;
  _processorDead: boolean;
  _processorFilename: string;
  _workletActive: boolean;
  _port: unknown;
  _parameterMap: unknown;
}
export interface WorkletNodeOptionsBag {
  numberOfInputs?: unknown;
  numberOfOutputs?: unknown;
  outputChannelCount?: unknown;
  parameterData?: Record<string, unknown>;
  processorOptions?: unknown;
}

export interface AudioIdlCtor extends Function {}
export interface AudioIdlDescriptor {
  get?: ((this: unknown) => unknown) | undefined;
  set?: ((this: unknown, value: unknown) => void) | undefined;
  writable?: boolean;
  enumerable?: boolean;
  configurable?: boolean;
}
