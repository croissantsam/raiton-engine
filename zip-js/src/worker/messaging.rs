//! Worker messaging, locks, broadcast channels, shared workers and timers.
//!
//! `serialize` clones message values, `messages` moves them between the page
//! and a worker, `broadcast` shares channels, locks and shared workers, and
//! `timers` delegates worker timers to the page realm.

mod broadcast;
mod messages;
mod port;
mod serialize;
mod timers;

use super::errors::run_catching;
use super::install::load_worker_script;
use super::state::{PageEvent, STATE, Timer, current_worker_id};
use crate::bindings::string;
use v8::{
    Function, FunctionCallbackArguments, Global, Integer, Local, Object, PinScope, ReturnValue,
    String as V8String, Value, ValueDeserializer, ValueDeserializerHelper, ValueDeserializerImpl,
    ValueSerializer, ValueSerializerHelper, ValueSerializerImpl,
};

pub(crate) use broadcast::{
    broadcast_close, broadcast_register, broadcast_send, deliver_broadcast, lock_owner, locks_bus,
    locks_release_owner, locks_set_release, shared_worker_lookup, shared_worker_register,
    worker_add_client, worker_terminate,
};
pub(crate) use messages::{
    fallback_url, port_marker, worker_close, worker_detach_buffer, worker_error_to_page,
    worker_is_threaded, worker_load_script, worker_post_message, worker_post_to_worker,
};
pub(crate) use port::{deliver_port_message, port_bind, port_new, port_post};
pub(crate) use serialize::{Encoded, deserialize_message, serialize_message};
pub(crate) use timers::{
    arm_worker_timer, clear_all_worker_timers, clear_worker_timer_token, fire_local_timer,
    worker_clear_timer, worker_set_timer, worker_timer_fire,
};
