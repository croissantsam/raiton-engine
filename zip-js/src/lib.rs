//! JavaScript execution for a page.
//!
//! Scripts run in a V8 realm against a page's document. The document is moved
//! into a per-realm session while the realm is open, so bindings can mutate
//! it without exposing any DOM type. The session goes back to its
//! [`ScriptHost`] when the realm is dropped. Each open realm keys its state by
//! its own identifier, so several realms can be open on one thread.
//!
//! # Feature modules
//!
//! One page API area is one module: `range`, `mutation`, `collections`,
//! `iterator`, `traversal`, `events`, `abort`, `observable`, `attrs`, `tokens`,
//! `namespaces`, `implementation`, `interfaces`, `processing`, `dataset`,
//! `order`, `style`, `parser`, `selection`, `move_before`, `shadow`, `frame`,
//! `net`, `url_api`, `blob`, `xhr`, `cookie`, `encode`, `storage` and
//! `broadcast`. A module holds everything the area
//! needs and owns its own file and test file. It offers:
//!
//! - `install(scope)`: compile its JavaScript classes and add its globals.
//! - `install_document(scope, document)`: add its `document` methods.
//!
//! `bindings` calls both and owns the shared Node and Element surface. A module
//! uses the `pub(crate)` helpers of `bindings` to build or read a wrapper, and
//! never edits another module.

#![forbid(unsafe_code)]

mod abort;
mod accessibility;
mod animations;
mod attrs;
mod audio;
mod audio_session;
mod autoplay;
mod badging;
mod beacon;
mod bindings;
mod blob;
mod bluetooth;
mod broadcast;
mod canvas;
mod captured_mouse;
mod collections;
mod connection;
mod cookie;
mod crypto;
mod csp;
mod custom_elements;
mod data_transfer;
mod dataset;
mod delegated_ink;
mod device_posture;
mod dom;
mod encode;
mod error;
mod es_modules;
mod eval;
mod events;
mod eyedropper;
mod fenced_frame;
mod font_math;
mod form_data;
mod frame;
mod geometry;
mod gpc;
mod history;
mod host;
mod implementation;
mod input;
mod interfaces;
mod intersection_observer;
mod iterator;
mod js_modules;
mod live_parser;
mod locks;
mod media;
mod media_capabilities;
mod midi;
mod mixed;
mod move_before;
mod mutation;
mod named;
mod namespaces;
mod navigation;
mod net;
mod netinfo;
mod observable;
mod order;
mod origin;
mod parser;
mod payment;
mod permissions;
mod positional;
mod processing;
mod push;
mod range;
mod realm;
pub(crate) mod realm_local;
mod region_capture;
mod search_params;
mod selection;
mod sensors;
mod serializer;
mod services;
mod session;
mod shadow;
mod smil;
mod storage;
mod storage_access;
mod storage_manager;
mod streaming;
mod style;
mod svg;
mod sw;
mod template_for;
mod timers;
mod tokens;
mod traversal;
mod url_api;
mod urlpattern;
mod viewport;
mod virtual_keyboard;
mod wasm;
mod web_install;
mod webcodecs;
mod webhid;
mod webrtc;
mod webvtt;
mod window;
mod window_management;
mod worker;
mod xhr;
mod xpath;

pub use cookie::CookieBridge;
pub use error::{ScriptError, ScriptOutcome};
pub use host::{
    FrameLoader, FrameRequest, FrameSource, RealmHost, ScriptHost, ScriptLoader, ScriptRequest,
    ScriptSource, SharedFrameLoader, SharedScriptLoader,
};
pub use net::{
    CredentialsMode, NetError, Network, RedirectMode, Request, RequestCache, RequestId,
    RequestMode, Response, ResponsePart, StorageAccess, WebTransportCommand, WebTransportEvent,
    WebTransportRequest,
};
pub use realm::{PersistentRealm, ScriptAbort, ScriptEvaluation, ScriptRealm};
pub use webrtc::{IceBridge, IceCandidate, IceEvent, IceParameters};
pub use webvtt::{
    WebVttCue, WebVttNode, WebVttNodeKind, WebVttNumber, WebVttRegionData, WebVttSnapshot,
    WebVttTrackStyle,
};
pub use window::{WindowError, WindowGeometry, WindowHost, WindowScreen};

pub(crate) use eval::{eval_in_scope, initialize_v8};
pub(crate) use services::{
    cookie_bridge, cross_origin_isolated, document_url, has_frame_loader, ice_bridge,
    load_frame_source, load_script_resource, load_worker_script_resource, network, set_realm_host,
    window_host,
};
pub(crate) use session::{begin, clear_realm, counts, end, with_session, with_session_mut};
