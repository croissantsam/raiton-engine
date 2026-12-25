//! A small XML parser for XHTML documents.
//!
//! It reads well-formed XML into a `dom-tree` document: elements, attributes,
//! default and prefixed namespaces, custom entities declared in the DOCTYPE
//! internal subset, text and CDATA. Comments, processing instructions and the
//! other declarations are ignored. It is not a validating parser: it reports
//! the first well-formedness error and stops.
mod parser;
mod syntax;

use crate::xml_entities::{self, Entities};
use dom_tree::{Document, NodeId};

/// The namespace bound to the reserved `xml` prefix.
const XML_NAMESPACE: &str = "http://www.w3.org/XML/1998/namespace";
/// The namespace of `xmlns` and `xmlns:*` declaration attributes.
const XMLNS_NAMESPACE: &str = "http://www.w3.org/2000/xmlns/";

/// The result of parsing one XML document.
pub(crate) struct XmlParse {
    /// The parsed document.
    pub document: Document,
    /// The first well-formedness error, when the input is not well formed.
    pub error: Option<String>,
}

/// One open element on the parser stack.
struct OpenElement {
    node: NodeId,
    name: String,
    /// The length of the namespace binding stack before this element.
    bindings_start: usize,
}

/// One start tag with the attributes it declares.
struct StartTag {
    attributes: Vec<(String, String)>,
    position: usize,
    self_closing: bool,
}

/// One attribute name with its namespace and prefix resolved.
struct AttributeName {
    namespace: String,
    prefix: Option<String>,
    local: String,
}

struct Parser<'a> {
    source: &'a str,
    position: usize,
    document: Document,
    stack: Vec<OpenElement>,
    bindings: Vec<(String, String)>,
    entities: Entities,
    error: Option<String>,
    saw_root: bool,
}

/// Parses `source` as XML into a new document.
pub(crate) fn parse_xml(source: &str) -> XmlParse {
    let mut parser = Parser {
        source,
        position: 0,
        document: Document::new_xml(),
        stack: Vec::new(),
        bindings: Vec::new(),
        entities: Entities::new(),
        error: None,
        saw_root: false,
    };
    parser.parse();
    XmlParse {
        document: parser.document,
        error: parser.error,
    }
}
