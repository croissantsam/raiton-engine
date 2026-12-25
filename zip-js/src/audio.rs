//! The Web Audio API of a page realm: contexts, nodes and offline rendering.
//!
//! The feature-module contract is in [`super`]. The graph, the `AudioParam`
//! timelines and the sample processing live in JavaScript under `audio/`,
//! because a context renders from the page's own `Float32Array`s and the
//! crate forbids `unsafe`. This file only bridges one host function:
//! `__zipAudioWorkletLoad` gives an AudioWorklet module its source through
//! the worker script loader, so the realm reads no file and no socket.
//! Nothing here knows about a browser context, a page or the shell.

use crate::ScriptError;
use crate::bindings::string;
use std::io::Cursor;
use symphonia::core::audio::SampleBuffer;
use symphonia::core::codecs::DecoderOptions;
use symphonia::core::errors::Error as SymphoniaError;
use symphonia::core::formats::FormatOptions;
use symphonia::core::io::MediaSourceStream;
use symphonia::core::meta::MetadataOptions;
use symphonia::core::probe::Hint;
use v8::{ArrayBufferView, FunctionCallbackArguments, PinScope, ReturnValue, Value};

/// The global names of the Web Audio domain. A read of one of them runs
/// [`install`] the first time.
const AUDIO_GLOBALS: &[&str] = &[
    "Audio",
    "AudioBuffer",
    "AudioParam",
    "AudioNode",
    "AudioScheduledSourceNode",
    "AudioDestinationNode",
    "GainNode",
    "DelayNode",
    "ConstantSourceNode",
    "AudioBufferSourceNode",
    "OscillatorNode",
    "PeriodicWave",
    "ChannelMergerNode",
    "ChannelSplitterNode",
    "StereoPannerNode",
    "BiquadFilterNode",
    "IIRFilterNode",
    "WaveShaperNode",
    "AnalyserNode",
    "ConvolverNode",
    "DynamicsCompressorNode",
    "PannerNode",
    "ScriptProcessorNode",
    "MediaElementAudioSourceNode",
    "MediaStreamAudioSourceNode",
    "MediaStreamAudioDestinationNode",
    "MediaStreamTrackAudioSourceNode",
    "MediaStreamTrack",
    "AudioWorkletNode",
    "AudioListener",
    "AudioProcessingEvent",
    "OfflineAudioCompletionEvent",
    "AudioPlaybackStats",
    "AudioSinkInfo",
    "BaseAudioContext",
    "OfflineAudioContext",
    "AudioContext",
    "AudioWorklet",
    "MediaStream",
];

/// The accessor that wakes the mediaDevices surface on first use.
const MEDIA_DEVICES_ACCESSOR: &str = r#"
(function (zipHost) {
  var nav = globalThis.navigator;
  if (nav === undefined || nav === null) {
    try {
      nav = {
        userAgent: 'Zip/0.1',
        platform: '',
        language: 'en',
        languages: ['en'],
      };
      Object.defineProperty(globalThis, 'navigator', {
        value: nav,
        writable: true,
        configurable: true,
      });
    } catch (error) {
      return;
    }
  }
  var current = Object.getOwnPropertyDescriptor(nav, 'mediaDevices');
  if (current !== undefined && current.value !== undefined && current.value !== null) {
    return;
  }
  function ensure() {
    if (typeof zipHost.__zipAudioEnsure === 'function') {
      zipHost.__zipAudioEnsure();
    }
  }
  var getter = function () {
    ensure();
    var desc = Object.getOwnPropertyDescriptor(nav, 'mediaDevices');
    if (desc && desc.get === getter) {
      return undefined;
    }
    return nav.mediaDevices;
  };
  Object.defineProperty(nav, 'mediaDevices', {
    get: getter,
    set: function (value) {
      Object.defineProperty(nav, 'mediaDevices', {
        value: value,
        writable: true,
        enumerable: true,
        configurable: true,
      });
    },
    enumerable: true,
    configurable: true,
  });
})
"#;

/// Registers the Web Audio domain for lazy loading.
///
/// `crossOriginIsolated` is a small global tied to the audio bundle; it is
/// defined eagerly so pages that read it without using audio see the same
/// value as before. `navigator.mediaDevices` gets an accessor that runs
/// [`install`] the first time it is read.
pub(crate) fn install_lazy(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::register_lazy(scope, AUDIO_GLOBALS, install);
    let global = scope.get_current_context().global(scope);
    if let Some(key) = string(scope, "crossOriginIsolated")
        && global.has(scope, key.into()) != Some(true)
    {
        let value = v8::Boolean::new(scope, crate::cross_origin_isolated()).into();
        global.define_own_property(scope, key.into(), value, v8::PropertyAttribute::DONT_ENUM);
    }
    crate::js_modules::set_function(scope, "__zipAudioEnsure", ensure_audio);
    crate::js_modules::run_with_host(scope, MEDIA_DEVICES_ACCESSOR).ok_or_else(|| ScriptError {
        name: "Error".to_owned(),
        message: "cannot install the mediaDevices accessor".to_owned(),
    })?;
    Ok(())
}

