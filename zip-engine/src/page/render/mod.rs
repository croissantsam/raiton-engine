//! Page rendering and the resources that rendering reads.

mod fingerprint;
mod layout;
mod paint;
mod resources;
mod srcset;
mod types;

#[allow(unused_imports)]
pub(crate) use types::MAX_FULL_HEIGHT;
pub(crate) use types::RenderCache;
