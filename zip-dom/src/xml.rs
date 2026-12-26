//! Parsing XML into a [`Document`].
//!
//! The scripting layer needs a real XML tree for `DOMParser` and for the `xml`
//! resources a page loads. [`parse_xml`] reads the subset of XML 1.0 that a web
//! page uses: the declaration, elements with namespaces, attributes, text with
//! the predefined entities and character references, comments, CDATA sections,
//! processing instructions and a doctype. It is not a validator: it checks well
//! formedness only, and it stops at the first problem.
//!
//! The parser writes into a document root the caller gives, so the engine
//! parses straight into its session store and copies nothing. A CDATA section
//! keeps its own node kind, so the DOM reads it with type 4.
//!
//! The parser follows the line-end and attribute-value normalization rules of
//! XML 1.0: `\r\n` and `\r` read back as `\n`, and a literal line break or tab
//! of an attribute value reads back as one space. A general entity of the
//! internal subset is expanded, and its replacement text goes back into the
//! input, so the markup it may hold is parsed as markup. A parameter entity and
//! an external entity are skipped, as a non-validating parser does.

use std::borrow::Cow;

use crate::{Document, NodeId};

/// The deepest element nesting a document may have.
///
/// The parser walks elements by recursion, so a hostile document must not be
/// able to exhaust the stack.
const DEPTH_LIMIT: usize = 512;

/// The namespace of the `xml` prefix, which needs no declaration.
const XML_NAMESPACE: &str = "http://www.w3.org/XML/1998/namespace";

/// The XHTML namespace, where a `template` element keeps its children in its
/// contents fragment even in an XML document.
const HTML_NAMESPACE: &str = "http://www.w3.org/1999/xhtml";

/// The SVG namespace, where a `script` element runs like an XHTML one.
const SVG_NAMESPACE: &str = "http://www.w3.org/2000/svg";

/// The namespace of a namespace declaration attribute.
///
/// `xmlns` and `xmlns:x` are attributes in this namespace, so a lookup of a
/// prefix reads a declaration back from the attribute list of its element.
const XMLNS_NAMESPACE: &str = "http://www.w3.org/2000/xmlns/";

/// How many entity references one parse may expand.
///
/// A recursive declaration such as `<!ENTITY a "&a;">` would otherwise read
/// for ever, because each expansion puts the reference back into the input.
const EXPANSION_LIMIT: usize = 64;

/// Parses `input` into a new XML document.
///
/// Returns `None` when the text is not well formed. The root is the XML kind of
/// [`Document::new_xml`], so the content type is `application/xml` and an
/// element name keeps its case.
#[must_use]
pub fn parse_xml(input: &str) -> Option<Document> {
    let mut document = Document::new_xml();
    let root = document.root();
    parse_xml_into(&mut document, root, input)?;
    Some(document)
}

/// Parses `input` as XML content with `bindings` in scope.
///
/// `createContextualFragment` uses this for an XML document: the markup is a
/// run of nodes, not a whole document, and a prefix resolves against the
/// namespaces in scope at the context element. Returns `None` when the text is
/// not well formed.
#[must_use]
pub fn parse_xml_fragment(input: &str, bindings: &[(String, String)]) -> Option<Document> {
    let mut document = Document::new_xml();
    let root = document.root();
    let mut parser = Parser {
        source: Cow::Borrowed(input),
        position: 0,
        document: &mut document,
        root,
        scope: bindings.to_vec(),
        entities: Vec::new(),
        expanded: 0,
        html_entities: false,
        hooks: None,
    };
    parser.fragment()?;
    Some(document)
}

/// Receives the tree writes and the scripts of a live XML parse.
///
/// The engine uses it to announce parser insertions to `MutationObserver` and
/// to run an XHTML `script` element when the parser reaches its end tag. A
/// parse without hooks runs the document and writes the tree only.
pub trait XmlParseHooks {
    /// Notes that `child` was appended to `parent` after `previous`.
    fn child_inserted(&mut self, parent: NodeId, child: NodeId, previous: Option<NodeId>);

    /// Runs the script element `element` against `document`.
    fn run_script(&mut self, document: &mut Document, element: NodeId, source: &str);

    /// Notes a processing instruction that the parser appended.
    fn processing_instruction(&mut self, _node: NodeId) {}
}

