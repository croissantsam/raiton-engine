//! A page's JavaScript realm, kept open across evaluations.

pub(crate) use crate::ScriptError;
pub(crate) use crate::ScriptHost;
pub(crate) use crate::realm_local::{RealmActivation, RealmLocal, next_realm_id};
pub(crate) use std::cell::RefCell;
pub(crate) use std::collections::HashMap;
pub(crate) use std::rc::Rc;
pub(crate) use v8::{Context, Global, Local, Object, OwnedIsolate, PinScope, Weak};
pub(crate) use zip_dom::NodeId;

mod documents;
mod frames;
mod persistent;
mod session;
mod state;
mod wrappers;

pub(crate) use documents::*;
pub(crate) use frames::*;
pub use persistent::PersistentRealm;
pub use session::{ScriptAbort, ScriptEvaluation, ScriptRealm};
pub(crate) use state::*;
pub(crate) use wrappers::*;
