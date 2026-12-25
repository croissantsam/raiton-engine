//! Pointer and keyboard input on a page.
//!
//! The host sends coordinates in CSS pixels of the viewport. The layout hit
//! test finds the element under the point, and the live page realm dispatches
//! a trusted DOM event at that element. The page script decides the default
//! action of a click, so a link navigates and a form control activates through
//! the same path as a browser.

use super::Page;
use zip_dom::{Document, NodeId};

impl Page {
    /// Returns the element under a viewport point, or `None` when no box or
    /// text run covers it.
    fn hit_node(&self, x: f32, y: f32) -> Option<NodeId> {
        if !x.is_finite() || !y.is_finite() || x < 0.0 || y < 0.0 {
            return None;
        }
        self.hit_test_node(x, y)
    }

    /// Dispatches one pointer event at the element under `(x, y)`.
    pub(crate) fn pointer_input(&mut self, kind: &str, x: f32, y: f32, button: i32) -> bool {
        let node = self.hit_node(x, y);
        if let (Some(node), Some(mut realm)) = (node, self.realm.take()) {
            realm.dispatch_pointer(self, node, kind, x, y, button);
            self.realm = Some(realm);
            self.title = self.document.as_ref().and_then(Document::title);
            *self.render_cache.borrow_mut() = None;
            return true;
        }
        false
    }

    /// Presses a pointer button at `(x, y)`.
    pub(crate) fn pointer_press(&mut self, x: f32, y: f32, button: i32) -> bool {
        let node = self.hit_node(x, y);
        self.pressed_node = node;
        let Some(node) = node else {
            return false;
        };
        let Some(mut realm) = self.realm.take() else {
            return false;
        };
        let handled = realm.dispatch_pointer(self, node, "mousedown", x, y, button);
        self.realm = Some(realm);
        self.title = self.document.as_ref().and_then(Document::title);
        *self.render_cache.borrow_mut() = None;
        handled
    }

    /// Releases a pointer button at `(x, y)` and fires a click when the press
    /// landed on the same element with the left button.
    pub(crate) fn pointer_release(&mut self, x: f32, y: f32, button: i32) -> bool {
        let pressed = self.pressed_node.take();
        let node = self.hit_node(x, y);
        let Some(node) = node else {
            return false;
        };
        let Some(mut realm) = self.realm.take() else {
            return false;
        };
        let mut handled = realm.dispatch_pointer(self, node, "mouseup", x, y, button);
        if button == 0 && pressed == Some(node) {
            handled |= realm.dispatch_pointer(self, node, "click", x, y, button);
        }
        self.realm = Some(realm);
        self.title = self.document.as_ref().and_then(Document::title);
        *self.render_cache.borrow_mut() = None;
        handled
    }

    /// Dispatches one keyboard event and applies its default action.
    pub(crate) fn key_input(&mut self, kind: &str, key: &str, code: &str, repeat: bool) -> bool {
        let Some(mut realm) = self.realm.take() else {
            return false;
        };
        let handled = realm.dispatch_key(self, kind, key, code, repeat);
        self.realm = Some(realm);
        self.title = self.document.as_ref().and_then(Document::title);
        *self.render_cache.borrow_mut() = None;
        handled
    }
}
