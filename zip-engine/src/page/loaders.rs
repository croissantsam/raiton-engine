//! The loaders, fonts and network a host lends to a page.

use super::{Page, ResourceLoader};
use std::cell::RefCell;
use std::rc::Rc;
use zip_js::{FrameLoader, Network, ScriptLoader};

/// The role of a font file that a host registers on a page.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum FontKind {
    /// The upright face of the default font.
    Regular,
    /// The bold face of the default font.
    Bold,
    /// The italic face of the default font.
    Italic,
    /// The bold italic face of the default font.
    BoldItalic,
    /// A fallback face that draws characters the other faces lack.
    Fallback,
}

impl Page {
    /// Sets the default font of the page from a font file.
    ///
    /// The bytes must be a TrueType or OpenType file. Text of the page that
    /// names no font, and any generic family, draws with this font instead of
    /// the synthetic Ahem squares. Returns false when the bytes do not parse,
    /// which leaves the page unchanged. Shorthand for [`Page::set_font`] with
    /// [`FontKind::Regular`].
    pub fn set_default_font(&mut self, data: &[u8]) -> bool {
        self.set_font(FontKind::Regular, data)
    }

    /// Registers a font file on the page for one role.
    ///
    /// The bytes must be a TrueType or OpenType file. A regular, bold, italic
    /// or bold italic face draws the default font of the page at that weight
    /// and style; a style without its own face uses the nearest registered
    /// one. A fallback face draws each character that the selected face has
    /// no glyph for, in registration order. Returns false when the bytes do
    /// not parse, which leaves the page unchanged.
    pub fn set_font(&mut self, kind: FontKind, data: &[u8]) -> bool {
        let changed = {
            let mut fonts = self.fonts.borrow_mut();
            match kind {
                FontKind::Regular => fonts.set_default(data),
                FontKind::Bold => fonts.set_default_variant(true, false, data),
                FontKind::Italic => fonts.set_default_variant(false, true, data),
                FontKind::BoldItalic => fonts.set_default_variant(true, true, data),
                FontKind::Fallback => fonts.add_fallback(data),
            }
        };
        if changed {
            self.fonts_revision = self.fonts_revision.wrapping_add(1);
            *self.render_cache.borrow_mut() = None;
        }
        changed
    }

    /// Registers a font file under a family name.
    ///
    /// The bytes must be a TrueType or OpenType file, possibly a collection.
    /// Each face inside is registered under its own family name, or under
    /// `family` when it is not empty. A page that names that family in CSS
    /// draws with the face that matches the requested weight and style.
    /// Returns false when the bytes do not parse.
    pub fn add_font_family(&mut self, family: &str, data: &[u8]) -> bool {
        let changed = {
            let mut fonts = self.fonts.borrow_mut();
            fonts.add_face(family, data)
        };
        if changed {
            self.fonts_revision = self.fonts_revision.wrapping_add(1);
            *self.render_cache.borrow_mut() = None;
        }
        changed
    }

    /// Sets the loader of local resources of the page.
    ///
    /// The engine calls the closure with each image URL that the document
    /// names: an `img` `src` attribute and a CSS `url()` in a `style` block or
    /// attribute. The closure returns the file bytes, or `None` when the
    /// resource cannot be read. The engine decodes PNG, JPEG and ICO bytes and
    /// ignores the others. `None` removes the loader.
    #[allow(clippy::type_complexity)]
    pub fn set_resource_loader(
        &mut self,
        loader: Option<Box<dyn Fn(&str) -> Option<Vec<u8>> + Send + Sync + 'static>>,
    ) {
        self.resource_loader = loader.map(ResourceLoader);
        self.clear_image_cache();
    }

    /// Drops the bytes and layout the page keeps between renders.
    ///
    /// The decoded images live in the cache shared by the engine, keyed by
    /// content, so they stay valid for other tabs.
    pub(crate) fn clear_image_cache(&mut self) {
        self.resource_bytes.borrow_mut().clear();
        *self.render_cache.borrow_mut() = None;
    }

    /// Returns the bytes of one resource URL, from the per-page byte cache or
    /// from the loader. `None` is cached too, so a missing file is not looked
    /// up again on every render.
    pub(crate) fn load_resource_cached(
        &self,
        loader: &super::ResourceLoader,
        url: &str,
    ) -> Option<Vec<u8>> {
        if let Some(entry) = self.resource_bytes.borrow().get(url) {
            return entry.clone();
        }
        let bytes = (loader.0)(url);
        self.resource_bytes
            .borrow_mut()
            .insert(url.to_owned(), bytes.clone());
        bytes
    }

    /// Sets the function that loads the source of a frame.
    ///
    /// A frame with a `src` gives the URL to this function and parses the text
    /// it returns; `None` means that the resource does not exist, and the frame
    /// keeps an empty document. The engine never reads a file or a socket
    /// itself, so the host keeps that power. The loader belongs to the page and
    /// reaches its realm when the realm opens.
    pub fn set_frame_loader(&mut self, loader: Option<FrameLoader>) {
        self.frame_loader = loader.map(|loader| Rc::new(RefCell::new(loader)));
    }

    /// Sets the function that loads the text and type of an external script.
    ///
    /// A classic script with a `src` gives the URL to this function and runs
    /// the text it returns, unless the MIME type blocks the response or it is
    /// not JavaScript with `nosniff`. `None` means that no external script
    /// loads. The loader belongs to the page and reaches its realm when the
    /// realm opens.
    pub fn set_script_loader(&mut self, loader: Option<ScriptLoader>) {
        self.script_loader = loader.map(|loader| Rc::new(RefCell::new(loader)));
    }

    /// Sets the function that loads the script and `importScripts` of a worker.
    ///
    /// Without a worker loader, a worker uses the script loader. The loader
    /// belongs to the page and reaches its realm when the realm opens.
    pub fn set_worker_script_loader(&mut self, loader: Option<ScriptLoader>) {
        self.worker_script_loader = loader.map(|loader| Rc::new(RefCell::new(loader)));
    }

    /// Sets the network that page requests use.
    ///
    /// A page script reaches the network through `fetch`. The network belongs
    /// to the page and reaches its realm when the realm opens. `None` makes
    /// every request fail, which is the state of a page that a host renders
    /// with no network at all.
    pub fn set_network(&mut self, network: Option<Box<dyn Network>>) {
        // `document.cookie` reads and writes the same pot as the transport, so
        // the page keeps the cookie bridge of the network the host gives.
        self.cookie_bridge = network
            .as_deref()
            .and_then(|network| network.cookie_bridge());
        self.network = network.map(|network| {
            let shared: std::sync::Arc<dyn Network> = std::sync::Arc::new(network);
            shared
        });
    }
}