/// Runs the lazy Web Audio installer when the mediaDevices accessor wakes it.
fn ensure_audio(
    scope: &mut PinScope<'_, '_>,
    _arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let _ = crate::js_modules::run_lazy(scope, "Audio");
}

/// Installs the Web Audio classes into the realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::set_function(scope, "__zipAudioWorkletLoad", worklet_load);
    crate::js_modules::set_function(scope, "__zipDecodeAudioBuffer", decode_audio_buffer);
    crate::js_modules::run(scope, "src/audio/core/helpers.js")
}

/// Runs `__zipAudioWorkletLoad`: the source of one worklet module, or
/// `undefined` when the host has no such resource.
fn worklet_load(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(url) = arguments
        .get(0)
        .to_string(scope)
        .map(|value| value.to_rust_string_lossy(scope))
    else {
        return;
    };
    let page = arguments.get(1).to_rust_string_lossy(scope);
    let request = crate::ScriptRequest {
        url,
        client: (!page.is_empty()).then(|| page.clone()),
        referrer: (!page.is_empty()).then_some(page),
        referrer_policy: "strict-origin-when-cross-origin".to_owned(),
        credentials: "same-origin".to_owned(),
        destination: "audioworklet".to_owned(),
        mode: "cors".to_owned(),
        charset: None,
        storage_access: crate::StorageAccess::default(),
    };
    if let Some(source) = crate::load_worker_script_resource(&request) {
        if let Some(text) = string(scope, &source.text) {
            return_value.set(text.into());
        }
    }
}

/// Runs `__zipDecodeAudioBuffer`: decodes a compressed audio file (MP3 or
/// Ogg Vorbis) into channel arrays of float samples.
fn decode_audio_buffer(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Ok(view) = arguments.get(0).try_cast::<ArrayBufferView>() else {
        return;
    };
    let length = view.byte_length();
    let mut bytes = vec![0u8; length];
    let copied = view.copy_contents(&mut bytes);
    bytes.truncate(copied);
    let Some((sample_rate, channels)) = decode_compressed(&bytes) else {
        return;
    };
    let Some(rate_key) = v8::String::new(scope, "sampleRate") else {
        return;
    };
    let Some(channels_key) = v8::String::new(scope, "channels") else {
        return;
    };
    let object = v8::Object::new(scope);
    let rate = v8::Number::new(scope, sample_rate as f64);
    object.set(scope, rate_key.into(), rate.into());
    let channel_array = v8::Array::new(scope, channels.len() as i32);
    for (channel_index, channel) in channels.iter().enumerate() {
        let samples = v8::Array::new(scope, channel.len() as i32);
        for (index, sample) in channel.iter().enumerate() {
            let value = v8::Number::new(scope, *sample as f64);
            samples.set_index(scope, index as u32, value.into());
        }
        channel_array.set_index(scope, channel_index as u32, samples.into());
    }
    object.set(scope, channels_key.into(), channel_array.into());
    return_value.set(object.into());
}

/// Decodes one compressed audio stream with Symphonia.
fn decode_compressed(bytes: &[u8]) -> Option<(u32, Vec<Vec<f32>>)> {
    let source = MediaSourceStream::new(Box::new(Cursor::new(bytes.to_vec())), Default::default());
    let probed = symphonia::default::get_probe()
        .format(
            &Hint::new(),
            source,
            &FormatOptions::default(),
            &MetadataOptions::default(),
        )
        .ok()?;
    let mut format = probed.format;
    let track = format.default_track()?;
    let track_id = track.id;
    let codec_params = track.codec_params.clone();
    let mut decoder = symphonia::default::get_codecs()
        .make(&codec_params, &DecoderOptions::default())
        .ok()?;
    let mut sample_rate = 0u32;
    let mut channels: Vec<Vec<f32>> = Vec::new();
    loop {
        let packet = match format.next_packet() {
            Ok(packet) => packet,
            Err(SymphoniaError::IoError(error))
                if error.kind() == std::io::ErrorKind::UnexpectedEof =>
            {
                break;
            }
            Err(SymphoniaError::ResetRequired) => continue,
            Err(_) => break,
        };
        if packet.track_id() != track_id {
            continue;
        }
        let decoded = match decoder.decode(&packet) {
            Ok(decoded) => decoded,
            Err(SymphoniaError::DecodeError(_)) => continue,
            Err(_) => break,
        };
        let spec = *decoded.spec();
        let count = spec.channels.count();
        if count == 0 {
            continue;
        }
        if channels.is_empty() {
            sample_rate = spec.rate;
            channels = vec![Vec::new(); count];
        }
        let duration = decoded.capacity() as u64;
        let mut buffer = SampleBuffer::<f32>::new(duration, spec);
        buffer.copy_interleaved_ref(decoded);
        let samples = buffer.samples();
        for frame in samples.chunks(count) {
            for (channel_index, sample) in frame.iter().enumerate() {
                if let Some(channel) = channels.get_mut(channel_index) {
                    channel.push(*sample);
                }
            }
        }
    }
    if channels.is_empty() || sample_rate == 0 {
        return None;
    }
    Some((sample_rate, channels))
}