/// Parses `input` as the children of `root`.
///
/// `root` must be an empty document root. Returns `None` when the text is not
/// well formed; the nodes read so far stay in the document, so the caller drops
/// that document or that root.
pub fn parse_xml_into(document: &mut Document, root: NodeId, input: &str) -> Option<()> {
    if !document.is_document_root(root) {
        return None;
    }
    let mut parser = Parser {
        source: Cow::Borrowed(input),
        position: 0,
        document,
        root,
        scope: Vec::new(),
        entities: Vec::new(),
        expanded: 0,
        html_entities: false,
        hooks: None,
    };
    parser.document()
}

/// Parses `input` as the children of `root` with the HTML named character
/// references, as an `application/xhtml+xml` document allows.
pub fn parse_xml_into_xhtml(document: &mut Document, root: NodeId, input: &str) -> Option<()> {
    if !document.is_document_root(root) {
        return None;
    }
    let mut parser = Parser {
        source: Cow::Borrowed(input),
        position: 0,
        document,
        root,
        scope: Vec::new(),
        entities: Vec::new(),
        expanded: 0,
        html_entities: true,
        hooks: None,
    };
    parser.document()
}

/// Parses `input` as the children of `root` and calls `hooks` for its writes
/// and its XHTML scripts.
///
/// `root` must be an empty document root. Returns `None` when the text is not
/// well formed.
pub fn parse_xml_into_with_hooks(
    document: &mut Document,
    root: NodeId,
    input: &str,
    hooks: &mut dyn XmlParseHooks,
) -> Option<()> {
    if !document.is_document_root(root) {
        return None;
    }
    let mut parser = Parser {
        source: Cow::Borrowed(input),
        position: 0,
        document,
        root,
        scope: Vec::new(),
        entities: Vec::new(),
        expanded: 0,
        html_entities: false,
        hooks: Some(hooks),
    };
    parser.document()
}

/// One `prefix` to `uri` binding; the empty prefix is the default namespace.
type Binding = (String, String);

/// One decoded reference, read after its `&`.
enum Reference {
    /// The single character that a predefined or numeric reference names.
    Character(char),
    /// The replacement text of a general entity of the internal subset.
    Entity(String),
    /// The characters of an HTML named reference.
    Decoded(String),
}

/// The state of one parse.
struct Parser<'a, 'd, 'h> {
    source: Cow<'a, str>,
    position: usize,
    document: &'d mut Document,
    root: NodeId,
    scope: Vec<Binding>,
    /// The general entities of the internal subset, by name.
    entities: Vec<(String, String)>,
    /// How many entity references the parse expanded so far.
    expanded: usize,
    /// Whether HTML named references are accepted, as XHTML allows.
    html_entities: bool,
    /// The optional hooks of a live parse.
    hooks: Option<&'h mut dyn XmlParseHooks>,
}

mod doctype;
mod fragment;
mod names;
mod namespaces;
mod text;

