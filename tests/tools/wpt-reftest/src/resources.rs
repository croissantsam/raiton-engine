//! Local stylesheets of a reftest page.
//!
//! A page that names a stylesheet in a local file of the suite renders with
//! that file, as a browser loads it: the sheet becomes a `<style>` element, so
//! the engine sees one document and the runner needs no network and no new
//! engine API.
//!
//! Only local files and `data:text/css` URLs are read, never the network. A
//! media query is honoured as far as it is unconditional for the render the
//! runner makes: a sheet for `screen` or `all` is used, a sheet for `print` is
//! dropped, and a query this reader cannot evaluate leaves the tag as written,
//! so the page keeps its `resource` skip instead of painting the wrong thing.
//!
//! A page also keeps its skip when the href carries another scheme, leaves the
//! suite, or names a missing file.
//!
//! A `@font-face` that names Ahem, the test font of WPT, is removed from every
//! sheet. Every Ahem glyph is a filled square of the font size, so the engine
//! draws that font from its own metrics and never loads the `.ttf` the rule
//! points at. Removing the rule is what keeps its `url()` from turning into a
//! `resource` skip. A `@font-face` of another family stays and its local
//! TrueType or OpenType file is loaded by the runner.

mod css;
mod data;
mod fonts;
mod html;
mod urls;

pub(crate) use css::has_import;
pub(crate) use fonts::{installed_families, mono_font, register_installed_fonts};
pub(crate) use html::{inline_stylesheets, xhtml_self_closing};
pub(crate) use urls::{css_urls, load_resource, supported_local};
