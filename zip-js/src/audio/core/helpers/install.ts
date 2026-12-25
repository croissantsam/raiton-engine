import { host as zipHost } from 'zip:host';
import { AnalyserNode } from './analyser';
import { AudioContext } from './audio-context';
import { installEventHandlerAttribute } from './base';
import { BaseAudioContext } from './base-context';
import { AudioBuffer } from './buffer';
import { ConvolverNode, DynamicsCompressorNode } from './convolver';
import {
  AudioListener,
  AudioProcessingEvent,
  AudioSinkInfo,
  OfflineAudioCompletionEvent,
} from './events';
import { BiquadFilterNode, IIRFilterNode, WaveShaperNode } from './filters';
import {
  ChannelMergerNode,
  ChannelSplitterNode,
  ConstantSourceNode,
  DelayNode,
  GainNode,
  StereoPannerNode,
} from './gain';
import { __zipConformAudioIDL } from './idl';
import {
  MediaElementAudioSourceNode,
  MediaStreamAudioDestinationNode,
  MediaStreamAudioSourceNode,
  MediaStreamTrackAudioSourceNode,
  ScriptProcessorNode,
} from './media-nodes';
import { AudioDestinationNode, AudioNode, AudioScheduledSourceNode } from './node';
import { OfflineAudioContext } from './offline';
import { PannerNode } from './panner';
import { AudioParam } from './param';
import { AudioBufferSourceNode, OscillatorNode, PeriodicWave } from './sources';
import { AudioPlaybackStats, MediaStream, MediaStreamTrack, installMediaDevices } from './streams';
import { AudioWorklet } from './worklet-core';
import { AudioWorkletNode } from './worklet-node';