impl Parser<'_, '_, '_> {
    /// Appends `child` to `parent` and tells the hooks of the write.
    pub(super) fn append(&mut self, parent: NodeId, child: NodeId) -> Option<()> {
        let previous = self
            .document
            .node(parent)
            .and_then(|node| node.children().last().copied());
        self.document.append_child(parent, child).ok()?;
        let is_instruction = self
            .document
            .node(child)
            .is_some_and(|node| matches!(node.data(), crate::NodeData::ProcessingInstruction(_)));
        let hooks = self.hooks.take();
        if let Some(hook) = hooks {
            hook.child_inserted(parent, child, previous);
            if is_instruction {
                hook.processing_instruction(child);
            }
            self.hooks = Some(hook);
        }
        Some(())
    }

    /// Runs the XHTML or SVG script element `node` when it has just connected.
    pub(super) fn maybe_script(&mut self, node: NodeId) {
        let is_script = self
            .document
            .node(node)
            .and_then(|node| node.data().as_element())
            .is_some_and(|element| {
                (element.namespace_uri() == HTML_NAMESPACE
                    || element.namespace_uri() == SVG_NAMESPACE)
                    && element.name() == "script"
            });
        if !is_script {
            return;
        }
        let source = self.document.text_content(node).unwrap_or_default();
        let hooks = self.hooks.take();
        if let Some(hook) = hooks {
            hook.run_script(self.document, node, &source);
            self.hooks = Some(hook);
        }
    }

    /// Reads the prolog, the root element and the epilog.
    pub(super) fn document(&mut self) -> Option<()> {
        self.skip_whitespace();
        if self.starts_with("<?xml") && self.after_xml_declaration() {
            self.skip_declaration()?;
        }
        let mut root_element = None;
        loop {
            self.skip_whitespace();
            if self.at_end() {
                break;
            }
            if self.starts_with("<!--") {
                let node = self.comment()?;
                self.append(self.root, node)?;
            } else if self.starts_with("<?") {
                let node = self.processing_instruction()?;
                self.append(self.root, node)?;
            } else if self.starts_with("<!DOCTYPE") {
                if root_element.is_some() {
                    return None;
                }
                let node = self.doctype()?;
                self.append(self.root, node)?;
            } else if self.starts_with("<") {
                if root_element.is_some() {
                    return None;
                }
                let depth = 0;
                let node = self.element_into(self.root, depth)?;
                self.maybe_script(node);
                root_element = Some(node);
            } else {
                return None;
            }
        }
        root_element.map(|_| ())
    }

    /// Returns whether `source` starts with an XML declaration, and not with a
    /// processing instruction whose target merely begins with `xml`.
    pub(super) fn after_xml_declaration(&self) -> bool {
        self.source[self.position + 5..]
            .chars()
            .next()
            .is_none_or(char::is_whitespace)
    }

    /// Reads one element, with its attributes, its scope and its content.
    ///
    /// The element joins `parent` right after its start tag, before its content
    /// is read, as a browser inserts it. A script in its content therefore sees
    /// the element in the document, and the hooks of a live parse receive the
    /// writes in document order.
    pub(super) fn element_into(&mut self, parent: NodeId, depth: usize) -> Option<NodeId> {
        if depth > DEPTH_LIMIT {
            return None;
        }
        self.expect("<")?;
        let qualified = self.qname()?;
        let qualified_name = qualified.as_str();
        let mut attributes: Vec<(String, String)> = Vec::new();
        loop {
            self.skip_whitespace();
            if self.eat("/>") {
                let element = self.build(qualified_name, attributes)?;
                self.append(parent, element)?;
                self.content_target(element)?;
                let own = self.own_bindings(element);
                self.scope.truncate(self.scope.len() - own);
                return Some(element);
            }
            if self.eat(">") {
                break;
            }
            if self.at_end() {
                return None;
            }
            let name = self.qname()?;
            self.skip_whitespace();
            self.expect("=")?;
            self.skip_whitespace();
            let value = self.attribute_value()?;
            if attributes.iter().any(|(existing, _)| *existing == name) {
                return None;
            }
            attributes.push((name, value));
        }
        let element = self.build(qualified_name, attributes)?;
        self.append(parent, element)?;
        let target = self.content_target(element)?;
        loop {
            if self.at_end() {
                return None;
            }
            if self.starts_with("</") {
                self.position += 2;
                let closing = self.qname()?;
                if closing.as_str() != qualified_name {
                    return None;
                }
                self.skip_whitespace();
                self.expect(">")?;
                let popped = self.scope.len();
                let own = self.own_bindings(element);
                self.scope.truncate(popped - own);
                return Some(element);
            }
            if self.starts_with("<!--") {
                let node = self.comment()?;
                self.append(target, node)?;
            } else if self.starts_with("<![CDATA[") {
                let node = self.cdata()?;
                self.append(target, node)?;
            } else if self.starts_with("<?") {
                let node = self.processing_instruction()?;
                self.append(target, node)?;
            } else if self.starts_with("<") {
                let node = self.element_into(target, depth + 1)?;
                self.maybe_script(node);
            } else {
                let text = self.text()?;
                let node = self.document.create_text(&text);
                self.append(target, node)?;
            }
        }
    }

    /// Returns the node that receives the children of `element`: a `template`
    /// in the XHTML namespace has a contents fragment, as in an HTML document.
    pub(super) fn content_target(&mut self, element: NodeId) -> Option<NodeId> {
        let is_template = self
            .document
            .node(element)
            .and_then(|node| node.data().as_element())
            .is_some_and(|item| {
                item.namespace_uri() == HTML_NAMESPACE && item.name() == "template"
            });
        if !is_template {
            return Some(element);
        }
        let contents = self.document.create_template_contents();
        self.append(element, contents)?;
        Some(contents)
    }

    /// Returns how many bindings the scope of `element` added.
    ///
    /// The `xmlns` attributes stay on the element, so the count reads them back
    /// when the end tag pops the scope.
    pub(super) fn own_bindings(&self, element: NodeId) -> usize {
        self.document
            .node(element)
            .and_then(|node| node.data().as_element())
            .map_or(0, |element| {
                element
                    .attributes()
                    .iter()
                    .filter(|attribute| {
                        let name = attribute.name();
                        name == "xmlns" || name.starts_with("xmlns:")
                    })
                    .count()
            })
    }
}
