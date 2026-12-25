//! The page network surface: one request type, one response type, one trait.
//!
//! `zip-js` opens no socket. A host gives the realm a [`Network`] with
//! [`set_network`], the `fetch` bindings of this crate start a request through
//! it, and the realm takes the finished responses back on
//! [`ScriptRealm::pump`](crate::ScriptRealm::pump).
//!
//! The trait is asynchronous on purpose: V8 must never block on a socket. A
//! step of the event loop marks a request in flight, and the next step settles
//! the promises of the responses that arrived in between.
//!
//! The engine implements [`Network`] over `zip-net`. A test host implements it
//! over a stub, the same way it gives a frame loader.
//!
//! # Bytes across the boundary
//!
//! A body is a byte string in both directions: every byte becomes one Unicode
//! code point below 256. The JavaScript side rebuilds a `Uint8Array` from those
//! code points, so a binary body survives without an array-buffer handle and
//! without an encoding guess.

use std::cell::RefCell;
use std::collections::HashMap;
use std::fmt;
use std::sync::Arc;
use v8::{FunctionCallbackArguments, Integer, PinScope, ReturnValue, Value};
use zip_dom::NodeId;

use crate::ScriptError;

mod bridge;
mod install;
mod types;
mod webtransport;

pub(crate) use bridge::*;
pub(crate) use install::*;
pub use types::{
    CredentialsMode, NetError, Network, RedirectMode, Request, RequestCache, RequestId,
    RequestMode, Response, ResponsePart, StorageAccess, WebTransportCommand, WebTransportEvent,
    WebTransportRequest,
};
pub(crate) use webtransport::{
    command_host, deliver as deliver_webtransport, start_host,
    take_events as take_webtransport_events,
};