export function installAudio(): void {
  const state = zipHost as unknown as { __zipAudioClasses?: boolean };
  if (state.__zipAudioClasses === true) {
    return;
  }
  state.__zipAudioClasses = true;

  // ---------------------------------------------------------------------------
  // The globals

  (globalThis as unknown as { AudioBuffer: unknown }).AudioBuffer = AudioBuffer;
  (globalThis as unknown as { AudioParam: unknown }).AudioParam = AudioParam;
  (globalThis as unknown as { AudioNode: unknown }).AudioNode = AudioNode;
  (globalThis as unknown as { AudioScheduledSourceNode: unknown }).AudioScheduledSourceNode =
    AudioScheduledSourceNode;
  (globalThis as unknown as { AudioDestinationNode: unknown }).AudioDestinationNode =
    AudioDestinationNode;
  (globalThis as unknown as { GainNode: unknown }).GainNode = GainNode;
  (globalThis as unknown as { DelayNode: unknown }).DelayNode = DelayNode;
  (globalThis as unknown as { ConstantSourceNode: unknown }).ConstantSourceNode =
    ConstantSourceNode;
  (globalThis as unknown as { AudioBufferSourceNode: unknown }).AudioBufferSourceNode =
    AudioBufferSourceNode;
  (globalThis as unknown as { OscillatorNode: unknown }).OscillatorNode = OscillatorNode;
  (globalThis as unknown as { PeriodicWave: unknown }).PeriodicWave = PeriodicWave;
  (globalThis as unknown as { ChannelMergerNode: unknown }).ChannelMergerNode = ChannelMergerNode;
  (globalThis as unknown as { ChannelSplitterNode: unknown }).ChannelSplitterNode =
    ChannelSplitterNode;
  (globalThis as unknown as { StereoPannerNode: unknown }).StereoPannerNode = StereoPannerNode;
  (globalThis as unknown as { BiquadFilterNode: unknown }).BiquadFilterNode = BiquadFilterNode;
  (globalThis as unknown as { IIRFilterNode: unknown }).IIRFilterNode = IIRFilterNode;
  (globalThis as unknown as { WaveShaperNode: unknown }).WaveShaperNode = WaveShaperNode;
  (globalThis as unknown as { AnalyserNode: unknown }).AnalyserNode = AnalyserNode;
  (globalThis as unknown as { ConvolverNode: unknown }).ConvolverNode = ConvolverNode;
  (globalThis as unknown as { DynamicsCompressorNode: unknown }).DynamicsCompressorNode =
    DynamicsCompressorNode;
  (globalThis as unknown as { PannerNode: unknown }).PannerNode = PannerNode;
  (globalThis as unknown as { ScriptProcessorNode: unknown }).ScriptProcessorNode =
    ScriptProcessorNode;
  (globalThis as unknown as { MediaElementAudioSourceNode: unknown }).MediaElementAudioSourceNode =
    MediaElementAudioSourceNode;
  (globalThis as unknown as { MediaStreamAudioSourceNode: unknown }).MediaStreamAudioSourceNode =
    MediaStreamAudioSourceNode;
  (
    globalThis as unknown as { MediaStreamAudioDestinationNode: unknown }
  ).MediaStreamAudioDestinationNode = MediaStreamAudioDestinationNode;
  (
    globalThis as unknown as { MediaStreamTrackAudioSourceNode: unknown }
  ).MediaStreamTrackAudioSourceNode = MediaStreamTrackAudioSourceNode;
  (globalThis as unknown as { MediaStreamTrack: unknown }).MediaStreamTrack = MediaStreamTrack;
  (globalThis as unknown as { AudioWorkletNode: unknown }).AudioWorkletNode = AudioWorkletNode;
  (globalThis as unknown as { AudioListener: unknown }).AudioListener = AudioListener;
  (globalThis as unknown as { AudioProcessingEvent: unknown }).AudioProcessingEvent =
    AudioProcessingEvent;
  (globalThis as unknown as { OfflineAudioCompletionEvent: unknown }).OfflineAudioCompletionEvent =
    OfflineAudioCompletionEvent;
  (globalThis as unknown as { AudioPlaybackStats: unknown }).AudioPlaybackStats =
    AudioPlaybackStats;
  (globalThis as unknown as { AudioSinkInfo: unknown }).AudioSinkInfo = AudioSinkInfo;
  (globalThis as unknown as { BaseAudioContext: unknown }).BaseAudioContext = BaseAudioContext;
  (globalThis as unknown as { OfflineAudioContext: unknown }).OfflineAudioContext =
    OfflineAudioContext;
  (OfflineAudioContext as unknown as { __zipRealmGlobal?: unknown }).__zipRealmGlobal = globalThis;
  (globalThis as unknown as { AudioContext: unknown }).AudioContext = AudioContext;
  (AudioContext as unknown as { __zipRealmGlobal?: unknown }).__zipRealmGlobal = globalThis;
  installEventHandlerAttribute(BaseAudioContext.prototype, 'onstatechange', 'statechange');
  installEventHandlerAttribute(OfflineAudioContext.prototype, 'oncomplete', 'complete');
  installEventHandlerAttribute(AudioContext.prototype, 'onsinkchange', 'sinkchange');
  installEventHandlerAttribute(AudioContext.prototype, 'onerror', 'error');

  (globalThis as unknown as { AudioWorklet: unknown }).AudioWorklet = AudioWorklet;
  (globalThis as unknown as { MediaStream: unknown }).MediaStream = MediaStream;
  installMediaDevices();

  // The legacy `new Audio()` constructor of the HTML standard.
  try {
    if (
      typeof globalThis.Audio !== 'function' &&
      typeof globalThis.document === 'object' &&
      globalThis.document !== null &&
      typeof globalThis.document.createElement === 'function'
    ) {
      (globalThis as unknown as { Audio: unknown }).Audio = function Audio(src: unknown) {
        var element = globalThis.document.createElement('audio');
        if (src !== undefined) {
          element.src = String(src);
        }
        return element;
      };
    }
  } catch (error) {
    // A realm without a document keeps its own constructor.
  }

  __zipConformAudioIDL();
  if (!('crossOriginIsolated' in globalThis)) {
    try {
      Object.defineProperty(globalThis, 'crossOriginIsolated', {
        value: false,
        writable: true,
        configurable: true,
      });
    } catch (ignored) {}
  }
}
