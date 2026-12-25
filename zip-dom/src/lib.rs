//! Arena-based document object model, from the `dom-tree` brick.
//!
//! Nodes live in one [`Document`] and are referenced by [`NodeId`]. The tree
//! itself, its sink for the HTML parser and its parse entry points come from
//! the `dom-tree` brick, which the WPT html5lib tree construction cases test
//! alone. This crate re-exports them for the engine, and adds the XML entry
//! points, which no suite covers.

#![forbid(unsafe_code)]

pub mod xml;

pub use dom_tree::{
    Attribute, Doctype, Document, DomError, Element, Namespace, Node, NodeData, NodeId,
    ProcessingInstruction, parse_document, parse_document_with, parse_document_with_scripts,
    parse_fragment,
};
